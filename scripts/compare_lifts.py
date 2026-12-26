"""Compare OSM aerialway lifts against BAV federal cableway features (M1A)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import Transformer
from shapely.geometry import LineString, MultiLineString, Point, shape

ROOT = Path(__file__).resolve().parent.parent
REPORTS_DIR = ROOT / "reports"
RAW_BAV = ROOT / "data" / "raw" / "swisstopo" / "bav_cableways.json"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def load_osm_lifts_lv95() -> list[dict[str, Any]]:
    path = REPORTS_DIR / "osm_features_summary.geojson"
    fc = json.loads(path.read_text(encoding="utf-8"))
    lifts = []
    for feat in fc.get("features", []):
        props = feat.get("properties", {})
        if props.get("kind") != "lift":
            continue
        geom_wgs = shape(feat["geometry"])
        geom_lv95 = LineString([TO_LV95(x, y) for x, y in geom_wgs.coords])
        lifts.append(
            {
                "osm_id": props.get("osm_id"),
                "name": props.get("name"),
                "aerialway": props.get("aerialway"),
                "length_2d_m": props.get("length_2d_m"),
                "geom": geom_lv95,
            }
        )
    return lifts


def load_bav_features_lv95() -> tuple[list[dict[str, Any]], int]:
    """Load BAV federal cableway line features (separating out point/pylon records)."""
    if not RAW_BAV.exists():
        return [], 0
    data = json.loads(RAW_BAV.read_text(encoding="utf-8"))
    lines_out = []
    point_count = 0
    for r in data.get("results", []):
        g = r.get("geometry", {})
        if "paths" in g:
            lines = [LineString([(pt[0], pt[1]) for pt in p]) for p in g["paths"] if len(p) >= 2]
            if not lines:
                continue
            geom = lines[0] if len(lines) == 1 else MultiLineString(lines)
            lines_out.append(
                {
                    "bav_id": r.get("id") or r.get("featureId"),
                    "attributes": r.get("attributes", {}),
                    "geom": geom,
                }
            )
        elif "x" in g and "y" in g:
            point_count += 1
    return lines_out, point_count


def main() -> None:
    osm_lifts = load_osm_lifts_lv95()
    bav_feats, bav_point_count = load_bav_features_lv95()

    match_threshold_m = 50.0
    matched_bav_ids = set()
    comparisons = []

    for ol in osm_lifts:
        best_d = float("inf")
        best_bav = None
        for bf in bav_feats:
            d = ol["geom"].distance(bf["geom"])
            if d < best_d:
                best_d = d
                best_bav = bf
        is_match = best_bav is not None and best_d <= match_threshold_m
        if is_match and best_bav is not None:
            matched_bav_ids.add(best_bav["bav_id"])
        comparisons.append(
            {
                "osm_id": ol["osm_id"],
                "osm_name": ol["name"],
                "aerialway": ol["aerialway"],
                "length_2d_m": ol["length_2d_m"],
                "nearest_bav_id": best_bav["bav_id"] if best_bav else None,
                "nearest_bav_anlagenr": best_bav["attributes"].get("anlagenr") if best_bav else None,
                "nearest_bav_operator": best_bav["attributes"].get("betreiber_tuabkuerzung") if best_bav else None,
                "nearest_bav_distance_m": round(best_d, 1) if best_bav else None,
                "nearest_bav_name": (
                    best_bav["attributes"].get("anlagename")
                    or best_bav["attributes"].get("label")
                    if best_bav
                    else None
                ),
                "matched_within_50m": is_match,
            }
        )

    unmatched_bav = [
        {
            "bav_id": bf["bav_id"],
            "attributes": bf["attributes"],
        }
        for bf in bav_feats
        if bf["bav_id"] not in matched_bav_ids
    ]

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "match_threshold_m": match_threshold_m,
        "summary": {
            "osm_lift_ways": len(osm_lifts),
            "bav_line_features": len(bav_feats),
            "bav_point_features_ignored": bav_point_count,
            "osm_lifts_matched_to_bav": sum(1 for c in comparisons if c["matched_within_50m"]),
            "osm_lifts_without_bav_match": sum(1 for c in comparisons if not c["matched_within_50m"]),
            "bav_lines_unmatched_to_osm": len(unmatched_bav),
        },
        "osm_vs_bav": comparisons,
        "unmatched_bav_lines": unmatched_bav,
        "note": (
            "Surface lifts (drag_lift, t-bar, platter, magic_carpet) are typically under cantonal "
            "jurisdiction and are expected NOT to appear in ch.bav.seilbahnen-bundeskonzession."
        ),
    }

    out_path = REPORTS_DIR / "lift_comparison_report.json"
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        f"Lift comparison: {report['summary']['osm_lift_ways']} OSM lifts, "
        f"{report['summary']['bav_line_features']} BAV lines ({bav_point_count} points ignored), "
        f"{report['summary']['osm_lifts_matched_to_bav']} matched within {match_threshold_m} m."
    )


if __name__ == "__main__":
    main()
