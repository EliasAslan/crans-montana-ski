"""Discover and inspect exact swisstopo STAC coverage & sizes for the prototype corridor.

Prototype Corridor (Cry d'Er - Bella Lui - Nationale):
  LV95 EPSG:2056: E 2,602,000..2,605,000 (3 km), N 1,129,000..1,133,000 (4 km) -> 12 tiles of 1 km²
  Local coords:   X -2,000..+1,000, Z -2,000..+2,000
"""

from __future__ import annotations

import json
import requests

STAC_BASE = "https://data.geo.admin.ch/api/stac/v1/collections"
# Exact WGS84 bbox covering LV95 E:2602000..2605000, N:1129000..1133000
BBOX_WGS84 = "7.460,46.311,7.504,46.348"
# Single central tile (2603-1131, Cry d'Er / upper Nationale) for quick HEAD size check
TILE_BBOX = "7.479,46.331,7.484,46.335"


def head_mb(url: str) -> float:
    try:
        h = requests.head(url, timeout=15, allow_redirects=True)
        return int(h.headers.get("Content-Length", 0)) / (1024 * 1024)
    except Exception:
        return -1.0


def main() -> None:
    print("=== 1. ch.swisstopo.swisstlm3d ===")
    r = requests.get(f"{STAC_BASE}/ch.swisstopo.swisstlm3d/items?limit=20", timeout=20).json()
    items = sorted(r.get("features", []), key=lambda f: f["id"])
    for it in items:
        print(f"  {it['id']} ({(it.get('properties', {}).get('datetime') or '')[:10]})")
    if items:
        latest = items[-1]
        print(f"  Assets for latest ({latest['id']}):")
        for k, v in latest["assets"].items():
            if any(ext in k for ext in ("gpkg", "gdb", "shp")):
                print(f"    {k}: {head_mb(v['href']):.1f} MB")

    print("\n=== 2. Check dedicated forest collections ===")
    c_resp = requests.get(f"{STAC_BASE}?limit=100", timeout=20).json()
    for col in c_resp.get("collections", []):
        cid = col["id"].lower()
        if any(kw in cid for kw in ("wald", "forest", "tlm", "surface", "alti", "swissimage")):
            print(f"  {col['id']}: {col.get('title', '')}")

    print("\n=== 3. ch.swisstopo.swisssurface3d-raster (sample tile 2603-1131) ===")
    r2 = requests.get(
        f"{STAC_BASE}/ch.swisstopo.swisssurface3d-raster/items?bbox={TILE_BBOX}&limit=20",
        timeout=20,
    ).json()
    for f in sorted(r2.get("features", []), key=lambda x: x["id"]):
        for k, v in f["assets"].items():
            if k.endswith(".tif"):
                print(f"  {f['id']} -> {k}: {head_mb(v['href']):.1f} MB")

    print("\n=== 4. ch.swisstopo.swissimage-dop10 (sample tile 2603-1131) ===")
    r3 = requests.get(
        f"{STAC_BASE}/ch.swisstopo.swissimage-dop10/items?bbox={TILE_BBOX}&limit=30",
        timeout=20,
    ).json()
    for f in sorted(r3.get("features", []), key=lambda x: x["id"]):
        for k, v in f["assets"].items():
            if "_2_2056.tif" in k:
                print(f"  {f['id']} -> {k}: {head_mb(v['href']):.2f} MB")

    print("\n=== 5. Count overlapping tiles in prototype 3x4 km box ===")
    for cid in ("ch.swisstopo.swisssurface3d-raster", "ch.swisstopo.swissimage-dop10"):
        url = f"{STAC_BASE}/{cid}/items?bbox={BBOX_WGS84}&limit=100"
        feats = requests.get(url, timeout=20).json().get("features", [])
        tile_coords = set()
        for f in feats:
            parts = f["id"].split("_")
            if len(parts) >= 3 and "-" in parts[-1]:
                tile_coords.add(parts[-1])
        print(f"  {cid}: {len(feats)} total items across {len(tile_coords)} unique 1 km² tiles")


if __name__ == "__main__":
    main()
