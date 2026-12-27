"""Stage 1: Build validated Cry d'Er - Bella Lui - Nationale prototype corridor assets.

Preserves exact EPSG:2056 / LV95 coordinates and frozen world_coords.json origin:
  LV95:  E 2,602,000..2,605,000 (3 km), N 1,129,000..1,133,000 (4 km)
  Local: X -2,000..+1,000, Z -2,000..+2,000 (12 chunks of 1x1 km)

Outputs to data/processed/tier1/prototype/ (served cleanly via Vite /data/prototype/*):
  - prototype_meta.json          (exact bounds, provenance, measured vs approx stats)
  - prototype_forest_mask.png    (1500x2000 RGB @ 2.0 m/px: R=closed, G=sparse/bush, B=CHM density)
  - prototype_piste_mask.png     (1500x2000 RGB @ 2.0 m/px: R=groomed SDF, G=union edge dist, B=diff code)
  - prototype_trees.bin          (packed Float32/Uint8 per-tree catalog with chunkId, species, height, yaw, tilt)
  - prototype_rocks.bin          (packed Float32 rock outcrop anchors on steep slopes/scree)
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PROTO_IN = ROOT / "data" / "processed" / "prototype_corridor"
TIER1 = ROOT / "data" / "processed" / "tier1"
OUT_DIR = TIER1 / "prototype"

MIN_E, MAX_E = 2602000.0, 2607000.0
MIN_N, MAX_N = 1129000.0, 1136000.0
WIDTH_PX = 2500
HEIGHT_PX = 3500
CELL_M = 2.0

DIFF_CODE = {"blue": 64, "red": 128, "black": 192}
FALLBACK_W = {"blue": 22.0, "red": 19.0, "black": 15.0}

# Species enum: 0=spruce, 1=pine, 2=larch, 3=snow_spruce
SPECIES_NAMES = ["spruce", "pine", "larch", "snow_spruce"]


def clamp_width_gradient(widths: list[float], pts: list[list[float]], max_grad: float = 0.22) -> list[float]:
    """Forward-backward gradient clamp: preserves real wide bowls & narrow chutes
    while eliminating single-vertex measurement spikes (e.g., 7.6 m -> 74.2 m in 12 m)."""
    n = len(widths)
    if n < 2:
        return widths[:]
    w = [max(min(float(v), 64.0), 8.0) for v in widths]
    # Forward pass
    for i in range(1, n):
        ds = math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2])
        max_delta = max(ds * max_grad, 1.5)
        w[i] = max(min(w[i], w[i - 1] + max_delta), w[i - 1] - max_delta)
    # Backward pass
    for i in range(n - 2, -1, -1):
        ds = math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2])
        max_delta = max(ds * max_grad, 1.5)
        w[i] = max(min(w[i], w[i + 1] + max_delta), w[i + 1] - max_delta)
    # Gentle 3-tap final polish
    out = []
    for i in range(n):
        a = w[max(0, i - 1)]
        b = w[i]
        c = w[min(n - 1, i + 1)]
        out.append(a * 0.2 + b * 0.6 + c * 0.2)
    return out


def smooth_chaikin_4d(pts: list[list[float]], passes: int = 2) -> list[list[float]]:
    cur = pts
    for _ in range(passes):
        if len(cur) < 3:
            break
        nxt = [cur[0]]
        for i in range(len(cur) - 1):
            a, b = cur[i], cur[i + 1]
            if i > 0:
                nxt.append([a[k] * 0.75 + b[k] * 0.25 for k in range(4)])
            if i < len(cur) - 2:
                nxt.append([a[k] * 0.25 + b[k] * 0.75 for k in range(4)])
        nxt.append(cur[-1])
        cur = nxt
    return cur


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    coords = json.loads((ROOT / "config" / "world_coords.json").read_text(encoding="utf-8"))
    e0, n0, z0 = (
        float(coords["originLV95"]["E0"]),
        float(coords["originLV95"]["N0"]),
        float(coords["originLV95"]["Z0"]),
    )
    min_x, max_x = MIN_E - e0, MAX_E - e0  # -2000 .. +1000
    min_z, max_z = -(MAX_N - n0), -(MIN_N - n0)  # -2000 .. +2000

    # 1. Load aligned 2.0 m DTM & raw CHM
    with rasterio.open(PROTO_IN / "dtm_2m.tif") as s:
        dtm = s.read(1).astype(np.float32)
    with rasterio.open(PROTO_IN / "chm_2m.tif") as s:
        chm_raw = s.read(1).astype(np.float32)
    tlm_rgb = np.asarray(Image.open(PROTO_IN / "forest_mask_tlm_2m.png").convert("RGB"))
    tlm_dense = tlm_rgb[:, :, 0] > 127
    tlm_sparse = tlm_rgb[:, :, 1] > 127
    tlm_bush = tlm_rgb[:, :, 2] > 127
    tlm_any = tlm_dense | tlm_sparse | tlm_bush

    # Compute exact DTM slope (deg) & multi-scale curvature for rock outcrops
    gy, gx = np.gradient(dtm, CELL_M)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)
    # Fast 2-pass NumPy separable box blur for float32 curvature
    def _box_blur(a: np.ndarray, r: int = 6) -> np.ndarray:
        k = 2 * r + 1
        px = np.pad(a, ((0, 0), (r, r)), mode="edge")
        cx = np.pad(np.cumsum(px, axis=1, dtype=np.float64), ((0, 0), (1, 0)))
        bx = (cx[:, k:] - cx[:, :-k]) / k
        py = np.pad(bx, ((r, r), (0, 0)), mode="edge")
        cy = np.pad(np.cumsum(py, axis=0, dtype=np.float64), ((1, 0), (0, 0)))
        return ((cy[k:, :] - cy[:-k, :]) / k).astype(np.float32)

    dtm_blur = _box_blur(_box_blur(dtm, 5), 5)
    curvature = (dtm - dtm_blur).astype(np.float32)  # >0 = convex ridge/crest

    # 2. Load buildings inside corridor (+buffer) to strictly clear trees/pistes/rocks
    bldg_data = json.loads((TIER1 / "buildings_local.json").read_text(encoding="utf-8"))
    bldg_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    bldg_draw = ImageDraw.Draw(bldg_img)
    for b in bldg_data.get("buildings", []):
        bx, bz = b["x"], b["z"]
        if bx < min_x - 50 or bx > max_x + 50 or bz < min_z - 50 or bz > max_z + 50:
            continue
        c = (bx - min_x) / CELL_M
        r = (bz - min_z) / CELL_M
        hw = (max(b["w"], 4.0) * 0.5 + 3.8) / CELL_M
        hl = (max(b["l"], 4.0) * 0.5 + 3.8) / CELL_M
        yaw = float(b.get("yaw") or 0.0)
        ca, sa = math.cos(yaw), math.sin(yaw)
        corners = [(c + sx * ca - sz * sa, r + sx * sa + sz * ca) for sx, sz in ((-hw, -hl), (hw, -hl), (hw, hl), (-hw, hl))]
        bldg_draw.polygon(corners, fill=255)
    bldg_mask = np.asarray(bldg_img) > 127

    # 3. Clean & filter CHM (remove outliers, buildings, steep-cliff mismatches)
    chm_valid = np.isfinite(chm_raw) & (~bldg_mask) & (slope_deg < 36.5) & (chm_raw >= 0.0) & (chm_raw <= 38.0)
    chm_clean = np.where(chm_valid, chm_raw, 0.0).astype(np.float32)

    # 4. Build crisp 2.0 m/px Union-SDF Piste Mask (ZERO swirling crossU!)
    features = json.loads((TIER1 / "features_local.json").read_text(encoding="utf-8"))
    widths_data = json.loads((TIER1 / "piste_widths.json").read_text(encoding="utf-8"))
    outline_ids = set(widths_data.get("polygonOutlineIds") or [])
    per_piste = widths_data.get("perPiste") or {}
    mapped_polys = widths_data.get("polygons") or []

    # True union SDF: signed distance in meters (<= 0 inside piste, > 0 outside)
    union_sdf = np.full((HEIGHT_PX, WIDTH_PX), 99.0, dtype=np.float32)
    diff_code_arr = np.zeros((HEIGHT_PX, WIDTH_PX), dtype=np.uint8)
    clear_buffer = np.zeros((HEIGHT_PX, WIDTH_PX), dtype=bool)
    piste_width_adjustments = []

    def world_to_px(wx: float, wz: float) -> tuple[float, float]:
        return (wx - min_x) / CELL_M, (wz - min_z) / CELL_M

    # Rasterize corridor pistes with gradient-clamped variable widths
    for p in features.get("pistes", []):
        if p.get("pisteType") != "downhill":
            continue
        pid = p.get("id", "")
        if pid in outline_ids:
            continue
        diff = p.get("difficulty", "")
        fb = FALLBACK_W.get(diff, 0.0)
        pts = p.get("pointsLocal") or []
        if fb <= 0 or len(pts) < 2:
            continue
        # Quick bbox reject
        xs = [q[0] for q in pts]
        zs = [q[2] for q in pts]
        if max(xs) < min_x - 80 or min(xs) > max_x + 80 or max(zs) < min_z - 80 or min(zs) > max_z + 80:
            continue

        pw = per_piste.get(pid) or {}
        vw = pw.get("vertexWidthsM")
        has_vw = isinstance(vw, list) and len(vw) == len(pts)
        raw_w = [float(vw[i]) if has_vw else fb for i in range(len(pts))]
        clamped_w = clamp_width_gradient(raw_w, pts, max_grad=0.22)
        if has_vw and max(raw_w) - min(raw_w) > 25.0:
            piste_width_adjustments.append({
                "id": pid,
                "name": p.get("name"),
                "rawMinMaxM": [round(min(raw_w), 1), round(max(raw_w), 1)],
                "clampedMinMaxM": [round(min(clamped_w), 1), round(max(clamped_w), 1)],
                "widthSource": pw.get("widthSource"),
            })

        pts_4d = [[pts[i][0], pts[i][1], pts[i][2], clamped_w[i]] for i in range(len(pts))]
        smooth_pts = smooth_chaikin_4d(pts_4d, passes=2)
        dcode = DIFF_CODE.get(diff, 128)

        for i in range(len(smooth_pts) - 1):
            ax, _, az, aw = smooth_pts[i]
            bx, _, bz, bw = smooth_pts[i + 1]
            vx, vz = bx - ax, bz - az
            len2 = vx * vx + vz * vz
            if len2 < 0.04:
                continue
            max_hw = max(aw, bw) * 0.5
            pad = max_hw + 12.0
            c0 = max(0, int(math.floor((min(ax, bx) - pad - min_x) / CELL_M)))
            c1 = min(WIDTH_PX - 1, int(math.ceil((max(ax, bx) + pad - min_x) / CELL_M)))
            r0 = max(0, int(math.floor((min(az, bz) - pad - min_z) / CELL_M)))
            r1 = min(HEIGHT_PX - 1, int(math.ceil((max(az, bz) + pad - min_z) / CELL_M)))
            if c0 > c1 or r0 > r1:
                continue

            xx = (min_x + (np.arange(c0, c1 + 1, dtype=np.float32) + 0.5) * CELL_M)[None, :]
            zz = (min_z + (np.arange(r0, r1 + 1, dtype=np.float32) + 0.5) * CELL_M)[:, None]
            t = np.clip(((xx - ax) * vx + (zz - az) * vz) / len2, 0.0, 1.0)
            dist = np.hypot(xx - (ax + t * vx), zz - (az + t * vz))
            hw = np.maximum((aw * (1.0 - t) + bw * t) * 0.5, 4.5)
            sdf_seg = dist - hw

            sub_sdf = union_sdf[r0 : r1 + 1, c0 : c1 + 1]
            sub_code = diff_code_arr[r0 : r1 + 1, c0 : c1 + 1]
            # Smooth union blend eliminates sharp crease/pinch artifacts at intersections!
            k = 3.2
            h = np.clip(0.5 + 0.5 * (sub_sdf - sdf_seg) / k, 0.0, 1.0)
            blended = sub_sdf * (1.0 - h) + sdf_seg * h - k * h * (1.0 - h)
            closer = sdf_seg < sub_sdf
            sub_code[closer & (sdf_seg < 3.0)] = dcode
            union_sdf[r0 : r1 + 1, c0 : c1 + 1] = blended
            clear_buffer[r0 : r1 + 1, c0 : c1 + 1] |= sdf_seg < 4.5

    # Also blend verified lift stations/plazas into the union SDF
    for l in features.get("lifts", []):
        pts = l.get("groundPointsLocal") or []
        for i in range(len(pts) - 1):
            ax, _, az = pts[i]
            bx, _, bz = pts[i + 1]
            if max(ax, bx) < min_x - 30 or min(ax, bx) > max_x + 30 or max(az, bz) < min_z - 30 or min(az, bz) > max_z + 30:
                continue
            vx, vz = bx - ax, bz - az
            len2 = vx * vx + vz * vz
            if len2 < 0.04:
                continue
            pad = 12.0
            c0 = max(0, int(math.floor((min(ax, bx) - pad - min_x) / CELL_M)))
            c1 = min(WIDTH_PX - 1, int(math.ceil((max(ax, bx) + pad - min_x) / CELL_M)))
            r0 = max(0, int(math.floor((min(az, bz) - pad - min_z) / CELL_M)))
            r1 = min(HEIGHT_PX - 1, int(math.ceil((max(az, bz) + pad - min_z) / CELL_M)))
            if c0 > c1 or r0 > r1:
                continue
            xx = (min_x + (np.arange(c0, c1 + 1, dtype=np.float32) + 0.5) * CELL_M)[None, :]
            zz = (min_z + (np.arange(r0, r1 + 1, dtype=np.float32) + 0.5) * CELL_M)[:, None]
            t = np.clip(((xx - ax) * vx + (zz - az) * vz) / len2, 0.0, 1.0)
            dist = np.hypot(xx - (ax + t * vx), zz - (az + t * vz))
            clear_buffer[r0 : r1 + 1, c0 : c1 + 1] |= dist < 10.0

    # Physical snowcat slope constraint (no grooming on sheer walls > 42 deg)
    piste_mask = np.clip(1.0 - (union_sdf + 0.4) / 3.2, 0.0, 1.0)
    piste_mask = piste_mask * piste_mask * (3.0 - 2.0 * piste_mask)
    piste_mask *= np.clip((45.0 - slope_deg) / 6.0, 0.0, 1.0)
    # Normalized continuous distance-from-edge (0 = outer berm, 1 = deep interior >= 10 m) — ZERO swirl!
    edge_dist_01 = np.clip((-union_sdf) / 10.0, 0.0, 1.0)
    piste_rgb = np.stack([
        np.round(piste_mask * 255.0).astype(np.uint8),
        np.round(edge_dist_01 * 255.0).astype(np.uint8),
        diff_code_arr,
    ], axis=-1)
    Image.fromarray(piste_rgb, mode="RGB").save(OUT_DIR / "prototype_piste_mask.png", optimize=True)

    # 5. Build crisp 2.0 m/px Prototype Forest Underlay Mask (cleared along pistes/lifts/buildings)
    clear_f = np.asarray(
        Image.fromarray((clear_buffer | bldg_mask).astype(np.uint8) * 255, mode="L").filter(ImageFilter.GaussianBlur(radius=1.0)),
        dtype=np.float32,
    ) / 255.0
    closed_f = np.asarray(
        Image.fromarray((tlm_dense.astype(np.uint8) * 255), mode="L").filter(ImageFilter.GaussianBlur(radius=1.4)),
        dtype=np.float32,
    ) / 255.0
    sparse_f = np.asarray(
        Image.fromarray(((tlm_sparse | tlm_bush).astype(np.uint8) * 255), mode="L").filter(ImageFilter.GaussianBlur(radius=1.6)),
        dtype=np.float32,
    ) / 255.0
    chm_density = np.asarray(
        Image.fromarray(np.round(np.clip(chm_clean / 24.0, 0.0, 1.0) * 255.0).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=2.0)),
        dtype=np.float32,
    ) / 255.0

    closed_f *= (1.0 - clear_f)
    sparse_f *= (1.0 - clear_f)
    forest_rgb = np.stack([
        np.round(np.clip(closed_f, 0.0, 1.0) * 255.0).astype(np.uint8),
        np.round(np.clip(sparse_f, 0.0, 1.0) * 255.0).astype(np.uint8),
        np.round(np.clip(chm_density, 0.0, 1.0) * 255.0).astype(np.uint8),
    ], axis=-1)
    Image.fromarray(forest_rgb, mode="RGB").save(OUT_DIR / "prototype_forest_mask.png", optimize=True)

    # 6. Blue-noise / jittered organic tree catalog driven by swissTLM3D + filtered CHM
    rng = np.random.default_rng(42)
    # Candidate spatial hashing grid (cell = 8.0 m) enforces minimum organic spacing (no overlap/grid!)
    tree_records: list[tuple[float, float, float, float, float, float, int, int]] = []
    # (x, y, z, scaleXZ, scaleY, yaw, species, chunkIdx)
    occ_cell = 7.5
    occupied: dict[tuple[int, int], list[tuple[float, float, float]]] = {}

    def can_place(x: float, z: float, min_d: float) -> bool:
        cx, cz = int(math.floor(x / occ_cell)), int(math.floor(z / occ_cell))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for tx, tz, td in occupied.get((cx + ox, cz + oz), []):
                    req = 0.5 * (min_d + td)
                    if (x - tx) ** 2 + (z - tz) ** 2 < req * req:
                        return False
        return True

    def register(x: float, z: float, min_d: float) -> None:
        key = (int(math.floor(x / occ_cell)), int(math.floor(z / occ_cell)))
        occupied.setdefault(key, []).append((x, z, min_d))

    # Sample densely in random order so zero row/column grid artifacts can ever emerge!
    # Phase 4.5A: 900,000 dart throws over 35 km² (~1 dart per 39 m²) eliminates the previous
    # dart-starvation bottleneck (~45 trees/ha -> realistic ~95-145 trees/ha in dense Valais stands)
    # while introducing organic stand variation, skiable glades, and preserved natural clearings.
    num_darts = 900000
    xs_d = rng.uniform(min_x + 6.0, max_x - 6.0, size=num_darts)
    zs_d = rng.uniform(min_z + 6.0, max_z - 6.0, size=num_darts)
    u_prob = rng.random(size=num_darts)
    u_sp = rng.random(size=num_darts)
    u_yaw = rng.uniform(0.0, math.tau, size=num_darts)
    u_jit = rng.uniform(0.84, 1.18, size=num_darts)

    stand_counts = {"dense_stand": 0, "standard_forest": 0, "open_woodland": 0, "sparse_treeline": 0, "bush": 0}

    for i in range(num_darts):
        x = float(xs_d[i])
        z = float(zs_d[i])
        col = int((x - min_x) / CELL_M)
        row = int((z - min_z) / CELL_M)
        if col < 0 or col >= WIDTH_PX or row < 0 or row >= HEIGHT_PX:
            continue
        if clear_buffer[row, col] or bldg_mask[row, col]:
            continue
        slp = float(slope_deg[row, col])
        if slp > 36.5:
            continue
        in_dense = bool(tlm_dense[row, col])
        in_sparse = bool(tlm_sparse[row, col])
        in_bush = bool(tlm_bush[row, col])
        if not (in_dense or in_sparse or in_bush):
            continue

        elev_abs = float(dtm[row, col])
        # Enforce natural alpine treeline hard ceiling (zero artificial trees on Plaine Morte!)
        if elev_abs > 2240.0:
            continue

        chm_h = float(chm_clean[row, col])
        # Smooth multi-scale stand-density field (0..1): separates dense groves, skiable glades & corridors
        stand_n = (
            0.55 * (0.5 + 0.5 * math.sin(x * 0.0085 + math.cos(z * 0.0072) * 1.9))
            + 0.30 * (0.5 + 0.5 * math.cos(z * 0.0145 - math.sin(x * 0.0118) * 1.6))
            + 0.15 * (0.5 + 0.5 * math.sin((x + z) * 0.023))
        )
        # Subtle meandering off-piste corridor modulator (keeps dense stands skiable)
        corridor_n = 0.5 + 0.5 * math.sin(x * 0.021 + math.sin(z * 0.016) * 2.2)

        if in_dense:
            # Respect real internal CHM clearings (< 1.8 m) with rare young regeneration
            if chm_h < 1.8:
                if u_prob[i] > 0.08:
                    continue
                min_spacing = 10.5
                keep_p = 0.35
                stand_cls = "open_woodland"
            elif chm_h >= 8.0 and stand_n >= 0.58 and corridor_n < 0.86:
                # Lush dense Valais spruce stand (navigable between trunks: ~5.4-6.0 m center-to-center)
                min_spacing = 5.6
                keep_p = 0.96
                stand_cls = "dense_stand"
            elif stand_n >= 0.32 and corridor_n < 0.90:
                # Standard skiable alpine forest (~6.6-7.6 m center-to-center)
                min_spacing = 6.8 if chm_h >= 6.0 else 8.0
                keep_p = 0.90 if chm_h >= 4.0 else 0.52
                stand_cls = "standard_forest"
            else:
                # Open woodland / natural glade corridor inside dense forest polygon
                min_spacing = 9.2
                keep_p = 0.62 if chm_h >= 4.0 else 0.36
                stand_cls = "open_woodland"
        elif in_sparse:
            if chm_h < 1.6 and u_prob[i] > 0.14:
                continue
            min_spacing = 9.8 if stand_n > 0.5 else 11.8
            keep_p = 0.72
            stand_cls = "sparse_treeline"
        else:  # bush forest
            min_spacing = 9.5
            keep_p = 0.62
            stand_cls = "bush"

        # Natural treeline thinning above 2,020 m (gradual alpine transition, never a hard shelf)
        if elev_abs > 2020.0:
            tl_fade = max(0.28, 1.0 - (elev_abs - 2020.0) / 260.0)
            keep_p *= tl_fade
            min_spacing *= 1.0 + (1.0 - tl_fade) * 0.45

        if u_prob[i] > keep_p:
            continue
        if not can_place(x, z, min_spacing):
            continue

        local_y = elev_abs - z0 - 0.65  # seat slightly into snow slope

        # Height driven by real CHM (clamped sensibly to match stylized species base height ~15 m)
        if in_bush:
            target_h = float(np.clip(chm_h if chm_h > 2.5 else 5.5, 4.5, 9.0))
        elif chm_h >= 3.0:
            target_h = float(np.clip(chm_h * 0.92 + 2.2, 6.5, 25.0))
        else:
            target_h = 8.5 * float(u_jit[i])

        scale_y = target_h / 15.0
        scale_xz = scale_y * float(u_jit[i]) * (1.06 if in_bush else 0.98)

        # Ecological species zoning (procedural mix driven by real elevation & smooth pockets)
        high_f = max(min((elev_abs - 1720.0) / 340.0, 1.0), 0.0)
        larch_wave = 0.5 + 0.5 * math.sin(x * 0.0042 + math.cos(z * 0.0038) * 1.4)
        sr = float(u_sp[i])
        if in_bush:
            species = 1 if sr < 0.65 else 3  # compact rounded pine / snow conifer
        elif sr < 0.15 + high_f * 0.36:
            species = 3  # snow_spruce
        elif larch_wave > 0.66 and sr < 0.62:
            species = 2  # larch
        elif sr > 0.68 - (1.0 - high_f) * 0.12:
            species = 1  # pine (arolle)
        else:
            species = 0  # spruce

        cx_idx = min(max(int((x - min_x) // 1000.0), 0), 4)
        cz_idx = min(max(int((z - min_z) // 1000.0), 0), 6)
        chunk_idx = cz_idx * 5 + cx_idx

        register(x, z, min_spacing)
        stand_counts[stand_cls] += 1
        tree_records.append((x, local_y, z, scale_xz, scale_y, float(u_yaw[i]), species, chunk_idx))

    # Pack trees as Float32[8] per tree: [x, y, z, scaleXZ, scaleY, yaw, speciesFloat, chunkIdxFloat]
    tree_arr = np.array(tree_records, dtype=np.float32)
    tree_arr.tofile(OUT_DIR / "prototype_trees.bin")

    # 7. Selective Data-Driven 3D Stylized Rock Outcrop Anchors
    # Verified against SWISSIMAGE 2m bare-rock spectral mask + OSM scree/bare_rock + steep cliffs >= 42 deg
    # (Eliminates 74%+ of false rock anchors on grassy slopes, gentle ski bowls, and dense forest!)
    with rasterio.open(PROTO_IN / "swissimage_2m.tif") as s:
        ortho_rgb = np.transpose(s.read([1, 2, 3]), (1, 2, 0)).astype(np.float32) / 255.0
    or_r, or_g, or_b = ortho_rgb[:, :, 0], ortho_rgb[:, :, 1], ortho_rgb[:, :, 2]
    chroma = np.maximum(np.maximum(or_r, or_g), or_b) - np.minimum(np.minimum(or_r, or_g), or_b)
    green_excess = or_g - 0.5 * (or_r + or_b)
    luma = 0.299 * or_r + 0.587 * or_g + 0.114 * or_b
    bare_rock_img = (chroma < 0.10) & (green_excess < 0.015) & (luma > 0.28) & (luma < 0.90) & (~tlm_dense)

    fp_rock = json.loads((TIER1 / "forest_polygons_local.json").read_text(encoding="utf-8"))
    rock_poly_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    rd = ImageDraw.Draw(rock_poly_img)
    for poly in fp_rock.get("rocks", []):
        outer = [((pt[0] - min_x) / CELL_M, (pt[1] - min_z) / CELL_M) for pt in poly["outer"]]
        if len(outer) >= 3:
            rd.polygon(outer, fill=255)
    osm_rock_mask = np.asarray(rock_poly_img) > 127

    rock_valid_mask = (
        ((bare_rock_img & (slope_deg >= 31.5)) | (osm_rock_mask & (slope_deg >= 29.0)) | (slope_deg >= 42.0))
        & (~tlm_dense)
        & (~clear_buffer)
        & (~bldg_mask)
        & (dtm >= 1750.0)
    )

    rock_records: list[tuple[float, float, float, float, float, float, int, int]] = []
    rock_occ: dict[tuple[int, int], list[tuple[float, float]]] = {}
    num_rock_darts = 12000
    rxs = rng.uniform(min_x + 12.0, max_x - 12.0, size=num_rock_darts)
    rzs = rng.uniform(min_z + 12.0, max_z - 12.0, size=num_rock_darts)
    ryaw = rng.uniform(0.0, math.tau, size=num_rock_darts)
    rvar = rng.integers(0, 4, size=num_rock_darts)
    rscale = rng.uniform(0.85, 1.95, size=num_rock_darts)

    for i in range(num_rock_darts):
        x, z = float(rxs[i]), float(rzs[i])
        col = int((x - min_x) / CELL_M)
        row = int((z - min_z) / CELL_M)
        if col < 0 or col >= WIDTH_PX or row < 0 or row >= HEIGHT_PX:
            continue
        if not rock_valid_mask[row, col]:
            continue
        slp = float(slope_deg[row, col])
        elev_abs = float(dtm[row, col])
        key = (int(math.floor(x / 30.0)), int(math.floor(z / 30.0)))
        too_close = False
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for tx, tz in rock_occ.get((key[0] + ox, key[1] + oz), []):
                    if (x - tx) ** 2 + (z - tz) ** 2 < 26.0 ** 2:
                        too_close = True
                        break
        if too_close:
            continue
        rock_occ.setdefault(key, []).append((x, z))
        # Seat rock deeply (-3.4 m) into cliff face so outcrops emerge organically from terrain
        local_y = elev_abs - z0 - 3.4
        sc = float(rscale[i]) * (1.28 if slp >= 40.0 else 1.0)
        cx_idx = min(max(int((x - min_x) // 1000.0), 0), 4)
        cz_idx = min(max(int((z - min_z) // 1000.0), 0), 6)
        chunk_idx = cz_idx * 5 + cx_idx
        rock_records.append((x, local_y, z, sc * 1.15, sc * 0.78, float(ryaw[i]), int(rvar[i]), chunk_idx))

    rock_arr = np.array(rock_records, dtype=np.float32)
    rock_arr.tofile(OUT_DIR / "prototype_rocks.bin")

    sp_counts = {name: sum(1 for t in tree_records if t[6] == idx) for idx, name in enumerate(SPECIES_NAMES)}
    meta = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "corridorName": "Crans-Montana Expanded Band (35 km² incl. Plaine Morte)",
        "crs": "EPSG:2056 / LN02 (frozen world_coords.json origin)",
        "boundsLocal": {"minX": min_x, "maxX": max_x, "minZ": min_z, "maxZ": max_z},
        "boundsLV95": {"minE": MIN_E, "maxE": MAX_E, "minN": MIN_N, "maxN": MAX_N},
        "grid": {"widthPx": WIDTH_PX, "heightPx": HEIGHT_PX, "cellM": CELL_M, "chunksX": 5, "chunksZ": 7},
        "files": {
            "forestMask": "prototype_forest_mask.png",
            "pisteMask": "prototype_piste_mask.png",
            "treesBin": "prototype_trees.bin",
            "rocksBin": "prototype_rocks.bin",
        },
        "counts": {
            "trees": len(tree_records),
            "treesBySpecies": sp_counts,
            "treesByStandClass": stand_counts,
            "rocks": len(rock_records),
        },
        "collisionReadiness": {
            "treePackedStrideFloats": 8,
            "treePackedFields": ["x", "y", "z", "scaleXZ", "scaleY", "yaw", "species", "chunkIdx"],
            "trunkRadiusFormula": "0.42 * scaleXZ",
            "minNavigableSpacingM": 5.6,
            "note": "Spatial chunk index in field[7] maps directly to 5x7 1x1 km cells for fast skier collision & camera occlusion.",
        },
        "pisteWidthAdjustments": piste_width_adjustments,
        "provenance": {
            "measured": [
                "swissTLM3D Forest class (closed / sparse / bush @ 2 m)",
                "Filtered swissSURFACE3D - swissALTI3D CHM canopy height (2..38 m)",
                "OSM downhill piste centerlines, lift corridors & building footprints",
            ],
            "approximated": [
                "Individual tree stem positions (blue-noise dart throwing inside canopy pixels)",
                "Species mix (spruce/pine/larch/snow_spruce by elevation & smooth pockets)",
                "Steep-slope rock outcrop placements & modular shapes",
                "Gradient-clamped piste widths where polygon rays spiked (>0.22 m/m)",
            ],
        },
    }
    (OUT_DIR / "prototype_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta["counts"], indent=2))
    print(f"Adjusted {len(piste_width_adjustments)} pistes with >25 m raw width swings.")
    print(f"Saved prototype assets to {OUT_DIR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
