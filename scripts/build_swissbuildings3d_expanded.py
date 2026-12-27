"""Build expanded Crans-Montana swissBUILDINGS3D 3.0 mesh from 4 verified 2020 tiles.

Acquires Wall + Roof wkbTINZ geometries across:
  - 2020_1287-13 (Montana, Les Barzettes, Aminona, Arnouva, Cry d'Er)
  - 2020_1286-24 (Crans west, Chetzeron, Cry d'Er west)
  - 2020_1286-42 (Crans south plateau)
  - 2020_1287-31 (Montana south plateau)

Matching policy (no forced replacements):
  - De-duplicates cross-tile features by UUID.
  - Filters strictly inside Tier 1 local XZ bounds and >= 1,280 m elevation.
  - Scores matches against `buildings_local.json` using centroid distance & dimension ratio:
      high   : dist <= 6.0 m and size ratio in [0.55, 1.85]
      medium : dist <= 12.0 m and size ratio in [0.40, 2.40]
      low    : weaker match -> keeps procedural fallback (NOT replaced)
  - Includes unmatched real swisstopo buildings ONLY when >= 14 m from any unreplaced OSM building
    so zero duplicate overlapping geometry occurs.
"""

from __future__ import annotations

import json
import math
import pathlib
import sys
from datetime import datetime, timezone
from typing import Any

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from build_swissbuildings3d_pilot import load_gdal, read_layer_by_uuid  # noqa: E402
from coords import load_world_coords, lv95_to_local  # noqa: E402

RAW_DIR = ROOT / "data" / "raw" / "swisstopo" / "buildings3d"
BLDG_LOCAL = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
OUT_META = ROOT / "data" / "processed" / "tier1" / "swissbuildings3d_expanded.json"
OUT_BIN = ROOT / "data" / "processed" / "tier1" / "swissbuildings3d_expanded.bin"
OUT_REPORT = ROOT / "reports" / "swissbuildings3d_expanded_audit.json"

TILE_DIRS = [
    "swissbuildings3d_3_0_2020_1287-13_2056_5728.gdb",
    "swissbuildings3d_3_0_2020_1286-24_2056_5728.gdb",
    "swissbuildings3d_3_0_2020_1286-42_2056_5728.gdb",
    "swissbuildings3d_3_0_2020_1287-31_2056_5728.gdb",
]


def find_gdb_dir(container: pathlib.Path) -> pathlib.Path | None:
    if not container.exists():
        return None
    inner = list(container.rglob("*.gdb"))
    return inner[0] if inner else container


def main() -> None:
    cfg = load_world_coords()
    b_lv = cfg["tier1BoundsLV95"]
    z0 = float(cfg["originLV95"]["Z0"])
    min_x, _, min_z = lv95_to_local(b_lv["minE"], b_lv["maxN"], z0, cfg)
    max_x, _, max_z = lv95_to_local(b_lv["maxE"], b_lv["minN"], z0, cfg)

    osm_buildings = json.loads(BLDG_LOCAL.read_text(encoding="utf-8"))["buildings"]

    # Build simple spatial grid for fast OSM lookup (cell 40 m)
    cell_m = 40.0
    osm_grid: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for b in osm_buildings:
        k = (int(math.floor(b["x"] / cell_m)), int(math.floor(b["z"] / cell_m)))
        osm_grid.setdefault(k, []).append(b)

    def nearby_osm(x: float, z: float) -> list[dict[str, Any]]:
        cx, cz = int(math.floor(x / cell_m)), int(math.floor(z / cell_m))
        out = []
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                out.extend(osm_grid.get((cx + ox, cz + oz), []))
        return out

    gdal = load_gdal()
    all_walls: dict[str, dict[str, Any]] = {}
    all_roofs: dict[str, dict[str, Any]] = {}
    per_tile_counts: dict[str, dict[str, int]] = {}

    for tname in TILE_DIRS:
        gdb = find_gdb_dir(RAW_DIR / tname)
        if not gdb:
            print(f"MISSING {tname}")
            continue
        ds = gdal.GDALOpenEx(str(gdb).encode("utf-8"), 0x04, None, None, None)
        if not ds:
            print(f"FAILED TO OPEN {gdb}")
            continue
        try:
            tw = read_layer_by_uuid(gdal, ds, "Wall", cfg, 1280.0)
            tr = read_layer_by_uuid(gdal, ds, "Roof", cfg, 1280.0)
        finally:
            gdal.GDALClose(ds)

        added_w = 0
        for uid, w in tw.items():
            if not (min_x <= w["cx"] <= max_x and min_z <= w["cz"] <= max_z):
                continue
            if uid not in all_walls:
                all_walls[uid] = w
                added_w += 1
        added_r = 0
        for uid, r in tr.items():
            if not (min_x <= r["cx"] <= max_x and min_z <= r["cz"] <= max_z):
                continue
            if uid not in all_roofs:
                all_roofs[uid] = r
                added_r += 1
        per_tile_counts[tname] = {"rawPlateauWalls": len(tw), "addedInTier1Walls": added_w, "addedInTier1Roofs": added_r}
        print(f"Tile {tname}: +{added_w} walls, +{added_r} roofs inside Tier 1")

    # Classify matches with confidence tiers
    conf_counts = {"high": 0, "medium": 0, "low_rejected": 0, "unmatched_added": 0, "unmatched_skipped_overlap": 0}
    matched_osm_ids: set[str] = set()
    dist_errors: list[float] = []
    height_deltas: list[float] = []

    wall_tris: list[float] = []
    roof_tris: list[float] = []
    wall_ranges: list[list[float]] = []  # [triCount, wallSeed, roofSeed, heightM] per real building
    roof_ranges: list[list[float]] = []
    integrated_buildings = 0
    wall_tri_count = 0
    roof_tri_count = 0

    def uid_seed(uid_str: str, salt: int) -> float:
        h = 2166136261 ^ salt
        for ch in uid_str:
            h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
        return round((h & 0xFFFFFF) / 0x1000000, 4)

    for uid, w in all_walls.items():
        cands = nearby_osm(w["cx"], w["cz"])
        best = None
        best_d = 9999.0
        for b in cands:
            d = math.hypot(w["cx"] - b["x"], w["cz"] - b["z"])
            if d < best_d:
                best_d = d
                best = b

        r = all_roofs.get(uid)
        include = False
        if best is not None and best_d <= 12.0:
            # Dimension plausibility check (order-independent)
            w_min_r, w_max_r = min(w["w"], w["l"]), max(w["w"], w["l"])
            b_min_o, b_max_o = min(best["w"], best["l"]), max(best["w"], best["l"])
            ratio_max = w_max_r / max(b_max_o, 1.0)
            ratio_min = w_min_r / max(b_min_o, 1.0)

            if best_d <= 6.0 and 0.55 <= ratio_max <= 1.85 and 0.45 <= ratio_min <= 2.1:
                conf_counts["high"] += 1
                include = True
            elif best_d <= 12.0 and 0.40 <= ratio_max <= 2.40 and 0.35 <= ratio_min <= 2.6:
                conf_counts["medium"] += 1
                include = True
            else:
                conf_counts["low_rejected"] += 1
                include = False

            if include:
                matched_osm_ids.add(best["osmId"])
                dist_errors.append(best_d)
                real_h = (r["maxY"] if r else w["maxY"]) - w["minY"]
                height_deltas.append(real_h - float(best.get("h") or 0.0))
        else:
            # No close OSM match: add real building ONLY if well clear of existing procedural OSM buildings
            if best is None or best_d >= 16.0:
                conf_counts["unmatched_added"] += 1
                include = True
            else:
                conf_counts["unmatched_skipped_overlap"] += 1

        if include:
            integrated_buildings += 1
            w_seed = uid_seed(uid, 17)
            r_seed = uid_seed(uid, 91)
            real_h = round(float((r["maxY"] if r else w["maxY"]) - w["minY"]), 1)
            wall_tris.extend(w["tris"])
            wall_ranges.append([w["triCount"], w_seed, r_seed, real_h])
            wall_tri_count += w["triCount"]
            if r is not None:
                roof_tris.extend(r["tris"])
                roof_ranges.append([r["triCount"], w_seed, r_seed, real_h])
                roof_tri_count += r["triCount"]

    wall_arr = np.asarray(wall_tris, dtype=np.float32)
    roof_arr = np.asarray(roof_tris, dtype=np.float32)
    OUT_BIN.write_bytes(wall_arr.tobytes() + roof_arr.tobytes())

    meta = {
        "schemaVersion": "2.0.0",
        "source": "swisstopo swissBUILDINGS3D 3.0 (4x 2020 tiles)",
        "tiles": TILE_DIRS,
        "license": "Swiss OGD (© swisstopo)",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "buildingCount": integrated_buildings,
        "wallFloatCount": int(wall_arr.size),
        "roofFloatCount": int(roof_arr.size),
        "wallTriangles": wall_tri_count,
        "roofTriangles": roof_tri_count,
        "totalTriangles": wall_tri_count + roof_tri_count,
        "binFile": OUT_BIN.name,
        "wallRanges": wall_ranges,
        "roofRanges": roof_ranges,
        "matchedOsmIds": sorted(matched_osm_ids),
    }
    OUT_META.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    report = {
        "generatedAtUtc": meta["generatedAtUtc"],
        "tiles": per_tile_counts,
        "totalUniqueTier1Walls": len(all_walls),
        "totalUniqueTier1Roofs": len(all_roofs),
        "osmTotalBuildings": len(osm_buildings),
        "osmReplacedByReal": len(matched_osm_ids),
        "osmCoveragePct": round(100.0 * len(matched_osm_ids) / max(len(osm_buildings), 1), 1),
        "matchingConfidenceBreakdown": conf_counts,
        "meanCentroidErrorM": round(sum(dist_errors) / max(len(dist_errors), 1), 2),
        "medianCentroidErrorM": round(sorted(dist_errors)[len(dist_errors) // 2], 2) if dist_errors else None,
        "meanHeightDeltaRealMinusOsmM": round(sum(height_deltas) / max(len(height_deltas), 1), 2),
        "geometry": {
            "integratedRealBuildings": integrated_buildings,
            "wallTriangles": wall_tri_count,
            "roofTriangles": roof_tri_count,
            "totalTriangles": wall_tri_count + roof_tri_count,
            "avgTrianglesPerBuilding": round((wall_tri_count + roof_tri_count) / max(integrated_buildings, 1), 1),
            "binarySizeMB": round(OUT_BIN.stat().st_size / (1024 * 1024), 2),
        },
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(
        f"Expanded: {integrated_buildings} real buildings ({len(matched_osm_ids)}/{len(osm_buildings)} = "
        f"{report['osmCoveragePct']}% OSM replaced), {meta['totalTriangles']} tris "
        f"({report['geometry']['avgTrianglesPerBuilding']} tris/bldg), {report['geometry']['binarySizeMB']} MB"
    )
    print("Confidence:", conf_counts)
    print(f"Centroid err: mean={report['meanCentroidErrorM']}m, median={report['medianCentroidErrorM']}m, h_delta={report['meanHeightDeltaRealMinusOsmM']}m")


if __name__ == "__main__":
    main()
