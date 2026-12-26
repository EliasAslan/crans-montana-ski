"""M2 — Geographic Processing: 3D Z-Sampling, Metrics, Audit & Overlay QA.

Samples elevations from the verified Tier 1 2.0 m DEM onto all OSM pistes and lifts,
computes 3D lengths, slopes, downhill direction checks, difficulty/slope distributions,
cross-checks lift rise/length against BAV official figures, exports canonical EPSG:2056
3D GeoJSON layers, and renders a color-coded piste/lift overlay on the hillshade.
"""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, mapping, shape

ROOT = Path(__file__).resolve().parent.parent
DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
HILLSHADE_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_preview_hillshade.png"
RAW_OSM = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"
RAW_BAV = ROOT / "data" / "raw" / "swisstopo" / "bav_cableways.json"
OSM_SUMMARY = ROOT / "reports" / "osm_features_summary.geojson"
LIFT_COMPARE = ROOT / "reports" / "lift_comparison_report.json"

OUT_VECTORS_DIR = ROOT / "data" / "processed" / "tier1" / "vectors"
OUT_OVERLAY = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_overlay_qa.png"
REPORTS_DIR = ROOT / "reports"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform

DIFFICULTY_MAP = {
    "novice": "blue",
    "easy": "blue",
    "intermediate": "red",
    "advanced": "black",
    "expert": "black",
    "freeride": "yellow_itinerary",
}

DIFFICULTY_COLORS = {
    "blue": (40, 140, 255),
    "red": (235, 55, 55),
    "black": (20, 20, 25),
    "yellow_itinerary": (245, 205, 45),
    "unknown": (170, 170, 170),
}


def load_osm_way_tags() -> dict[str, dict[str, Any]]:
    data = json.loads(RAW_OSM.read_text(encoding="utf-8"))
    out: dict[str, dict[str, Any]] = {}
    for el in data.get("elements", []):
        if el.get("type") == "way" and el.get("tags"):
            out[f"way/{el['id']}"] = el["tags"]
    return out


def densify_line(coords_2d: list[tuple[float, float]], step_m: float = 10.0) -> list[tuple[float, float]]:
    if len(coords_2d) < 2:
        return coords_2d
    out = [coords_2d[0]]
    for (x0, y0), (x1, y1) in zip(coords_2d[:-1], coords_2d[1:]):
        dist = math.hypot(x1 - x0, y1 - y0)
        if dist <= step_m:
            out.append((x1, y1))
            continue
        n_segs = max(1, int(math.ceil(dist / step_m)))
        for i in range(1, n_segs + 1):
            t = i / n_segs
            out.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
    return out


def bilinear_sample(dem: np.ndarray, inv_transform, x: float, y: float) -> float | None:
    col_f, row_f = inv_transform * (x, y)
    # Shift from pixel corner to pixel center
    col_f -= 0.5
    row_f -= 0.5
    h, w = dem.shape
    if col_f < 0 or row_f < 0 or col_f > w - 1 or row_f > h - 1:
        return None
    c0 = int(math.floor(col_f))
    r0 = int(math.floor(row_f))
    c1 = min(c0 + 1, w - 1)
    r1 = min(r0 + 1, h - 1)
    fc = col_f - c0
    fr = row_f - r0
    z00 = float(dem[r0, c0])
    z10 = float(dem[r0, c1])
    z01 = float(dem[r1, c0])
    z11 = float(dem[r1, c1])
    z0 = z00 * (1.0 - fc) + z10 * fc
    z1 = z01 * (1.0 - fc) + z11 * fc
    return z0 * (1.0 - fr) + z1 * fr


def sample_profile(dem: np.ndarray, inv_transform, line_lv95: LineString, step_m: float = 10.0) -> dict[str, Any]:
    dense = densify_line(list(line_lv95.coords), step_m=step_m)
    pts_3d = []
    out_of_bounds = 0
    for x, y in dense:
        z = bilinear_sample(dem, inv_transform, x, y)
        if z is None or not math.isfinite(z):
            out_of_bounds += 1
            continue
        pts_3d.append((x, y, z))

    if len(pts_3d) < 2:
        return {"valid": False, "out_of_bounds": out_of_bounds}

    len_2d = 0.0
    len_3d = 0.0
    seg_slopes = []
    cum_s = [0.0]
    zs = [pts_3d[0][2]]
    for (x0, y0, z0), (x1, y1, z1) in zip(pts_3d[:-1], pts_3d[1:]):
        d2 = math.hypot(x1 - x0, y1 - y0)
        dz = z1 - z0
        d3 = math.hypot(d2, dz)
        len_2d += d2
        len_3d += d3
        cum_s.append(len_2d)
        zs.append(z1)
        if d2 > 0.5:
            seg_slopes.append(math.degrees(math.atan(abs(dz) / d2)))

    # Compute smoothed max slope over ~30 m window to avoid single 2 m bump noise.
    win_slopes = []
    cum_arr = np.array(cum_s)
    z_arr = np.array(zs)
    for i in range(len(cum_arr)):
        s_end = cum_arr[i] + 30.0
        j = int(np.searchsorted(cum_arr, s_end))
        if j < len(cum_arr):
            ds = cum_arr[j] - cum_arr[i]
            if ds >= 20.0:
                win_slopes.append(math.degrees(math.atan(abs(z_arr[j] - z_arr[i]) / ds)))

    start_z = pts_3d[0][2]
    end_z = pts_3d[-1][2]
    return {
        "valid": True,
        "coords_3d": pts_3d,
        "out_of_bounds": out_of_bounds,
        "length_2d_m": round(len_2d, 1),
        "length_3d_m": round(len_3d, 1),
        "start_xyz": [round(v, 2) for v in pts_3d[0]],
        "end_xyz": [round(v, 2) for v in pts_3d[-1]],
        "start_z_m": round(start_z, 2),
        "end_z_m": round(end_z, 2),
        "net_delta_z_m": round(end_z - start_z, 2),
        "elevation_top_m": round(float(z_arr.max()), 2),
        "elevation_bottom_m": round(float(z_arr.min()), 2),
        "vertical_span_m": round(float(z_arr.max() - z_arr.min()), 2),
        "avg_slope_deg": round(float(np.mean(seg_slopes)), 2) if seg_slopes else 0.0,
        "p95_slope_deg": round(float(np.percentile(seg_slopes, 95)), 2) if seg_slopes else 0.0,
        "max_slope_30m_deg": round(float(max(win_slopes)), 2) if win_slopes else (round(max(seg_slopes), 2) if seg_slopes else 0.0),
    }


def load_bav_lookup() -> dict[int, dict[str, Any]]:
    if not RAW_BAV.exists():
        return {}
    data = json.loads(RAW_BAV.read_text(encoding="utf-8"))
    out: dict[int, dict[str, Any]] = {}
    for r in data.get("results", []):
        fid = r.get("id") or r.get("featureId")
        if fid is not None:
            out[int(fid)] = r.get("attributes", {})
    return out


def render_overlay_qa(
    dem_bounds,
    pistes_3d: list[dict[str, Any]],
    lifts_3d: list[dict[str, Any]],
) -> None:
    base = Image.open(HILLSHADE_PATH).convert("RGB")
    w, h = base.size
    draw = ImageDraw.Draw(base, "RGBA")

    def lv95_to_px(x: float, y: float) -> tuple[float, float]:
        u = (x - dem_bounds.left) / (dem_bounds.right - dem_bounds.left)
        v = (dem_bounds.top - y) / (dem_bounds.top - dem_bounds.bottom)
        return u * w, v * h

    # Draw non-downhill pistes dimly first.
    for feat in pistes_3d:
        p = feat["properties"]
        if p["piste_type"] == "downhill":
            continue
        pts = [lv95_to_px(c[0], c[1]) for c in feat["geometry"]["coordinates"]]
        if len(pts) >= 2:
            draw.line(pts, fill=(190, 210, 220, 140), width=2)

    # Draw downhill pistes by difficulty.
    for feat in pistes_3d:
        p = feat["properties"]
        if p["piste_type"] != "downhill":
            continue
        col = DIFFICULTY_COLORS.get(p["difficulty"], DIFFICULTY_COLORS["unknown"])
        pts = [lv95_to_px(c[0], c[1]) for c in feat["geometry"]["coordinates"]]
        if len(pts) >= 2:
            draw.line(pts, fill=(*col, 220), width=4)

    # Draw lifts in bright magenta/white dashed-look (bold solid magenta with white core).
    for feat in lifts_3d:
        pts = [lv95_to_px(c[0], c[1]) for c in feat["geometry"]["coordinates"]]
        if len(pts) >= 2:
            draw.line(pts, fill=(215, 0, 215, 235), width=5)
            draw.line(pts, fill=(255, 255, 255, 235), width=2)

    # Legend box in bottom-left corner.
    pad = 24
    lx, ly = pad, h - 190
    draw.rectangle([lx, ly, lx + 290, h - pad], fill=(15, 18, 24, 210), outline=(255, 255, 255, 120), width=2)
    items = [
        ("Downhill — Blue (novice/easy)", (40, 140, 255)),
        ("Downhill — Red (intermediate)", (235, 55, 55)),
        ("Downhill — Black (advanced)", (120, 120, 130)),
        ("Freeride / Itinerary", (245, 205, 45)),
        ("Other pistes (nordic/hike/yes)", (190, 210, 220)),
        ("Ski Lifts (OSM)", (215, 0, 215)),
    ]
    for i, (label, rgb) in enumerate(items):
        yy = ly + 16 + i * 24
        draw.line([(lx + 14, yy + 7), (lx + 44, yy + 7)], fill=(*rgb, 255), width=4)
        draw.text((lx + 54, yy), label, fill=(240, 245, 250, 255))

    base.save(OUT_OVERLAY)


def main() -> None:
    osm_tags = load_osm_way_tags()
    osm_fc = json.loads(OSM_SUMMARY.read_text(encoding="utf-8"))
    bav_lookup = load_bav_lookup()
    lift_cmp = json.loads(LIFT_COMPARE.read_text(encoding="utf-8")) if LIFT_COMPARE.exists() else {}
    lift_cmp_by_osm = {c["osm_id"]: c for c in lift_cmp.get("osm_vs_bav", [])}

    with rasterio.open(DEM_PATH) as src:
        dem = src.read(1)
        inv_transform = ~src.transform
        dem_bounds = src.bounds

    pistes_out = []
    lifts_out = []
    skipped = []

    for feat in osm_fc.get("features", []):
        props = feat["properties"]
        osm_id = props["osm_id"]
        tags = osm_tags.get(osm_id, {})
        wgs_geom = shape(feat["geometry"])
        lv95_coords = [TO_LV95(x, y) for x, y in wgs_geom.coords]
        line_lv95 = LineString(lv95_coords)
        prof = sample_profile(dem, inv_transform, line_lv95, step_m=10.0)
        if not prof.get("valid"):
            skipped.append({"osm_id": osm_id, "kind": props["kind"], "reason": "insufficient_in_bounds_vertices"})
            continue

        if props["kind"] == "piste":
            raw_diff = tags.get("piste:difficulty") or "unknown"
            diff = DIFFICULTY_MAP.get(raw_diff, "unknown")
            ptype = tags.get("piste:type") or "unknown"
            is_net_uphill = ptype == "downhill" and prof["net_delta_z_m"] > 2.0
            pistes_out.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": f"osm_{osm_id.replace('/', '_')}",
                        "official_number": tags.get("piste:ref") or tags.get("ref"),
                        "name": tags.get("piste:name") or tags.get("name"),
                        "piste_type": ptype,
                        "difficulty_osm": raw_diff,
                        "difficulty": diff,
                        "length_2d_m": prof["length_2d_m"],
                        "length_3d_m": prof["length_3d_m"],
                        "elevation_top_m": prof["elevation_top_m"],
                        "elevation_bottom_m": prof["elevation_bottom_m"],
                        "vertical_span_m": prof["vertical_span_m"],
                        "net_delta_z_m": prof["net_delta_z_m"],
                        "is_net_uphill": is_net_uphill,
                        "avg_slope_deg": prof["avg_slope_deg"],
                        "p95_slope_deg": prof["p95_slope_deg"],
                        "max_slope_30m_deg": prof["max_slope_30m_deg"],
                        "out_of_bounds_samples": prof["out_of_bounds"],
                        "source_kind": "osm",
                        "source_ref": osm_id,
                        "verification_status": "unverified",
                    },
                    "geometry": mapping(LineString([[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in prof["coords_3d"]])),
                }
            )
        elif props["kind"] == "lift":
            aw = tags.get("aerialway") or "unknown"
            name = tags.get("name")
            lift_type = aw
            if name and "funitel" in name.lower():
                lift_type = "funitel"
            elif aw == "chair_lift":
                lift_type = "chairlift"
            elif aw == "t-bar":
                lift_type = "t_bar"
            elif aw == "magic_carpet":
                lift_type = "carpet"

            is_reversed = prof["end_z_m"] < prof["start_z_m"] - 1.0
            base_xyz = prof["end_xyz"] if is_reversed else prof["start_xyz"]
            top_xyz = prof["start_xyz"] if is_reversed else prof["end_xyz"]

            lifts_out.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": f"osm_{osm_id.replace('/', '_')}",
                        "name": name,
                        "lift_type": lift_type,
                        "aerialway_osm": aw,
                        "base_station_xyz": base_xyz,
                        "top_station_xyz": top_xyz,
                        "vertical_rise_m": round(top_xyz[2] - base_xyz[2], 2),
                        "length_2d_m": prof["length_2d_m"],
                        "slope_length_m": prof["length_3d_m"],
                        "avg_slope_deg": prof["avg_slope_deg"],
                        "is_reversed_osm": is_reversed,
                        "source_kind": "osm",
                        "source_ref": osm_id,
                        "verification_status": "unverified",
                    },
                    "geometry": mapping(LineString([[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in prof["coords_3d"]])),
                }
            )

    OUT_VECTORS_DIR.mkdir(parents=True, exist_ok=True)
    pistes_path = OUT_VECTORS_DIR / "pistes_3d.geojson"
    lifts_path = OUT_VECTORS_DIR / "lifts_3d.geojson"
    pistes_path.write_text(
        json.dumps(
            {"type": "FeatureCollection", "name": "pistes_3d_lv95", "crs": {"type": "name", "properties": {"name": "EPSG:2056"}}, "features": pistes_out},
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    lifts_path.write_text(
        json.dumps(
            {"type": "FeatureCollection", "name": "lifts_3d_lv95", "crs": {"type": "name", "properties": {"name": "EPSG:2056"}}, "features": lifts_out},
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    render_overlay_qa(dem_bounds, pistes_out, lifts_out)

    # Audit downhill pistes.
    downhill = [f["properties"] for f in pistes_out if f["properties"]["piste_type"] == "downhill"]
    diff_stats: dict[str, Any] = {}
    by_diff: dict[str, list[dict]] = defaultdict(list)
    for p in downhill:
        by_diff[p["difficulty_osm"]].append(p)
    for dkey, items in sorted(by_diff.items()):
        avgs = [i["avg_slope_deg"] for i in items]
        maxs = [i["max_slope_30m_deg"] for i in items]
        diff_stats[dkey] = {
            "count": len(items),
            "length_3d_km": round(sum(i["length_3d_m"] for i in items) / 1000.0, 2),
            "mean_avg_slope_deg": round(float(np.mean(avgs)), 2),
            "min_avg_slope_deg": round(float(min(avgs)), 2),
            "max_avg_slope_deg": round(float(max(avgs)), 2),
            "median_max30m_slope_deg": round(float(np.median(maxs)), 2),
        }

    net_uphill = [
        {"osm_id": p["source_ref"], "name": p["name"], "ref": p["official_number"], "net_delta_z_m": p["net_delta_z_m"], "length_3d_m": p["length_3d_m"]}
        for p in downhill
        if p["is_net_uphill"]
    ]
    steep_easy = [
        {"osm_id": p["source_ref"], "name": p["name"], "ref": p["official_number"], "avg_slope_deg": p["avg_slope_deg"], "max_slope_30m_deg": p["max_slope_30m_deg"]}
        for p in downhill
        if p["difficulty_osm"] in {"novice", "easy"} and p["avg_slope_deg"] > 14.0
    ]
    gentle_black = [
        {"osm_id": p["source_ref"], "name": p["name"], "ref": p["official_number"], "avg_slope_deg": p["avg_slope_deg"], "max_slope_30m_deg": p["max_slope_30m_deg"]}
        for p in downhill
        if p["difficulty_osm"] in {"advanced", "expert"} and p["avg_slope_deg"] < 14.0
    ]

    # Cross-check major OSM lifts (gondola/funitel/chairlift) against BAV official rise/length.
    bav_checks = []
    for lf in lifts_out:
        lp = lf["properties"]
        if lp["lift_type"] not in {"gondola", "funitel", "chairlift", "cable_car"}:
            continue
        cmp = lift_cmp_by_osm.get(lp["source_ref"])
        if not cmp or not cmp.get("matched_within_50m"):
            continue
        bav_attrs = bav_lookup.get(int(cmp["nearest_bav_id"]), {})
        bav_rise = bav_attrs.get("hoehendifferenz")
        bav_len = bav_attrs.get("laengeschief")
        bav_checks.append(
            {
                "osm_id": lp["source_ref"],
                "osm_name": lp["name"],
                "lift_type": lp["lift_type"],
                "bav_name": bav_attrs.get("anlagename"),
                "bav_anlagenr": bav_attrs.get("anlagenr"),
                "dem_rise_m": lp["vertical_rise_m"],
                "bav_rise_m": bav_rise,
                "rise_delta_m": round(lp["vertical_rise_m"] - bav_rise, 1) if isinstance(bav_rise, (int, float)) else None,
                "dem_slope_len_m": lp["slope_length_m"],
                "bav_slope_len_m": bav_len,
                "len_delta_m": round(lp["slope_length_m"] - bav_len, 1) if isinstance(bav_len, (int, float)) else None,
            }
        )

    total_piste_2d_km = sum(f["properties"]["length_2d_m"] for f in pistes_out) / 1000.0
    total_piste_3d_km = sum(f["properties"]["length_3d_m"] for f in pistes_out) / 1000.0
    total_downhill_2d_km = sum(p["length_2d_m"] for p in downhill) / 1000.0
    total_downhill_3d_km = sum(p["length_3d_m"] for p in downhill) / 1000.0

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "dem_source": str(DEM_PATH.relative_to(ROOT)),
        "skipped_features": skipped,
        "pistes_summary": {
            "total_ways": len(pistes_out),
            "total_length_2d_km": round(total_piste_2d_km, 2),
            "total_length_3d_km": round(total_piste_3d_km, 2),
            "downhill_ways": len(downhill),
            "downhill_length_2d_km": round(total_downhill_2d_km, 2),
            "downhill_length_3d_km": round(total_downhill_3d_km, 2),
            "downhill_3d_vs_2d_pct": round((total_downhill_3d_km / max(total_downhill_2d_km, 0.01) - 1.0) * 100.0, 2),
            "official_marketed_benchmark_km": 140.0,
            "by_difficulty": diff_stats,
        },
        "piste_anomalies": {
            "net_uphill_downhill_ways_count": len(net_uphill),
            "net_uphill_downhill_ways": net_uphill,
            "steep_easy_or_novice_count": len(steep_easy),
            "steep_easy_or_novice": steep_easy,
            "gentle_advanced_count": len(gentle_black),
            "gentle_advanced": gentle_black,
        },
        "lifts_summary": {
            "total_lifts": len(lifts_out),
            "by_lift_type": dict(Counter(f["properties"]["lift_type"] for f in lifts_out)),
            "reversed_osm_direction_count": sum(1 for f in lifts_out if f["properties"]["is_reversed_osm"]),
            "total_slope_length_km": round(sum(f["properties"]["slope_length_m"] for f in lifts_out) / 1000.0, 2),
        },
        "major_lift_bav_crosscheck": bav_checks,
        "outputs": {
            "pistes_3d_geojson": str(pistes_path.relative_to(ROOT)),
            "lifts_3d_geojson": str(lifts_path.relative_to(ROOT)),
            "overlay_qa_png": str(OUT_OVERLAY.relative_to(ROOT)),
        },
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "m2_geographic_processing_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Processed {len(pistes_out)} pistes ({len(downhill)} downhill) & {len(lifts_out)} lifts (skipped {len(skipped)}).")
    print(f"Downhill length: {total_downhill_2d_km:.2f} km 2D -> {total_downhill_3d_km:.2f} km 3D (+{report['pistes_summary']['downhill_3d_vs_2d_pct']:.1f}%).")
    print(f"Anomalies: {len(net_uphill)} net-uphill downhill ways, {len(steep_easy)} steep easy/novice, {len(gentle_black)} gentle black.")
    print(f"Major lifts cross-checked vs BAV: {len(bav_checks)}")
    for bc in bav_checks:
        print(f"  - {bc['osm_name']}: rise DEM={bc['dem_rise_m']} vs BAV={bc['bav_rise_m']} (Δ={bc['rise_delta_m']}); len DEM={bc['dem_slope_len_m']} vs BAV={bc['bav_slope_len_m']} (Δ={bc['len_delta_m']})")


if __name__ == "__main__":
    main()
