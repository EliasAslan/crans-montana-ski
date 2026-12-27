"""Fetch real forest & vegetation polygons (OSM Overpass) for Crans-Montana Tier 1.

Queries `landuse=forest` and `natural=wood` / `natural=scrub` within the Tier 1
bounding box (EPSG:2056 E 2600000..2609000, N 1126000..1137000 -> WGS84).
Saves raw JSON + metadata sidecar to `data/raw/osm/crans_montana_forest_overpass.json`
and converts polygons into local world coordinates in `data/processed/tier1/forest_polygons_local.json`.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, lv95_to_local  # noqa: E402

RAW_OUT = ROOT / "data" / "raw" / "osm" / "crans_montana_forest_overpass.json"
META_OUT = ROOT / "data" / "raw" / "osm" / "crans_montana_forest_overpass.json.meta.json"
PROCESSED_OUT = ROOT / "data" / "processed" / "tier1" / "forest_polygons_local.json"

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]

HEADERS = {
    "User-Agent": "crans-montana-ski-viewer/0.1 (research/gis pipeline)",
    "Accept": "application/json",
}

# Tier 1 LV95: E 2600000..2609000, N 1126000..1137000 with small padding
BBOX_WGS84 = (46.280, 7.425, 46.390, 7.570)  # (south, west, north, east)

QUERY = f"""[out:json][timeout:60];
(
  way["landuse"="forest"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  relation["landuse"="forest"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  way["natural"="wood"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  relation["natural"="wood"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  way["natural"="scrub"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  way["natural"="scree"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
  way["natural"="bare_rock"]({BBOX_WGS84[0]},{BBOX_WGS84[1]},{BBOX_WGS84[2]},{BBOX_WGS84[3]});
);
out geom;
"""


def fetch_overpass() -> tuple[dict, str]:
    last_err = None
    for url in OVERPASS_ENDPOINTS:
        try:
            print(f"Querying {url} ...")
            resp = requests.post(url, data={"data": QUERY}, headers=HEADERS, timeout=90)
            resp.raise_for_status()
            return resp.json(), url
        except Exception as exc:
            print(f"  failed: {exc}")
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def stitch_rings(members: list[dict], role: str) -> list[list[tuple[float, float]]]:
    """Stitch OSM relation member ways of a given role into closed rings (lon, lat)."""
    segs = []
    for m in members:
        if m.get("type") != "way" or m.get("role") != role:
            continue
        geom = m.get("geometry") or []
        if len(geom) >= 2:
            segs.append([(pt["lon"], pt["lat"]) for pt in geom])

    rings: list[list[tuple[float, float]]] = []
    while segs:
        ring = list(segs.pop(0))
        changed = True
        while changed and ring[0] != ring[-1]:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]:
                    ring.extend(s[1:])
                    segs.pop(i)
                    changed = True
                    break
                if s[-1] == ring[-1]:
                    ring.extend(reversed(s[:-1]))
                    segs.pop(i)
                    changed = True
                    break
                if s[-1] == ring[0]:
                    ring = s[:-1] + ring
                    segs.pop(i)
                    changed = True
                    break
                if s[0] == ring[0]:
                    ring = list(reversed(s[1:])) + ring
                    segs.pop(i)
                    changed = True
                    break
        if len(ring) >= 4:
            if ring[0] != ring[-1]:
                ring.append(ring[0])
            rings.append(ring)
    return rings


def convert_to_local(raw: dict) -> dict:
    coords_cfg = load_world_coords()
    to_lv95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)

    def ring_to_local(ring_ll: list[tuple[float, float]]) -> list[list[float]]:
        out = []
        for lon, lat in ring_ll:
            e, n = to_lv95.transform(lon, lat)
            lx, _, lz = lv95_to_local(e, n, coords_cfg["originLV95"]["Z0"], coords_cfg)
            out.append([round(lx, 2), round(lz, 2)])
        return out

    forests: list[dict] = []
    scrubs: list[dict] = []
    rocks: list[dict] = []

    for el in raw.get("elements", []):
        tags = el.get("tags", {})
        landuse = tags.get("landuse")
        natural = tags.get("natural")
        leaf_type = tags.get("leaf_type", "unknown")

        if landuse == "forest" or natural == "wood":
            kind = "forest"
            target = forests
        elif natural == "scrub":
            kind = "scrub"
            target = scrubs
        elif natural in ("scree", "bare_rock"):
            kind = natural
            target = rocks
        else:
            continue

        outer_rings: list[list[tuple[float, float]]] = []
        inner_rings: list[list[tuple[float, float]]] = []

        if el["type"] == "way":
            geom = el.get("geometry") or []
            if len(geom) >= 4:
                pts = [(pt["lon"], pt["lat"]) for pt in geom]
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                outer_rings.append(pts)
        elif el["type"] == "relation" and tags.get("type") == "multipolygon":
            members = el.get("members", [])
            outer_rings = stitch_rings(members, "outer")
            inner_rings = stitch_rings(members, "inner")

        if not outer_rings:
            continue

        for outer in outer_rings:
            local_outer = ring_to_local(outer)
            xs = [p[0] for p in local_outer]
            zs = [p[1] for p in local_outer]
            entry = {
                "osmId": f"{el['type']}/{el['id']}",
                "kind": kind,
                "leafType": leaf_type,
                "bbox": [round(min(xs), 1), round(min(zs), 1), round(max(xs), 1), round(max(zs), 1)],
                "outer": local_outer,
            }
            if inner_rings:
                # Attach inner rings that fall within this outer bbox
                inners = []
                for ir in inner_rings:
                    lir = ring_to_local(ir)
                    ixs = [p[0] for p in lir]
                    izs = [p[1] for p in lir]
                    if max(ixs) >= entry["bbox"][0] and min(ixs) <= entry["bbox"][2] and max(izs) >= entry["bbox"][1] and min(izs) <= entry["bbox"][3]:
                        inners.append(lir)
                if inners:
                    entry["inners"] = inners
            target.append(entry)

    return {
        "schemaVersion": "1.0.0",
        "source": "OpenStreetMap Overpass API (© OpenStreetMap contributors, ODbL)",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "forestPolygons": len(forests),
            "scrubPolygons": len(scrubs),
            "rockPolygons": len(rocks),
        },
        "forests": forests,
        "scrubs": scrubs,
        "rocks": rocks,
    }


def main() -> None:
    RAW_OUT.parent.mkdir(parents=True, exist_ok=True)
    if RAW_OUT.exists() and RAW_OUT.stat().st_size > 1000:
        print(f"Using cached {RAW_OUT.name} ({RAW_OUT.stat().st_size / 1e6:.2f} MB)")
        raw = json.loads(RAW_OUT.read_text(encoding="utf-8"))
    else:
        raw, used_url = fetch_overpass()
        RAW_OUT.write_text(json.dumps(raw), encoding="utf-8")
        meta = {
            "source": "OpenStreetMap Overpass API",
            "endpoint": used_url,
            "bboxWgs84": list(BBOX_WGS84),
            "downloadedAtUtc": datetime.now(timezone.utc).isoformat(),
            "elementCount": len(raw.get("elements", [])),
            "license": "ODbL (© OpenStreetMap contributors)",
        }
        META_OUT.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        print(f"Saved {RAW_OUT.name}: {len(raw.get('elements', []))} elements")

    processed = convert_to_local(raw)
    PROCESSED_OUT.write_text(json.dumps(processed), encoding="utf-8")
    print(f"Wrote {PROCESSED_OUT.name}: {processed['counts']}")


if __name__ == "__main__":
    main()
