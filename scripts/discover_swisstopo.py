"""Discover available swisstopo & BAV datasets intersecting Tier 1 boundary.

Read-only metadata discovery script (M1A). Performs HTTP HEAD probes on a small
sample of assets to estimate real byte sizes without downloading rasters.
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

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "config"
RAW_SWISSTOPO_DIR = ROOT / "data" / "raw" / "swisstopo"
REPORTS_DIR = ROOT / "reports"

STAC_BASE = "https://data.geo.admin.ch/api/stac/v1"
MAPSERVER_IDENTIFY = "https://api3.geo.admin.ch/rest/services/api/MapServer/identify"

HEADERS = {"User-Agent": "crans-montana-ski-discovery/0.1 (research)"}

TARGET_COLLECTIONS = [
    "ch.swisstopo.swissalti3d",
    "ch.swisstopo.swissimage-dop10",
    "ch.swisstopo.swisstlm3d",
    "ch.swisstopo.swisssurface3d-raster",
    "ch.swisstopo.swissbuildings3d_2",
]


def load_boundary() -> dict[str, Any]:
    path = CONFIG_DIR / "tier1_boundary.geojson"
    if not path.exists():
        raise FileNotFoundError(f"Missing {path}. Run discover_osm.py first.")
    fc = json.loads(path.read_text(encoding="utf-8"))
    return fc["features"][0]["properties"]


def get_json(url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    resp = requests.get(url, params=params, headers=HEADERS, timeout=60)
    resp.raise_for_status()
    return resp.json()


def head_size(url: str) -> int | None:
    try:
        resp = requests.head(url, headers=HEADERS, allow_redirects=True, timeout=20)
        if resp.status_code == 200 and "Content-Length" in resp.headers:
            return int(resp.headers["Content-Length"])
    except Exception:  # noqa: BLE001
        return None
    return None


def fetch_all_stac_items(collection_id: str, bbox_wgs84: list[float], max_pages: int = 20) -> list[dict[str, Any]]:
    url: str | None = f"{STAC_BASE}/collections/{collection_id}/items"
    params: dict[str, Any] | None = {
        "bbox": ",".join(f"{x:.6f}" for x in bbox_wgs84),
        "limit": 100,
    }
    items: list[dict[str, Any]] = []
    pages = 0
    while url and pages < max_pages:
        data = get_json(url, params=params)
        items.extend(data.get("features", []))
        next_link = next((l.get("href") for l in data.get("links", []) if l.get("rel") == "next"), None)
        url = next_link
        params = None
        pages += 1
    return items


def discover_collection(collection_id: str, bbox_wgs84: list[float], head_samples: int = 3) -> dict[str, Any]:
    try:
        col = get_json(f"{STAC_BASE}/collections/{collection_id}")
    except requests.HTTPError as exc:
        return {
            "collection_id": collection_id,
            "available": False,
            "error": str(exc),
        }

    items = fetch_all_stac_items(collection_id, bbox_wgs84)
    # Count asset types, resolutions (gsd), media types, and vintages.
    media_types = Counter()
    gsd_counts = Counter()
    asset_keys_sample = []
    year_counts = Counter()
    assets_by_variant: dict[str, list[dict[str, Any]]] = {}

    for item in items:
        props = item.get("properties", {})
        dt = props.get("datetime") or props.get("created") or ""
        if len(dt) >= 4:
            year_counts[dt[:4]] += 1
        for key, asset in item.get("assets", {}).items():
            mtype = asset.get("type", "unknown")
            gsd = asset.get("eo:gsd")
            media_types[mtype] += 1
            if gsd is not None:
                gsd_counts[str(gsd)] += 1
            variant = f"{mtype}|gsd={gsd}"
            assets_by_variant.setdefault(variant, []).append(
                {
                    "item_id": item.get("id"),
                    "asset_key": key,
                    "href": asset.get("href"),
                    "type": mtype,
                    "gsd": gsd,
                    "size_meta": asset.get("file:size"),
                    "datetime": dt,
                }
            )
            if len(asset_keys_sample) < 8:
                asset_keys_sample.append(key)

    variant_estimates = []
    for variant, alist in sorted(assets_by_variant.items()):
        sample = alist[:head_samples]
        sizes = []
        for s in sample:
            sz = s["size_meta"] if isinstance(s["size_meta"], int) else head_size(s["href"])
            if sz is not None:
                sizes.append(sz)
        avg_mb = (sum(sizes) / len(sizes) / (1024 * 1024)) if sizes else None
        est_total_mb = (avg_mb * len(alist)) if avg_mb is not None else None
        variant_estimates.append(
            {
                "variant": variant,
                "asset_count": len(alist),
                "sampled_count": len(sizes),
                "avg_size_mb": round(avg_mb, 2) if avg_mb is not None else None,
                "estimated_total_mb": round(est_total_mb, 1) if est_total_mb is not None else None,
                "sample_href": alist[0]["href"] if alist else None,
                "sample_item_id": alist[0]["item_id"] if alist else None,
            }
        )

    return {
        "collection_id": collection_id,
        "available": True,
        "title": col.get("title"),
        "license": col.get("license"),
        "item_count_intersecting_bbox": len(items),
        "years": dict(sorted(year_counts.items())),
        "media_types": dict(media_types),
        "gsd_counts": dict(gsd_counts),
        "variant_estimates": variant_estimates,
        "stac_url": f"{STAC_BASE}/collections/{collection_id}",
    }


def search_buildings_collections() -> list[str]:
    """Check which swissbuildings3d collections exist across all paginated STAC /collections."""
    url: str | None = f"{STAC_BASE}/collections"
    matches: list[str] = []
    pages = 0
    while url and pages < 15:
        data = get_json(url)
        for c in data.get("collections", []):
            cid = c.get("id", "")
            if "building" in cid.lower():
                matches.append(cid)
        url = next((l.get("href") for l in data.get("links", []) if l.get("rel") == "next"), None)
        pages += 1
    return sorted(set(matches))


def discover_bav_cableways(bbox_lv95: dict[str, float]) -> dict[str, Any]:
    """Query BAV federally licensed cableways inside Tier 1 LV95 bbox."""
    geom_str = f"{bbox_lv95['minE']},{bbox_lv95['minN']},{bbox_lv95['maxE']},{bbox_lv95['maxN']}"
    params = {
        "geometry": geom_str,
        "geometryType": "esriGeometryEnvelope",
        "layers": "all:ch.bav.seilbahnen-bundeskonzession",
        "returnGeometry": "true",
        "sr": "2056",
        "tolerance": "0",
        "imageDisplay": "1000,1000,96",
        "mapExtent": geom_str,
        "lang": "en",
    }
    data = get_json(MAPSERVER_IDENTIFY, params=params)
    results = data.get("results", [])

    RAW_SWISSTOPO_DIR.mkdir(parents=True, exist_ok=True)
    raw_bytes = json.dumps(data, indent=2, ensure_ascii=False).encode("utf-8")
    raw_path = RAW_SWISSTOPO_DIR / "bav_cableways.json"
    raw_path.write_bytes(raw_bytes)
    meta = {
        "source": "geo.admin.ch MapServer Identify (BAV/FOT)",
        "layer": "ch.bav.seilbahnen-bundeskonzession",
        "bbox_lv95": bbox_lv95,
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "size_bytes": len(raw_bytes),
        "sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "crs": "EPSG:2056",
        "license": "Swiss OGD / CC-BY (BAV/FOT)",
    }
    (RAW_SWISSTOPO_DIR / "bav_cableways.json.meta.json").write_text(
        json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    summary = []
    line_count = 0
    point_count = 0
    for r in results:
        attrs = r.get("attributes", {})
        gtype = (
            "LineString"
            if r.get("geometry", {}).get("paths")
            else ("Point" if "x" in r.get("geometry", {}) else "unknown")
        )
        if gtype == "LineString":
            line_count += 1
        elif gtype == "Point":
            point_count += 1
        summary.append(
            {
                "id": r.get("id") or r.get("featureId"),
                "attributes": attrs,
                "geometry_type": gtype,
            }
        )

    return {
        "layer_id": "ch.bav.seilbahnen-bundeskonzession",
        "available": True,
        "feature_count": len(results),
        "line_feature_count": line_count,
        "point_feature_count": point_count,
        "sample_attribute_keys": sorted(list(results[0].get("attributes", {}).keys())) if results else [],
        "line_features": [s for s in summary if s["geometry_type"] == "LineString"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover swisstopo STAC and BAV datasets for Tier 1.")
    parser.add_argument("--head-samples", type=int, default=3, help="HTTP HEAD samples per asset variant.")
    args = parser.parse_args()

    props = load_boundary()
    bw = props["bbox_wgs84"]
    bbox_wgs84 = [bw["minLon"], bw["minLat"], bw["maxLon"], bw["maxLat"]]
    bbox_lv95 = props["bbox_lv95"]

    print(f"Discovering swisstopo STAC collections for bbox WGS84 {bbox_wgs84}...")
    building_cols = search_buildings_collections()
    print(f"STAC building collections found: {building_cols}")

    collections_report = {}
    for cid in TARGET_COLLECTIONS:
        print(f"  - Querying {cid}...")
        res = discover_collection(cid, bbox_wgs84, head_samples=args.head_samples)
        collections_report[cid] = res
        if res.get("available"):
            print(f"    -> {res['item_count_intersecting_bbox']} items")
        else:
            print(f"    -> UNAVAILABLE: {res.get('error')}")

    print("Querying BAV cableways (ch.bav.seilbahnen-bundeskonzession)...")
    try:
        bav = discover_bav_cableways(bbox_lv95)
        print(f"  -> {bav['feature_count']} BAV features")
    except Exception as exc:  # noqa: BLE001
        bav = {"layer_id": "ch.bav.seilbahnen-bundeskonzession", "available": False, "error": str(exc)}
        print(f"  -> ERROR: {exc}")

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "boundary_bbox_wgs84": bw,
        "boundary_bbox_lv95": bbox_lv95,
        "stac_endpoint": STAC_BASE,
        "discovered_building_collections": building_cols,
        "collections": collections_report,
        "bav_cableways": bav,
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = REPORTS_DIR / "swisstopo_discovery_report.json"
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {out_path}")


if __name__ == "__main__":
    main()
