"""Revamped Snow Physics, Groomed Piste Cross-Track & 2 m DEM Piste Props Baker.

Generates:
1. data/processed/tier1/terrain/terrain_macro.png (2048x2048 RGB)
   - R: 8-direction horizon Sky-View Ambient Occlusion from the 2 m swissALTI3D DEM
   - G: Multi-scale curvature (0.5 = flat, >0.5 = wind-scoured crest, <0.5 = snow-catching bowl)
   - B: Physical snowpack depth/cover index (elevation + slope shear + wind-shelter + village clearing)

2. data/processed/tier1/terrain/terrain_piste_mask.png (2048x2048 RGB)
   - R: Groomed snow mask (0..1, respecting real snowcat slope limit <= 42 deg + lift plazas)
   - G: True cross-track coordinate (0..1 from left berm to right berm) for ZERO-distortion
        parallel PistenBully groomer lanes that follow every curve cleanly (eliminates moire!)
   - B: Encoded surface type (0=off-piste, 0.25=blue, 0.50=red, 0.75=black, 1.0=lift plaza)

3. data/processed/tier1/terrain/terrain_surface_grid.bin (512x512 Uint8)
   - Compact O(1) surface lookup for viewer/src/snowPhysics.js & future Phase 4 Ski Mode.

4. data/processed/tier1/piste_props.json
   - Exact 2.0 m DEM-grounded, Chaikin-aligned, junction-cleared Swiss SKUS piste poles
     (with left/right edge distinction & uphill-facing difficulty discs), steep-edge orange
     safety fences, and lift-plaza wooden trail signposts. Zero floating or in-run poles!
"""

from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, local_to_lv95, lv95_to_local  # noqa: E402

RAW_DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
GRADED_DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_graded_2m.tif"
DEM_PATH = GRADED_DEM_PATH if GRADED_DEM_PATH.exists() else RAW_DEM_PATH
FEATURES_PATH = ROOT / "data" / "processed" / "tier1" / "features_local.json"
PISTE_WIDTHS_PATH = ROOT / "data" / "processed" / "tier1" / "piste_widths.json"
BUILDINGS_PATH = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
OUT_TERRAIN_DIR = ROOT / "data" / "processed" / "tier1" / "terrain"
OUT_PROPS_PATH = ROOT / "data" / "processed" / "tier1" / "piste_props.json"

TEX_SIZE = 2048
SURF_GRID_SIZE = 512

GROOMED_WIDTH_M = {
    "blue": 26.0,
    "red": 22.0,
    "black": 18.0,
}

DIFF_CODE = {
    "blue": 64,   # ~0.25
    "red": 128,   # ~0.50
    "black": 192, # ~0.75
}
PLAZA_CODE = 250  # ~0.98


def box_blur_2d(arr: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return arr.copy()
    k = 2 * radius + 1
    pad_x = np.pad(arr, ((0, 0), (radius, radius)), mode="edge")
    cs_x = np.cumsum(pad_x, axis=1, dtype=np.float64)
    cs_x = np.pad(cs_x, ((0, 0), (1, 0)), mode="constant", constant_values=0.0)
    blur_x = (cs_x[:, k:] - cs_x[:, :-k]) / k
    pad_y = np.pad(blur_x, ((radius, radius), (0, 0)), mode="edge")
    cs_y = np.cumsum(pad_y, axis=0, dtype=np.float64)
    cs_y = np.pad(cs_y, ((1, 0), (0, 0)), mode="constant", constant_values=0.0)
    blur_y = (cs_y[k:, :] - cs_y[:-k, :]) / k
    return blur_y.astype(np.float32)


def compute_sky_view_ao(dem_8m: np.ndarray, cell_m: float = 8.0) -> np.ndarray:
    h, w = dem_8m.shape
    dirs = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1)]
    steps = [1, 2, 4, 8, 15, 28]
    sky_sum = np.zeros((h, w), dtype=np.float32)

    for dx, dy in dirs:
        step_dist_base = math.hypot(dx, dy) * cell_m
        max_slope = np.zeros((h, w), dtype=np.float32)
        for s in steps:
            ox, oy = dx * s, dy * s
            dist = s * step_dist_base
            src_y0, src_y1 = max(0, oy), h + min(0, oy)
            dst_y0, dst_y1 = max(0, -oy), h + min(0, -oy)
            src_x0, src_x1 = max(0, ox), w + min(0, ox)
            dst_x0, dst_x1 = max(0, -ox), w + min(0, -ox)
            shifted = dem_8m.copy()
            shifted[dst_y0:dst_y1, dst_x0:dst_x1] = dem_8m[src_y0:src_y1, src_x0:src_x1]
            slope = (shifted - dem_8m) / dist
            np.maximum(max_slope, slope, out=max_slope)
        sin_h = max_slope / np.sqrt(1.0 + max_slope * max_slope)
        sky_sum += 1.0 - sin_h

    ao = sky_sum / len(dirs)
    return np.clip((ao - 0.15) / 0.85, 0.0, 1.0)


def compute_curvature(dem_4m: np.ndarray) -> np.ndarray:
    smooth_fine = box_blur_2d(dem_4m, 3)
    smooth_med = box_blur_2d(dem_4m, 10)
    smooth_broad = box_blur_2d(dem_4m, 26)
    c_fine = (dem_4m - smooth_fine) * 0.18
    c_med = (smooth_fine - smooth_med) * 0.09
    c_broad = (smooth_med - smooth_broad) * 0.04
    curv = 0.5 + np.tanh((c_fine + c_med + c_broad) * 0.75) * 0.48
    return np.clip(curv, 0.0, 1.0).astype(np.float32)


def compute_slope_deg(dem_4m: np.ndarray, cell_m: float = 4.0) -> np.ndarray:
    gy, gx = np.gradient(dem_4m, cell_m)
    grad = np.hypot(gx, gy)
    return np.degrees(np.arctan(grad)).astype(np.float32)


def smooth_chaikin_xz(points: list[list[float]], passes: int = 2) -> list[list[float]]:
    pts = [p for p in points]
    for _ in range(passes):
        if len(pts) < 3:
            break
        nxt = [pts[0]]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            if i > 0:
                nxt.append([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25])
            if i < len(pts) - 2:
                nxt.append([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75])
        nxt.append(pts[-1])
        pts = nxt
    return pts


def sample_dem_2m_with_slope(dem: np.ndarray, inv_t, cfg: dict[str, Any], x: float, z: float) -> tuple[float, float] | None:
    """Exact 2.0 m DEM bilinear elevation (local Y) and slope (deg) at local (x, z)."""
    e, n, _ = local_to_lv95(x, 0.0, z, cfg)
    z0 = float(cfg["originLV95"]["Z0"])
    cf, rf = inv_t * (e, n)
    cf -= 0.5
    rf -= 0.5
    h, w = dem.shape
    if cf < 1 or rf < 1 or cf > w - 2 or rf > h - 2:
        return None

    def s_at(c_f: float, r_f: float) -> float:
        c0 = int(math.floor(c_f))
        r0 = int(math.floor(r_f))
        fc = c_f - c0
        fr = r_f - r0
        z_0 = float(dem[r0, c0]) * (1.0 - fc) + float(dem[r0, c0 + 1]) * fc
        z_1 = float(dem[r0 + 1, c0]) * (1.0 - fc) + float(dem[r0 + 1, c0 + 1]) * fc
        return z_0 * (1.0 - fr) + z_1 * fr

    zc = s_at(cf, rf)
    zx_p = s_at(cf + 1.0, rf)
    zx_m = s_at(cf - 1.0, rf)
    zz_p = s_at(cf, rf + 1.0)
    zz_m = s_at(cf, rf - 1.0)
    dzdx = (zx_p - zx_m) / 4.0
    dzdz = (zz_p - zz_m) / 4.0
    slope_deg = math.degrees(math.atan(math.hypot(dzdx, dzdz)))
    return (zc - z0, slope_deg)


def rasterize_groomed_pistes_and_props(
    pistes: list[dict[str, Any]],
    lifts: list[dict[str, Any]],
    buildings: list[dict[str, Any]],
    slope_tex: np.ndarray,
    dem_2m: np.ndarray,
    inv_t,
    cfg: dict[str, Any],
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
    size: int,
) -> tuple[Image.Image, np.ndarray, dict[str, Any]]:
    """
    1. Rasterizes groomed snow mask (R), TRUE signed cross-track coordinate 0..1 (G),
       and surface/difficulty code (B) using vectorized per-segment distance fields.
    2. Places 2 m DEM-grounded, junction-cleared Swiss SKUS piste poles, steep-edge
       orange safety fences, and lift-plaza wooden signposts aligned to the EXACT groomed berm!
    """
    width_m = max_x - min_x
    depth_m = max_z - min_z
    dx_m = width_m / (size - 1)
    dz_m = depth_m / (size - 1)

    # Exact float distance-field arrays for artifact-free parallel PistenBully corduroy!
    mask_arr = np.zeros((size, size), dtype=np.float32)
    cross_arr = np.full((size, size), 0.5, dtype=np.float32)
    best_abs_d = np.full((size, size), 1e6, dtype=np.float32)
    code_arr = np.zeros((size, size), dtype=np.uint8)

    # Load evidence-based variable widths & real OSM area=yes polygons if available
    widths_data = json.loads(PISTE_WIDTHS_PATH.read_text(encoding="utf-8")) if PISTE_WIDTHS_PATH.exists() else {}
    outline_ids = set(widths_data.get("polygonOutlineIds") or [])
    per_piste_w = widths_data.get("perPiste") or {}
    mapped_polygons = widths_data.get("polygons") or []

    # Collect smoothed groomed runs (ordered downhill so left/right pole distinction is accurate!)
    groomed_runs = []
    all_downhill_pts: list[tuple[float, float]] = []

    for p in pistes:
        if p.get("pisteType") != "downhill":
            continue
        pid = p.get("id", "")
        if pid in outline_ids:
            # Skip closed polygon boundary loops (their interiors are rasterized directly below!)
            continue
        diff = p.get("difficulty", "")
        fallback_w = GROOMED_WIDTH_M.get(diff, 0.0)
        pts = p.get("pointsLocal") or []
        if fallback_w <= 0 or len(pts) < 2:
            continue
        pw_info = per_piste_w.get(pid) or {}
        v_widths = pw_info.get("vertexWidthsM") or []
        has_vw = len(v_widths) == len(pts)
        # Attach width as 4th coordinate during Chaikin smoothing so widths interpolate smoothly
        pts_w = [
            [pts[i][0], pts[i][1], pts[i][2], float(v_widths[i]) if has_vw else fallback_w]
            for i in range(len(pts))
        ]
        # Ensure downhill ordering (start higher than end)
        ordered = pts_w if pts_w[0][1] >= pts_w[-1][1] else list(reversed(pts_w))
        # 2-pass Chaikin smoothing preserving interpolated width
        smoothed = ordered
        for _ in range(2):
            if len(smoothed) < 3:
                break
            nxt = [smoothed[0]]
            for i in range(len(smoothed) - 1):
                a, b = smoothed[i], smoothed[i + 1]
                if i > 0:
                    nxt.append([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25, a[3] * 0.75 + b[3] * 0.25])
                if i < len(smoothed) - 2:
                    nxt.append([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75, a[3] * 0.25 + b[3] * 0.75])
            nxt.append(smoothed[-1])
            smoothed = nxt

        median_w = float(pw_info.get("medianM") or fallback_w)
        groomed_runs.append({"piste": p, "diff": diff, "width": median_w, "pts": smoothed})
        for pt in smoothed:
            all_downhill_pts.append((pt[0], pt[2]))

    # Vectorized segment rasterization using variable per-vertex widths
    berm_feather = 2.6  # crisp 2.6 m snowcat edge berm transition
    for run in groomed_runs:
        pts = run["pts"]
        d_code = DIFF_CODE[run["diff"]]

        for i in range(len(pts) - 1):
            ax, _, az, aw = pts[i]
            bx, _, bz, bw = pts[i + 1]
            vx = bx - ax
            vz = bz - az
            seg_len2 = vx * vx + vz * vz
            if seg_len2 < 0.04:
                continue
            seg_len = math.sqrt(seg_len2)
            # Right perpendicular unit vector (facing downhill)
            rx = -vz / seg_len
            rz = vx / seg_len

            max_hw = max(aw, bw) * 0.5
            pad_m = max_hw + berm_feather + 1.0

            c0 = max(0, int(math.floor((min(ax, bx) - pad_m - min_x) / dx_m)))
            c1 = min(size - 1, int(math.ceil((max(ax, bx) + pad_m - min_x) / dx_m)))
            r0 = max(0, int(math.floor((min(az, bz) - pad_m - min_z) / dz_m)))
            r1 = min(size - 1, int(math.ceil((max(az, bz) + pad_m - min_z) / dz_m)))
            if c0 > c1 or r0 > r1:
                continue

            xs = (min_x + np.arange(c0, c1 + 1, dtype=np.float32) * dx_m)[None, :]
            zs = (min_z + np.arange(r0, r1 + 1, dtype=np.float32) * dz_m)[:, None]

            px = xs - ax
            pz = zs - az
            t = np.clip((px * vx + pz * vz) / seg_len2, 0.0, 1.0)
            cx = ax + t * vx
            cz = az + t * vz
            ddx = xs - cx
            ddz = zs - cz
            dist = np.hypot(ddx, ddz)

            # Interpolated local half-width along the segment
            local_hw = np.maximum((aw * (1.0 - t) + bw * t) * 0.5, 4.0)

            # Signed cross-track distance (-local_hw .. +local_hw)
            signed_d = ddx * rx + ddz * rz
            # Normalized 0..1 across variable piste width (parallel curve-following PistenBully lanes!)
            cross_u = np.clip(0.5 + signed_d / (2.0 * local_hw), 0.0, 1.0)

            # Smooth snowcat mask with crisp 2.6 m berm edge
            seg_mask = np.clip((local_hw + berm_feather - dist) / berm_feather, 0.0, 1.0)
            seg_mask = seg_mask * seg_mask * (3.0 - 2.0 * seg_mask)

            sub_mask = mask_arr[r0 : r1 + 1, c0 : c1 + 1]
            sub_best = best_abs_d[r0 : r1 + 1, c0 : c1 + 1]
            sub_cross = cross_arr[r0 : r1 + 1, c0 : c1 + 1]
            sub_code = code_arr[r0 : r1 + 1, c0 : c1 + 1]

            np.maximum(sub_mask, seg_mask, out=sub_mask)
            closer = (dist < sub_best) & (seg_mask > 0.02)
            sub_best[closer] = dist[closer]
            sub_cross[closer] = cross_u[closer]
            sub_code[closer] = d_code

    # Directly rasterize true mapped OSM `area=yes` piste polygons (incl. Nationale, Bellalui, Snowpark)
    poly_overlay = Image.new("L", (size, size), 0)
    poly_draw = ImageDraw.Draw(poly_overlay)
    poly_code_img = Image.new("L", (size, size), 0)
    poly_code_draw = ImageDraw.Draw(poly_code_img)
    for mp in mapped_polygons:
        ring = mp.get("ringLocalXZ") or []
        if len(ring) < 4:
            continue
        px_ring = [((x - min_x) / dx_m, (z - min_z) / dz_m) for x, z in ring]
        poly_draw.polygon(px_ring, fill=255)
        pcode = PLAZA_CODE if mp.get("pisteType") == "snow_park" else DIFF_CODE.get(mp.get("difficulty") or "", 128)
        poly_code_draw.polygon(px_ring, fill=pcode)
    if mapped_polygons:
        soft_poly = np.asarray(poly_overlay.filter(ImageFilter.GaussianBlur(radius=1.2)), dtype=np.float32) / 255.0
        np.maximum(mask_arr, soft_poly, out=mask_arr)
        pcode_arr = np.asarray(poly_code_img, dtype=np.uint8)
        fill_mask = (soft_poly > 0.35) & (code_arr == 0)
        code_arr[fill_mask] = pcode_arr[fill_mask]

    # Add groomed lift boarding/unloading snow plazas & short ski-in/out aprons (<= 48 m)
    plaza_centers: list[tuple[float, float, float]] = []
    apron_segs: list[tuple[float, float, float, float]] = []
    for l in lifts:
        is_surface = bool(l.get("isSurfaceLift"))
        plaza_r = 15.0 if is_surface else 27.0
        stations = [l.get("baseStationLocal"), l.get("topStationLocal")]
        for ms in l.get("midStationsLocal") or []:
            stations.append(ms.get("groundLocal"))
        for st in stations:
            if not st:
                continue
            sx, _, sz = st
            plaza_centers.append((sx, sz, plaza_r))
            # Rasterize circular plaza
            pad = plaza_r + 3.0
            c0 = max(0, int(math.floor((sx - pad - min_x) / dx_m)))
            c1 = min(size - 1, int(math.ceil((sx + pad - min_x) / dx_m)))
            r0 = max(0, int(math.floor((sz - pad - min_z) / dz_m)))
            r1 = min(size - 1, int(math.ceil((sz + pad - min_z) / dz_m)))
            if c0 <= c1 and r0 <= r1:
                xs = (min_x + np.arange(c0, c1 + 1, dtype=np.float32) * dx_m)[None, :]
                zs = (min_z + np.arange(r0, r1 + 1, dtype=np.float32) * dz_m)[:, None]
                dist = np.hypot(xs - sx, zs - sz)
                pm = np.clip((plaza_r + 2.5 - dist) / 2.5, 0.0, 1.0)
                pm = pm * pm * (3.0 - 2.0 * pm)
                sub_mask = mask_arr[r0 : r1 + 1, c0 : c1 + 1]
                sub_code = code_arr[r0 : r1 + 1, c0 : c1 + 1]
                np.maximum(sub_mask, pm, out=sub_mask)
                sub_code[(pm > 0.35) & (sub_code == 0)] = PLAZA_CODE

            # Short ski-in/out snow apron to nearest piste
            best_d = 48.0
            best_pt = None
            for px_w, pz_w in all_downhill_pts:
                d = math.hypot(sx - px_w, sz - pz_w)
                if d < best_d:
                    best_d = d
                    best_pt = (px_w, pz_w)
            if best_pt is not None and best_d > 4.0:
                apron_segs.append((sx, sz, best_pt[0], best_pt[1]))

    for ax, az, bx, bz in apron_segs:
        vx, vz = bx - ax, bz - az
        seg_len2 = vx * vx + vz * vz
        if seg_len2 < 1.0:
            continue
        hw = 9.5
        pad = hw + 3.0
        c0 = max(0, int(math.floor((min(ax, bx) - pad - min_x) / dx_m)))
        c1 = min(size - 1, int(math.ceil((max(ax, bx) + pad - min_x) / dx_m)))
        r0 = max(0, int(math.floor((min(az, bz) - pad - min_z) / dz_m)))
        r1 = min(size - 1, int(math.ceil((max(az, bz) + pad - min_z) / dz_m)))
        if c0 <= c1 and r0 <= r1:
            xs = (min_x + np.arange(c0, c1 + 1, dtype=np.float32) * dx_m)[None, :]
            zs = (min_z + np.arange(r0, r1 + 1, dtype=np.float32) * dz_m)[:, None]
            t = np.clip(((xs - ax) * vx + (zs - az) * vz) / seg_len2, 0.0, 1.0)
            dist = np.hypot(xs - (ax + t * vx), zs - (az + t * vz))
            am = np.clip((hw + 2.5 - dist) / 2.5, 0.0, 1.0)
            am = am * am * (3.0 - 2.0 * am)
            sub_mask = mask_arr[r0 : r1 + 1, c0 : c1 + 1]
            sub_code = code_arr[r0 : r1 + 1, c0 : c1 + 1]
            np.maximum(sub_mask, am, out=sub_mask)
            sub_code[(am > 0.35) & (sub_code == 0)] = PLAZA_CODE

    # Physical snowcat slope constraint: PistenBully cannot groom near-vertical rock walls (> 42 deg)
    groomable = np.clip((45.0 - slope_tex) / 6.0, 0.0, 1.0)
    mask_arr *= groomable
    code_arr[mask_arr < 0.08] = 0

    # --- Place Exact 2 m DEM-Grounded, Junction-Cleared Swiss SKUS Piste Poles & Safety Fences ---
    def mask_at_world(wx: float, wz: float) -> float:
        c = int(round((wx - min_x) / dx_m))
        r = int(round((wz - min_z) / dz_m))
        if c < 0 or c >= size or r < 0 or r >= size:
            return 0.0
        return float(mask_arr[r, c])

    # Spatial hash to keep poles well-spaced (never bunched up at junctions!)
    pole_cell = 16.0
    pole_grid: dict[tuple[int, int], list[tuple[float, float]]] = {}

    def pole_too_close(wx: float, wz: float, min_dist: float = 15.0) -> bool:
        cx, cz = int(math.floor(wx / pole_cell)), int(math.floor(wz / pole_cell))
        r2 = min_dist * min_dist
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for oxp, ozp in pole_grid.get((cx + ox, cz + oz), []):
                    if (wx - oxp) ** 2 + (wz - ozp) ** 2 < r2:
                        return True
        return False

    def register_pole_pos(wx: float, wz: float) -> None:
        key = (int(math.floor(wx / pole_cell)), int(math.floor(wz / pole_cell)))
        pole_grid.setdefault(key, []).append((wx, wz))

    def inside_plaza_or_building(wx: float, wz: float) -> bool:
        for sx, sz, sr in plaza_centers:
            if (wx - sx) ** 2 + (wz - sz) ** 2 < (sr + 3.0) ** 2:
                return True
        for b in buildings:
            rad = max(b["w"], b["l"]) * 0.6 + 3.0
            if (wx - b["x"]) ** 2 + (wz - b["z"]) ** 2 < rad * rad:
                return True
        return False

    poles_out = []
    fences_out = []
    spacing_m = 48.0

    for run in groomed_runs:
        pts = run["pts"]
        half_w = run["width"] * 0.5
        diff = run["diff"]
        # Place poles right on the outer groomed snow berm (+0.6 m outside half_w)
        edge_off = half_w + 0.6
        accum = spacing_m * 0.45

        for i in range(len(pts) - 1):
            ax, _, az = pts[i][:3]
            bx, _, bz = pts[i + 1][:3]
            aw = float(pts[i][3]) if len(pts[i]) > 3 else run["width"]
            bw = float(pts[i + 1][3]) if len(pts[i + 1]) > 3 else run["width"]
            dx = bx - ax
            dz = bz - az
            seg_len = math.hypot(dx, dz)
            if seg_len < 0.5:
                continue
            # Downhill travel unit vector & right perpendicular
            ux, uz = dx / seg_len, dz / seg_len
            rx, rz = -uz, ux
            # Uphill-facing yaw so round Swiss piste disc faces oncoming skiers!
            uphill_yaw = math.atan2(-ux, -uz)
            along_yaw = math.atan2(ux, uz)

            d = accum
            while d <= seg_len:
                t = d / seg_len
                cx = ax + dx * t
                cz = az + dz * t
                local_edge_off = (aw * (1.0 - t) + bw * t) * 0.5 + 0.6
                for side in (-1, 1):  # -1 = skier's left (orange-capped), +1 = skier's right (solid)
                    px = cx + rx * local_edge_off * side
                    pz = cz + rz * local_edge_off * side
                    # CRITICAL JUNCTION CHECK: if a spot 2.4 m FURTHER outside is STILL groomed (> 0.55),
                    # we are inside a piste merge/intersection or wide polygon bowl! Skip so ZERO poles appear inside runs!
                    out_x = cx + rx * (local_edge_off + 2.4) * side
                    out_z = cz + rz * (local_edge_off + 2.4) * side
                    if mask_at_world(out_x, out_z) > 0.55:
                        continue
                    if inside_plaza_or_building(px, pz):
                        continue
                    if pole_too_close(px, pz, 16.0):
                        continue
                    sample = sample_dem_2m_with_slope(dem_2m, inv_t, cfg, px, pz)
                    if sample is None:
                        continue
                    gy, slope_deg = sample
                    if slope_deg > 42.0:
                        continue

                    register_pole_pos(px, pz)
                    poles_out.append(
                        {
                            "x": round(px, 2),
                            "y": round(gy, 2),
                            "z": round(pz, 2),
                            "yaw": round(uphill_yaw, 3),
                            "diff": diff,
                            "side": "L" if side == -1 else "R",
                        }
                    )

                    # Steep exposed piste edge -> place orange alpine safety net fence cleanly along berm
                    if slope_deg > 24.0 and len(fences_out) < 550:
                        fences_out.append(
                            {
                                "x": round(px + rx * 0.9 * side, 2),
                                "y": round(gy, 2),
                                "z": round(pz + rz * 0.9 * side, 2),
                                "yaw": round(along_yaw, 3),
                            }
                        )
                d += spacing_m
            accum = d - seg_len

    # Wooden directional trail signposts at aerial lift top unloading plazas (2 m DEM grounded!)
    signposts_out = []
    for l in lifts:
        if l.get("isSurfaceLift"):
            continue
        pts = l.get("cablePathLocal") or l.get("cableEndpointsLocal") or []
        if len(pts) < 2:
            continue
        last, prev = pts[-1], pts[-2]
        hdg = math.atan2(last[0] - prev[0], last[2] - prev[2])
        sx = last[0] + math.sin(hdg) * 16.0 + math.cos(hdg) * 7.5
        sz = last[2] + math.cos(hdg) * 16.0 - math.sin(hdg) * 7.5
        sample = sample_dem_2m_with_slope(dem_2m, inv_t, cfg, sx, sz)
        if sample is not None:
            signposts_out.append(
                {
                    "x": round(sx, 2),
                    "y": round(sample[0], 2),
                    "z": round(sz, 2),
                    "yaw": round(hdg, 3),
                }
            )

    r_img = Image.fromarray(np.clip(mask_arr * 255.0, 0, 255).astype(np.uint8), mode="L")
    g_img = Image.fromarray(np.clip(cross_arr * 255.0, 0, 255).astype(np.uint8), mode="L")
    b_img = Image.fromarray(code_arr, mode="L")

    # Compact 512x512 Uint8 surface lookup grid for O(1) JS snowPhysics.js
    surf_grid = np.asarray(
        b_img.resize((SURF_GRID_SIZE, SURF_GRID_SIZE), Image.Resampling.NEAREST),
        dtype=np.uint8,
    )

    props_payload = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "poles": len(poles_out),
            "fences": len(fences_out),
            "signposts": len(signposts_out),
            "liftPlazas": len(plaza_centers),
            "skiInOutAprons": len(apron_segs),
        },
        "poles": poles_out,
        "fences": fences_out,
        "signposts": signposts_out,
    }

    print(
        f"Baked {len(groomed_runs)} groomed runs, {len(plaza_centers)} plazas, {len(apron_segs)} aprons | "
        f"2m-DEM Props: {len(poles_out)} poles, {len(fences_out)} safety fences, {len(signposts_out)} signposts."
    )
    return Image.merge("RGB", (r_img, g_img, b_img)), surf_grid, props_payload


def main() -> None:
    cfg = load_world_coords()
    b_lv95 = cfg["tier1BoundsLV95"]
    z0 = float(cfg["originLV95"]["Z0"])

    min_x, _, min_z = lv95_to_local(b_lv95["minE"], b_lv95["maxN"], z0, cfg)
    max_x, _, max_z = lv95_to_local(b_lv95["maxE"], b_lv95["minN"], z0, cfg)

    print(f"Loading 2 m DEM from {DEM_PATH.name}...")
    with rasterio.open(DEM_PATH) as src:
        dem = src.read(1).astype(np.float32)
        inv_t = ~src.transform
        if src.nodata is not None:
            bad = (dem == src.nodata) | (~np.isfinite(dem))
            if np.any(bad):
                dem[bad] = float(np.nanmean(dem[~bad]))

    dem_4m = dem[::2, ::2]
    dem_8m = dem[::4, ::4]

    print("Computing 8-direction horizon Sky-View AO, curvature & physical snowpack depth...")
    ao_8m = compute_sky_view_ao(dem_8m, cell_m=8.0)
    curv_4m = compute_curvature(dem_4m)
    slope_4m = compute_slope_deg(dem_4m, cell_m=4.0)

    # Physical snowpack accumulation model (0..1):
    # Deepest on high sheltered concave bowls; thinner on steep wind-scoured ridges & low valley slopes
    elev_factor = np.clip((dem_4m - 880.0) / 1350.0, 0.12, 1.0)
    slope_retention = np.clip((44.0 - slope_4m) / 22.0, 0.0, 1.0)
    wind_shelter = np.clip(1.0 - (curv_4m - 0.45) * 0.75, 0.45, 1.15)
    snow_depth = np.clip(elev_factor * slope_retention * wind_shelter, 0.0, 1.0)

    ao_u8 = Image.fromarray(np.clip(ao_8m * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
        (TEX_SIZE, TEX_SIZE), Image.Resampling.BICUBIC
    )
    curv_u8 = Image.fromarray(np.clip(curv_4m * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
        (TEX_SIZE, TEX_SIZE), Image.Resampling.BICUBIC
    )
    depth_u8 = Image.fromarray(np.clip(snow_depth * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
        (TEX_SIZE, TEX_SIZE), Image.Resampling.BICUBIC
    )
    slope_tex = np.asarray(
        Image.fromarray(np.clip(slope_4m * 2.5, 0, 255).astype(np.uint8), mode="L").resize(
            (TEX_SIZE, TEX_SIZE), Image.Resampling.BILINEAR
        ),
        dtype=np.float32,
    ) / 2.5

    OUT_TERRAIN_DIR.mkdir(parents=True, exist_ok=True)
    macro_path = OUT_TERRAIN_DIR / "terrain_macro.png"
    Image.merge("RGB", (ao_u8, curv_u8, depth_u8)).save(macro_path, optimize=True)

    features_data = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))
    buildings_data = json.loads(BUILDINGS_PATH.read_text(encoding="utf-8"))

    piste_img, surf_grid, props_payload = rasterize_groomed_pistes_and_props(
        features_data.get("pistes", []),
        features_data.get("lifts", []),
        buildings_data.get("buildings", []),
        slope_tex,
        dem,
        inv_t,
        cfg,
        min_x,
        max_x,
        min_z,
        max_z,
        TEX_SIZE,
    )

    piste_path = OUT_TERRAIN_DIR / "terrain_piste_mask.png"
    piste_img.save(piste_path, optimize=True)

    surf_bin_path = OUT_TERRAIN_DIR / "terrain_surface_grid.bin"
    surf_bin_path.write_bytes(surf_grid.tobytes())

    OUT_PROPS_PATH.write_text(json.dumps(props_payload, separators=(",", ":")), encoding="utf-8")

    meta = {
        "schemaVersion": "2.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "textureSize": TEX_SIZE,
        "surfaceGridSize": SURF_GRID_SIZE,
        "boundsLocal": {"minX": min_x, "maxX": max_x, "minZ": min_z, "maxZ": max_z},
        "files": {
            "macro": "terrain_macro.png",
            "pisteMask": "terrain_piste_mask.png",
            "surfaceGrid": "terrain_surface_grid.bin",
            "pisteProps": "piste_props.json",
        },
        "channels": {
            "macro": {"R": "skyViewAO", "G": "curvature", "B": "snowpackDepth"},
            "pisteMask": {"R": "groomedMask", "G": "signedCrossTrack01", "B": "surfaceCode"},
        },
    }
    (OUT_TERRAIN_DIR / "terrain_maps_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(
        f"Done! {macro_path.name} ({macro_path.stat().st_size / 1024:.0f} KB), "
        f"{piste_path.name} ({piste_path.stat().st_size / 1024:.0f} KB), "
        f"{surf_bin_path.name} ({surf_bin_path.stat().st_size / 1024:.0f} KB), "
        f"{OUT_PROPS_PATH.name} ({OUT_PROPS_PATH.stat().st_size / 1024:.0f} KB)."
    )


if __name__ == "__main__":
    main()
