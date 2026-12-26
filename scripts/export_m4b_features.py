"""M4B — Export pistes_3d & lifts_3d into frozen Three.js local coordinates & validate.

Reads M4A terrain manifest + LOD0 .f32 chunks, M2 3D GeoJSON vectors, and M2 anomaly
report. Uses scripts/coords.py (config/world_coords.json) verbatim so terrain, pistes,
and lifts share one exact coordinate transformation.

Never silently fixes or invents geometry or missing metadata.
"""

from __future__ import annotations

import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, local_to_lv95, lv95_to_local  # noqa: E402

TERRAIN_DIR = ROOT / "data" / "processed" / "tier1" / "terrain"
MANIFEST_PATH = TERRAIN_DIR / "manifest.json"
DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
RAW_OSM_PATH = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"
PISTES_PATH = ROOT / "data" / "processed" / "tier1" / "vectors" / "pistes_3d.geojson"
LIFTS_PATH = ROOT / "data" / "processed" / "tier1" / "vectors" / "lifts_3d.geojson"
M2_REPORT_PATH = ROOT / "reports" / "m2_geographic_processing_report.json"

OUT_FEATURES_LOCAL = ROOT / "data" / "processed" / "tier1" / "features_local.json"
OUT_REPORT = ROOT / "reports" / "m4b_feature_integration_report.json"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform
SURFACE_LIFT_TYPES = {"platter", "t_bar", "carpet"}

# Display-only vertical clearance for aerial cable endpoints (NOT baked into source stations).
AERIAL_CLEARANCE_M = {
    "gondola": 10.0,
    "funitel": 14.0,
    "cable_car": 14.0,
    "chairlift": 8.0,
    "t_bar": 3.5,
    "platter": 3.0,
    "carpet": 0.5,
}


def load_lod0_chunk_arrays(manifest: dict[str, Any]) -> dict[tuple[int, int], tuple[np.ndarray, dict[str, Any]]]:
    out: dict[tuple[int, int], tuple[np.ndarray, dict[str, Any]]] = {}
    for ch in manifest["chunks"]:
        lod0 = next(l for l in ch["lods"] if l["lod"] == 0)
        raw = (TERRAIN_DIR / lod0["heightFile"]).read_bytes()
        verts = lod0["vertsPerSide"]
        arr = np.frombuffer(raw, dtype=np.float32).reshape((verts, verts))
        out[(ch["cx"], ch["cy"])] = (arr, ch)
    return out


def sample_terrain_chunk_y(
    chunks: dict[tuple[int, int], tuple[np.ndarray, dict[str, Any]]],
    manifest: dict[str, Any],
    x_local: float,
    z_local: float,
) -> float | None:
    """Bilinear sample of the actual exported M4A LOD0 terrain chunks at (x_local, z_local)."""
    cfg = manifest["coordinates"]
    e, n, _ = local_to_lv95(x_local, 0.0, z_local, cfg)
    b = manifest["sourceDEM"]["boundsLV95"]
    size = float(manifest["chunkGrid"]["chunkSizeM"])
    nx = int(manifest["chunkGrid"]["countX"])
    ny = int(manifest["chunkGrid"]["countY"])
    if e < b["minE"] or e > b["maxE"] or n < b["minN"] or n > b["maxN"]:
        return None
    cx = min(int(math.floor((e - b["minE"]) / size)), nx - 1)
    cy = min(int(math.floor((n - b["minN"]) / size)), ny - 1)
    arr, ch = chunks[(cx, cy)]
    verts = arr.shape[0]
    cb = ch["boundsLV95"]
    u = (e - cb["minE"]) / size * (verts - 1)
    v = (cb["maxN"] - n) / size * (verts - 1)
    c0 = min(max(int(math.floor(u)), 0), verts - 1)
    r0 = min(max(int(math.floor(v)), 0), verts - 1)
    c1 = min(c0 + 1, verts - 1)
    r1 = min(r0 + 1, verts - 1)
    fc = u - c0
    fr = v - r0
    y0 = float(arr[r0, c0]) * (1.0 - fc) + float(arr[r0, c1]) * fc
    y1 = float(arr[r1, c0]) * (1.0 - fc) + float(arr[r1, c1]) * fc
    return y0 * (1.0 - fr) + y1 * fr


def build_anomaly_map(m2_report: dict[str, Any]) -> dict[str, list[str]]:
    amap: dict[str, list[str]] = {}
    pa = m2_report.get("piste_anomalies", {})
    for item in pa.get("net_uphill_downhill_ways", []):
        amap.setdefault(item["osm_id"], []).append("net_uphill_downhill_way")
    for item in pa.get("steep_easy_or_novice", []):
        amap.setdefault(item["osm_id"], []).append("steep_easy_or_novice")
    for item in pa.get("gentle_advanced", []):
        amap.setdefault(item["osm_id"], []).append("gentle_advanced_mean_slope")
    return amap


def load_raw_osm_index() -> tuple[dict[int, dict[str, Any]], dict[int, dict[str, Any]]]:
    raw = json.loads(RAW_OSM_PATH.read_text(encoding="utf-8"))
    nodes: dict[int, dict[str, Any]] = {}
    ways: dict[int, dict[str, Any]] = {}
    for el in raw.get("elements", []):
        et = el.get("type")
        eid = el["id"]
        if et == "node":
            if eid not in nodes or (el.get("tags") and not nodes[eid].get("tags")):
                nodes[eid] = el
        elif et == "way":
            if eid not in ways or (el.get("tags") and not ways[eid].get("tags")):
                ways[eid] = el
    return nodes, ways


def sample_dem_2m_bilinear(dem: np.ndarray, inv_t, e: float, n: float) -> float:
    cf, rf = inv_t * (e, n)
    cf -= 0.5
    rf -= 0.5
    h, w = dem.shape
    c0 = min(max(int(math.floor(cf)), 0), w - 1)
    r0 = min(max(int(math.floor(rf)), 0), h - 1)
    c1 = min(c0 + 1, w - 1)
    r1 = min(r0 + 1, h - 1)
    fc = cf - c0
    fr = rf - r0
    z0 = float(dem[r0, c0]) * (1.0 - fc) + float(dem[r0, c1]) * fc
    z1 = float(dem[r1, c0]) * (1.0 - fc) + float(dem[r1, c1]) * fc
    return z0 * (1.0 - fr) + z1 * fr


def check_polyline_clipping(
    path_local: list[list[float]],
    dem: np.ndarray,
    inv_t,
    cfg: dict[str, Any],
    step_m: float = 5.0,
) -> dict[str, Any]:
    z0 = float(cfg["originLV95"]["Z0"])
    max_pen = 0.0
    max_pen_dist = 0.0
    clipped = 0
    total_samples = 0
    cum_dist = 0.0
    for (x0, y0, z0_l), (x1, y1, z1_l) in zip(path_local[:-1], path_local[1:]):
        seg_h = math.hypot(x1 - x0, z1_l - z0_l)
        n_steps = max(1, int(math.ceil(seg_h / step_m)))
        for i in range(n_steps + 1):
            t = i / n_steps
            x = x0 + (x1 - x0) * t
            y = y0 + (y1 - y0) * t
            zl = z0_l + (z1_l - z0_l) * t
            e, n, _ = local_to_lv95(x, 0.0, zl, cfg)
            dem_y = sample_dem_2m_bilinear(dem, inv_t, e, n) - z0
            pen = dem_y - y
            total_samples += 1
            if pen > 0.0:
                clipped += 1
                if pen > max_pen:
                    max_pen = pen
                    max_pen_dist = cum_dist + t * seg_h
        cum_dist += seg_h
    return {
        "clipped_samples": clipped,
        "total_samples": total_samples,
        "clipped_pct": round(100.0 * clipped / max(total_samples, 1), 1),
        "max_penetration_m": round(max_pen, 2),
        "max_penetration_dist_m": round(max_pen_dist, 1),
        "span_horiz_m": round(cum_dist, 1),
    }


def main() -> None:
    cfg = load_world_coords()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    pistes_fc = json.loads(PISTES_PATH.read_text(encoding="utf-8"))
    lifts_fc = json.loads(LIFTS_PATH.read_text(encoding="utf-8"))
    m2_report = json.loads(M2_REPORT_PATH.read_text(encoding="utf-8"))

    chunks = load_lod0_chunk_arrays(manifest)
    anomaly_map = build_anomaly_map(m2_report)
    osm_nodes, osm_ways = load_raw_osm_index()
    dem_src = rasterio.open(DEM_PATH)
    dem_2m = dem_src.read(1)
    dem_inv_t = ~dem_src.transform

    max_rt_err = 0.0
    piste_deltas = []
    lift_station_deltas = []
    invalid_geoms = 0
    out_of_bounds_pts = 0
    bad_nums = 0

    pistes_out = []
    for feat in pistes_fc["features"]:
        props = feat["properties"]
        coords = feat["geometry"]["coordinates"]
        if len(coords) < 2:
            invalid_geoms += 1
            continue

        local_pts = []
        for c in coords:
            e, n, z = float(c[0]), float(c[1]), float(c[2])
            lx, ly, lz = lv95_to_local(e, n, z, cfg)
            if not all(math.isfinite(v) for v in (lx, ly, lz)):
                bad_nums += 1
                continue
            e2, n2, z2 = local_to_lv95(lx, ly, lz, cfg)
            max_rt_err = max(max_rt_err, abs(e2 - e), abs(n2 - n), abs(z2 - z))
            ty = sample_terrain_chunk_y(chunks, manifest, lx, lz)
            if ty is None:
                out_of_bounds_pts += 1
            else:
                piste_deltas.append(abs(ly - ty))
            local_pts.append([round(lx, 3), round(ly, 3), round(lz, 3)])

        flags = list(anomaly_map.get(props["source_ref"], []))
        if not props.get("name"):
            flags.append("missing_name")
        if not props.get("official_number"):
            flags.append("missing_official_number")

        pistes_out.append(
            {
                "id": props["id"],
                "sourceRef": props["source_ref"],
                "sourceKind": props["source_kind"],
                "verificationStatus": props["verification_status"],
                "name": props.get("name"),
                "officialNumber": props.get("official_number"),
                "pisteType": props.get("piste_type"),
                "difficulty": props.get("difficulty") or "unknown",
                "difficultyOsm": props.get("difficulty_osm") or "unknown",
                "length2dM": props.get("length_2d_m"),
                "length3dM": props.get("length_3d_m"),
                "elevationTopM": props.get("elevation_top_m"),
                "elevationBottomM": props.get("elevation_bottom_m"),
                "verticalSpanM": props.get("vertical_span_m"),
                "avgSlopeDeg": props.get("avg_slope_deg"),
                "p95SlopeDeg": props.get("p95_slope_deg"),
                "maxSlope30mDeg": props.get("max_slope_30m_deg"),
                "isNetUphill": bool(props.get("is_net_uphill")),
                "anomalies": flags,
                "hasM2Anomaly": any(f in {"net_uphill_downhill_way", "steep_easy_or_novice", "gentle_advanced_mean_slope"} for f in flags),
                "geometryNote": "Centerline only — groomed width is NOT represented or invented.",
                "pointsLocal": local_pts,
            }
        )

    lifts_out = []
    for feat in lifts_fc["features"]:
        props = feat["properties"]
        coords = feat["geometry"]["coordinates"]
        if len(coords) < 2:
            invalid_geoms += 1
            continue

        ground_pts = []
        for c in coords:
            e, n, z = float(c[0]), float(c[1]), float(c[2])
            lx, ly, lz = lv95_to_local(e, n, z, cfg)
            e2, n2, z2 = local_to_lv95(lx, ly, lz, cfg)
            max_rt_err = max(max_rt_err, abs(e2 - e), abs(n2 - n), abs(z2 - z))
            ground_pts.append([round(lx, 3), round(ly, 3), round(lz, 3)])

        be, bn, bz = props["base_station_xyz"]
        te, tn, tz = props["top_station_xyz"]
        bx, by, bz_l = lv95_to_local(be, bn, bz, cfg)
        tx, ty, tz_l = lv95_to_local(te, tn, tz, cfg)

        b_ty = sample_terrain_chunk_y(chunks, manifest, bx, bz_l)
        t_ty = sample_terrain_chunk_y(chunks, manifest, tx, tz_l)
        if b_ty is not None:
            lift_station_deltas.append(abs(by - b_ty))
        if t_ty is not None:
            lift_station_deltas.append(abs(ty - t_ty))

        clearance = AERIAL_CLEARANCE_M.get(props["lift_type"], 6.0)
        straight_len_3d = math.sqrt((tx - bx) ** 2 + (ty - by) ** 2 + (tz_l - bz_l) ** 2)
        is_surface = props["lift_type"] in SURFACE_LIFT_TYPES

        # Extract verified OSM pylons & intermediate way nodes along this lift way.
        wid = int(props["source_ref"].split("/")[1])
        way_obj = osm_ways.get(wid, {})
        wnode_ids = list(way_obj.get("nodes", []))
        if props.get("is_reversed_osm"):
            wnode_ids.reverse()

        pylons_local = []
        mid_stations_local = []
        aerial_support_pts = []
        for idx, nid in enumerate(wnode_ids):
            node = osm_nodes.get(nid)
            if not node or "lon" not in node or "lat" not in node:
                continue
            ne, nn = TO_LV95(node["lon"], node["lat"])
            nz = sample_dem_2m_bilinear(dem_2m, dem_inv_t, ne, nn)
            nlx, nly, nlz = lv95_to_local(ne, nn, nz, cfg)
            ntags = node.get("tags", {})
            aw_role = ntags.get("aerialway")
            is_end = idx == 0 or idx == len(wnode_ids) - 1
            if aw_role == "pylon":
                pylons_local.append(
                    {
                        "osmId": f"node/{nid}",
                        "groundLocal": [round(nlx, 3), round(nly, 3), round(nlz, 3)],
                        "topLocal": [round(nlx, 3), round(nly + clearance, 3), round(nlz, 3)],
                        "heightM": clearance,
                    }
                )
            elif aw_role == "station" and not is_end:
                mid_stations_local.append(
                    {
                        "osmId": f"node/{nid}",
                        "name": ntags.get("name"),
                        "groundLocal": [round(nlx, 3), round(nly, 3), round(nlz, 3)],
                    }
                )
            # For aerial lifts, use endpoints + verified pylons + any mid-station/bend vertices.
            aerial_support_pts.append([round(nlx, 3), round(nly + clearance, 3), round(nlz, 3)])

        if is_surface:
            cable_mode = "terrain_following_surface"
            cable_path_local = [[p[0], round(p[1] + clearance, 3), p[2]] for p in ground_pts]
        elif len(aerial_support_pts) >= 2:
            cable_mode = "multi_span_osm_pylons"
            cable_path_local = aerial_support_pts
        else:
            cable_mode = "straight_endpoints_fallback"
            cable_path_local = [
                [round(bx, 3), round(by + clearance, 3), round(bz_l, 3)],
                [round(tx, 3), round(ty + clearance, 3), round(tz_l, 3)],
            ]

        clip_check = check_polyline_clipping(cable_path_local, dem_2m, dem_inv_t, cfg, step_m=5.0)

        flags = []
        if not props.get("name"):
            flags.append("missing_name")
        if props.get("is_reversed_osm"):
            flags.append("osm_way_reversed_normalized")
        if not is_surface and len(pylons_local) == 0:
            flags.append("missing_osm_pylons")
        if clip_check["clipped_samples"] > 0:
            flags.append("cable_span_clips_dem")

        lifts_out.append(
            {
                "id": props["id"],
                "sourceRef": props["source_ref"],
                "sourceKind": props["source_kind"],
                "verificationStatus": props["verification_status"],
                "name": props.get("name"),
                "liftType": props["lift_type"],
                "aerialwayOsm": props.get("aerialway_osm"),
                "isSurfaceLift": is_surface,
                "cableMode": cable_mode,
                "pylonCount": len(pylons_local),
                "midStationCount": len(mid_stations_local),
                "verticalRiseM": props.get("vertical_rise_m"),
                "length2dM": props.get("length_2d_m"),
                "terrainSlopeLengthM": props.get("slope_length_m"),
                "straightCableLengthM": round(straight_len_3d, 1),
                "avgSlopeDeg": props.get("avg_slope_deg"),
                "isReversedOsm": bool(props.get("is_reversed_osm")),
                "anomalies": flags,
                "clippingCheck": clip_check,
                "baseStationLocal": [round(bx, 3), round(by, 3), round(bz_l, 3)],
                "topStationLocal": [round(tx, 3), round(ty, 3), round(tz_l, 3)],
                "baseStationLV95": [round(be, 2), round(bn, 2), round(bz, 2)],
                "topStationLV95": [round(te, 2), round(tn, 2), round(tz, 2)],
                "displayCableClearanceM": clearance,
                "cableEndpointsLocal": [
                    [round(bx, 3), round(by + clearance, 3), round(bz_l, 3)],
                    [round(tx, 3), round(ty + clearance, 3), round(tz_l, 3)],
                ],
                "cablePathLocal": cable_path_local,
                "pylonsLocal": pylons_local,
                "midStationsLocal": mid_stations_local,
                "groundPointsLocal": ground_pts,
                "geometryNote": (
                    "Aerial lifts use verified OSM pylon/station vertices raised by displayCableClearanceM; "
                    "surface lifts follow the bare-earth DEM raised by displayCableClearanceM."
                ),
            }
        )
    dem_src.close()

    payload = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "coordinates": cfg,
        "summary": {
            "pisteCount": len(pistes_out),
            "pisteM2AnomalyCount": sum(1 for p in pistes_out if p["hasM2Anomaly"]),
            "pisteUnnamedCount": sum(1 for p in pistes_out if not p["name"]),
            "pisteUnnumberedCount": sum(1 for p in pistes_out if not p["officialNumber"]),
            "liftCount": len(lifts_out),
            "liftUnnamedCount": sum(1 for l in lifts_out if not l["name"]),
        },
        "pistes": pistes_out,
        "lifts": lifts_out,
    }
    OUT_FEATURES_LOCAL.parent.mkdir(parents=True, exist_ok=True)
    OUT_FEATURES_LOCAL.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    # Report
    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "passed": (
            max_rt_err < 1e-6
            and invalid_geoms == 0
            and bad_nums == 0
            and out_of_bounds_pts == 0
        ),
        "checks": {
            "coord_roundtrip_max_err_m": max_rt_err,
            "invalid_geometries": invalid_geoms,
            "nan_or_inf_values": bad_nums,
            "out_of_bounds_vertices": out_of_bounds_pts,
            "piste_vertices_checked": len(piste_deltas),
            "piste_to_lod0_terrain_mean_delta_m": round(float(np.mean(piste_deltas)), 3),
            "piste_to_lod0_terrain_p95_delta_m": round(float(np.percentile(piste_deltas, 95)), 3),
            "piste_to_lod0_terrain_max_delta_m": round(float(np.max(piste_deltas)), 3),
            "lift_stations_checked": len(lift_station_deltas),
            "lift_station_to_lod0_mean_delta_m": round(float(np.mean(lift_station_deltas)), 3),
            "lift_station_to_lod0_max_delta_m": round(float(np.max(lift_station_deltas)), 3),
        },
        "coverage": {
            "pistes_exported": len(pistes_out),
            "pistes_by_type": dict(Counter(p["pisteType"] for p in pistes_out)),
            "pistes_with_m2_anomalies_preserved": sum(1 for p in pistes_out if p["hasM2Anomaly"]),
            "pistes_unnamed": sum(1 for p in pistes_out if not p["name"]),
            "pistes_unnumbered": sum(1 for p in pistes_out if not p["officialNumber"]),
            "lifts_exported": len(lifts_out),
            "lifts_by_type": dict(Counter(l["liftType"] for l in lifts_out)),
            "lifts_unnamed": sum(1 for l in lifts_out if not l["name"]),
        },
        "lift_clipping_after_pylons": {
            "total_lifts": len(lifts_out),
            "lifts_with_clipping": sum(1 for l in lifts_out if l["clippingCheck"]["clipped_samples"] > 0),
            "total_verified_osm_pylons": sum(l["pylonCount"] for l in lifts_out),
            "clipped_details": [
                {
                    "osm_id": l["sourceRef"],
                    "name": l["name"],
                    "lift_type": l["liftType"],
                    "cable_mode": l["cableMode"],
                    "pylon_count": l["pylonCount"],
                    **l["clippingCheck"],
                }
                for l in lifts_out
                if l["clippingCheck"]["clipped_samples"] > 0
            ],
        },
        "outputs": {
            "features_local_json": str(OUT_FEATURES_LOCAL.relative_to(ROOT)),
            "size_mb": round(OUT_FEATURES_LOCAL.stat().st_size / (1024 * 1024), 2),
        },
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Exported {len(pistes_out)} pistes & {len(lifts_out)} lifts ({report['outputs']['size_mb']:.2f} MB).")
    print(f"Verified OSM pylons attached: {report['lift_clipping_after_pylons']['total_verified_osm_pylons']}.")
    print(f"Lifts still clipping DEM after multi-span/surface-follow: {report['lift_clipping_after_pylons']['lifts_with_clipping']}/{len(lifts_out)}")
    for cd in report["lift_clipping_after_pylons"]["clipped_details"]:
        print(f"  - {cd['osm_id']} {cd['name']!r} ({cd['lift_type']}, pylons={cd['pylon_count']}): max_pen={cd['max_penetration_m']}m ({cd['clipped_samples']}/{cd['total_samples']} = {cd['clipped_pct']}%)")
    print(f"Validation PASSED={report['passed']}:")
    for k, v in report["checks"].items():
        print(f"  - {k}: {v}")
    print(f"Preserved M2 anomalies: {report['coverage']['pistes_with_m2_anomalies_preserved']} pistes.")


if __name__ == "__main__":
    main()
