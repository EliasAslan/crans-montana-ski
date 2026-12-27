"""Audit all downhill pistes inside the 12-chunk Cry d'Er - Bella Lui - Nationale prototype corridor.

Evaluates for each piste:
  - Length & vertices inside corridor
  - Adjacent slope (median & p95 within 25 m)
  - Nearby exposed bare rock / cliff fraction (within 35 m)
  - Forest adjacency fraction (within 25 m)
  - Nearest cliff buttress distance & wall-proximity flags (< 18 m)

Saves: reports/piste_environment_audit.json
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PROTO_IN = ROOT / "data" / "processed" / "prototype_corridor"
TIER1 = ROOT / "data" / "processed" / "tier1"
PROTO_OUT = TIER1 / "prototype"
OUT_JSON = ROOT / "reports" / "piste_environment_audit.json"

MIN_E, MAX_E = 2602000.0, 2605000.0
MIN_N, MAX_N = 1129000.0, 1133000.0
WIDTH_PX, HEIGHT_PX, CELL_M = 1500, 2000, 2.0


def main() -> None:
    coords = json.loads((ROOT / "config" / "world_coords.json").read_text(encoding="utf-8"))
    e0, n0 = float(coords["originLV95"]["E0"]), float(coords["originLV95"]["N0"])
    min_x, max_x = MIN_E - e0, MAX_E - e0
    min_z, max_z = -(MAX_N - n0), -(MIN_N - n0)

    with rasterio.open(PROTO_IN / "dtm_2m.tif") as s:
        dtm = s.read(1).astype(np.float32)
    with rasterio.open(PROTO_IN / "swissimage_2m.tif") as s:
        ortho = np.transpose(s.read([1, 2, 3]), (1, 2, 0)).astype(np.float32) / 255.0
    tlm_rgb = np.asarray(Image.open(PROTO_IN / "forest_mask_tlm_2m.png").convert("RGB"))
    tlm_any = (tlm_rgb[:, :, 0] > 127) | (tlm_rgb[:, :, 1] > 127)

    dz_dz, dz_dx = np.gradient(dtm, CELL_M)
    slope_deg = np.degrees(np.arctan(np.hypot(dz_dx, dz_dz))).astype(np.float32)

    rr, gg, bb = ortho[:, :, 0], ortho[:, :, 1], ortho[:, :, 2]
    chroma = np.maximum(np.maximum(rr, gg), bb) - np.minimum(np.minimum(rr, gg), bb)
    bare_rock = (chroma < 0.10) & ((gg - 0.5 * (rr + bb)) < 0.015) & (~tlm_any) & (slope_deg >= 32.0)

    # Load existing cliff buttress vertices
    cliff_bin = (PROTO_OUT / "prototype_cliffs.bin").read_bytes()
    vc = int(np.frombuffer(cliff_bin, dtype=np.uint32, count=1)[0])
    cliff_pts = np.frombuffer(cliff_bin, dtype=np.float32, offset=8, count=vc * 3).reshape(-1, 3)
    cliff_xz = cliff_pts[::4, [0, 2]]  # subsample 1 row per spine station

    features = json.loads((TIER1 / "features_local.json").read_text(encoding="utf-8"))
    widths_data = json.loads((TIER1 / "piste_widths.json").read_text(encoding="utf-8"))
    outline_ids = set(widths_data.get("polygonOutlineIds") or [])

    results = []
    for p in features.get("pistes", []):
        if p.get("pisteType") != "downhill" or p.get("id") in outline_ids:
            continue
        pts = p.get("pointsLocal") or []
        in_pts = [q for q in pts if min_x <= q[0] <= max_x and min_z <= q[2] <= max_z]
        if len(in_pts) < 5:
            continue

        slopes = []
        rock_hits = 0
        forest_hits = 0
        min_cliff_d = 999.0
        close_cliff_pts = 0
        sample_step = max(1, len(in_pts) // 40)
        sampled = in_pts[::sample_step]
        for q in sampled:
            px, pz = q[0], q[2]
            c = max(12, min(WIDTH_PX - 13, int((px - min_x) / CELL_M)))
            r = max(12, min(HEIGHT_PX - 13, int((pz - min_z) / CELL_M)))
            slopes.append(float(slope_deg[r, c]))
            # 24 m half-box sample around piste
            if np.any(bare_rock[r - 12 : r + 13, c - 12 : c + 13]):
                rock_hits += 1
            if np.any(tlm_any[r - 12 : r + 13, c - 12 : c + 13]):
                forest_hits += 1
            d2 = np.min((cliff_xz[:, 0] - px) ** 2 + (cliff_xz[:, 1] - pz) ** 2)
            d = float(math.sqrt(d2))
            if d < min_cliff_d:
                min_cliff_d = d
            if d < 18.0:
                close_cliff_pts += 1

        issues = []
        if close_cliff_pts > 0:
            issues.append("cliff_too_close_lt18m")
        if max(slopes) >= 36.0:
            issues.append("steep_adjacent_terrain")
        if rock_hits / len(sampled) >= 0.15:
            issues.append("exposed_rock_adjacent")
        if forest_hits / len(sampled) >= 0.45:
            issues.append("dense_forest_corridor")

        results.append({
            "id": p.get("id"),
            "name": p.get("name"),
            "difficulty": p.get("difficulty"),
            "vertsInCorridor": len(in_pts),
            "medianSlopeDeg": round(float(np.median(slopes)), 1),
            "maxSlopeDeg": round(float(max(slopes)), 1),
            "adjacentRockPct": round(rock_hits / len(sampled) * 100.0, 1),
            "adjacentForestPct": round(forest_hits / len(sampled) * 100.0, 1),
            "minCliffDistM": round(min_cliff_d, 1),
            "closeCliffHits": close_cliff_pts,
            "flags": issues,
        })

    results.sort(key=lambda x: (x["minCliffDistM"], -x["adjacentRockPct"]))
    OUT_JSON.write_text(json.dumps({"corridorPisteCount": len(results), "pistes": results}, indent=2), encoding="utf-8")
    print(f"Audited {len(results)} downhill pistes in prototype corridor.")
    print("Top 10 closest to cliff buttresses / steep rock:")
    for r in results[:10]:
        print(f"  {r['id']} ({r['name'] or 'unnamed'}, {r['difficulty']}): minCliff={r['minCliffDistM']}m, close={r['closeCliffHits']}, rock={r['adjacentRockPct']}%, forest={r['adjacentForestPct']}%, maxSlope={r['maxSlopeDeg']}°")


if __name__ == "__main__":
    main()
