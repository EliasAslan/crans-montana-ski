"""Audit OSM piste width evidence and provenance for Crans-Montana.

Inspects raw OpenStreetMap elements in `data/raw/osm/crans_montana_overpass.json`
without modifying any source data. Separates:
1. Mapped piste polygons (`area=yes`) whose true spatial footprint can provide variable widths.
2. Explicit OSM `width` tags — flagging summer track/hiking/MTB tags (`highway=*`, `width<=5 m`)
   so they are NOT misused as winter groomed downhill ski piste widths.
3. Downhill pistes with no direct width evidence (explicitly marked `visual_estimate`).
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import Transformer
from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parent.parent
RAW_OSM = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"
FEATURES_LOCAL = ROOT / "data" / "processed" / "tier1" / "features_local.json"
OUT_REPORT = ROOT / "reports" / "piste_width_audit.json"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def compute_polygon_metrics(coords_lv95: list[tuple[float, float]]) -> dict[str, float] | None:
    if len(coords_lv95) < 4:
        return None
    poly = Polygon(coords_lv95)
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.is_empty or poly.area < 50.0:
        return None
    mrr = poly.minimum_rotated_rectangle
    ext = list(mrr.exterior.coords)
    if len(ext) < 4:
        return None
    e0 = math.hypot(ext[1][0] - ext[0][0], ext[1][1] - ext[0][1])
    e1 = math.hypot(ext[2][0] - ext[1][0], ext[2][1] - ext[1][1])
    short_m = min(e0, e1)
    long_m = max(e0, e1)
    return {
        "areaM2": round(poly.area, 1),
        "mrrShortM": round(short_m, 1),
        "mrrLongM": round(long_m, 1),
        "meanWidthApproxM": round(poly.area / max(long_m, 1.0), 1),
    }


def main() -> None:
    raw = json.loads(RAW_OSM.read_text(encoding="utf-8"))
    nodes: dict[int, tuple[float, float]] = {}
    for el in raw.get("elements", []):
        if el.get("type") == "node" and "lon" in el and "lat" in el:
            nodes[el["id"]] = (el["lon"], el["lat"])

    area_polygons: list[dict[str, Any]] = []
    explicit_width_ways: list[dict[str, Any]] = []
    piste_way_count = 0

    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if "piste:type" not in tags:
            continue
        piste_way_count += 1

        if tags.get("area") == "yes":
            nds = el.get("nodes") or []
            pts = [TO_LV95(*nodes[n]) for n in nds if n in nodes]
            metrics = compute_polygon_metrics(pts)
            area_polygons.append(
                {
                    "osmId": f"way/{el['id']}",
                    "name": tags.get("name"),
                    "pisteType": tags.get("piste:type"),
                    "difficulty": tags.get("piste:difficulty"),
                    "widthSource": "osm_polygon_area",
                    "confidence": "medium_high" if metrics else "low",
                    "metrics": metrics,
                }
            )

        if "width" in tags:
            w_raw = tags["width"]
            try:
                w_val = float(str(w_raw).replace("m", "").strip())
            except ValueError:
                w_val = None
            is_summer_track = bool(tags.get("highway")) and (w_val is not None and w_val <= 5.0)
            explicit_width_ways.append(
                {
                    "osmId": f"way/{el['id']}",
                    "name": tags.get("name"),
                    "pisteType": tags.get("piste:type"),
                    "difficulty": tags.get("piste:difficulty"),
                    "highwayTag": tags.get("highway"),
                    "rawWidthTag": w_raw,
                    "parsedWidthM": w_val,
                    "classification": "summer_track_width_unreliable_for_winter"
                    if is_summer_track
                    else "osm_explicit_width",
                    "confidence": "low_for_winter_ski" if is_summer_track else "high",
                }
            )

    features = json.loads(FEATURES_LOCAL.read_text(encoding="utf-8"))
    downhill = [p for p in features.get("pistes", []) if p.get("pisteType") == "downhill"]

    report = {
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "sources": [str(RAW_OSM.relative_to(ROOT)), str(FEATURES_LOCAL.relative_to(ROOT))],
        "summary": {
            "totalOsmPisteWays": piste_way_count,
            "processedDownhillPistes": len(downhill),
            "osmAreaPolygonsFound": len(area_polygons),
            "explicitWidthTagsFound": len(explicit_width_ways),
            "summerTrackWidthTagsFlagged": sum(
                1
                for x in explicit_width_ways
                if x["classification"] == "summer_track_width_unreliable_for_winter"
            ),
            "downhillWithoutVerifiedWidth": len(downhill),
        },
        "confidenceModel": {
            "measured_width": "Field/orthophoto verified winter groomed width (none yet)",
            "osm_explicit_width": "OSM width tag not tied to summer narrow highway=track",
            "osm_polygon_area": "Derived from mapped OSM area=yes polygon footprint",
            "summer_track_width_unreliable_for_winter": "Summer road/track width tag; do NOT apply as winter piste width",
            "visual_estimate": "Fallback estimate by difficulty until polygon/orthophoto data exists",
        },
        "areaPolygons": area_polygons,
        "explicitWidthWays": explicit_width_ways,
    }

    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        f"Wrote {OUT_REPORT.name}: {len(area_polygons)} area=yes polygons, "
        f"{len(explicit_width_ways)} explicit width tags "
        f"({report['summary']['summerTrackWidthTagsFlagged']} flagged as summer track)."
    )


if __name__ == "__main__":
    main()
