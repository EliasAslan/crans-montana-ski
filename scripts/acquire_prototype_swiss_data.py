"""Acquire official Swiss datasets for the Crans-Montana prototype corridor.

Prototype Corridor (Cry d'Er - Bella Lui - Nationale):
  LV95 EPSG:2056: E 2,602,000..2,605,000 (3,000 m)
                  N 1,129,000..1,133,000 (4,000 m)
  Local coords:   X -2,000..+1,000, Z -2,000..+2,000
  Tiles (1 km²):  E in {2602, 2603, 2604} x N in {1129, 1130, 1131, 1132} (12 tiles)

Datasets acquired to data/raw/prototype_corridor/ (with SHA-256 sidecars):
  1. swissTLM3D Forest (ch.swisstopo.swisstlm3d-wald) via official swisstopo WMS
     at exact 2.0 m/px (1500x2000 RGBA PNG, EPSG:2056) + legend HTML.
  2. swissSURFACE3D Raster 0.5 m DSM (ch.swisstopo.swisssurface3d-raster, 12 COGs).
  3. SWISSIMAGE 10 cm — pre-downsampled 2.0 m RGB COG tiles (12 COGs, 2023 vintage).
  4. swissALTI3D 2 m DTM — verified directly from existing local Tier 1 GeoTIFF.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = ROOT / "data" / "raw" / "prototype_corridor"
STAC_BASE = "https://data.geo.admin.ch/api/stac/v1/collections"

MIN_E, MAX_E = 2602000, 2607000
MIN_N, MAX_N = 1129000, 1136000
TILE_ES = [2602, 2603, 2604, 2605, 2606]
TILE_NS = [1129, 1130, 1131, 1132, 1133, 1134, 1135]
# Inner-margin WGS84 bbox covering full 5x7 km (35 km²) Crans-Montana band
BBOX_WGS84 = "7.460,46.311,7.531,46.375"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def download_file(url: str, dest: Path) -> dict:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        return {"path": str(dest.relative_to(ROOT)), "bytes": dest.stat().st_size, "sha256": sha256_file(dest), "cached": True}
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        with dest.open("wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
    return {"path": str(dest.relative_to(ROOT)), "bytes": dest.stat().st_size, "sha256": sha256_file(dest), "cached": False}


def main() -> None:
    manifest: dict = {
        "acquiredAtUtc": datetime.now(timezone.utc).isoformat(),
        "corridorName": "Crans-Montana Expanded Band (Cry d'Er - Bella Lui - Violettes - Aminona - Plaine Morte, 35 km²)",
        "boundsLV95": {"minE": MIN_E, "maxE": MAX_E, "minN": MIN_N, "maxN": MAX_N, "crs": "EPSG:2056"},
        "tiles1km": [f"{e}-{n}" for e in TILE_ES for n in TILE_NS],
        "license": "Swiss OGD (Open Government Data) — © swisstopo",
        "datasets": {},
    }
    wanted_keys = {f"{e}-{n}" for e in TILE_ES for n in TILE_NS}

    # 1. swissTLM3D Forest via official swisstopo WMS (2.0 m/px exact EPSG:2056, seamless 2500x3500)
    print("1/3 Downloading swissTLM3D Forest (ch.swisstopo.swisstlm3d-wald) WMS 2.0 m/px (35 km²)...")
    tlm_dir = OUT_ROOT / "swisstlm3d_wald"
    tlm_dir.mkdir(parents=True, exist_ok=True)
    wms_url = (
        "https://wms.geo.admin.ch/?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
        f"&LAYERS=ch.swisstopo.swisstlm3d-wald&CRS=EPSG:2056&BBOX={MIN_E},{MIN_N},{MAX_E},{MAX_N}"
        "&WIDTH=2500&HEIGHT=3500&FORMAT=image/png&TRANSPARENT=TRUE"
    )
    tlm_png = tlm_dir / "swisstlm3d_wald_2m_2602-1129_2607-1136.png"
    tlm_info = download_file(wms_url, tlm_png)
    legend_resp = requests.get(
        "https://api3.geo.admin.ch/rest/services/api/MapServer/ch.swisstopo.swisstlm3d-wald/legend?lang=en",
        timeout=20,
    )
    if legend_resp.ok:
        (tlm_dir / "legend_en.html").write_text(legend_resp.text, encoding="utf-8")
    manifest["datasets"]["swisstlm3d_wald"] = {
        "source": "wms.geo.admin.ch (ch.swisstopo.swisstlm3d-wald)",
        "resolutionM": 2.0,
        "dimensionsPx": [2500, 3500],
        "format": "PNG RGBA (transparent = non-forest)",
        "file": tlm_info,
        "note": "Official swisstopo WMS rasterization of swissTLM3D Forest. Full national vector GPKG is 4,573.7 MB.",
    }
    print(f"   Saved {tlm_png.name} ({tlm_info['bytes']/1024:.1f} KB)")

    # 2. swissSURFACE3D Raster 0.5 m DSM (12 tiles)
    print("2/3 Fetching swissSURFACE3D Raster (0.5 m DSM) STAC items...")
    dsm_dir = OUT_ROOT / "swisssurface3d_raster"
    dsm_dir.mkdir(parents=True, exist_ok=True)
    dsm_items = requests.get(
        f"{STAC_BASE}/ch.swisstopo.swisssurface3d-raster/items?bbox={BBOX_WGS84}&limit=100",
        timeout=30,
    ).json().get("features", [])
    dsm_files = []
    # Keep latest vintage per tile key
    best_dsm: dict[str, dict] = {}
    for feat in dsm_items:
        key = feat["id"].split("_")[-1]
        if key not in wanted_keys:
            continue
        if key not in best_dsm or feat["id"] > best_dsm[key]["id"]:
            best_dsm[key] = feat
    for key in sorted(best_dsm):
        feat = best_dsm[key]
        tif_name, tif_asset = next((k, v) for k, v in feat["assets"].items() if k.endswith(".tif"))
        info = download_file(tif_asset["href"], dsm_dir / tif_name)
        info["itemId"] = feat["id"]
        info["tileKey"] = key
        info["datetime"] = (feat.get("properties", {}).get("datetime") or "")[:10]
        dsm_files.append(info)
        print(f"   DSM {key}: {tif_name} ({info['bytes']/1048576:.1f} MB, cached={info['cached']})")
    manifest["datasets"]["swisssurface3d_raster"] = {
        "source": "STAC ch.swisstopo.swisssurface3d-raster",
        "resolutionM": 0.5,
        "crs": "EPSG:2056 / EPSG:5728 (LV95 / LN02)",
        "tileCount": len(dsm_files),
        "totalMB": round(sum(f["bytes"] for f in dsm_files) / (1024 * 1024), 2),
        "files": dsm_files,
    }

    # 3. SWISSIMAGE 10 cm (2.0 m downsampled COG RGB tiles, latest vintage per tile)
    print("3/3 Fetching SWISSIMAGE (2.0 m RGB COG tiles) STAC items...")
    img_dir = OUT_ROOT / "swissimage_2m"
    img_dir.mkdir(parents=True, exist_ok=True)
    img_items = requests.get(
        f"{STAC_BASE}/ch.swisstopo.swissimage-dop10/items?bbox={BBOX_WGS84}&limit=100",
        timeout=30,
    ).json().get("features", [])
    best_img: dict[str, dict] = {}
    for feat in img_items:
        key = feat["id"].split("_")[-1]
        if key not in wanted_keys:
            continue
        if key not in best_img or feat["id"] > best_img[key]["id"]:
            best_img[key] = feat
    img_files = []
    for key in sorted(best_img):
        feat = best_img[key]
        tif_name, tif_asset = next((k, v) for k, v in feat["assets"].items() if "_2_2056.tif" in k)
        info = download_file(tif_asset["href"], img_dir / tif_name)
        info["itemId"] = feat["id"]
        info["tileKey"] = key
        info["datetime"] = (feat.get("properties", {}).get("datetime") or "")[:10]
        img_files.append(info)
        print(f"   IMG {key}: {tif_name} ({info['bytes']/1024:.0f} KB, cached={info['cached']})")
    manifest["datasets"]["swissimage_2m"] = {
        "source": "STAC ch.swisstopo.swissimage-dop10 (_2_2056.tif downsampled asset)",
        "resolutionM": 2.0,
        "crs": "EPSG:2056",
        "tileCount": len(img_files),
        "totalMB": round(sum(f["bytes"] for f in img_files) / (1024 * 1024), 2),
        "files": img_files,
    }

    manifest_path = OUT_ROOT / "acquisition_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nDone! Manifest saved to {manifest_path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
