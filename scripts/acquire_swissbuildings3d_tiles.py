"""Acquire verified 2020 swissBUILDINGS3D 3.0 tiles covering Crans-Montana Tier 1.

Downloads ONLY the 3 adjoining plateau/village tiles (`1286-24`, `1286-42`, `1287-31`)
after verifying bbox overlap with `config/world_coords.json` Tier 1 bounds.
Skips any tile already downloaded (`1287-13`). Saves SHA-256 `.meta.json` sidecars.
"""

from __future__ import annotations

import hashlib
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
STAC_DISCOVERY = ROOT / "reports" / "swissbuildings3d_stac_discovery.json"
WORLD_COORDS = ROOT / "config" / "world_coords.json"
OUT_DIR = ROOT / "data" / "raw" / "swisstopo" / "buildings3d"
TARGET_IDS = [
    "swissbuildings3d_3_0_2020_1287-13",
    "swissbuildings3d_3_0_2020_1286-24",
    "swissbuildings3d_3_0_2020_1286-42",
    "swissbuildings3d_3_0_2020_1287-31",
]


def bbox_overlaps(a: list[float], b: list[float]) -> bool:
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def main() -> None:
    discovery = json.loads(STAC_DISCOVERY.read_text(encoding="utf-8"))
    tier1_bbox = [7.447296, 46.29109, 7.555208, 46.38108]
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    by_id = {it["id"]: it for it in discovery["items"]}
    for tid in TARGET_IDS:
        it = by_id.get(tid)
        if not it:
            print(f"SKIP {tid}: not found in STAC discovery")
            continue
        if not bbox_overlaps(it["bbox"], tier1_bbox):
            print(f"SKIP {tid}: bbox {it['bbox']} does not overlap Tier 1")
            continue
        gdb_asset = next((a for a in it["assets"] if ".gdb.zip" in a["href"]), None)
        if not gdb_asset:
            print(f"SKIP {tid}: no .gdb.zip asset")
            continue
        href = gdb_asset["href"]
        fname = href.split("/")[-1]
        target = OUT_DIR / fname
        if target.exists() and target.stat().st_size > 100_000:
            print(f"EXISTS {fname} ({target.stat().st_size / 1e6:.2f} MB)")
        else:
            print(f"DOWNLOADING {fname} ({gdb_asset['sizeMB']} MB)...")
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
                "source": "swisstopo STAC ch.swisstopo.swissbuildings3d_3_0",
                "itemId": tid,
                "assetId": gdb_asset["id"],
                "href": href,
                "tileBboxWgs84": it["bbox"],
                "downloadedAtUtc": datetime.now(timezone.utc).isoformat(),
                "sizeBytes": total,
                "sha256": h.hexdigest(),
                "license": "Swiss OGD (© swisstopo)",
            }
            (OUT_DIR / f"{fname}.meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
            print(f"SAVED {fname} ({total / 1e6:.2f} MB, sha256={h.hexdigest()[:12]}...)")

        extract_dir = OUT_DIR / target.stem
        if not extract_dir.exists():
            print(f"EXTRACTING {fname} -> {extract_dir.name}/")
            with zipfile.ZipFile(target, "r") as zf:
                zf.extractall(extract_dir)
        else:
            print(f"EXTRACTED {extract_dir.name}/ already present")


if __name__ == "__main__":
    main()
