"""Discover Crans-Montana piste and lift coverage via OpenStreetMap Overpass API.

Read-only metadata/vector discovery script (M1A). Does not download rasters.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from pyproj import Transformer
from shapely.geometry import LineString, MultiPoint, Point, Polygon, mapping, shape
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw" / "osm"
REPORTS_DIR = ROOT / "reports"
CONFIG_DIR = ROOT / "config"

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Wide initial search box around Crans-Montana (south, west, north, east) in WGS84.
# Intentionally wider than the resort so we can verify actual extents and flag neighbors.
INITIAL_SEARCH_BBOX = (46.27, 7.40, 46.43, 7.60)

# Known approximate center of Crans-Montana ski area (Cry d'Er vicinity) in WGS84.
# Used only to separate Crans-Montana from unrelated neighboring resorts inside the wide box.
RESORT_SEED_WGS84 = (7.482, 46.340)  # (lon, lat)

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform
TO_WGS84 = Transformer.from_crs("EPSG:2056", "EPSG:4326", always_xy=True).transform

AERIALWAY_LINE_TYPES = {
    "cable_car",
    "gondola",
    "mixed_lift",
    "chair_lift",
    "drag_lift",
    "t-bar",
    "j-bar",
    "platter",
    "rope_tow",
    "magic_carpet",
    "zip_line",
    "funicular",
}


def build_overpass_query(bbox: tuple[float, float, float, float]) -> str:
    s, w, n, e = bbox
    bb = f"{s},{w},{n},{e}"
    return f"""[out:json][timeout:60];
(
  way["piste:type"]({bb});
  way["aerialway"]({bb});
  node["aerialway"]({bb});
  relation["type"="piste"]({bb});
  relation["piste:type"]({bb});
  relation["type"="site"]["site"="piste"]({bb});
);
out body;
>;
out skel qt;
"""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch_overpass(bbox: tuple[float, float, float, float]) -> tuple[bytes, str, str]:
    query = build_overpass_query(bbox)
    last_err: Exception | None = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            resp = requests.post(
                endpoint,
                data={"data": query},
                headers={"User-Agent": "crans-montana-ski-discovery/0.1 (research)"},
                timeout=90,
            )
            resp.raise_for_status()
            return resp.content, endpoint, query
        except Exception as exc:  # noqa: BLE001
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def save_raw_snapshot(raw_bytes: bytes, endpoint: str, query: str) -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = RAW_DIR / "crans_montana_overpass.json"
    raw_path.write_bytes(raw_bytes)
    meta = {
        "source": "OpenStreetMap Overpass API",
        "endpoint": endpoint,
        "search_bbox_wgs84_swne": list(INITIAL_SEARCH_BBOX),
        "query": query,
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "size_bytes": len(raw_bytes),
        "sha256": sha256_bytes(raw_bytes),
        "crs": "EPSG:4326",
        "license": "ODbL (© OpenStreetMap contributors)",
    }
    meta_path = RAW_DIR / "crans_montana_overpass.json.meta.json"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return raw_path


def load_or_fetch(use_cache: bool) -> dict[str, Any]:
    raw_path = RAW_DIR / "crans_montana_overpass.json"
    if use_cache and raw_path.exists():
        return json.loads(raw_path.read_text(encoding="utf-8"))
    raw_bytes, endpoint, query = fetch_overpass(INITIAL_SEARCH_BBOX)
    save_raw_snapshot(raw_bytes, endpoint, query)
    return json.loads(raw_bytes.decode("utf-8"))


def index_elements(data: dict[str, Any]) -> tuple[dict[int, dict], dict[int, dict], list[dict]]:
    """Index Overpass elements without letting tagless 'out skel' duplicates overwrite tagged ones."""
    nodes: dict[int, dict] = {}
    ways: dict[int, dict] = {}
    relations: list[dict] = []
    seen_rel_ids: set[int] = set()
    for el in data.get("elements", []):
        etype = el.get("type")
        eid = el["id"]
        if etype == "node":
            existing = nodes.get(eid)
            if existing is None or (el.get("tags") and not existing.get("tags")):
                nodes[eid] = el
        elif etype == "way":
            existing = ways.get(eid)
            if existing is None or (el.get("tags") and not existing.get("tags")):
                ways[eid] = el
        elif etype == "relation" and eid not in seen_rel_ids:
            seen_rel_ids.add(eid)
            relations.append(el)
    return nodes, ways, relations


def way_to_linestring_lv95(way: dict, nodes: dict[int, dict]) -> LineString | None:
    coords = []
    for nid in way.get("nodes", []):
        node = nodes.get(nid)
        if node and "lon" in node and "lat" in node:
            coords.append(TO_LV95(node["lon"], node["lat"]))
    if len(coords) < 2:
        return None
    return LineString(coords)


def select_core_cluster(
    features_lv95: list[dict[str, Any]],
    site_way_ids: set[int],
    link_distance_m: float = 800.0,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Keep features in Crans-Montana's site relation or tightly connected to it.

    Using relation/3162703 (site=piste, name='Crans-Montana') plus an 800 m
    connectivity rule prevents distant neighboring resorts (e.g., Anzère,
    Leukerbad, Lenk/Wildstrubel) from inflating the Tier 1 boundary.
    """
    included = set()
    if site_way_ids:
        for idx, feat in enumerate(features_lv95):
            wid = int(feat["osm_id"].split("/")[1])
            if wid in site_way_ids:
                included.add(idx)

    if not included:
        seed_pt = Point(*TO_LV95(*RESORT_SEED_WGS84))
        best_idx = min(range(len(features_lv95)), key=lambda i: features_lv95[i]["geom_lv95"].distance(seed_pt))
        included.add(best_idx)

    frontier = list(included)
    while frontier:
        cur = frontier.pop()
        cur_buf = features_lv95[cur]["geom_lv95"].buffer(link_distance_m)
        for idx, feat in enumerate(features_lv95):
            if idx in included:
                continue
            # Only expand through downhill pistes and lifts to avoid chaining across long
            # cross-country / ski-touring routes that reach neighboring valleys.
            ft = feat["tags"]
            if feat["kind"] == "piste" and ft.get("piste:type") not in {"downhill", "connection", "downhill;hike"}:
                continue
            if cur_buf.intersects(feat["geom_lv95"]):
                included.add(idx)
                frontier.append(idx)

    core = [features_lv95[i] for i in sorted(included)]
    excluded = [features_lv95[i] for i in range(len(features_lv95)) if i not in included]
    return core, excluded


def build_tier1_boundary(
    core_features: list[dict[str, Any]], buffer_m: float
) -> dict[str, Any]:
    """Create a defensible Tier 1 polygon from core downhill pistes and lifts."""
    anchor_geoms = [
        f["geom_lv95"]
        for f in core_features
        if f["kind"] == "lift"
        or (f["kind"] == "piste" and f["tags"].get("piste:type") == "downhill")
    ]
    if not anchor_geoms:
        raise RuntimeError("No core downhill piste or lift geometries found to build boundary.")

    merged = unary_union(anchor_geoms)
    # Convex hull of core ski infrastructure + safety buffer gives a clean, editable polygon
    # that includes surrounding ridges and base stations without arbitrary axis-aligned bloat.
    hull_buffered = merged.convex_hull.buffer(buffer_m, quad_segs=16).simplify(25.0)
    min_e, min_n, max_e, max_n = hull_buffered.bounds

    hull_wgs84 = transform(TO_WGS84, hull_buffered)
    min_lon, min_lat, max_lon, max_lat = hull_wgs84.bounds

    return {
        "type": "FeatureCollection",
        "name": "crans_montana_tier1_boundary",
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "id": "crans_montana_tier1",
                    "name": "Crans-Montana Tier 1 Boundary (Discovery Draft)",
                    "status": "draft_evidence_based",
                    "method": (
                        f"Convex hull of OSM Crans-Montana core downhill pistes and lifts "
                        f"in EPSG:2056 plus {int(buffer_m)} m buffer, simplified to 25 m."
                    ),
                    "buffer_m": buffer_m,
                    "anchor_feature_count": len(anchor_geoms),
                    "area_km2": round(hull_buffered.area / 1e6, 2),
                    "bbox_lv95": {
                        "minE": round(min_e, 1),
                        "minN": round(min_n, 1),
                        "maxE": round(max_e, 1),
                        "maxN": round(max_n, 1),
                    },
                    "bbox_wgs84": {
                        "minLon": round(min_lon, 6),
                        "minLat": round(min_lat, 6),
                        "maxLon": round(max_lon, 6),
                        "maxLat": round(max_lat, 6),
                    },
                    "bbox_dimensions_km": {
                        "east_west": round((max_e - min_e) / 1000.0, 2),
                        "north_south": round((max_n - min_n) / 1000.0, 2),
                    },
                    "generated_at_utc": datetime.now(timezone.utc).isoformat(),
                    "editable": True,
                },
                "geometry": mapping(hull_wgs84),
            }
        ],
    }


def analyze_features(
    data: dict[str, Any], buffer_m: float, write_boundary: bool
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    nodes, ways, relations = index_elements(data)

    all_features: list[dict[str, Any]] = []
    for wid, way in ways.items():
        tags = way.get("tags", {})
        if not tags:
            continue
        geom = way_to_linestring_lv95(way, nodes)
        if geom is None:
            continue
        if "aerialway" in tags and tags["aerialway"] in AERIALWAY_LINE_TYPES:
            all_features.append(
                {"kind": "lift", "osm_id": f"way/{wid}", "tags": tags, "geom_lv95": geom}
            )
        elif "piste:type" in tags:
            all_features.append(
                {"kind": "piste", "osm_id": f"way/{wid}", "tags": tags, "geom_lv95": geom}
            )

    # Collect way IDs referenced by Crans-Montana's OSM site=piste relation (and its sub-relations).
    rel_by_id = {r["id"]: r for r in relations}
    site_way_ids: set[int] = set()
    for rel in relations:
        rtags = rel.get("tags", {})
        if rtags.get("type") == "site" and rtags.get("site") == "piste" and "Crans-Montana" in (rtags.get("name") or ""):
            for m in rel.get("members", []):
                if m.get("type") == "way":
                    site_way_ids.add(m["ref"])
                elif m.get("type") == "relation" and m["ref"] in rel_by_id:
                    for sub_m in rel_by_id[m["ref"]].get("members", []):
                        if sub_m.get("type") == "way":
                            site_way_ids.add(sub_m["ref"])

    core, excluded = select_core_cluster(all_features, site_way_ids=site_way_ids, link_distance_m=800.0)

    boundary_path = CONFIG_DIR / "tier1_boundary.geojson"
    if write_boundary or not boundary_path.exists():
        boundary_fc = build_tier1_boundary(core, buffer_m=buffer_m)
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        boundary_path.write_text(
            json.dumps(boundary_fc, indent=2, ensure_ascii=False), encoding="utf-8"
        )
    else:
        boundary_fc = json.loads(boundary_path.read_text(encoding="utf-8"))

    boundary_poly_lv95 = transform(
        TO_LV95, shape(boundary_fc["features"][0]["geometry"])
    )

    pistes = [f for f in all_features if f["kind"] == "piste" and boundary_poly_lv95.intersects(f["geom_lv95"])]
    lifts = [f for f in all_features if f["kind"] == "lift" and boundary_poly_lv95.intersects(f["geom_lv95"])]

    downhill = [p for p in pistes if p["tags"].get("piste:type") == "downhill"]
    piste_types = Counter(p["tags"].get("piste:type", "missing") for p in pistes)
    downhill_diff = Counter(p["tags"].get("piste:difficulty", "missing") for p in downhill)
    lift_types = Counter(l["tags"].get("aerialway", "missing") for l in lifts)

    def missing_count(items: list[dict], key: str) -> int:
        return sum(1 for it in items if not it["tags"].get(key))

    piste_total_km = sum(p["geom_lv95"].length for p in pistes) / 1000.0
    downhill_total_km = sum(p["geom_lv95"].length for p in downhill) / 1000.0
    lift_total_km = sum(l["geom_lv95"].length for l in lifts) / 1000.0

    # Check relations intersecting the boundary (by having at least one member way in pistes/lifts)
    included_way_ids = {int(f["osm_id"].split("/")[1]) for f in pistes + lifts}
    rel_summaries = []
    for rel in relations:
        tags = rel.get("tags", {})
        members = rel.get("members", [])
        member_ways = [m["ref"] for m in members if m.get("type") == "way"]
        if any(mid in included_way_ids for mid in member_ways):
            rel_summaries.append(
                {
                    "osm_id": f"relation/{rel['id']}",
                    "type": tags.get("type"),
                    "piste:type": tags.get("piste:type"),
                    "piste:difficulty": tags.get("piste:difficulty"),
                    "name": tags.get("name"),
                    "ref": tags.get("ref"),
                    "piste:ref": tags.get("piste:ref"),
                    "member_count": len(members),
                    "matching_way_members": sum(1 for mid in member_ways if mid in included_way_ids),
                }
            )

    rel_type_counts = Counter(r.get("type") or "missing" for r in rel_summaries)

    # Aerialway station/pylon nodes inside boundary
    station_nodes = []
    pylon_count = 0
    for nid, node in nodes.items():
        tags = node.get("tags", {})
        aw = tags.get("aerialway")
        if not aw:
            continue
        pt = Point(*TO_LV95(node["lon"], node["lat"]))
        if not boundary_poly_lv95.intersects(pt):
            continue
        if aw == "pylon":
            pylon_count += 1
        elif aw == "station":
            station_nodes.append(
                {
                    "osm_id": f"node/{nid}",
                    "name": tags.get("name"),
                    "ele": tags.get("ele"),
                }
            )

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "boundary_file": "config/tier1_boundary.geojson",
        "boundary_properties": boundary_fc["features"][0]["properties"],
        "search_bbox_wgs84_swne": list(INITIAL_SEARCH_BBOX),
        "raw_counts_in_search_box": {
            "total_piste_and_lift_ways": len(all_features),
            "site_relation_3162703_way_members": len(site_way_ids),
            "core_cluster_ways": len(core),
            "excluded_distant_ways": len(excluded),
            "excluded_sample_names": sorted(
                {
                    f["tags"].get("name") or f["tags"].get("piste:name")
                    for f in excluded
                    if f["tags"].get("name") or f["tags"].get("piste:name")
                }
            )[:25],
        },
        "pistes_inside_boundary": {
            "total_ways": len(pistes),
            "total_length_2d_km": round(piste_total_km, 2),
            "by_piste_type": dict(piste_types),
            "downhill_ways": len(downhill),
            "downhill_length_2d_km": round(downhill_total_km, 2),
            "downhill_by_difficulty": dict(downhill_diff),
            "downhill_missing_name": missing_count(downhill, "name"),
            "downhill_missing_piste_name": missing_count(downhill, "piste:name"),
            "downhill_missing_any_name": sum(
                1 for p in downhill if not (p["tags"].get("name") or p["tags"].get("piste:name"))
            ),
            "downhill_missing_ref": sum(
                1 for p in downhill if not (p["tags"].get("ref") or p["tags"].get("piste:ref"))
            ),
            "downhill_missing_difficulty": missing_count(downhill, "piste:difficulty"),
            "downhill_sample_named": sorted(
                {
                    p["tags"].get("piste:name") or p["tags"].get("name")
                    for p in downhill
                    if p["tags"].get("piste:name") or p["tags"].get("name")
                }
            )[:40],
        },
        "lifts_inside_boundary": {
            "total_ways": len(lifts),
            "total_length_2d_km": round(lift_total_km, 2),
            "by_aerialway_type": dict(lift_types),
            "missing_name": missing_count(lifts, "name"),
            "missing_capacity": missing_count(lifts, "aerialway:capacity"),
            "missing_occupancy": missing_count(lifts, "aerialway:occupancy"),
            "station_nodes": len(station_nodes),
            "station_nodes_with_ele": sum(1 for s in station_nodes if s["ele"]),
            "pylon_nodes": pylon_count,
            "lifts_list": sorted(
                [
                    {
                        "osm_id": l["osm_id"],
                        "name": l["tags"].get("name"),
                        "aerialway": l["tags"].get("aerialway"),
                        "length_2d_m": round(l["geom_lv95"].length, 1),
                        "ref": l["tags"].get("ref"),
                        "operator": l["tags"].get("operator"),
                    }
                    for l in lifts
                ],
                key=lambda x: (x["aerialway"] or "", x["name"] or ""),
            ),
        },
        "relations_inside_boundary": {
            "total_relations": len(rel_summaries),
            "by_type": dict(rel_type_counts),
            "relations_sample": rel_summaries[:30],
        },
        "caveats": [
            "All lengths are 2D planar lengths in EPSG:2056 (3D slope lengths over swissALTI3D will be longer).",
            "OSM piste ways often split a single named run into multiple segments; way counts exceed official run counts.",
            "Official resort statistics (~140 km, ~61 runs) may include variants or differ from community-mapped OSM geometry.",
            "Cross-check against official Crans-Montana map references is still required in M3.",
        ],
    }

    summary_features = []
    for f in pistes + lifts:
        wgs_geom = transform(TO_WGS84, f["geom_lv95"])
        tags = f["tags"]
        summary_features.append(
            {
                "type": "Feature",
                "properties": {
                    "kind": f["kind"],
                    "osm_id": f["osm_id"],
                    "name": tags.get("piste:name") or tags.get("name"),
                    "ref": tags.get("piste:ref") or tags.get("ref"),
                    "piste_type": tags.get("piste:type"),
                    "difficulty": tags.get("piste:difficulty"),
                    "aerialway": tags.get("aerialway"),
                    "length_2d_m": round(f["geom_lv95"].length, 1),
                },
                "geometry": mapping(wgs_geom),
            }
        )

    summary_fc = {
        "type": "FeatureCollection",
        "name": "crans_montana_osm_summary",
        "features": summary_features,
    }
    return report, summary_fc, boundary_fc


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover Crans-Montana OSM piste/lift data.")
    parser.add_argument("--use-cache", action="store_true", help="Reuse cached Overpass JSON if present.")
    parser.add_argument("--buffer-m", type=float, default=1000.0, help="Buffer in meters around core ski infrastructure.")
    parser.add_argument("--update-boundary", action="store_true", help="Overwrite config/tier1_boundary.geojson.")
    args = parser.parse_args()

    data = load_or_fetch(use_cache=args.use_cache)
    report, summary_fc, _ = analyze_features(
        data, buffer_m=args.buffer_m, write_boundary=args.update_boundary
    )

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / "osm_coverage_report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (REPORTS_DIR / "osm_features_summary.geojson").write_text(
        json.dumps(summary_fc, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    bp = report["boundary_properties"]
    p = report["pistes_inside_boundary"]
    l = report["lifts_inside_boundary"]
    print(f"Boundary: {bp['area_km2']} km² ({bp['bbox_dimensions_km']['east_west']} x {bp['bbox_dimensions_km']['north_south']} km), LV95 {bp['bbox_lv95']}")
    print(f"Pistes: {p['total_ways']} ways ({p['total_length_2d_km']} km 2D), downhill: {p['downhill_ways']} ways ({p['downhill_length_2d_km']} km 2D)")
    print(f"Lifts: {l['total_ways']} ways ({l['total_length_2d_km']} km 2D), {l['station_nodes']} station nodes, {l['pylon_nodes']} pylons")
    print(f"Relations: {report['relations_inside_boundary']['total_relations']}")


if __name__ == "__main__":
    main()
