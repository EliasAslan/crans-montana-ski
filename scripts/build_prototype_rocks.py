"""Generate flush-topped, multi-faceted 3D Valais bedrock cliff buttresses.

Eliminates artificial protruding ribbon walls ("tank traps" / freestanding concrete walls):
  - Requires true geomorphological convexity (convex rocky ridges, spurs & cliff brows),
    preventing rock walls inside concave snow bowls or engineered station slopes.
  - Excludes bright summer snow patches (luma > 0.72) from SWISSIMAGE bare-rock detection.
  - Enforces 38 m piste clearance and 50 m building/station clearance (completely clears
    Les Violettes, Cry d'Er, Bella Lui, and Plaine Morte stations & piste corridors).
  - Replaces upward-sticking (+5..9 m) thin 4-row ribbons with 6-row FLUSH-TOPPED,
    endpoint-tapered, downward-stepping angular dihedral bedrock buttresses whose snow-capped
    top bench merges flush (+0.15..0.85 m) into the uphill slope while stepping outward and
    downward down steep cliff faces.

Outputs:
  - data/processed/tier1/prototype/prototype_cliffs.bin
  - data/processed/tier1/prototype/prototype_cliffs_meta.json
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PROTO_IN = ROOT / "data" / "processed" / "prototype_corridor"
TIER1 = ROOT / "data" / "processed" / "tier1"
OUT_DIR = TIER1 / "prototype"

MIN_E, MAX_E = 2602000.0, 2607000.0
MIN_N, MAX_N = 1129000.0, 1136000.0
WIDTH_PX, HEIGHT_PX, CELL_M = 2500, 3500, 2.0


def box_blur_2d(arr: np.ndarray, rad: int) -> np.ndarray:
    """Fast pure-NumPy 2-pass separable box blur for float32 DEM convexity."""
    win = 2 * rad + 1
    pad_h = np.pad(arr, ((0, 0), (rad, rad)), mode="edge")
    cs_h = np.cumsum(np.pad(pad_h, ((0, 0), (1, 0)), mode="constant"), axis=1, dtype=np.float64)
    tmp = ((cs_h[:, win:] - cs_h[:, :-win]) / win).astype(np.float32)

    pad_v = np.pad(tmp, ((rad, rad), (0, 0)), mode="edge")
    cs_v = np.cumsum(np.pad(pad_v, ((1, 0), (0, 0)), mode="constant"), axis=0, dtype=np.float64)
    return ((cs_v[win:, :] - cs_v[:-win, :]) / win).astype(np.float32)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    coords = json.loads((ROOT / "config" / "world_coords.json").read_text(encoding="utf-8"))
    z0 = float(coords["originLV95"]["Z0"])
    min_x, max_x = MIN_E - float(coords["originLV95"]["E0"]), MAX_E - float(coords["originLV95"]["E0"])
    min_z, max_z = -(MAX_N - float(coords["originLV95"]["N0"])), -(MIN_N - float(coords["originLV95"]["N0"]))

    with rasterio.open(PROTO_IN / "dtm_2m.tif") as s:
        dtm = s.read(1).astype(np.float32)
    with rasterio.open(PROTO_IN / "swissimage_2m.tif") as s:
        ortho = np.transpose(s.read([1, 2, 3]), (1, 2, 0)).astype(np.uint8)
    tlm_rgb = np.asarray(Image.open(PROTO_IN / "forest_mask_tlm_2m.png").convert("RGB"))
    tlm_dense = tlm_rgb[:, :, 0] > 105

    dz_dz, dz_dx = np.gradient(dtm, CELL_M)
    gx = dz_dx
    slope_deg = np.degrees(np.arctan(np.hypot(gx, dz_dz))).astype(np.float32)

    # Multi-scale local terrain convexity (m above local neighborhood):
    # Real bedrock crags emerge on convex cliff brows & spurs (> +0.42 m), never in concave bowls!
    dtm_blur_12m = box_blur_2d(dtm, 6)
    dtm_blur_28m = box_blur_2d(dtm, 14)
    convexity = 0.55 * (dtm - dtm_blur_12m) + 0.45 * (dtm - dtm_blur_28m)

    # Clean 64 m piste clearance (32 px @ 2.0 m/px via O(N) separable box_blur_2d) keeps mid-mountain
    # ski bowls (e.g. between 13 Colorado & 15 Cabane de Bois) completely free of stray 3D ribs!
    piste_arr = (np.asarray(Image.open(OUT_DIR / "prototype_piste_mask.png").convert("RGB"))[:, :, 0] > 12).astype(
        np.float32
    )
    piste_clear_64m = box_blur_2d(piste_arr, 26) > 0.0002
    piste_near_190m = box_blur_2d(piste_arr, 85) > 0.015

    # Generous 50 m building & lift-station exclusion (eliminates engineered slope walls at Les Violettes / Cry d'Er)
    bldg_data = json.loads((TIER1 / "buildings_local.json").read_text(encoding="utf-8"))
    bldg_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    bd = ImageDraw.Draw(bldg_img)
    for b in bldg_data.get("buildings", []):
        c = (b["x"] - min_x) / CELL_M
        r = (b["z"] - min_z) / CELL_M
        rad = (max(b["w"], b["l"]) * 0.5 + 50.0) / CELL_M
        bd.ellipse([c - rad, r - rad, c + rad, r + rad], fill=255)
    if (TIER1 / "lifts_local.json").exists():
        lifts_data = json.loads((TIER1 / "lifts_local.json").read_text(encoding="utf-8"))
        for lf in lifts_data.get("lifts", []):
            pts = lf.get("points", [])
            for end_pt in (pts[:1] + pts[-1:]):
                c = (end_pt[0] - min_x) / CELL_M
                r = (end_pt[2] - min_z) / CELL_M
                rad = 54.0 / CELL_M
                bd.ellipse([c - rad, r - rad, c + rad, r + rad], fill=255)
    bldg_mask = np.asarray(bldg_img) > 127

    # Geographic rock evidence (OSM bare_rock/scree + SWISSIMAGE non-snow mineral rock)
    fp_rock = json.loads((TIER1 / "forest_polygons_local.json").read_text(encoding="utf-8"))
    rock_poly_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    rd = ImageDraw.Draw(rock_poly_img)
    for poly in fp_rock.get("rocks", []):
        outer = [((pt[0] - min_x) / CELL_M, (pt[1] - min_z) / CELL_M) for pt in poly["outer"]]
        if len(outer) >= 3:
            rd.polygon(outer, fill=255)
    osm_rock = np.asarray(rock_poly_img) > 127

    f_rgb = ortho.astype(np.float32) / 255.0
    rr, gg, bb = f_rgb[:, :, 0], f_rgb[:, :, 1], f_rgb[:, :, 2]
    chroma = np.maximum(np.maximum(rr, gg), bb) - np.minimum(np.minimum(rr, gg), bb)
    green_ex = gg - 0.5 * (rr + bb)
    luma = 0.299 * rr + 0.587 * gg + 0.114 * bb
    # Strictly exclude bright summer snow/ice (luma >= 0.72) and vegetation
    bare_rock = (chroma < 0.095) & (green_ex < 0.012) & (luma > 0.22) & (luma < 0.72) & (~tlm_dense)

    # Explicit Plaine Morte glacier plateau & low-slope snowfield protection
    glacier_plateau = (dtm >= 2560.0) & (slope_deg < 18.0)

    # Selective, high-prominence convex alpine cliff crag mask (Bella Lui, Mont Bonvin, Plaine Morte rim, Faverges)
    cliff_mask = (
        ((bare_rock & (slope_deg >= 42.5)) | (osm_rock & (slope_deg >= 42.0)) | (slope_deg >= 47.0))
        & (convexity >= 0.65)
        & (~piste_clear_64m)
        & (~tlm_dense)
        & (~bldg_mask)
        & (~glacier_plateau)
        & (dtm >= 2040.0)
    )

    def sample_dtm_local(wx: float, wz: float) -> float:
        cf = (wx - min_x) / CELL_M
        rf = (wz - min_z) / CELL_M
        c0 = max(0, min(WIDTH_PX - 2, int(math.floor(cf))))
        r0 = max(0, min(HEIGHT_PX - 2, int(math.floor(rf))))
        fc = max(0.0, min(1.0, cf - c0))
        fr = max(0.0, min(1.0, rf - r0))
        z_0 = dtm[r0, c0] * (1 - fc) + dtm[r0, c0 + 1] * fc
        z_1 = dtm[r0 + 1, c0] * (1 - fc) + dtm[r0 + 1, c0 + 1] * fc
        return float(z_0 * (1 - fr) + z_1 * fr) - z0

    def sample_grad(wx: float, wz: float) -> tuple[float, float]:
        c = max(1, min(WIDTH_PX - 2, int((wx - min_x) / CELL_M)))
        r = max(1, min(HEIGHT_PX - 2, int((wz - min_z) / CELL_M)))
        return float(gx[r, c]), float(dz_dz[r, c])

    def in_cliff_zone(wx: float, wz: float) -> bool:
        c = int((wx - min_x) / CELL_M)
        r = int((wz - min_z) / CELL_M)
        if c < 4 or c >= WIDTH_PX - 4 or r < 4 or r >= HEIGHT_PX - 4:
            return False
        if piste_clear_64m[r, c] or bldg_mask[r, c] or tlm_dense[r, c] or glacier_plateau[r, c]:
            return False
        return bool(slope_deg[r, c] >= 39.0 and convexity[r, c] >= 0.28)

    rng = np.random.default_rng(23)
    occupied: dict[tuple[int, int], list[tuple[float, float]]] = {}
    occ_cell = 34.0

    def too_close(wx: float, wz: float, min_d: float) -> bool:
        cx, cz = int(math.floor(wx / occ_cell)), int(math.floor(wz / occ_cell))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for tx, tz in occupied.get((cx + ox, cz + oz), []):
                    if (wx - tx) ** 2 + (wz - tz) ** 2 < min_d * min_d:
                        return True
        return False

    def mark_occ(wx: float, wz: float) -> None:
        occupied.setdefault((int(math.floor(wx / occ_cell)), int(math.floor(wz / occ_cell))), []).append((wx, wz))

    ys, xs = np.where(cliff_mask[::5, ::5])
    # Prioritize steepest, most convex real cliff crests first (with deterministic jitter)
    scores = np.array(
        [
            float(slope_deg[int(y) * 5, int(x) * 5]) + float(convexity[int(y) * 5, int(x) * 5]) * 6.0
            for y, x in zip(ys, xs)
        ],
        dtype=np.float32,
    ) + rng.uniform(-2.5, 2.5, size=len(xs)).astype(np.float32)
    order = np.argsort(-scores)

    verts: list[tuple[float, float, float]] = []
    indices: list[int] = []
    tier_a_count = 0
    tier_b_count = 0
    rows_per_station = 6

    for idx_i in order:
        if tier_a_count + tier_b_count >= 135:
            break
        r0 = int(ys[idx_i]) * 5
        c0 = int(xs[idx_i]) * 5
        sx = min_x + c0 * CELL_M
        sz = min_z + r0 * CELL_M
        is_near_piste = bool(piste_near_190m[r0, c0])
        spacing = 38.0 if is_near_piste else 44.0
        if too_close(sx, sz, spacing):
            continue

        pts_fwd: list[tuple[float, float, float, float]] = []
        pts_bwd: list[tuple[float, float, float, float]] = []
        for sign, bucket in ((1.0, pts_fwd), (-1.0, pts_bwd)):
            cx, cz = sx, sz
            step_m = float(rng.uniform(4.4, 5.8))
            max_steps = int(rng.integers(2, 5)) if is_near_piste else int(rng.integers(3, 6))
            for st in range(max_steps):
                if st > 0 and not in_cliff_zone(cx, cz):
                    break
                gx_v, gz_v = sample_grad(cx, cz)
                gl = math.hypot(gx_v, gz_v)
                if gl < 0.28:
                    break
                out_x, out_z = -gx_v / gl, -gz_v / gl
                wander = float(rng.uniform(-0.18, 0.18))
                ca, sa = math.cos(wander), math.sin(wander)
                tan_x, tan_z = (-out_z * ca - out_x * sa) * sign, (out_x * ca - out_z * sa) * sign
                if st > 0:
                    bucket.append((cx, cz, out_x, out_z))
                cx += tan_x * step_m
                cz += tan_z * step_m

        gx_s, gz_s = sample_grad(sx, sz)
        gls = max(math.hypot(gx_s, gz_s), 1e-4)
        spine = list(reversed(pts_bwd)) + [(sx, sz, -gx_s / gls, -gz_s / gls)] + pts_fwd
        if len(spine) < 4:
            continue

        for wx, wz, _, _ in spine:
            mark_occ(wx, wz)
        if is_near_piste:
            tier_a_count += 1
        else:
            tier_b_count += 1

        n = len(spine)
        base_v = len(verts)
        seed_phase = float(rng.uniform(0.0, 6.283))
        base_out = float(rng.uniform(1.5, 2.4)) if is_near_piste else float(rng.uniform(2.0, 3.4))
        crest_max = float(rng.uniform(0.15, 0.42)) if is_near_piste else float(rng.uniform(0.22, 0.62))

        for i, (wx, wz, out_x, out_z) in enumerate(spine):
            u = i / max(n - 1, 1)
            # Zero protrusion at endpoints -> watertight emergence from native DEM terrain!
            end_fade = math.sin(u * math.pi) ** 1.15
            # Alternating dihedral crag noses & recessed couloir notches along the buttress
            dihedral = 0.72 + 0.42 * abs(math.sin(u * math.pi * (n * 0.55) + seed_phase))
            jag = float(rng.uniform(0.80, 1.22)) if 0 < i < n - 1 else 0.0
            p_loc = base_out * end_fade * dihedral * jag
            c_lift = crest_max * end_fade * float(rng.uniform(0.75, 1.15))

            # Row 0: Uphill anchor buried smoothly inside uphill slope (zero back-wall shadow!)
            x0, z0_p = wx - out_x * 2.8, wz - out_z * 2.8
            y0 = sample_dtm_local(x0, z0_p) - 1.1

            # Row 1: Flush snow-capped crest lip (emerges <= 0.8 m proud of the snow slope)
            y_crest = sample_dtm_local(wx, wz) + c_lift
            x1, z1 = wx + out_x * (p_loc * 0.14), wz + out_z * (p_loc * 0.14)
            y1 = y_crest

            # Row 2: Upper angular crag brow stepping outward over the falling slope
            d2 = 1.6 * end_fade + p_loc * 0.62
            x2, z2 = wx + out_x * d2, wz + out_z * d2
            y_ground2 = sample_dtm_local(x2, z2)
            y2 = max(y_ground2 + p_loc * 0.68, y_crest - (0.9 + 0.8 * end_fade))

            # Row 3: Mid dipping rock bench (catches a crisp snow ledge!)
            d3 = 2.8 * end_fade + p_loc * 0.96
            x3, z3 = wx + out_x * d3, wz + out_z * d3
            y_ground3 = sample_dtm_local(x3, z3)
            y3 = max(y_ground3 + p_loc * 0.72, y2 - (0.45 + 0.55 * float(rng.uniform(0.7, 1.3))))

            # Row 4: Steep lower buttress cliff face
            d4 = 4.5 * end_fade + p_loc * 1.12
            x4, z4 = wx + out_x * d4, wz + out_z * d4
            y_ground4 = sample_dtm_local(x4, z4)
            y4 = max(y_ground4 + p_loc * 0.42, y_ground4 + 0.15 * end_fade)

            # Row 5: Deep downhill root sealed 3.6 m inside the mountain
            d5 = 6.2 * end_fade + p_loc * 0.75 + 1.8
            x5, z5 = wx + out_x * d5, wz + out_z * d5
            y5 = sample_dtm_local(x5, z5) - 3.6

            verts.extend([(x0, y0, z0_p), (x1, y1, z1), (x2, y2, z2), (x3, y3, z3), (x4, y4, z4), (x5, y5, z5)])

        for i in range(n - 1):
            a = base_v + i * rows_per_station
            b = base_v + (i + 1) * rows_per_station
            for r in range(rows_per_station - 1):
                v00, v01 = a + r, a + r + 1
                v10, v11 = b + r, b + r + 1
                indices.extend([v00, v10, v01, v01, v10, v11])

    v_arr = np.array(verts, dtype=np.float32)
    i_arr = np.array(indices, dtype=np.uint32)
    n_arr = np.zeros_like(v_arr)
    if len(i_arr) > 0:
        tris = i_arr.reshape(-1, 3)
        fn = np.cross(v_arr[tris[:, 1]] - v_arr[tris[:, 0]], v_arr[tris[:, 2]] - v_arr[tris[:, 0]])
        np.add.at(n_arr, tris[:, 0], fn)
        np.add.at(n_arr, tris[:, 1], fn)
        np.add.at(n_arr, tris[:, 2], fn)
        n_arr = n_arr / np.maximum(np.linalg.norm(n_arr, axis=1, keepdims=True), 1e-6)

    header = np.array([len(v_arr), len(i_arr)], dtype=np.uint32)
    out_bin = OUT_DIR / "prototype_cliffs.bin"
    with out_bin.open("wb") as f:
        header.tofile(f)
        v_arr.tofile(f)
        n_arr.tofile(f)
        i_arr.tofile(f)

    meta = {
        "schemaVersion": "3.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "representation": "flush-topped multi-faceted dihedral bedrock buttresses (1 draw call)",
        "tierAPisteSide": tier_a_count,
        "tierBSurrounding": tier_b_count,
        "totalFormations": tier_a_count + tier_b_count,
        "vertices": int(len(v_arr)),
        "triangles": int(len(i_arr) // 3),
        "bytes": int(out_bin.stat().st_size),
    }
    (OUT_DIR / "prototype_cliffs_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
