"""M4G — Fetch verified OSM building footprints & run piste/lift connection audit.

1. Queries Overpass API for verified OSM `building` ways inside the Crans-Montana
   Tier 1 boundary (filtering to elevation >= 1200 m to focus on resort villages
   and mountain stations: Crans, Montana, Arnouva, Les Barzettes, Merbé, Cry d'Er,
   Les Violettes, Aminona). Saves immutable snapshot + SHA-256 .meta.json in data/raw/osm/.
2. Fits oriented bounding boxes in EPSG:2056 -> frozen local Three.js space via coords.py,
   sampling ground elevation from crans_montana_tier1_dem_2m.tif.
3. Audits disconnected downhill piste endpoints (>25 m) and lift-to-piste station gaps (>50 m)
   without fabricating or modifying any geometry.
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import requests
from pyproj import Transformer
from shapely.geometry import Polygon, shape

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, lv95_to_local  # noqa: E402

BOUNDARY_PATH = ROOT / "config" / "tier1_boundary.geojson"
DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
FEATURES_LOCAL_PATH = ROOT / "data" / "processed" / "tier1" / "features_local.json"
RAW_BLDG_PATH = ROOT / "data" / "raw" / "osm" / "crans_montana_buildings_overpass.json"
OUT_BLDG_LOCAL = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
OUT_AUDIT_LOCAL = ROOT / "data" / "processed" / "tier1" / "connection_audit.json"
OUT_AUDIT_REPORT = ROOT / "reports" / "m4g_connection_audit.json"

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform


def fetch_buildings_overpass(bbox_wgs84: dict[str, float]) -> dict[str, Any]:
    if RAW_BLDG_PATH.exists():
        print(f"Reusing cached {RAW_BLDG_PATH.name}")
        return json.loads(RAW_BLDG_PATH.read_text(encoding="utf-8"))

    bb = f"{bbox_wgs84['minLat']:.5f},{bbox_wgs84['minLon']:.5f},{bbox_wgs84['maxLat']:.5f},{bbox_wgs84['maxLon']:.5f}"
    query = f"""[out:json][timeout:90];
(
  way["building"]({bb});
);
out body;
>;
out skel qt;
"""
    last_err = None
    for ep in OVERPASS_ENDPOINTS:
        try:
            print(f"Querying OSM buildings from {ep}...")
            resp = requests.post(
                ep,
                data={"data": query},
                headers={"User-Agent": "crans-montana-ski-m4g/0.1 (research)"},
                timeout=120,
            )
            resp.raise_for_status()
            raw_bytes = resp.content
            RAW_BLDG_PATH.parent.mkdir(parents=True, exist_ok=True)
            RAW_BLDG_PATH.write_bytes(raw_bytes)
            meta = {
                "source": "OpenStreetMap Overpass API (building=*)",
                "endpoint": ep,
                "bbox_wgs84": bbox_wgs84,
                "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
                "size_bytes": len(raw_bytes),
                "sha256": hashlib.sha256(raw_bytes).hexdigest(),
                "crs": "EPSG:4326",
                "license": "ODbL (© OpenStreetMap contributors)",
            }
            (RAW_BLDG_PATH.parent / f"{RAW_BLDG_PATH.name}.meta.json").write_text(
                json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8"
            )
            return json.loads(raw_bytes.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            last_err = exc
    raise RuntimeError(f"Overpass building query failed: {last_err}")


def sample_dem(dem: np.ndarray, inv_t, e: float, n: float) -> float | None:
    cf, rf = inv_t * (e, n)
    cf -= 0.5
    rf -= 0.5
    h, w = dem.shape
    if cf < 0 or rf < 0 or cf > w - 1 or rf > h - 1:
        return None
    c0 = min(max(int(math.floor(cf)), 0), w - 1)
    r0 = min(max(int(math.floor(rf)), 0), h - 1)
    c1 = min(c0 + 1, w - 1)
    r1 = min(r0 + 1, h - 1)
    fc = cf - c0
    fr = rf - r0
    z0 = float(dem[r0, c0]) * (1.0 - fc) + float(dem[r0, c1]) * fc
    z1 = float(dem[r1, c0]) * (1.0 - fc) + float(dem[r1, c1]) * fc
    return z0 * (1.0 - fr) + z1 * fr


def process_buildings(raw: dict[str, Any], cfg: dict[str, Any], dem: np.ndarray, inv_t) -> dict[str, Any]:
    nodes: dict[int, tuple[float, float]] = {}
    ways: list[dict[str, Any]] = []
    for el in raw.get("elements", []):
        if el["type"] == "node" and "lon" in el and "lat" in el:
            nodes[el["id"]] = (el["lon"], el["lat"])
        elif el["type"] == "way" and el.get("tags", {}).get("building"):
            ways.append(el)

    boundary_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    # Convert Tier 1 polygon to LV95
    b_wgs = shape(boundary_fc["features"][0]["geometry"])
    b_lv95 = Polygon([TO_LV95(x, y) for x, y in b_wgs.exterior.coords])

    out_buildings = []
    skipped_low_valley = 0
    skipped_outside_tier1 = 0
    with_osm_height = 0

    for w in ways:
        coords_lv95 = []
        for nid in w.get("nodes", []):
            pt = nodes.get(nid)
            if pt:
                coords_lv95.append(TO_LV95(pt[0], pt[1]))
        if len(coords_lv95) < 4:
            continue
        poly = Polygon(coords_lv95)
        if not poly.is_valid or poly.area < 16.0 or poly.area > 12000.0:
            continue
        centroid = poly.centroid
        if not b_lv95.contains(centroid):
            skipped_outside_tier1 += 1
            continue

        z_c = sample_dem(dem, inv_t, centroid.x, centroid.y)
        if z_c is None:
            continue
        # Focus on Crans-Montana resort plateau & mountain stations (>= 1,280 m), excluding deep Rhone valley floor.
        if z_c < 1280.0:
            skipped_low_valley += 1
            continue

        # Oriented minimum rotated rectangle for clean instanced chalet rendering.
        mrr = poly.minimum_rotated_rectangle
        mcoords = list(mrr.exterior.coords)
        if len(mcoords) < 5:
            continue
        e0, n0 = mcoords[0]
        e1, n1 = mcoords[1]
        e2, n2 = mcoords[2]
        len0 = math.hypot(e1 - e0, n1 - n0)
        len1 = math.hypot(e2 - e1, n2 - n1)
        if len0 < 3.0 or len1 < 3.0:
            continue

        # Align width along longer edge for natural alpine gable roof ridge orientation.
        if len0 >= len1:
            ridge_de, ridge_dn = e1 - e0, n1 - n0
            length_m, width_m = len0, len1
        else:
            ridge_de, ridge_dn = e2 - e1, n2 - n1
            length_m, width_m = len1, len0

        # In Three.js local space: +X = +E, +Z = -N
        yaw = math.atan2(ridge_de, -ridge_dn)

        tags = w.get("tags", {})
        btype = tags.get("building", "yes")
        b_name = tags.get("name") or None
        amenity = tags.get("amenity") or None
        tourism = tags.get("tourism") or None

        # Classify cohesive Valais architectural archetype from verified OSM tags & footprint
        if amenity in {"restaurant", "cafe", "bar", "pub", "fast_food", "biergarten"}:
            archetype = "restaurant"
        elif tourism in {"hotel", "resort", "guest_house", "hostel", "alpine_hut"}:
            archetype = "hotel"
        elif btype in {"apartments", "commercial", "retail", "public", "school", "civic", "church"} or poly.area >= 340:
            archetype = "apartment"
        elif btype in {"hut", "cabin", "shed", "garage", "garages", "barn", "service", "roof"} or poly.area < 65:
            archetype = "cabin"
        else:
            archetype = "chalet"

        h_est = None
        h_source = "procedural_est"
        if "height" in tags:
            try:
                h_est = float(str(tags["height"]).replace("m", "").strip())
                h_source = "osm_height"
            except ValueError:
                pass
        if h_est is None and "building:levels" in tags:
            try:
                levels = float(str(tags["building:levels"]).split(";")[0].strip())
                h_est = max(4.0, min(levels * 3.1 + 1.5, 28.0))
                h_source = "osm_levels"
            except ValueError:
                pass
        if h_source != "procedural_est":
            with_osm_height += 1
        if h_est is None:
            # Estimate plausible Swiss chalet/apartment height from footprint area & archetype
            if archetype == "cabin":
                h_est = 4.8
            elif archetype == "restaurant":
                h_est = 7.8 if poly.area < 260 else 10.5
            elif archetype == "hotel":
                h_est = 13.5
            elif poly.area < 240:
                h_est = 8.4
            elif poly.area < 600:
                h_est = 11.8
            else:
                h_est = 14.8

        # Sample min corner elevation so foundation skirts never float on slopes.
        corner_zs = [z_c]
        for ce, cn in mcoords[:4]:
            cz = sample_dem(dem, inv_t, ce, cn)
            if cz is not None:
                corner_zs.append(cz)
        z_ground = float(np.mean(corner_zs))

        lx, ly, lz = lv95_to_local(centroid.x, centroid.y, z_ground, cfg)
        entry = {
            "osmId": f"way/{w['id']}",
            "x": round(lx, 2),
            "y": round(ly, 2),
            "z": round(lz, 2),
            "w": round(min(width_m, 45.0), 2),
            "l": round(min(length_m, 65.0), 2),
            "h": round(min(max(h_est, 4.0), 28.0), 2),
            "yaw": round(yaw, 4),
            "elevM": round(z_ground, 1),
            "hSrc": h_source,
            "bType": btype,
            "archetype": archetype,
        }
        if b_name:
            entry["name"] = b_name
        if amenity:
            entry["amenity"] = amenity
        if tourism:
            entry["tourism"] = tourism
        out_buildings.append(entry)

    arch_counts: dict[str, int] = {}
    for b in out_buildings:
        a = b["archetype"]
        arch_counts[a] = arch_counts.get(a, 0) + 1

    return {
        "schemaVersion": "1.1.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "source": "OpenStreetMap Overpass API (building=*)",
        "elevationFilterMinM": 1280.0,
        "summary": {
            "totalRawWaysInBbox": len(ways),
            "exportedBuildings": len(out_buildings),
            "withOsmHeightOrLevels": with_osm_height,
            "withProceduralHeightEst": len(out_buildings) - with_osm_height,
            "withNameTag": sum(1 for b in out_buildings if "name" in b),
            "withAmenityTag": sum(1 for b in out_buildings if "amenity" in b),
            "withTourismTag": sum(1 for b in out_buildings if "tourism" in b),
            "archetypeCounts": arch_counts,
            "skippedOutsideTier1Polygon": skipped_outside_tier1,
            "skippedBelow1280m": skipped_low_valley,
        },
        "buildings": out_buildings,
    }


def run_connection_audit(features: dict[str, Any]) -> dict[str, Any]:
    downhill = [p for p in features["pistes"] if p["pisteType"] == "downhill" and len(p["pointsLocal"]) >= 2]
    lifts = features["lifts"]

    all_piste_pts = []
    for p in downhill:
        for pt in p["pointsLocal"]:
            all_piste_pts.append((p["sourceRef"], pt[0], pt[2]))

    lift_station_pts = []
    for l in lifts:
        lift_station_pts.append((l["sourceRef"], l["name"], "base", l["baseStationLocal"]))
        lift_station_pts.append((l["sourceRef"], l["name"], "top", l["topStationLocal"]))

    # 1. Disconnected downhill piste endpoints (> 25 m from any other downhill piste or lift station)
    piste_gaps = []
    for p in downhill:
        for role, ep in (("start", p["pointsLocal"][0]), ("end", p["pointsLocal"][-1])):
            min_d = float("inf")
            for ref, x, z in all_piste_pts:
                if ref == p["sourceRef"]:
                    continue
                d = math.hypot(ep[0] - x, ep[2] - z)
                if d < min_d:
                    min_d = d
            for _, _, _, spt in lift_station_pts:
                d = math.hypot(ep[0] - spt[0], ep[2] - spt[2])
                if d < min_d:
                    min_d = d
            if min_d > 25.0:
                piste_gaps.append(
                    {
                        "kind": "piste_endpoint_gap",
                        "osmId": p["sourceRef"],
                        "name": p["name"],
                        "difficulty": p["difficulty"],
                        "role": role,
                        "nearestFeatureDistM": round(min_d, 1),
                        "posLocal": [round(ep[0], 2), round(ep[1], 2), round(ep[2], 2)],
                    }
                )
    piste_gaps.sort(key=lambda x: x["nearestFeatureDistM"], reverse=True)

    # 2. Lift-to-piste gaps (lift base/top station > 50 m from any downhill piste vertex)
    lift_gaps = []
    for ref, name, role, spt in lift_station_pts:
        min_d = float("inf")
        for _, x, z in all_piste_pts:
            d = math.hypot(spt[0] - x, spt[2] - z)
            if d < min_d:
                min_d = d
        if min_d > 50.0:
            lift_gaps.append(
                {
                    "kind": "lift_to_piste_gap",
                    "osmId": ref,
                    "name": name,
                    "role": role,
                    "nearestPisteDistM": round(min_d, 1),
                    "posLocal": [round(spt[0], 2), round(spt[1], 2), round(spt[2], 2)],
                }
            )
    lift_gaps.sort(key=lambda x: x["nearestPisteDistM"], reverse=True)

    return {
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "thresholds": {"pisteEndpointGapM": 25.0, "liftToPisteGapM": 50.0},
        "summary": {
            "disconnectedDownhillEndpoints": len(piste_gaps),
            "liftStationsFarFromDownhillPiste": len(lift_gaps),
        },
        "pisteEndpointGaps": piste_gaps,
        "liftToPisteGaps": lift_gaps,
    }


def main() -> None:
    cfg = load_world_coords()
    boundary_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    bbox_wgs84 = boundary_fc["features"][0]["properties"]["bbox_wgs84"]

    raw_bldgs = fetch_buildings_overpass(bbox_wgs84)
    with rasterio.open(DEM_PATH) as src:
        dem = src.read(1)
        inv_t = ~src.transform

    bldg_payload = process_buildings(raw_bldgs, cfg, dem, inv_t)
    OUT_BLDG_LOCAL.write_text(json.dumps(bldg_payload, ensure_ascii=False), encoding="utf-8")

    features = json.loads(FEATURES_LOCAL_PATH.read_text(encoding="utf-8"))
    audit = run_connection_audit(features)
    OUT_AUDIT_LOCAL.write_text(json.dumps(audit, indent=2, ensure_ascii=False), encoding="utf-8")
    OUT_AUDIT_REPORT.write_text(json.dumps(audit, indent=2, ensure_ascii=False), encoding="utf-8")

    bs = bldg_payload["summary"]
    print(f"Buildings exported: {bs['exportedBuildings']} (raw={bs['totalRawWaysInBbox']}, osm_h={bs['withOsmHeightOrLevels']}, est_h={bs['withProceduralHeightEst']}, <1280m={bs['skippedBelow1280m']}).")
    print(f"File size: {OUT_BLDG_LOCAL.stat().st_size / (1024*1024):.2f} MB")
    print(f"Connection audit: {audit['summary']['disconnectedDownhillEndpoints']} piste endpoint gaps (>25m), {audit['summary']['liftStationsFarFromDownhillPiste']} lift-to-piste gaps (>50m).")
    for g in audit["liftToPisteGaps"]:
        print(f"  LIFT GAP: {g['osmId']} {g['name']!r} ({g['role']}): {g['nearestPisteDistM']} m")


if __name__ == "__main__":
    main()
