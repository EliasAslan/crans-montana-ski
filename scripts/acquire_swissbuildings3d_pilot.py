"""Discover (and optionally download) 1-2 swissBUILDINGS3D 3.0 tiles over Crans-Montana village.

Uses the official swisstopo STAC API:
  https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissbuildings3d_3_0/items

License: Swiss Open Government Data (OGD) — free incl. commercial use with `© swisstopo`.
Raw archives are stored under data/raw/swisstopo/buildings3d/ (excluded by .gitignore)
alongside a SHA-256 provenance sidecar `.meta.json`.
"""

from __future__ import annotations

import hashlib
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "raw" / "swisstopo" / "buildings3d"
REPORT_PATH = ROOT / "reports" / "swissbuildings3d_stac_discovery.json"

COLLECTION = "ch.swisstopo.swissbuildings3d_3_0"
STAC_URL = f"https://data.geo.admin.ch/api/stac/v1/collections/{COLLECTION}/items"
# Crans-Montana village core bbox (WGS84): Crans, Montana, Arnouva, Les Barzettes
VILLAGE_BBOX = "7.455,46.302,7.505,46.322"


def check_packages() -> dict[str, str]:
    res = {}
    for mod in ("geopandas", "pyogrio", "fiona", "ezdxf", "shapely", "rasterio", "numpy"):
        try:
            m = __import__(mod)
            res[mod] = getattr(m, "__version__", "installed")
        except Exception:  # noqa: BLE001
            res[mod] = "missing"
    return res


def discover() -> dict:
    resp = requests.get(STAC_URL, params={"bbox": VILLAGE_BBOX, "limit": 20}, timeout=30)
    resp.raise_for_status()
    data = resp.json()
    items = data.get("features", [])

    summary_items = []
    for it in items:
        assets = []
        for aid, a in (it.get("assets") or {}).items():
            href = a.get("href", "")
            size_bytes = None
            try:
                h = requests.head(href, timeout=15, allow_redirects=True)
                if h.ok and h.headers.get("content-length"):
                    size_bytes = int(h.headers["content-length"])
            except Exception:  # noqa: BLE001
                pass
            assets.append(
                {
                    "id": aid,
                    "type": a.get("type"),
                    "href": href,
                    "sizeMB": round(size_bytes / (1024 * 1024), 2) if size_bytes else None,
                }
            )
        summary_items.append(
            {
                "id": it.get("id"),
                "bbox": it.get("bbox"),
                "datetime": (it.get("properties") or {}).get("datetime"),
                "updated": (it.get("properties") or {}).get("updated"),
                "assets": assets,
            }
        )

    return {
        "queriedAtUtc": datetime.now(timezone.utc).isoformat(),
        "collection": COLLECTION,
        "stacUrl": STAC_URL,
        "bboxWgs84": VILLAGE_BBOX,
        "license": "Swiss OGD (© swisstopo)",
        "installedPackages": check_packages(),
        "itemCount": len(summary_items),
        "items": summary_items,
    }


def download_asset(href: str, item_id: str, asset_id: str) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    fname = href.split("/")[-1].split("?")[0]
    target = OUT_DIR / fname
    if target.exists() and target.stat().st_size > 1000:
        print(f"Already downloaded: {target.name} ({target.stat().st_size / 1e6:.2f} MB)")
    else:
        print(f"Downloading {fname} ...")
        with requests.get(href, stream=True, timeout=180) as r:
            r.raise_for_status()
            h = hashlib.sha256()
            total = 0
            with open(target, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 256):
                    if chunk:
                        f.write(chunk)
                        h.update(chunk)
                        total += len(chunk)
        meta = {
            "source": f"swisstopo STAC {COLLECTION}",
            "itemId": item_id,
            "assetId": asset_id,
            "href": href,
            "downloadedAtUtc": datetime.now(timezone.utc).isoformat(),
            "sizeBytes": total,
            "sha256": h.hexdigest(),
            "license": "Swiss OGD (© swisstopo)",
        }
        (OUT_DIR / f"{fname}.meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        print(f"Saved {target.name} ({total / 1e6:.2f} MB, sha256={h.hexdigest()[:12]}...)")

    if target.suffix.lower() == ".zip":
        extract_dir = OUT_DIR / target.stem
        if not extract_dir.exists():
            print(f"Extracting {target.name} -> {extract_dir.name}/ ...")
            with zipfile.ZipFile(target, "r") as zf:
                zf.extractall(extract_dir)
    return target


def main() -> None:
    do_download = "--download" in sys.argv
    prefer_fmt = "gdb"
    if "--dxf" in sys.argv:
        prefer_fmt = "dxf"

    info = discover()
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(info, indent=2), encoding="utf-8")
    print("Packages:", info["installedPackages"])
    print(f"Found {info['itemCount']} STAC item(s) over village bbox {VILLAGE_BBOX}:")
    for it in info["items"]:
        print(f"  {it['id']} (dt={it['datetime']})")
        for a in it["assets"]:
            print(f"    - {a['id']} [{a['sizeMB']} MB] {a['href'].split('/')[-1]}")

    if do_download and info["items"]:
        # Download ONLY the single 2020 village-core tile (1287-13, 12.48 MB) — never the 13 GB national bundle!
        chosen = []
        for it in info["items"]:
            if it["id"] == "swissbuildings3d_3_0_2020_1287-13":
                for a in it["assets"]:
                    low = a["id"].lower() + " " + a["href"].lower()
                    if prefer_fmt in low and a["href"].endswith(".zip"):
                        chosen.append((it["id"], a["id"], a["href"]))
                        break
        for item_id, asset_id, href in chosen[:1]:
            download_asset(href, item_id, asset_id)


if __name__ == "__main__":
    main()
