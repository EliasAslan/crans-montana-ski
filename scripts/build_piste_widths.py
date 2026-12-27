"""Build evidence-based variable piste width metadata & clean polygon footprints.

Outputs:
- data/processed/tier1/piste_widths.json
  * `polygons`: all 18 usable polygons (17 downhill + 1 snow_park) in local XZ coordinates
    with provenance & quality flags.
  * `polygonOutlineIds`: OSM way IDs whose entry in features_local.json is actually a closed
    `area=yes` polygon outline (should NOT be treated as a ski centerline!).
  * `perPiste`: per-piste variable width profile (per-vertex widths aligned to pointsLocal)
    with explicit `widthSource`, `confidence`, `minM`, `medianM`, `maxM`, and `junctionStart`/`junctionEnd`
    flags derived from real endpoint topology (no blind snapping!).
- reports/piste_width_integration_report.json
  * Quantitative coverage & quality verification summary.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parent.parent
RAW_OSM = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"
FEATURES_LOCAL = ROOT / "data" / "processed" / "tier1" / "features_local.json"
WORLD_COORDS = ROOT / "config" / "world_coords.json"
OUT_WIDTHS = ROOT / "data" / "processed" / "tier1" / "piste_widths.json"
OUT_REPORT = ROOT / "reports" / "piste_width_integration_report.json"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform

# Conservative fallback bounds when no OSM polygon covers a piste (explicitly labeled inferred/approx)
FALLBACK_BASE_M = {
    "blue": 22.0,
    "red": 19.0,
    "black": 15.0,
    "yellow_itinerary": 0.0,
    "unknown": 0.0,
}


def sample_polygon_width(poly: Polygon, cx: float, cy: float, rx: float, ry: float, max_probe_m: float = 95.0) -> float | None:
    probe = LineString([(cx - rx * max_probe_m, cy - ry * max_probe_m), (cx + rx * max_probe_m, cy + ry * max_probe_m)])
    inter = poly.intersection(probe)
    if inter.is_empty:
        return None
    pt = Point(cx, cy)
    seg = None
    if inter.geom_type == "LineString":
        seg = inter
    elif inter.geom_type == "MultiLineString":
        best = min(inter.geoms, key=lambda g: g.distance(pt))
        if best.distance(pt) <= 3.0:
            seg = best
    if seg is None:
        return None
    w = float(seg.length)
    return w if 6.0 <= w <= 90.0 else None


def inferred_slope_width(diff: str, slope_deg: float) -> float:
    base = FALLBACK_BASE_M.get(diff, 0.0)
    if base <= 0:
        return 0.0
    # Slightly narrower on steeper pitches (realistic PistenBully corridor constraint)
    if slope_deg >= 28.0:
        factor = 0.80
    elif slope_deg >= 20.0:
        factor = 0.90
    elif slope_deg <= 10.0:
        factor = 1.08
    else:
        factor = 1.0
    return round(base * factor, 1)


def main() -> None:
    cfg = json.loads(WORLD_COORDS.read_text(encoding="utf-8"))
    e0, n0 = float(cfg["originLV95"]["E0"]), float(cfg["originLV95"]["N0"])
    raw = json.loads(RAW_OSM.read_text(encoding="utf-8"))
    features = json.loads(FEATURES_LOCAL.read_text(encoding="utf-8"))
    downhill = [p for p in features.get("pistes", []) if p.get("pisteType") == "downhill"]

    nodes = {
        el["id"]: (el["lon"], el["lat"])
        for el in raw.get("elements", [])
        if el.get("type") == "node" and "lon" in el and "lat" in el
    }

    # 1. Extract all OSM area=yes piste polygons
    all_area_ids: set[str] = set()
    usable_polys: list[dict[str, Any]] = []
    poly_objs: list[tuple[dict[str, Any], Polygon]] = []

    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if tags.get("area") != "yes" or "piste:type" not in tags:
            continue
        osm_id = f"osm_way_{el['id']}"
        all_area_ids.add(osm_id)
        ptype = tags.get("piste:type")
        diff = tags.get("piste:difficulty")
        diff_norm = (
            "blue" if diff in ("easy", "novice")
            else "red" if diff == "intermediate"
            else "black" if diff in ("advanced", "expert")
            else None
        )
        pts_lv = [TO_LV95(*nodes[nid]) for nid in el.get("nodes", []) if nid in nodes]
        pts_xy = [(e - e0, n - n0) for e, n in pts_lv]
        if len(pts_xy) < 4:
            continue
        poly = Polygon(pts_xy)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty or poly.area < 500.0:
            continue
        # Handle Multipolygon fallback cleanly if buffer(0) split anything
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda g: g.area)
        if ptype not in ("downhill", "yes", "snow_park"):
            continue

        ring_xz = [[round(float(x), 2), round(float(-y), 2)] for x, y in poly.exterior.coords]
        rec = {
            "osmId": osm_id,
            "name": tags.get("name"),
            "pisteType": ptype,
            "difficulty": diff_norm,
            "areaM2": round(float(poly.area), 1),
            "ringLocalXZ": ring_xz,
            "source": "osm_polygon_area",
        }
        usable_polys.append(rec)
        poly_objs.append((rec, poly))

    # 2. Detect true endpoint junctions (< 3.5 m) so ribbons keep full width at merges/splits/continuations
    real_downhill = [p for p in downhill if p["id"] not in all_area_ids and len(p.get("pointsLocal") or []) >= 2]
    all_ends: list[tuple[str, float, float]] = []
    for p in real_downhill:
        pts = p["pointsLocal"]
        all_ends.append((p["id"], pts[0][0], pts[0][2]))
        all_ends.append((p["id"], pts[-1][0], pts[-1][2]))

    def is_connected_endpoint(pid: str, x: float, z: float) -> bool:
        for oid, ox, oz in all_ends:
            if oid == pid:
                continue
            if math.hypot(x - ox, z - oz) <= 3.5:
                return True
        return False

    # 3. Compute variable per-vertex width profiles & provenance for every downhill piste
    per_piste: dict[str, Any] = {}
    counts_by_source: dict[str, int] = {}
    total_verts = 0
    poly_sampled_verts = 0
    outline_flagged = 0

    for p in downhill:
        pid = p["id"]
        pts = p.get("pointsLocal") or []
        diff = p.get("difficulty") or "unknown"
        if pid in all_area_ids:
            outline_flagged += 1
            per_piste[pid] = {
                "isAreaPolygonOutline": True,
                "widthSource": "osm_polygon_area_outline",
                "confidence": "polygon_rendered_directly",
                "minM": None,
                "medianM": None,
                "maxM": None,
                "vertexWidthsM": [],
                "junctionStart": False,
                "junctionEnd": False,
            }
            counts_by_source["osm_polygon_area_outline"] = counts_by_source.get("osm_polygon_area_outline", 0) + 1
            continue

        if len(pts) < 2 or diff in ("yellow_itinerary", "unknown"):
            per_piste[pid] = {
                "isAreaPolygonOutline": False,
                "widthSource": "un_groomed_or_missing",
                "confidence": "not_applicable",
                "minM": 0.0,
                "medianM": 0.0,
                "maxM": 0.0,
                "vertexWidthsM": [],
                "junctionStart": False,
                "junctionEnd": False,
            }
            counts_by_source["un_groomed_or_missing"] = counts_by_source.get("un_groomed_or_missing", 0) + 1
            continue

        n = len(pts)
        # Pre-filter candidate polygons touching this line
        ln = LineString([(pt[0], -pt[2]) for pt in pts])
        cand_polys = [poly for rec, poly in poly_objs if rec["pisteType"] != "snow_park" and poly.intersects(ln)]

        fallback_w = inferred_slope_width(diff, float(p.get("avgSlopeDeg") or 15.0))
        v_widths: list[float] = []
        v_measured = 0
        for i in range(n):
            total_verts += 1
            prev_p = pts[max(0, i - 1)]
            next_p = pts[min(n - 1, i + 1)]
            dx = next_p[0] - prev_p[0]
            dy_n = -(next_p[2] - prev_p[2])
            vl = math.hypot(dx, dy_n)
            cx, cy_n = pts[i][0], -pts[i][2]
            measured_w = None
            if vl > 1e-4 and cand_polys:
                rx, ry = -dy_n / vl, dx / vl
                c_pt = Point(cx, cy_n)
                for poly in cand_polys:
                    if poly.contains(c_pt):
                        mw = sample_polygon_width(poly, cx, cy_n, rx, ry)
                        if mw is not None:
                            measured_w = mw
                            break
            if measured_w is not None:
                v_widths.append(round(measured_w, 1))
                v_measured += 1
                poly_sampled_verts += 1
            else:
                v_widths.append(fallback_w)

        # Light 3-tap smoothing so transitions between polygon-measured and inferred widths stay seamless
        smooth_w: list[float] = []
        for i in range(n):
            a = v_widths[max(0, i - 1)]
            b = v_widths[i]
            c = v_widths[min(n - 1, i + 1)]
            smooth_w.append(round(a * 0.25 + b * 0.5 + c * 0.25, 1))

        if v_measured == 0:
            src = "inferred_slope_estimate"
            conf = "low_approx"
        elif v_measured / n >= 0.70:
            src = "osm_polygon_area"
            conf = "high"
        else:
            src = "hybrid_polygon_and_inferred"
            conf = "medium"

        counts_by_source[src] = counts_by_source.get(src, 0) + 1
        s_sorted = sorted(smooth_w)
        per_piste[pid] = {
            "isAreaPolygonOutline": False,
            "widthSource": src,
            "confidence": conf,
            "polygonCoverageRatio": round(v_measured / n, 3),
            "minM": s_sorted[0],
            "medianM": s_sorted[len(s_sorted) // 2],
            "maxM": s_sorted[-1],
            "vertexWidthsM": smooth_w,
            "junctionStart": is_connected_endpoint(pid, pts[0][0], pts[0][2]),
            "junctionEnd": is_connected_endpoint(pid, pts[-1][0], pts[-1][2]),
        }

    payload = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "polygonOutlineIds": sorted(all_area_ids),
        "polygons": usable_polys,
        "perPiste": per_piste,
    }
    OUT_WIDTHS.parent.mkdir(parents=True, exist_ok=True)
    OUT_WIDTHS.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")

    report = {
        "generatedAtUtc": payload["generatedAtUtc"],
        "summary": {
            "totalDownhillFeatures": len(downhill),
            "areaPolygonOutlinesExcludedFromCenterlines": outline_flagged,
            "usablePolygonsRasterized": len(usable_polys),
            "countsByWidthSource": counts_by_source,
            "totalSampledVertices": total_verts,
            "polygonMeasuredVertices": poly_sampled_verts,
            "vertexPolygonCoveragePct": round(100.0 * poly_sampled_verts / max(total_verts, 1), 1),
        },
        "sampleWideRuns": [
            {
                "id": p["id"],
                "name": p.get("name"),
                "difficulty": p.get("difficulty"),
                **{k: v for k, v in per_piste[p["id"]].items() if k != "vertexWidthsM"},
            }
            for p in downhill
            if per_piste[p["id"]]["widthSource"] in ("osm_polygon_area", "hybrid_polygon_and_inferred")
        ][:20],
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(
        f"Wrote {OUT_WIDTHS.name} ({OUT_WIDTHS.stat().st_size / 1024:.1f} KB) | "
        f"polygons={len(usable_polys)}, outlines_excluded={outline_flagged}, "
        f"poly_vertices={poly_sampled_verts}/{total_verts} ({report['summary']['vertexPolygonCoveragePct']}%)"
    )
    print("Sources:", counts_by_source)


if __name__ == "__main__":
    main()
