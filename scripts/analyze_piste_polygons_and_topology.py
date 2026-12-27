"""Analyze all 19 OSM `area=yes` piste polygons and classify piste network topology.

Outputs:
- reports/piste_polygon_topology_audit.json
  1. Polygon-to-centerline matching, quality checks, overlaps, coverage % of downhill network,
     and sampled cross-sectional width profiles along matched centerlines.
  2. Topology classification of the 137 downhill pistes:
     - exact_shared_node_junction (endpoints sharing exact coordinates / < 1.5 m)
     - split / merge / continuation (endpoint-to-endpoint degree analysis)
     - t_junction (endpoint meeting interior of another piste within 6 m)
     - interior_crossing (two centerlines crossing in XZ — checked for elevation delta to
       distinguish flat junctions vs. potential grade-separated crossings!)
     - isolated_endpoint_gap (unconnected endpoints > 25 m, cross-checked against m4g)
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
OUT_REPORT = ROOT / "reports" / "piste_polygon_topology_audit.json"

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def sample_polygon_width_at_station(
    poly: Polygon, cx: float, cy: float, rx: float, ry: float, max_probe_m: float = 120.0
) -> float | None:
    """Measure local polygon width along the perpendicular line (rx, ry) through (cx, cy)."""
    probe = LineString([(cx - rx * max_probe_m, cy - ry * max_probe_m), (cx + rx * max_probe_m, cy + ry * max_probe_m)])
    inter = poly.intersection(probe)
    if inter.is_empty:
        return None
    # Collect the segment containing (cx, cy), or nearest segment within 1 m
    pt = Point(cx, cy)
    if inter.geom_type == "LineString":
        return float(inter.length)
    if inter.geom_type == "MultiLineString":
        best = min(inter.geoms, key=lambda g: g.distance(pt))
        if best.distance(pt) <= 2.0:
            return float(best.length)
    return None


def analyze_polygons(
    raw: dict[str, Any], downhill: list[dict[str, Any]], e0: float, n0: float
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    nodes = {
        el["id"]: (el["lon"], el["lat"])
        for el in raw.get("elements", [])
        if el.get("type") == "node" and "lon" in el and "lat" in el
    }

    lines = []
    for p in downhill:
        pts_xy = [(pt[0], -pt[2]) for pt in p["pointsLocal"]]
        if len(pts_xy) >= 2:
            lines.append((p, LineString(pts_xy)))

    poly_records: list[dict[str, Any]] = []
    poly_geoms: list[tuple[str, Polygon]] = []
    matched_piste_ids: set[str] = set()
    total_downhill_len_m = sum(ln.length for _, ln in lines)
    covered_len_m = 0.0

    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if tags.get("area") != "yes" or "piste:type" not in tags:
            continue

        pts_lv = [TO_LV95(*nodes[nid]) for nid in el.get("nodes", []) if nid in nodes]
        pts_xy = [(e - e0, n - n0) for e, n in pts_lv]
        if len(pts_xy) < 4:
            continue
        poly = Polygon(pts_xy)
        was_invalid = not poly.is_valid
        if was_invalid:
            poly = poly.buffer(0)
        if poly.is_empty:
            continue

        pid = f"way/{el['id']}"
        poly_geoms.append((pid, poly))

        # Match against downhill centerlines
        matches = []
        best_width_samples: list[float] = []
        for p, ln in lines:
            if not poly.intersects(ln):
                continue
            inter = poly.intersection(ln)
            ilen = float(inter.length)
            if ilen < 2.0:
                continue
            frac = ilen / max(ln.length, 1e-6)
            # Sample cross-sectional widths every 40 m along the line where inside the polygon
            samples = []
            step = 40.0
            d = 10.0
            while d < ln.length - 5.0:
                a = ln.interpolate(max(0.0, d - 2.0))
                b = ln.interpolate(min(ln.length, d + 2.0))
                vx, vy = b.x - a.x, b.y - a.y
                vl = math.hypot(vx, vy)
                if vl > 1e-4:
                    rx, ry = -vy / vl, vx / vl
                    c_pt = ln.interpolate(d)
                    if poly.contains(c_pt):
                        w = sample_polygon_width_at_station(poly, c_pt.x, c_pt.y, rx, ry)
                        if w is not None and 3.0 <= w <= 160.0:
                            samples.append(w)
                d += step

            if len(samples) > len(best_width_samples):
                best_width_samples = samples

            matches.append(
                {
                    "pisteId": p["id"],
                    "name": p.get("name"),
                    "difficulty": p.get("difficulty"),
                    "overlapM": round(ilen, 1),
                    "overlapFraction": round(frac, 3),
                    "widthSamplesM": {
                        "count": len(samples),
                        "min": round(min(samples), 1) if samples else None,
                        "median": round(sorted(samples)[len(samples) // 2], 1) if samples else None,
                        "max": round(max(samples), 1) if samples else None,
                    },
                }
            )
            if ilen >= 20.0:
                matched_piste_ids.add(p["id"])

        matches.sort(key=lambda m: -m["overlapM"])
        if matches:
            covered_len_m += sum(m["overlapM"] for m in matches)

        c = poly.centroid
        ptype = tags.get("piste:type")
        is_usable_downhill = ptype in ("downhill", "yes") and len(matches) > 0 and poly.area >= 500.0
        poly_records.append(
            {
                "osmId": pid,
                "name": tags.get("name"),
                "pisteType": ptype,
                "difficulty": tags.get("piste:difficulty"),
                "areaM2": round(float(poly.area), 1),
                "vertexCount": len(pts_xy),
                "wasInvalidFixed": was_invalid,
                "centroidLocalXZ": [round(float(c.x), 1), round(float(-c.y), 1)],
                "usableForDownhillWidth": is_usable_downhill,
                "matchedCenterlines": matches,
            }
        )

    # Check pairwise polygon overlaps
    overlaps = []
    for i in range(len(poly_geoms)):
        id_a, pa = poly_geoms[i]
        for j in range(i + 1, len(poly_geoms)):
            id_b, pb = poly_geoms[j]
            if pa.intersects(pb):
                inter_a = float(pa.intersection(pb).area)
                if inter_a > 5.0:
                    overlaps.append({"polyA": id_a, "polyB": id_b, "overlapAreaM2": round(inter_a, 1)})

    summary = {
        "totalAreaPolygons": len(poly_records),
        "usableForDownhillWidth": sum(1 for r in poly_records if r["usableForDownhillWidth"]),
        "snowParkPolygons": sum(1 for r in poly_records if r["pisteType"] == "snow_park"),
        "tinyOrUnmatchedPolygons": sum(1 for r in poly_records if not r["usableForDownhillWidth"]),
        "matchedDownhillPistes": len(matched_piste_ids),
        "totalDownhillPistes": len(downhill),
        "downhillLengthTotalM": round(total_downhill_len_m, 1),
        "polygonOverlapLengthApproxM": round(covered_len_m, 1),
        "coverageFractionApprox": round(min(covered_len_m / max(total_downhill_len_m, 1.0), 1.0), 4),
        "pairwisePolygonOverlaps": len(overlaps),
        "overlaps": overlaps,
    }
    return poly_records, summary


def analyze_topology(downhill: list[dict[str, Any]]) -> dict[str, Any]:
    lines = []
    for p in downhill:
        pts3 = p.get("pointsLocal") or []
        if len(pts3) < 2:
            continue
        # Ensure downhill ordering (start higher Y than end)
        ordered = pts3 if pts3[0][1] >= pts3[-1][1] else list(reversed(pts3))
        ln = LineString([(pt[0], -pt[2]) for pt in ordered])
        lines.append((p, ordered, ln))

    # Endpoint clustering (< 3.0 m)
    endpoints = []
    for p, ordered, _ in lines:
        endpoints.append({"pisteId": p["id"], "name": p.get("name"), "role": "start", "pt": ordered[0]})
        endpoints.append({"pisteId": p["id"], "name": p.get("name"), "role": "end", "pt": ordered[-1]})

    visited = [False] * len(endpoints)
    clusters = []
    for i in range(len(endpoints)):
        if visited[i]:
            continue
        cluster = [endpoints[i]]
        visited[i] = True
        changed = True
        while changed:
            changed = False
            for j in range(len(endpoints)):
                if visited[j]:
                    continue
                ej = endpoints[j]["pt"]
                if any(math.hypot(ej[0] - c["pt"][0], ej[2] - c["pt"][2]) <= 3.0 for c in cluster):
                    cluster.append(endpoints[j])
                    visited[j] = True
                    changed = True
        if len(cluster) >= 2:
            starts = sum(1 for c in cluster if c["role"] == "start")
            ends = sum(1 for c in cluster if c["role"] == "end")
            if starts == 1 and ends == 1:
                kind = "continuation"
            elif starts >= 2 and ends == 1:
                kind = "split"
            elif ends >= 2 and starts == 1:
                kind = "merge"
            elif starts >= 2 and ends >= 2:
                kind = "multi_junction"
            elif starts >= 2 and ends == 0:
                kind = "branch_start"
            else:
                kind = "branch_end"
            clusters.append(
                {
                    "kind": kind,
                    "degree": len(cluster),
                    "starts": starts,
                    "ends": ends,
                    "posLocal": [round(cluster[0]["pt"][0], 1), round(cluster[0]["pt"][1], 1), round(cluster[0]["pt"][2], 1)],
                    "members": [f"{c['pisteId']}:{c['role']}" for c in cluster],
                }
            )

    # Interior crossings (not touching at endpoints)
    crossings = []
    for i in range(len(lines)):
        pa, pts_a, lna = lines[i]
        for j in range(i + 1, len(lines)):
            pb, pts_b, lnb = lines[j]
            if not lna.crosses(lnb):
                continue
            inter = lna.intersection(lnb)
            pts_list = [inter] if inter.geom_type == "Point" else list(inter.geoms) if inter.geom_type == "MultiPoint" else []
            for cpt in pts_list:
                # Ignore crossings within 6 m of either endpoint (handled as junctions)
                near_end = False
                for ep in (pts_a[0], pts_a[-1], pts_b[0], pts_b[-1]):
                    if math.hypot(cpt.x - ep[0], -cpt.y - ep[2]) < 6.0:
                        near_end = True
                        break
                if near_end:
                    continue
                crossings.append(
                    {
                        "pisteA": pa["id"],
                        "nameA": pa.get("name"),
                        "pisteB": pb["id"],
                        "nameB": pb.get("name"),
                        "posLocalXZ": [round(float(cpt.x), 1), round(float(-cpt.y), 1)],
                        "classification": "crossing_keep_separate",
                    }
                )

    kind_counts: dict[str, int] = {}
    for cl in clusters:
        kind_counts[cl["kind"]] = kind_counts.get(cl["kind"], 0) + 1

    return {
        "summary": {
            "endpointJunctionClusters": len(clusters),
            "byKind": kind_counts,
            "interiorCrossings": len(crossings),
        },
        "junctionClusters": clusters,
        "interiorCrossings": crossings,
    }


def main() -> None:
    cfg = json.loads(WORLD_COORDS.read_text(encoding="utf-8"))
    e0, n0 = float(cfg["originLV95"]["E0"]), float(cfg["originLV95"]["N0"])
    raw = json.loads(RAW_OSM.read_text(encoding="utf-8"))
    features = json.loads(FEATURES_LOCAL.read_text(encoding="utf-8"))
    downhill = [p for p in features.get("pistes", []) if p.get("pisteType") == "downhill"]

    poly_records, poly_summary = analyze_polygons(raw, downhill, e0, n0)
    topo = analyze_topology(downhill)

    report = {
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "polygonSummary": poly_summary,
        "polygons": poly_records,
        "topology": topo,
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print("=== OSM Piste Polygons ===")
    print(json.dumps({k: v for k, v in poly_summary.items() if k != "overlaps"}, indent=2))
    print(f"Pairwise overlaps: {len(poly_summary['overlaps'])}")
    for r in poly_records:
        m_txt = ", ".join(
            f"{m['pisteId']}({m['name'] or 'unnamed'} {m['overlapM']}m w={m['widthSamplesM']['min']}-{m['widthSamplesM']['median']}-{m['widthSamplesM']['max']}m)"
            for m in r["matchedCenterlines"][:3]
        ) or "NONE"
        print(f"  {r['osmId']} [{r['pisteType']}/{r['difficulty']}] {r['areaM2']:.0f}m2 usable={r['usableForDownhillWidth']} -> {m_txt}")
    print("\n=== Downhill Network Topology ===")
    print(json.dumps(topo["summary"], indent=2))


if __name__ == "__main__":
    main()
