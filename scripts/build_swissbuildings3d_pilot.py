"""Extract real swissBUILDINGS3D 3.0 Wall + Roof meshes for Crans-Montana village pilot.

Reads OGR `TIN` (wkbTINZ = 1016) geometries directly from the downloaded FileGDB
via the standard GDAL C API bundled inside `pyogrio.libs/gdal*.dll`.

Outputs:
- data/processed/tier1/swissbuildings3d_pilot.json (metadata + matchedOsmIds + binary layout)
- data/processed/tier1/swissbuildings3d_pilot.bin  (packed Float32 wall & roof triangles in local coords)
- reports/swissbuildings3d_matching_audit.json     (EGID availability, spatial match accuracy, poly budget)

Coordinates use the frozen LV95 -> Three.js local transform (`config/world_coords.json`).
License: Swiss OGD (`© swisstopo`).
"""

from __future__ import annotations

import ctypes
import json
import math
import os
import pathlib
import sys
from datetime import datetime, timezone
from typing import Any

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, lv95_to_local  # noqa: E402

GDB_PATH = (
    ROOT
    / "data"
    / "raw"
    / "swisstopo"
    / "buildings3d"
    / "swissbuildings3d_3_0_2020_1287-13_2056_5728.gdb"
    / "swissBUILDINGS3D_3-0_1287-13.gdb"
)
BLDG_LOCAL = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
OUT_META = ROOT / "data" / "processed" / "tier1" / "swissbuildings3d_pilot.json"
OUT_BIN = ROOT / "data" / "processed" / "tier1" / "swissbuildings3d_pilot.bin"
OUT_REPORT = ROOT / "reports" / "swissbuildings3d_matching_audit.json"

# Representative Crans-Montana village core pilot bbox in local XZ coordinates
# Covers Montana center, Crans-Merbé, and lower Les Barzettes (clearly visible from `7 Village` & `1 Overview`)
PILOT_BOUNDS_XZ = {
    "minX": -1750.0,
    "maxX": -350.0,
    "minZ": 1350.0,
    "maxZ": 2550.0,
}


def load_gdal():
    libs_dir = ROOT / ".venv" / "Lib" / "site-packages" / "pyogrio.libs"
    os.add_dll_directory(str(libs_dir))
    import pyogrio  # noqa: F401

    dlls = list(libs_dir.glob("gdal*.dll"))
    gdal = ctypes.CDLL(str(dlls[0]))
    gdal.GDALAllRegister()

    gdal.GDALOpenEx.argtypes = [ctypes.c_char_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
    gdal.GDALOpenEx.restype = ctypes.c_void_p
    gdal.GDALClose.argtypes = [ctypes.c_void_p]
    gdal.GDALDatasetGetLayerByName.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    gdal.GDALDatasetGetLayerByName.restype = ctypes.c_void_p
    gdal.OGR_L_GetLayerDefn.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetLayerDefn.restype = ctypes.c_void_p
    gdal.OGR_FD_GetFieldIndex.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    gdal.OGR_FD_GetFieldIndex.restype = ctypes.c_int
    gdal.OGR_L_ResetReading.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetNextFeature.argtypes = [ctypes.c_void_p]
    gdal.OGR_L_GetNextFeature.restype = ctypes.c_void_p
    gdal.OGR_F_Destroy.argtypes = [ctypes.c_void_p]
    gdal.OGR_F_GetFieldAsString.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_F_GetFieldAsString.restype = ctypes.c_char_p
    gdal.OGR_F_GetFieldAsDouble.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_F_GetFieldAsDouble.restype = ctypes.c_double
    gdal.OGR_F_GetGeometryRef.argtypes = [ctypes.c_void_p]
    gdal.OGR_F_GetGeometryRef.restype = ctypes.c_void_p
    gdal.OGR_G_GetGeometryCount.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_GetGeometryCount.restype = ctypes.c_int
    gdal.OGR_G_GetGeometryRef.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_G_GetGeometryRef.restype = ctypes.c_void_p
    gdal.OGR_G_GetPointCount.argtypes = [ctypes.c_void_p]
    gdal.OGR_G_GetPointCount.restype = ctypes.c_int
    gdal.OGR_G_GetX.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_G_GetX.restype = ctypes.c_double
    gdal.OGR_G_GetY.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_G_GetY.restype = ctypes.c_double
    gdal.OGR_G_GetZ.argtypes = [ctypes.c_void_p, ctypes.c_int]
    gdal.OGR_G_GetZ.restype = ctypes.c_double
    return gdal


def extract_tin_triangles_local(gdal, geom, cfg: dict[str, Any]) -> tuple[list[float], float, float, float, float, float, float]:
    """Flatten an OGR wkbTINZ geometry into local-space triangle positions (x,y,z,...)."""
    out: list[float] = []
    min_x = min_y = min_z = 1e12
    max_x = max_y = max_z = -1e12
    n_tri = gdal.OGR_G_GetGeometryCount(geom)
    for ti in range(n_tri):
        tri = gdal.OGR_G_GetGeometryRef(geom, ti)
        if not tri:
            continue
        ring = gdal.OGR_G_GetGeometryRef(tri, 0)
        if not ring:
            continue
        npts = gdal.OGR_G_GetPointCount(ring)
        if npts < 3:
            continue
        # Triangle exterior ring has 4 points (closed); read first 3
        for pi in range(3):
            e = gdal.OGR_G_GetX(ring, pi)
            n = gdal.OGR_G_GetY(ring, pi)
            z = gdal.OGR_G_GetZ(ring, pi)
            x, y, zz = lv95_to_local(e, n, z, cfg)
            out.append(x)
            out.append(y)
            out.append(zz)
            if x < min_x: min_x = x
            if x > max_x: max_x = x
            if y < min_y: min_y = y
            if y > max_y: max_y = y
            if zz < min_z: min_z = zz
            if zz > max_z: max_z = zz
    return out, min_x, max_x, min_y, max_y, min_z, max_z


def read_layer_by_uuid(gdal, ds, layer_name: str, cfg: dict[str, Any], min_elev_m: float = 1280.0) -> dict[str, dict[str, Any]]:
    lyr = gdal.GDALDatasetGetLayerByName(ds, layer_name.encode("utf-8"))
    if not lyr:
        raise RuntimeError(f"Layer not found: {layer_name}")
    defn = gdal.OGR_L_GetLayerDefn(lyr)
    idx_uuid = gdal.OGR_FD_GetFieldIndex(defn, b"UUID")
    idx_egid = gdal.OGR_FD_GetFieldIndex(defn, b"EGID")
    idx_art = gdal.OGR_FD_GetFieldIndex(defn, b"OBJEKTART")
    idx_dmin = gdal.OGR_FD_GetFieldIndex(defn, b"DACH_MIN")
    idx_dmax = gdal.OGR_FD_GetFieldIndex(defn, b"DACH_MAX")
    idx_h = gdal.OGR_FD_GetFieldIndex(defn, b"GESAMTHOEHE")

    z0 = float(cfg["originLV95"]["Z0"])
    records: dict[str, dict[str, Any]] = {}
    gdal.OGR_L_ResetReading(lyr)
    while True:
        feat = gdal.OGR_L_GetNextFeature(lyr)
        if not feat:
            break
        geom = gdal.OGR_F_GetGeometryRef(feat)
        if not geom:
            gdal.OGR_F_Destroy(feat)
            continue
        tris, min_x, max_x, min_y, max_y, min_z, max_z = extract_tin_triangles_local(gdal, geom, cfg)
        if not tris or (max_y + z0) < min_elev_m:
            gdal.OGR_F_Destroy(feat)
            continue
        uuid_b = gdal.OGR_F_GetFieldAsString(feat, idx_uuid) if idx_uuid >= 0 else None
        egid_b = gdal.OGR_F_GetFieldAsString(feat, idx_egid) if idx_egid >= 0 else None
        art_b = gdal.OGR_F_GetFieldAsString(feat, idx_art) if idx_art >= 0 else None
        uuid = uuid_b.decode("utf-8") if uuid_b else f"{layer_name}_{len(records)}"
        egid = egid_b.decode("utf-8").strip() if egid_b else ""
        art = art_b.decode("utf-8") if art_b else ""
        dmin = gdal.OGR_F_GetFieldAsDouble(feat, idx_dmin) if idx_dmin >= 0 else None
        dmax = gdal.OGR_F_GetFieldAsDouble(feat, idx_dmax) if idx_dmax >= 0 else None
        gh = gdal.OGR_F_GetFieldAsDouble(feat, idx_h) if idx_h >= 0 else None

        records[uuid] = {
            "uuid": uuid,
            "egid": egid or None,
            "objektart": art,
            "dachMinM": dmin if dmin and dmin > 0 else None,
            "dachMaxM": dmax if dmax and dmax > 0 else None,
            "gesamthoeheM": gh if gh and gh > 0 else None,
            "tris": tris,
            "triCount": len(tris) // 9,
            "cx": (min_x + max_x) * 0.5,
            "cz": (min_z + max_z) * 0.5,
            "w": max_x - min_x,
            "l": max_z - min_z,
            "minY": min_y,
            "maxY": max_y,
        }
        gdal.OGR_F_Destroy(feat)
    return records


def main() -> None:
    cfg = load_world_coords()
    osm_buildings = json.loads(BLDG_LOCAL.read_text(encoding="utf-8"))["buildings"]

    gdal = load_gdal()
    ds = gdal.GDALOpenEx(str(GDB_PATH).encode("utf-8"), 0x04, None, None, None)
    if not ds:
        raise RuntimeError(f"Failed to open {GDB_PATH}")
    try:
        print("Reading Wall & Roof TIN layers (>= 1,280 m)...")
        walls = read_layer_by_uuid(gdal, ds, "Wall", cfg, 1280.0)
        roofs = read_layer_by_uuid(gdal, ds, "Roof", cfg, 1280.0)
    finally:
        gdal.GDALClose(ds)

    print(f"Loaded plateau/slope features: {len(walls)} walls, {len(roofs)} roofs")
    egid_present = sum(1 for w in walls.values() if w["egid"])

    # Spatial matching across the full 1287-13 plateau subset to measure real matching quality
    osm_in_tile = [b for b in osm_buildings if b["x"] >= -1850 and b["x"] <= 3500]
    matched_pairs = []
    matched_osm_ids: set[str] = set()
    dist_errors: list[float] = []
    height_deltas: list[float] = []

    wall_tris_pilot: list[float] = []
    roof_tris_pilot: list[float] = []
    pilot_matched_osm_ids: set[str] = set()
    pilot_buildings_count = 0
    pilot_wall_tri_count = 0
    pilot_roof_tri_count = 0

    for uuid, w in walls.items():
        # Match to nearest OSM building within 16 m centroid distance (conservative — no forced matches)
        best = None
        best_d = 16.0
        for b in osm_in_tile:
            d = math.hypot(w["cx"] - b["x"], w["cz"] - b["z"])
            if d < best_d:
                best_d = d
                best = b
        r = roofs.get(uuid)
        in_pilot = (
            PILOT_BOUNDS_XZ["minX"] <= w["cx"] <= PILOT_BOUNDS_XZ["maxX"]
            and PILOT_BOUNDS_XZ["minZ"] <= w["cz"] <= PILOT_BOUNDS_XZ["maxZ"]
        )
        if best is not None:
            matched_osm_ids.add(best["osmId"])
            dist_errors.append(best_d)
            real_h = (r["maxY"] if r else w["maxY"]) - w["minY"]
            height_deltas.append(real_h - float(best.get("h") or 0.0))
            matched_pairs.append({"uuid": uuid, "osmId": best["osmId"], "distM": round(best_d, 2), "realH": round(real_h, 1), "osmH": best.get("h")})

        if in_pilot:
            pilot_buildings_count += 1
            wall_tris_pilot.extend(w["tris"])
            pilot_wall_tri_count += w["triCount"]
            if r is not None:
                roof_tris_pilot.extend(r["tris"])
                pilot_roof_tri_count += r["triCount"]
            if best is not None:
                pilot_matched_osm_ids.add(best["osmId"])

    # Pack binary Float32 buffers: [wallPositions][roofPositions]
    wall_arr = np.asarray(wall_tris_pilot, dtype=np.float32)
    roof_arr = np.asarray(roof_tris_pilot, dtype=np.float32)
    OUT_BIN.write_bytes(wall_arr.tobytes() + roof_arr.tobytes())

    meta = {
        "schemaVersion": "1.0.0",
        "source": "swisstopo swissBUILDINGS3D 3.0 (2020 tile 1287-13)",
        "license": "Swiss OGD (© swisstopo)",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "pilotBoundsLocalXZ": PILOT_BOUNDS_XZ,
        "pilotBuildingCount": pilot_buildings_count,
        "wallFloatCount": int(wall_arr.size),
        "roofFloatCount": int(roof_arr.size),
        "wallTriangles": pilot_wall_tri_count,
        "roofTriangles": pilot_roof_tri_count,
        "totalTriangles": pilot_wall_tri_count + pilot_roof_tri_count,
        "binFile": OUT_BIN.name,
        "matchedOsmIds": sorted(pilot_matched_osm_ids),
    }
    OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    report = {
        "generatedAtUtc": meta["generatedAtUtc"],
        "tile": "swissbuildings3d_3_0_2020_1287-13",
        "crs": "EPSG:2056 / EPSG:5728 -> frozen local",
        "license": "Swiss OGD (© swisstopo)",
        "plateauBuildingsInTile": len(walls),
        "egidPopulatedCount": egid_present,
        "spatialMatchesWithin16m": len(matched_pairs),
        "uniqueMatchedOsmIds": len(matched_osm_ids),
        "meanCentroidErrorM": round(sum(dist_errors) / max(len(dist_errors), 1), 2),
        "medianCentroidErrorM": round(sorted(dist_errors)[len(dist_errors) // 2], 2) if dist_errors else None,
        "meanHeightDeltaRealMinusOsmM": round(sum(height_deltas) / max(len(height_deltas), 1), 2),
        "pilot": {
            "boundsXZ": PILOT_BOUNDS_XZ,
            "buildings": pilot_buildings_count,
            "matchedOsmReplaced": len(pilot_matched_osm_ids),
            "wallTriangles": pilot_wall_tri_count,
            "roofTriangles": pilot_roof_tri_count,
            "totalTriangles": pilot_wall_tri_count + pilot_roof_tri_count,
            "binarySizeKB": round(OUT_BIN.stat().st_size / 1024, 1),
            "avgTrianglesPerBuilding": round((pilot_wall_tri_count + pilot_roof_tri_count) / max(pilot_buildings_count, 1), 1),
        },
        "sampleMatches": matched_pairs[:15],
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(
        f"Tile >=1280m: {len(walls)} buildings (EGID={egid_present}), "
        f"matched={len(matched_pairs)} (mean err={report['meanCentroidErrorM']}m, "
        f"median={report['medianCentroidErrorM']}m, h_delta={report['meanHeightDeltaRealMinusOsmM']}m)"
    )
    print(
        f"Pilot: {pilot_buildings_count} real buildings ({len(pilot_matched_osm_ids)} OSM replaced), "
        f"{meta['totalTriangles']} tris ({report['pilot']['avgTrianglesPerBuilding']} tris/bldg), "
        f"{OUT_BIN.name} = {report['pilot']['binarySizeKB']} KB"
    )


if __name__ == "__main__":
    main()
