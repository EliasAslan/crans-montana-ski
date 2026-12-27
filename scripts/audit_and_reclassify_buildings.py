"""Audit and reclassify Crans-Montana buildings for the hybrid architectural system.

Preserves exact footprints, positions (x, y, z), orientations (yaw), and dimensions (w, l, h).
Inspects raw OSM tags (`aerialway`, `amenity`, `tourism`, `building`, `name`) and checks
distance to verified lift stations to identify misclassified stations, landmarks, hotels,
restaurants, civic/commercial buildings, mountain huts, apartments, and chalets.

Usage:
  uv run python scripts/audit_and_reclassify_buildings.py          # report only
  uv run python scripts/audit_and_reclassify_buildings.py --apply  # update buildings_local.json
"""

from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
RAW_BLDG = ROOT / "data" / "raw" / "osm" / "crans_montana_buildings_overpass.json"
BLDG_LOCAL = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
FEATURES_LOCAL = ROOT / "data" / "processed" / "tier1" / "features_local.json"
OUT_REPORT = ROOT / "reports" / "building_classification_audit.json"

STATION_KEYWORDS = ("gare", "télécabine", "telecabine", "téléphérique", "telepherique", "funitel", "station", "bellalui")
CIVIC_KEYWORDS = ("église", "eglise", "temple", "chapelle", "clinique", "hôpital", "hopital", "école", "ecole", "scolaire", "parking", "commune", "poste", "banque", "mairie")
HOTEL_KEYWORDS = ("hotel", "hôtel", "resort", "palace", "splendide", "royal", "guarda", "chetzeron")
RESTAURANT_KEYWORDS = ("restaurant", "bar", "café", "cafe", "bistrot", "buvette", "cabane", "refuge", "vache noire", "colombire")


def classify_building(
    b: dict[str, Any], tags: dict[str, Any], station_pts: list[tuple[float, float, str, bool]]
) -> tuple[str, str, bool]:
    """Return (new_archetype, reason, is_landmark)."""
    name = (b.get("name") or "").strip()
    low = name.lower()
    elev = float(b.get("elevM") or 0.0)
    b_type = (tags.get("building") or b.get("bType") or "yes").lower()
    amenity = (tags.get("amenity") or "").lower()
    tourism = (tags.get("tourism") or "").lower()
    aerialway = (tags.get("aerialway") or "").lower()

    # Check proximity to verified aerial lift stations
    nearest_aerial_dist = 9999.0
    for sx, sz, _sname, is_surf in station_pts:
        if is_surf:
            continue
        d = math.hypot(b["x"] - sx, b["z"] - sz)
        if d < nearest_aerial_dist:
            nearest_aerial_dist = d

    # 1. Explicit lift stations or buildings matching known lift gare names
    if aerialway == "station" or (
        any(k in low for k in ("ancienne gare", "télécabine", "téléphérique", "funitel"))
    ):
        return "station_landmark", "osm_station_or_gare_name", True
    if nearest_aerial_dist <= 22.0 and (
        "violettes" in low or "bellalui" in low or "cry d'er" in low or "arnouva" in low or "barzettes" in low
    ):
        return "station_landmark", f"named_near_aerial_station ({nearest_aerial_dist:.1f}m)", True

    # 2. Iconic hospitality / landmark Chetzeron
    if b.get("osmId") == "way/891557723" or "chetzeron" in low:
        return "restaurant", "landmark_chetzeron", True

    # 3. Restaurants / alpine bars / mountain huts with dining
    if (
        amenity in ("restaurant", "cafe", "bar", "pub", "fast_food")
        or b.get("archetype") == "restaurant"
        or any(k in low for k in RESTAURANT_KEYWORDS)
    ):
        is_lm = elev >= 1800.0 or b.get("w", 0) >= 16.0 or b.get("l", 0) >= 22.0
        return "restaurant", "osm_dining_or_keyword", is_lm

    # 4. Hotels
    if tourism == "hotel" or b_type == "hotel" or any(k in low for k in HOTEL_KEYWORDS):
        is_lm = max(b.get("w", 0), b.get("l", 0)) >= 32.0 or elev >= 1800.0
        return "hotel", "osm_hotel_or_keyword", is_lm

    # 5. Civic / commercial / infrastructure (churches, clinics, schools, parking, commercial)
    if (
        b_type in ("church", "chapel", "hospital", "school", "public", "civic", "commercial", "retail", "parking", "service", "garage", "garages", "industrial", "warehouse")
        or amenity in ("place_of_worship", "school", "hospital", "clinic", "parking", "community_centre", "townhall")
        or any(k in low for k in CIVIC_KEYWORDS)
    ):
        is_lm = b_type in ("church", "chapel") or "église" in low or "temple" in low or "clinique" in low
        return "civic_commercial", f"osm_civic_commercial ({b_type}/{amenity or 'name'})", is_lm

    # 6. High-elevation mountain huts / alpages / utility cabins
    if elev >= 1820.0:
        return "mountain_hut", "elev_ge_1820m", False

    # 7. Ordinary village buildings: apartments vs traditional Valais chalets
    area_est = float(b.get("w", 0)) * float(b.get("l", 0))
    if b_type in ("apartments", "dormitory", "residential") or (
        b_type == "yes" and (area_est >= 520.0 or float(b.get("h", 0)) >= 12.5)
    ):
        return "apartment", "footprint_or_tag_apartment", False

    return "chalet", "valais_chalet_default", False


def main() -> None:
    apply_changes = "--apply" in sys.argv
    raw = json.loads(RAW_BLDG.read_text(encoding="utf-8"))
    raw_by_id = {f"way/{e['id']}": e.get("tags") or {} for e in raw.get("elements", []) if e.get("type") == "way"}
    b_payload = json.loads(BLDG_LOCAL.read_text(encoding="utf-8"))
    buildings = b_payload.get("buildings", [])
    features = json.loads(FEATURES_LOCAL.read_text(encoding="utf-8"))

    station_pts: list[tuple[float, float, str, bool]] = []
    for l in features.get("lifts", []):
        is_surf = bool(l.get("isSurfaceLift"))
        nm = l.get("name") or ""
        for role in ("baseStationLocal", "topStationLocal"):
            st = l.get(role)
            if st:
                station_pts.append((float(st[0]), float(st[2]), nm, is_surf))

    old_counts: dict[str, int] = {}
    new_counts: dict[str, int] = {}
    changes: list[dict[str, Any]] = []
    landmarks: list[dict[str, Any]] = []

    for b in buildings:
        old_arch = b.get("archetype") or "unknown"
        old_counts[old_arch] = old_counts.get(old_arch, 0) + 1
        tags = raw_by_id.get(b["osmId"], {})
        new_arch, reason, is_lm = classify_building(b, tags, station_pts)
        new_counts[new_arch] = new_counts.get(new_arch, 0) + 1

        if old_arch != new_arch:
            changes.append(
                {
                    "osmId": b["osmId"],
                    "name": b.get("name"),
                    "elevM": round(float(b.get("elevM") or 0), 1),
                    "oldArchetype": old_arch,
                    "newArchetype": new_arch,
                    "reason": reason,
                    "isLandmark": is_lm,
                }
            )
        if is_lm:
            landmarks.append(
                {
                    "osmId": b["osmId"],
                    "name": b.get("name"),
                    "archetype": new_arch,
                    "elevM": round(float(b.get("elevM") or 0), 1),
                    "w": round(float(b.get("w") or 0), 1),
                    "l": round(float(b.get("l") or 0), 1),
                    "h": round(float(b.get("h") or 0), 1),
                    "reason": reason,
                }
            )
        if apply_changes:
            b["archetype"] = new_arch
            b["isLandmark"] = is_lm
            b["classReason"] = reason

    report = {
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "applied": apply_changes,
        "totalBuildings": len(buildings),
        "oldCounts": old_counts,
        "newCounts": new_counts,
        "reclassifiedCount": len(changes),
        "landmarkCount": len(landmarks),
        "landmarks": sorted(landmarks, key=lambda x: -x["elevM"]),
        "sampleChanges": changes[:60],
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    if apply_changes:
        b_payload["classificationSchemaVersion"] = "2.0.0"
        b_payload["classifiedAtUtc"] = report["generatedAtUtc"]
        BLDG_LOCAL.write_text(json.dumps(b_payload, separators=(",", ":")), encoding="utf-8")

    print(f"Total: {len(buildings)} | Reclassified: {len(changes)} | Landmarks: {len(landmarks)} | applied={apply_changes}")
    print("Old counts:", old_counts)
    print("New counts:", new_counts)
    print("Top landmarks:")
    for lm in report["landmarks"][:25]:
        print(f"  {lm['osmId']} | {lm['elevM']:.0f}m | {lm['archetype']} | {lm['w']}x{lm['l']}m | {lm['name'] or '(unnamed)'} [{lm['reason']}]")


if __name__ == "__main__":
    main()
