"""Build data-driven gameplay-aware terrain zone classification for all 99 Crans-Montana chunks.

Preserves original elevation data (LOD0-LOD3 .f32/.n8 untouched) and EPSG:2056 / local origin.

Categories per 1x1 km chunk:
  - playable   : Contains downhill pistes, lifts, or ski stations/village access.
                 High visual detail (minLod=0, full collision support, highest stream priority).
  - explorable : Off-piste terrain & forest adjacent to playable chunks (moderate slope).
                 Good visual detail (minLod=0 close / 1 mid, collision support for free skiing).
  - restricted : Steep cliff belts, dangerous un-serviced ridges or high-alpine rock faces.
                 Visually crisp silhouette (minLod=1, flagged as restricted boundary).
  - scenery    : Outer inaccessible mountain regions (no pistes/lifts, non-adjacent or steep outer edge).
                 Simplified rendering (minLod=2, zero unnecessary collision or LOD0/1 streaming).

Output:
  - data/processed/tier1/terrain/terrain_zones.json
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TIER1 = ROOT / "data" / "processed" / "tier1"
TERRAIN_DIR = TIER1 / "terrain"
MANIFEST_PATH = TERRAIN_DIR / "manifest.json"
FEATURES_PATH = TIER1 / "features_local.json"
BUILDINGS_PATH = TIER1 / "buildings_local.json"
FOREST_GRID_PATH = TERRAIN_DIR / "forest_mask_grid.bin"
OUT_PATH = TERRAIN_DIR / "terrain_zones.json"

# Per-zone LOD & collision profiles consumed directly by viewer/src/terrain.js
ZONE_PROFILES = {
    "playable": {
        "minLod": 0,
        "lod0MaxM": 1550,
        "lod1MaxM": 3200,
        "lod2MaxM": 5600,
        "streamPriority": 0,
        "collisionEnabled": True,
        "collisionTargetSpacingM": 3.90625,
    },
    "explorable": {
        "minLod": 0,
        "lod0MaxM": 1050,
        "lod1MaxM": 2650,
        "lod2MaxM": 5000,
        "streamPriority": 1,
        "collisionEnabled": True,
        "collisionTargetSpacingM": 7.8125,
    },
    "restricted": {
        "minLod": 1,
        "lod0MaxM": 0,
        "lod1MaxM": 2300,
        "lod2MaxM": 4600,
        "streamPriority": 2,
        "collisionEnabled": True,
        "collisionTargetSpacingM": 15.625,
    },
    "scenery": {
        "minLod": 2,
        "lod0MaxM": 0,
        "lod1MaxM": 0,
        "lod2MaxM": 4400,
        "streamPriority": 3,
        "collisionEnabled": False,
        "collisionTargetSpacingM": None,
    },
}


def compute_chunk_slope_stats(chunk: dict) -> tuple[float, float, float]:
    """Read lightweight LOD2 height/normal files to compute slope distribution for a chunk."""
    lod2 = next(l for l in chunk["lods"] if l["lod"] == 2)
    n_path = TERRAIN_DIR / lod2["normalFile"]
    normals = np.fromfile(n_path, dtype=np.int8).reshape(-1, 3)
    ny = np.clip(normals[:, 1].astype(np.float32) / 127.0, 0.0, 1.0)
    slopes = np.degrees(np.arccos(ny))
    mean_s = float(np.mean(slopes))
    p85_s = float(np.percentile(slopes, 85))
    steep_frac = float((slopes >= 36.0).mean())
    return mean_s, p85_s, steep_frac


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    features = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))
    buildings_data = json.loads(BUILDINGS_PATH.read_text(encoding="utf-8")) if BUILDINGS_PATH.exists() else {"buildings": []}
    forest_grid = np.fromfile(FOREST_GRID_PATH, dtype=np.uint8).reshape(256, 256) if FOREST_GRID_PATH.exists() else None

    grid = manifest["chunkGrid"]
    count_x, count_y = grid["countX"], grid["countY"]
    chunk_size = grid["chunkSizeM"]
    b0 = manifest["chunks"][0]["boundsLocal"]
    b1 = manifest["chunks"][-1]["boundsLocal"]
    world_min_x = min(b0["minX"], b1["minX"])
    world_max_x = max(b0["maxX"], b1["maxX"])
    world_min_z = min(b0["minZ"], b1["minZ"])
    world_max_z = max(b0["maxZ"], b1["maxZ"])
    span_x = world_max_x - world_min_x
    span_z = world_max_z - world_min_z

    def pt_to_cxcy(x: float, z: float) -> tuple[int, int] | None:
        cx = int(math.floor((x - world_min_x) / chunk_size))
        cy = int(math.floor((world_max_z - z) / chunk_size))
        if 0 <= cx < count_x and 0 <= cy < count_y:
            return cx, cy
        return None

    # Accumulate per-chunk feature counts
    piste_pts: dict[tuple[int, int], int] = {}
    lift_pts: dict[tuple[int, int], int] = {}
    bldg_cnt: dict[tuple[int, int], int] = {}

    for p in features.get("pistes", []):
        if p.get("pisteType") != "downhill":
            continue
        for pt in p.get("pointsLocal") or []:
            key = pt_to_cxcy(pt[0], pt[2])
            if key:
                piste_pts[key] = piste_pts.get(key, 0) + 1

    for l in features.get("lifts", []):
        for pt in l.get("groundPointsLocal") or []:
            key = pt_to_cxcy(pt[0], pt[2])
            if key:
                lift_pts[key] = lift_pts.get(key, 0) + 1

    for b in buildings_data.get("buildings", []):
        key = pt_to_cxcy(b["x"], b["z"])
        if key:
            bldg_cnt[key] = bldg_cnt.get(key, 0) + 1

    # First pass: mark directly playable chunks (pistes or lifts)
    playable_set: set[tuple[int, int]] = set()
    chunk_meta: list[dict] = []

    for ch in manifest["chunks"]:
        cx, cy = ch["cx"], ch["cy"]
        key = (cx, cy)
        b = ch["boundsLocal"]
        n_piste = piste_pts.get(key, 0)
        n_lift = lift_pts.get(key, 0)
        n_bldg = bldg_cnt.get(key, 0)
        mean_slope, p85_slope, steep_frac = compute_chunk_slope_stats(ch)

        # Sample forest fraction in this chunk from 256x256 forest_mask_grid.bin
        forest_frac = 0.0
        if forest_grid is not None:
            c0 = max(0, int(math.floor(((b["minX"] - world_min_x) / span_x) * 256)))
            c1 = min(256, max(c0 + 1, int(math.ceil(((b["maxX"] - world_min_x) / span_x) * 256))))
            r0 = max(0, int(math.floor(((b["minZ"] - world_min_z) / span_z) * 256)))
            r1 = min(256, max(r0 + 1, int(math.ceil(((b["maxZ"] - world_min_z) / span_z) * 256))))
            forest_frac = float((forest_grid[r0:r1, c0:c1] > 64).mean())

        is_playable = (n_piste >= 1) or (n_lift >= 1)
        if is_playable:
            playable_set.add(key)

        chunk_meta.append({
            "id": ch["id"],
            "cx": cx,
            "cy": cy,
            "boundsLV95": ch["boundsLV95"],
            "minElevationM": ch["minElevationM"],
            "maxElevationM": ch["maxElevationM"],
            "pisteVertices": n_piste,
            "liftVertices": n_lift,
            "buildings": n_bldg,
            "forestFrac": round(forest_frac, 3),
            "meanSlopeDeg": round(mean_slope, 1),
            "p85SlopeDeg": round(p85_slope, 1),
            "steepFrac36": round(steep_frac, 3),
            "isProtoBand": (
                ch["boundsLV95"]["minE"] >= 2602000
                and ch["boundsLV95"]["maxE"] <= 2607000
                and ch["boundsLV95"]["minN"] >= 1129000
                and ch["boundsLV95"]["maxN"] <= 1136000
            ),
        })

    # Second pass: classify every chunk into playable / explorable / restricted / scenery
    counts = {"playable": 0, "explorable": 0, "restricted": 0, "scenery": 0}
    out_chunks = {}

    for m in chunk_meta:
        cx, cy = m["cx"], m["cy"]
        key = (cx, cy)

        # Minimum Chebyshev distance (in chunks) to any playable chunk
        min_d = min(max(abs(cx - px), abs(cy - py)) for px, py in playable_set) if playable_set else 99
        on_outer_ring = (cx == 0 or cx == count_x - 1 or cy == 0 or cy == count_y - 1)

        if key in playable_set:
            zone = "playable"
            reason = "contains downhill piste or lift infrastructure"
        elif min_d == 1 and m["steepFrac36"] >= 0.42 and m["forestFrac"] < 0.20:
            zone = "restricted"
            reason = "adjacent steep cliff/rock belt (>=42% slopes >=36 deg)"
        elif min_d == 1 and (m["isProtoBand"] or m["forestFrac"] >= 0.22 or m["buildings"] >= 5):
            zone = "explorable"
            reason = "adjacent off-piste/forest/village chunk inside skiable envelope"
        elif min_d == 1 and not on_outer_ring:
            zone = "explorable" if m["meanSlopeDeg"] < 28.0 else "restricted"
            reason = "adjacent interior off-piste slope" if zone == "explorable" else "adjacent steep interior ridge"
        elif min_d == 2 and m["isProtoBand"] and m["steepFrac36"] >= 0.38:
            zone = "restricted"
            reason = "high-alpine perimeter rim inside 35 km2 band"
        elif min_d == 2 and m["isProtoBand"] and m["meanSlopeDeg"] < 28.0:
            zone = "explorable"
            reason = "secondary off-piste plateau/slope inside 35 km2 band"
        else:
            zone = "scenery"
            reason = "distant outer mountain scenery (no pistes/lifts/access)"

        counts[zone] += 1
        out_chunks[m["id"]] = {
            "cx": cx,
            "cy": cy,
            "zone": zone,
            "reason": reason,
            "distToPlayableChunks": min_d,
            "pisteVertices": m["pisteVertices"],
            "liftVertices": m["liftVertices"],
            "buildings": m["buildings"],
            "forestFrac": m["forestFrac"],
            "meanSlopeDeg": m["meanSlopeDeg"],
            "steepFrac36": m["steepFrac36"],
            "isProtoBand": m["isProtoBand"],
            **ZONE_PROFILES[zone],
        }

    payload = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "crs": "EPSG:2056 / local world_coords.json origin",
        "chunkGrid": grid,
        "summary": {
            "totalChunks": len(out_chunks),
            "counts": counts,
            "collisionChunks": counts["playable"] + counts["explorable"] + counts["restricted"],
            "sceneryNoCollisionChunks": counts["scenery"],
        },
        "profiles": ZONE_PROFILES,
        "chunks": out_chunks,
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(json.dumps(payload["summary"], indent=2))
    print(f"Saved {OUT_PATH.relative_to(ROOT)} ({OUT_PATH.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
