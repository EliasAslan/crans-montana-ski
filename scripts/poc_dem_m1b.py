"""M1B — Small-Area swissALTI3D 2 m DEM Download & Heightmap Proof of Concept.

Downloads a 3x3 km block (9 tiles, latest vintage) of 2.0 m COG elevation tiles
centered on Cry d'Er / Bella Lui / La Nationale, verifies CRS/NoData/seams/spots,
and generates a 16-bit heightmap plus hillshade & slope preview PNGs.
"""

from __future__ import annotations

import hashlib
import json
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
RAW_DIR = ROOT / "data" / "raw" / "swisstopo" / "swissalti3d_2m_m1b"
OUT_DIR = ROOT / "data" / "processed" / "m1b"
REPORTS_DIR = ROOT / "reports"
RAW_OSM = ROOT / "data" / "raw" / "osm" / "crans_montana_overpass.json"

STAC_ITEMS_URL = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items"
HEADERS = {"User-Agent": "crans-montana-ski-m1b/0.1 (research)"}

# 3x3 km LV95 block covering Crans/Cry d'Er/Bella Lui/Nationale Express core.
# Exact tile origins in swissALTI3D are integer km: 2602-2604 x 1130-1132.
TARGET_TILE_KEYS = [
    (e, n)
    for e in (2602, 2603, 2604)
    for n in (1130, 1131, 1132)
]
# WGS84 bbox matching roughly E 2601900..2605100, N 1129900..1133100
TO_WGS84 = Transformer.from_crs("EPSG:2056", "EPSG:4326", always_xy=True).transform
TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def discover_latest_2m_cogs() -> dict[tuple[int, int], dict[str, Any]]:
    min_lon, min_lat = TO_WGS84(2601950, 1129950)
    max_lon, max_lat = TO_WGS84(2605050, 1133050)
    bbox = f"{min_lon:.6f},{min_lat:.6f},{max_lon:.6f},{max_lat:.6f}"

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
        # Expected pattern: swissalti3d_YYYY_EEEE-NNNN
        parts = item_id.split("_")
        if len(parts) < 3 or "-" not in parts[-1]:
            continue
        year_str = parts[1]
        e_str, n_str = parts[-1].split("-")
        try:
            year = int(year_str)
            key = (int(e_str), int(n_str))
        except ValueError:
            continue
        if key not in TARGET_TILE_KEYS:
            continue

        # Pick the 2.0 m Cloud Optimized GeoTIFF asset.
        chosen_asset = None
        for akey, asset in item.get("assets", {}).items():
            href = asset.get("href", "")
            mtype = asset.get("type", "")
            if (
                "geotiff" in mtype
                and "_2_" in href
                and href.lower().endswith(".tif")
            ):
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


def download_tiles(selected: dict[tuple[int, int], dict[str, Any]]) -> list[dict[str, Any]]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    downloaded: list[dict[str, Any]] = []
    for key in sorted(TARGET_TILE_KEYS):
        info = selected.get(key)
        if info is None:
            raise RuntimeError(f"Missing STAC 2 m COG asset for tile {key[0]}-{key[1]}")
        filename = info["href"].split("/")[-1]
        dest = RAW_DIR / filename
        meta_path = RAW_DIR / f"{filename}.meta.json"

        reused = False
        if dest.exists() and meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if sha256_file(dest) == meta.get("sha256"):
                reused = True

        if not reused:
            print(f"Downloading {filename} ({info['year']})...")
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
        else:
            print(f"Reusing cached {filename} (SHA-256 verified)")
            meta = json.loads(meta_path.read_text(encoding="utf-8"))

        downloaded.append({"path": dest, "meta": meta})
    return downloaded


def inspect_tiles(downloaded: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], float]:
    checks = []
    # Check tile stats and edge seams against adjacent tiles.
    tile_arrays: dict[tuple[int, int], np.ndarray] = {}
    for item in downloaded:
        path = item["path"]
        tk = item["meta"]["tile_key"]
        e_km, n_km = map(int, tk.split("-"))
        with rasterio.open(path) as src:
            arr = src.read(1)
            nodata = src.nodata
            nodata_count = int(np.sum(np.isnan(arr))) if nodata is None else int(np.sum((arr == nodata) | np.isnan(arr)))
            valid = arr[np.isfinite(arr)] if nodata is None else arr[(arr != nodata) & np.isfinite(arr)]
            checks.append(
                {
                    "tile_key": tk,
                    "filename": path.name,
                    "vintage_year": item["meta"]["vintage_year"],
                    "size_kb": round(item["meta"]["size_bytes"] / 1024, 1),
                    "crs": str(src.crs),
                    "width": src.width,
                    "height": src.height,
                    "res": [round(r, 4) for r in src.res],
                    "nodata_count": nodata_count,
                    "min_m": round(float(valid.min()), 2),
                    "max_m": round(float(valid.max()), 2),
                }
            )
            tile_arrays[(e_km, n_km)] = arr

    # Check boundary seam deltas between adjacent tiles (note: pixel centers are 2 m apart).
    max_seam_step = 0.0
    for (e, n), arr in tile_arrays.items():
        if (e + 1, n) in tile_arrays:
            east = tile_arrays[(e + 1, n)]
            delta = float(np.max(np.abs(arr[:, -1] - east[:, 0])))
            max_seam_step = max(max_seam_step, delta)
        if (e, n + 1) in tile_arrays:
            north = tile_arrays[(e, n + 1)]
            delta = float(np.max(np.abs(arr[0, :] - north[-1, :])))
            max_seam_step = max(max_seam_step, delta)
    return checks, round(max_seam_step, 3)


def compute_hillshade(dem: np.ndarray, cellsize: float, azimuth_deg: float = 315.0, altitude_deg: float = 40.0) -> np.ndarray:
    gy, gx = np.gradient(dem, cellsize)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gy, gx)
    az = np.radians(azimuth_deg)
    alt = np.radians(altitude_deg)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    hs = np.clip(hs, 0.0, 1.0)
    return (hs * 255.0).astype(np.uint8)


def compute_slope_preview(dem: np.ndarray, cellsize: float) -> np.ndarray:
    gy, gx = np.gradient(dem, cellsize)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy)))
    # Map 0..60 deg -> 0..255 grayscale (brighter = steeper)
    norm = np.clip(slope_deg / 60.0, 0.0, 1.0)
    return (norm * 255.0).astype(np.uint8)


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
        for node in station_nodes:
            e, n = TO_LV95(node["lon"], node["lat"])
            if not (src.bounds.left <= e <= src.bounds.right and src.bounds.bottom <= n <= src.bounds.top):
                continue
            row, col = src.index(e, n)
            dem_z = float(src.read(1)[row, col])
            ele_raw = str(node["tags"].get("ele", "")).replace(",", ".").split(";")[0].strip()
            try:
                osm_ele = float(ele_raw)
            except ValueError:
                continue
            diff = dem_z - osm_ele
            samples.append(
                {
                    "osm_id": f"node/{node['id']}",
                    "name": node["tags"].get("name"),
                    "lv95_e": round(e, 1),
                    "lv95_n": round(n, 1),
                    "osm_ele_m": round(osm_ele, 1),
                    "dem_z_m": round(dem_z, 2),
                    "delta_m": round(diff, 2),
                }
            )
    return sorted(samples, key=lambda x: x["osm_ele_m"])


def main() -> None:
    selected = discover_latest_2m_cogs()
    print(f"Found {len(selected)}/{len(TARGET_TILE_KEYS)} target 2 m COG tiles in STAC.")
    downloaded = download_tiles(selected)
    tile_checks, max_seam_step = inspect_tiles(downloaded)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    datasets = [rasterio.open(item["path"]) for item in downloaded]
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

    mosaic_path = OUT_DIR / "cry_der_m1b_dem_2m.tif"
    with rasterio.open(mosaic_path, "w", **out_meta) as dst:
        dst.write(dem, 1)

    min_z = float(np.nanmin(dem))
    max_z = float(np.nanmax(dem))
    z_range = max(max_z - min_z, 1e-6)

    # Canonical 16-bit grayscale heightmap (0..65535 -> min_z..max_z).
    h16 = np.round((dem - min_z) / z_range * 65535.0).clip(0, 65535).astype(np.uint16)
    h16_path = OUT_DIR / "cry_der_m1b_heightmap_16bit.png"
    Image.fromarray(h16).save(h16_path)

    # Visual QA previews (hillshade & slope).
    hs_path = OUT_DIR / "cry_der_m1b_preview_hillshade.png"
    Image.fromarray(compute_hillshade(dem, 2.0)).save(hs_path)

    slope_path = OUT_DIR / "cry_der_m1b_slope_preview.png"
    Image.fromarray(compute_slope_preview(dem, 2.0)).save(slope_path)

    station_checks = sample_osm_stations(mosaic_path)
    total_raw_mb = sum(item["meta"]["size_bytes"] for item in downloaded) / (1024 * 1024)

    gy, gx = np.gradient(dem, 2.0)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy)))

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "tile_block_lv95": {
            "minE": 2602000,
            "maxE": 2605000,
            "minN": 1130000,
            "maxN": 1133000,
            "dimensions_km": [3.0, 3.0],
        },
        "tile_count": len(downloaded),
        "total_raw_download_mb": round(total_raw_mb, 2),
        "mosaic": {
            "path": str(mosaic_path.relative_to(ROOT)),
            "crs": str(out_meta.get("crs")),
            "width_px": int(dem.shape[1]),
            "height_px": int(dem.shape[0]),
            "resolution_m": 2.0,
            "min_elevation_m": round(min_z, 2),
            "max_elevation_m": round(max_z, 2),
            "elevation_range_m": round(max_z - min_z, 2),
            "mean_slope_deg": round(float(np.mean(slope_deg)), 2),
            "p95_slope_deg": round(float(np.percentile(slope_deg, 95)), 2),
            "max_adjacent_edge_step_m": max_seam_step,
            "total_nodata_pixels": sum(t["nodata_count"] for t in tile_checks),
        },
        "outputs": {
            "dem_geotiff": str(mosaic_path.relative_to(ROOT)),
            "heightmap_16bit_png": str(h16_path.relative_to(ROOT)),
            "hillshade_preview_png": str(hs_path.relative_to(ROOT)),
            "slope_preview_png": str(slope_path.relative_to(ROOT)),
            "heightmap_unpack": {
                "formula": "elevation_m = min_z + (pixel_u16 / 65535.0) * (max_z - min_z)",
                "min_z_m": round(min_z, 4),
                "max_z_m": round(max_z, 4),
                "precision_m_per_step": round(z_range / 65535.0, 5),
            },
        },
        "tile_checks": tile_checks,
        "osm_station_elevation_checks": station_checks,
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "m1b_dem_poc_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\nM1B complete: {len(downloaded)} tiles, {total_raw_mb:.2f} MB raw total.")
    print(f"Mosaic: {dem.shape[1]}x{dem.shape[0]} px @ 2 m, elev {min_z:.1f}..{max_z:.1f} m, max edge step {max_seam_step:.2f} m.")
    print(f"NoData pixels: {report['mosaic']['total_nodata_pixels']}")
    print(f"Station spot checks: {len(station_checks)} OSM stations with ele inside 3x3 km block.")
    for s in station_checks:
        print(f"  - {s['name'] or s['osm_id']}: OSM={s['osm_ele_m']} m, DEM={s['dem_z_m']} m (delta {s['delta_m']:+.2f} m)")


if __name__ == "__main__":
    main()
