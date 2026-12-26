"""M1 — Full Tier 1 swissALTI3D 2 m DEM Acquisition & Mosaic.

Reads config/tier1_boundary.geojson, selects the latest-vintage 2.0 m COG asset
for every 1 km² tile inside the Tier 1 bounding box, reuses any SHA-256-verified
tiles from M1B, downloads the rest with .meta.json sidecars, merges into a single
EPSG:2056 GeoTIFF + 16-bit heightmap, validates all OSM station elevations, and
renders visual QA previews.
"""

from __future__ import annotations

import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import requests
from PIL import Image
from pyproj import Transformer
from rasterio.merge import merge

ROOT = Path(__file__).resolve().parent.parent
BOUNDARY_PATH = ROOT / "config" / "tier1_boundary.geojson"
M1B_RAW_DIR = ROOT / "data" / "raw" / "swisstopo" / "swissalti3d_2m_m1b"
RAW_DIR = ROOT / "data" / "raw" / "swisstopo" / "swissalti3d_2m_tier1"
OUT_DIR = ROOT / "data" / "processed" / "tier1"
REPORTS_DIR = ROOT / "reports"
RAW_OSM = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"

STAC_ITEMS_URL = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items"
HEADERS = {"User-Agent": "crans-montana-ski-m1/0.1 (research)"}

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_boundary_props() -> dict[str, Any]:
    fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    return fc["features"][0]["properties"]


def expected_tile_keys(bbox_lv95: dict[str, float]) -> list[tuple[int, int]]:
    min_e = int(np.floor(bbox_lv95["minE"] / 1000.0))
    max_e = int(np.floor(bbox_lv95["maxE"] / 1000.0))
    min_n = int(np.floor(bbox_lv95["minN"] / 1000.0))
    max_n = int(np.floor(bbox_lv95["maxN"] / 1000.0))
    return [(e, n) for e in range(min_e, max_e + 1) for n in range(min_n, max_n + 1)]


def discover_latest_2m_cogs(
    bbox_wgs84: dict[str, float], target_keys: set[tuple[int, int]]
) -> dict[tuple[int, int], dict[str, Any]]:
    bbox = (
        f"{bbox_wgs84['minLon']:.6f},{bbox_wgs84['minLat']:.6f},"
        f"{bbox_wgs84['maxLon']:.6f},{bbox_wgs84['maxLat']:.6f}"
    )
    url: str | None = STAC_ITEMS_URL
    params: dict[str, Any] | None = {"bbox": bbox, "limit": 100}
    items: list[dict[str, Any]] = []
    while url:
        resp = requests.get(url, params=params, headers=HEADERS, timeout=60)
        resp.raise_for_status()
        data = resp.json()
        items.extend(data.get("features", []))
        url = next((l.get("href") for l in data.get("links", []) if l.get("rel") == "next"), None)
        params = None

    selected: dict[tuple[int, int], dict[str, Any]] = {}
    for item in items:
        item_id = item.get("id", "")
        parts = item_id.split("_")
        if len(parts) < 3 or "-" not in parts[-1]:
            continue
        try:
            year = int(parts[1])
            e_str, n_str = parts[-1].split("-")
            key = (int(e_str), int(n_str))
        except ValueError:
            continue
        if key not in target_keys:
            continue

        chosen_asset = None
        for akey, asset in item.get("assets", {}).items():
            href = asset.get("href", "")
            mtype = asset.get("type", "")
            if "geotiff" in mtype and "_2_" in href and href.lower().endswith(".tif"):
                chosen_asset = {"asset_key": akey, "href": href, "type": mtype}
                break
        if chosen_asset is None:
            continue

        prev = selected.get(key)
        if prev is None or year > prev["year"]:
            selected[key] = {
                "tile_key": f"{key[0]}-{key[1]}",
                "item_id": item_id,
                "year": year,
                "href": chosen_asset["href"],
                "asset_key": chosen_asset["asset_key"],
                "type": chosen_asset["type"],
            }
    return selected


def verify_cached(path: Path, meta_path: Path) -> bool:
    if not path.exists() or not meta_path.exists():
        return False
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    return sha256_file(path) == meta.get("sha256")


def acquire_tiles(
    selected: dict[tuple[int, int], dict[str, Any]], target_keys: list[tuple[int, int]]
) -> tuple[list[dict[str, Any]], int, int]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    acquired: list[dict[str, Any]] = []
    reused_count = 0
    downloaded_count = 0
    total = len(target_keys)

    for idx, key in enumerate(sorted(target_keys), start=1):
        info = selected.get(key)
        if info is None:
            raise RuntimeError(f"Missing STAC 2 m COG asset for tile {key[0]}-{key[1]}")
        filename = info["href"].split("/")[-1]
        dest = RAW_DIR / filename
        meta_path = RAW_DIR / f"{filename}.meta.json"

        # Reuse verified tile already in Tier 1 cache.
        if verify_cached(dest, meta_path):
            reused_count += 1
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            acquired.append({"path": dest, "meta": meta})
            continue

        # Reuse verified tile from M1B cache if matching filename exists.
        m1b_src = M1B_RAW_DIR / filename
        m1b_meta = M1B_RAW_DIR / f"{filename}.meta.json"
        if verify_cached(m1b_src, m1b_meta):
            shutil.copy2(m1b_src, dest)
            shutil.copy2(m1b_meta, meta_path)
            reused_count += 1
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            acquired.append({"path": dest, "meta": meta})
            continue

        print(f"[{idx}/{total}] Downloading {filename} ({info['year']})...")
        resp = requests.get(info["href"], headers=HEADERS, timeout=120)
        resp.raise_for_status()
        dest.write_bytes(resp.content)
        digest = sha256_file(dest)
        meta = {
            "source": "swisstopo STAC API (ch.swisstopo.swissalti3d)",
            "item_id": info["item_id"],
            "tile_key": info["tile_key"],
            "vintage_year": info["year"],
            "resolution_m": 2.0,
            "url": info["href"],
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
            "size_bytes": dest.stat().st_size,
            "sha256": digest,
            "crs": "EPSG:2056 / EPSG:5728",
            "license": "Swiss OGD (© swisstopo)",
        }
        meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
        downloaded_count += 1
        acquired.append({"path": dest, "meta": meta})

    return acquired, reused_count, downloaded_count


def compute_hillshade(dem: np.ndarray, cellsize: float, azimuth_deg: float = 315.0, altitude_deg: float = 40.0) -> np.ndarray:
    gy, gx = np.gradient(dem, cellsize)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gy, gx)
    az = np.radians(azimuth_deg)
    alt = np.radians(altitude_deg)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return (np.clip(hs, 0.0, 1.0) * 255.0).astype(np.uint8)


def sample_osm_stations(mosaic_path: Path) -> list[dict[str, Any]]:
    if not RAW_OSM.exists():
        return []
    data = json.loads(RAW_OSM.read_text(encoding="utf-8"))
    station_nodes = []
    seen = set()
    for el in data.get("elements", []):
        if el.get("type") != "node" or el["id"] in seen:
            continue
        tags = el.get("tags", {})
        if tags.get("aerialway") == "station" and tags.get("ele"):
            seen.add(el["id"])
            station_nodes.append(el)

    samples = []
    with rasterio.open(mosaic_path) as src:
        band = src.read(1)
        for node in station_nodes:
            e, n = TO_LV95(node["lon"], node["lat"])
            if not (src.bounds.left <= e <= src.bounds.right and src.bounds.bottom <= n <= src.bounds.top):
                continue
            row, col = src.index(e, n)
            dem_z = float(band[row, col])
            ele_raw = str(node["tags"].get("ele", "")).replace(",", ".").split(";")[0].strip()
            try:
                osm_ele = float(ele_raw)
            except ValueError:
                continue
            samples.append(
                {
                    "osm_id": f"node/{node['id']}",
                    "name": node["tags"].get("name"),
                    "lv95_e": round(e, 1),
                    "lv95_n": round(n, 1),
                    "osm_ele_m": round(osm_ele, 1),
                    "dem_z_m": round(dem_z, 2),
                    "delta_m": round(dem_z - osm_ele, 2),
                }
            )
    return sorted(samples, key=lambda x: x["osm_ele_m"])


def main() -> None:
    props = load_boundary_props()
    bbox_lv95 = props["bbox_lv95"]
    bbox_wgs84 = props["bbox_wgs84"]
    target_keys = expected_tile_keys(bbox_lv95)
    print(f"Expected Tier 1 tile grid: {len(target_keys)} x 1 km² tiles.")

    selected = discover_latest_2m_cogs(bbox_wgs84, set(target_keys))
    print(f"Found {len(selected)}/{len(target_keys)} tiles in STAC.")
    acquired, reused_count, downloaded_count = acquire_tiles(selected, target_keys)
    print(f"Tiles ready: {len(acquired)} (reused {reused_count}, downloaded {downloaded_count}).")

    # Verify individual tiles.
    vintage_counts: dict[str, int] = {}
    crs_set: set[str] = set()
    total_nodata = 0
    bad_tiles = []
    for item in acquired:
        yr = str(item["meta"]["vintage_year"])
        vintage_counts[yr] = vintage_counts.get(yr, 0) + 1
        with rasterio.open(item["path"]) as src:
            arr = src.read(1)
            crs_set.add(str(src.crs))
            nodata = src.nodata
            nd = int(np.sum(np.isnan(arr))) if nodata is None else int(np.sum((arr == nodata) | np.isnan(arr)))
            total_nodata += nd
            if nd > 0 or src.width != 500 or src.height != 500 or str(src.crs) != "EPSG:2056":
                bad_tiles.append(
                    {
                        "tile_key": item["meta"]["tile_key"],
                        "crs": str(src.crs),
                        "size": [src.width, src.height],
                        "nodata": nd,
                    }
                )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    datasets = [rasterio.open(item["path"]) for item in acquired]
    try:
        mosaic, out_transform = merge(datasets)
        out_meta = datasets[0].meta.copy()
    finally:
        for ds in datasets:
            ds.close()

    dem = mosaic[0].astype(np.float32)
    out_meta.update(
        {
            "driver": "GTiff",
            "height": dem.shape[0],
            "width": dem.shape[1],
            "transform": out_transform,
            "count": 1,
            "dtype": "float32",
            "compress": "lzw",
        }
    )
    mosaic_path = OUT_DIR / "crans_montana_tier1_dem_2m.tif"
    with rasterio.open(mosaic_path, "w", **out_meta) as dst:
        dst.write(dem, 1)

    min_z = float(np.nanmin(dem))
    max_z = float(np.nanmax(dem))
    z_range = max(max_z - min_z, 1e-6)

    # Canonical full-resolution 16-bit heightmap.
    h16 = np.round((dem - min_z) / z_range * 65535.0).clip(0, 65535).astype(np.uint16)
    h16_path = OUT_DIR / "crans_montana_tier1_heightmap_16bit.png"
    Image.fromarray(h16).save(h16_path)

    # 2x downsampled hillshade preview (4 m effective) for quick visual QA.
    dem_ds = dem[::2, ::2]
    hs_path = OUT_DIR / "crans_montana_tier1_preview_hillshade.png"
    Image.fromarray(compute_hillshade(dem_ds, 4.0)).save(hs_path)

    station_checks = sample_osm_stations(mosaic_path)
    outliers = [s for s in station_checks if abs(s["delta_m"]) > 5.0]
    total_raw_mb = sum(item["meta"]["size_bytes"] for item in acquired) / (1024 * 1024)
    mosaic_mb = mosaic_path.stat().st_size / (1024 * 1024)
    h16_mb = h16_path.stat().st_size / (1024 * 1024)

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "boundary_file": "config/tier1_boundary.geojson",
        "tile_grid_lv95_km": {
            "minE_km": min(k[0] for k in target_keys),
            "maxE_km_excl": max(k[0] for k in target_keys) + 1,
            "minN_km": min(k[1] for k in target_keys),
            "maxN_km_excl": max(k[1] for k in target_keys) + 1,
        },
        "tile_count": len(acquired),
        "reused_tiles": reused_count,
        "downloaded_tiles": downloaded_count,
        "vintage_counts": vintage_counts,
        "crs_values": sorted(crs_set),
        "total_raw_size_mb": round(total_raw_mb, 2),
        "mosaic_geotiff_size_mb": round(mosaic_mb, 2),
        "heightmap_16bit_png_size_mb": round(h16_mb, 2),
        "total_nodata_pixels": total_nodata,
        "bad_tiles": bad_tiles,
        "mosaic": {
            "width_px": int(dem.shape[1]),
            "height_px": int(dem.shape[0]),
            "resolution_m": 2.0,
            "min_elevation_m": round(min_z, 2),
            "max_elevation_m": round(max_z, 2),
            "elevation_range_m": round(max_z - min_z, 2),
            "heightmap_precision_m_per_step": round(z_range / 65535.0, 5),
        },
        "osm_station_checks_summary": {
            "total_stations_checked": len(station_checks),
            "within_5m": len(station_checks) - len(outliers),
            "outliers_gt_5m": len(outliers),
            "min_delta_m": min((s["delta_m"] for s in station_checks), default=None),
            "max_delta_m": max((s["delta_m"] for s in station_checks), default=None),
        },
        "osm_station_checks": station_checks,
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "m1_tier1_dem_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\nM1 complete: {len(acquired)} tiles, {total_raw_mb:.2f} MB raw.")
    print(f"Vintages: {vintage_counts}")
    print(f"Mosaic: {dem.shape[1]}x{dem.shape[0]} px @ 2 m ({mosaic_mb:.2f} MB GeoTIFF, {h16_mb:.2f} MB 16-bit PNG).")
    print(f"Elevation range: {min_z:.1f}..{max_z:.1f} m; NoData: {total_nodata}; Bad tiles: {len(bad_tiles)}.")
    print(f"OSM station checks: {len(station_checks) - len(outliers)}/{len(station_checks)} within ±5.0 m.")
    if outliers:
        print("Outliers (>5 m):")
        for o in outliers:
            print(f"  - {o['name'] or o['osm_id']}: OSM={o['osm_ele_m']} m, DEM={o['dem_z_m']} m ({o['delta_m']:+.2f} m)")


if __name__ == "__main__":
    main()
