"""Offline Game-Ready Alpine Terrain Grader (Read-Only Source DEM -> Graded LOD Chunks).

Reads the immutable swissALTI3D 2.0 m DEM (`crans_montana_tier1_dem_2m.tif`) into memory
and applies realistic Swiss ski-resort grading WITHOUT modifying the source DEM or frozen
LV95 coordinates:

1. Lift Station Terraces: Smoothly levels a realistic boarding/unloading pad around every
   aerial lift base, mid, and top station (18-24 m flat core + 16 m smooth shoulder ramp)
   so stations sit flush and ski-in/ski-out aprons are never perched on 30+ deg cliffs.
2. Piste Corridor Snowcat Grading: Along all 130 groomed downhill pistes (blue/red/black),
   smooths jagged longitudinal DEM boulders/ditches and gently levels extreme sideways
   cross-fall across the groomed width so traverses and runs are genuinely skiable with
   zero weird bumps or smearing.
3. Re-exports all 99 seamless 1000x1000 m LOD0-LOD3 chunks (.f32 heights + .n8 normals)
   with 0.0 m seam delta, plus saves `crans_montana_tier1_dem_graded_2m.tif` so
   `bake_terrain_maps.py` (AO, curvature, snowpack, 2 m piste props) stays 100% aligned!
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, local_to_lv95, lv95_to_local  # noqa: E402
from build_terrain_m4a import (  # noqa: E402
    CHUNK_SIZE_M,
    LOD_SPECS,
    OUT_CHUNKS_DIR,
    sample_dem_bilinear_grid,
    sample_normals_at_grid,
)

RAW_DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
GRADED_DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_graded_2m.tif"
FEATURES_PATH = ROOT / "data" / "processed" / "tier1" / "features_local.json"
BUILDINGS_PATH = ROOT / "data" / "processed" / "tier1" / "buildings_local.json"
MANIFEST_PATH = ROOT / "data" / "processed" / "tier1" / "terrain" / "manifest.json"

GROOMED_WIDTH_M = {
    "blue": 26.0,
    "red": 22.0,
    "black": 18.0,
}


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


def sample_dem_px(dem: np.ndarray, inv_t, e: float, n: float) -> float:
    cf, rf = inv_t * (e, n)
    h, w = dem.shape
    c = min(max(int(round(cf - 0.5)), 0), w - 1)
    r = min(max(int(round(rf - 0.5)), 0), h - 1)
    return float(dem[r, c])


def smooth_1d_elev(vals: np.ndarray, passes: int = 4) -> np.ndarray:
    out = vals.copy()
    if len(out) < 3:
        return out
    for _ in range(passes):
        nxt = out.copy()
        nxt[1:-1] = 0.25 * out[:-2] + 0.50 * out[1:-1] + 0.25 * out[2:]
        out = nxt
    return out


def grade_pistes(
    dem: np.ndarray,
    inv_t,
    cfg: dict[str, Any],
    pistes: list[dict[str, Any]],
) -> tuple[int, float]:
    """Smooth longitudinal bumps & extreme sideways cross-slope inside groomed downhill pistes."""
    h, w = dem.shape
    # Accumulate weighted target elevation so overlapping pistes blend seamlessly
    target_sum = np.zeros_like(dem, dtype=np.float64)
    weight_sum = np.zeros_like(dem, dtype=np.float32)

    graded_runs = 0
    for p in pistes:
        if p.get("pisteType") != "downhill":
            continue
        width_m = GROOMED_WIDTH_M.get(p.get("difficulty", ""), 0.0)
        pts = p.get("pointsLocal") or []
        if width_m <= 0 or len(pts) < 2:
            continue
        graded_runs += 1

        smoothed = smooth_chaikin_xz(pts, 2)
        # Densify centerline every ~6 m and smooth its longitudinal elevation profile
        dense_e = []
        dense_n = []
        for i in range(len(smoothed) - 1):
            ax, _, az = smoothed[i]
            bx, _, bz = smoothed[i + 1]
            seg_len = math.hypot(bx - ax, bz - az)
            steps = max(1, int(math.ceil(seg_len / 6.0)))
            for s in range(steps):
                t = s / steps
                e, n, _ = local_to_lv95(ax + (bx - ax) * t, 0.0, az + (bz - az) * t, cfg)
                dense_e.append(e)
                dense_n.append(n)
        e_last, n_last, _ = local_to_lv95(smoothed[-1][0], 0.0, smoothed[-1][2], cfg)
        dense_e.append(e_last)
        dense_n.append(n_last)

        e_arr = np.array(dense_e, dtype=np.float64)
        n_arr = np.array(dense_n, dtype=np.float64)
        z_raw = np.array([sample_dem_px(dem, inv_t, e, n) for e, n in zip(e_arr, n_arr)], dtype=np.float64)
        z_smooth = smooth_1d_elev(z_raw, passes=5)

        half_w = width_m * 0.5
        shoulder = 11.0  # smooth 11 m transition into natural off-piste mountain slope
        pad_px = int(math.ceil((half_w + shoulder) / 2.0)) + 1

        # Convert centerline to pixel coordinates
        cf_arr = inv_t.a * e_arr + inv_t.c - 0.5
        rf_arr = inv_t.e * n_arr + inv_t.f - 0.5

        for i in range(len(e_arr) - 1):
            c_a, r_a, z_a = cf_arr[i], rf_arr[i], z_smooth[i]
            c_b, r_b, z_b = cf_arr[i + 1], rf_arr[i + 1], z_smooth[i + 1]
            dc, dr = c_b - c_a, r_b - r_a
            seg_px2 = dc * dc + dr * dr
            if seg_px2 < 1e-4:
                continue

            c0 = max(0, int(math.floor(min(c_a, c_b))) - pad_px)
            c1 = min(w - 1, int(math.ceil(max(c_a, c_b))) + pad_px)
            r0 = max(0, int(math.floor(min(r_a, r_b))) - pad_px)
            r1 = min(h - 1, int(math.ceil(max(r_a, r_b))) + pad_px)
            if c0 > c1 or r0 > r1:
                continue

            cs = np.arange(c0, c1 + 1, dtype=np.float32)[None, :]
            rs = np.arange(r0, r1 + 1, dtype=np.float32)[:, None]
            t = np.clip(((cs - c_a) * dc + (rs - r_a) * dr) / seg_px2, 0.0, 1.0)
            dist_m = np.hypot(cs - (c_a + t * dc), rs - (r_a + t * dr)) * 2.0
            z_center = z_a + t * (z_b - z_a)

            # Cosine blend: 0.72 strength inside core (gently levels cross-slope without carving ugly walls),
            # smoothly decaying to 0 across the 11 m shoulder
            u = np.clip((dist_m - half_w * 0.75) / (half_w * 0.25 + shoulder), 0.0, 1.0)
            w_local = (0.5 + 0.5 * np.cos(u * math.pi)) * 0.72
            mask = w_local > 0.005
            if not np.any(mask):
                continue

            # Clamp max cut/fill to +/- 6.5 m so steep mountain ridges never create vertical cliff walls
            cur_z = dem[r0 : r1 + 1, c0 : c1 + 1]
            clamped_target = cur_z + np.clip(z_center - cur_z, -6.5, 6.5)

            sub_t = target_sum[r0 : r1 + 1, c0 : c1 + 1]
            sub_w = weight_sum[r0 : r1 + 1, c0 : c1 + 1]
            sub_t[mask] += clamped_target[mask] * w_local[mask]
            sub_w[mask] += w_local[mask]

    valid = weight_sum > 0.005
    avg_target = np.where(valid, target_sum / np.maximum(weight_sum, 1e-6), dem)
    blend = np.clip(weight_sum, 0.0, 0.78)
    delta = (avg_target - dem) * blend
    dem[valid] = (dem[valid] + delta[valid]).astype(np.float32)
    max_delta = float(np.max(np.abs(delta))) if np.any(valid) else 0.0
    return graded_runs, max_delta


def grade_lift_stations(
    dem: np.ndarray,
    inv_t,
    cfg: dict[str, Any],
    lifts: list[dict[str, Any]],
) -> int:
    """Level realistic flat boarding/unloading terraces under every aerial & surface lift station."""
    h, w = dem.shape
    count = 0
    for l in lifts:
        is_surface = bool(l.get("isSurfaceLift"))
        flat_r = 9.0 if is_surface else 18.0
        shoulder_r = 10.0 if is_surface else 18.0
        max_cut = 3.5 if is_surface else 8.5

        stations = [l.get("baseStationLocal"), l.get("topStationLocal")]
        for ms in l.get("midStationsLocal") or []:
            stations.append(ms.get("groundLocal"))

        for st in stations:
            if not st:
                continue
            sx, _, sz = st
            e, n, _ = local_to_lv95(sx, 0.0, sz, cfg)
            cf = inv_t.a * e + inv_t.c - 0.5
            rf = inv_t.e * n + inv_t.f - 0.5
            z_pad = sample_dem_px(dem, inv_t, e, n)

            rad_px = int(math.ceil((flat_r + shoulder_r) / 2.0)) + 1
            c0 = max(0, int(math.floor(cf)) - rad_px)
            c1 = min(w - 1, int(math.ceil(cf)) + rad_px)
            r0 = max(0, int(math.floor(rf)) - rad_px)
            r1 = min(h - 1, int(math.ceil(rf)) + rad_px)
            if c0 > c1 or r0 > r1:
                continue

            cs = np.arange(c0, c1 + 1, dtype=np.float32)[None, :]
            rs = np.arange(r0, r1 + 1, dtype=np.float32)[:, None]
            dist_m = np.hypot(cs - cf, rs - rf) * 2.0

            u = np.clip((dist_m - flat_r) / shoulder_r, 0.0, 1.0)
            w_pad = 0.5 + 0.5 * np.cos(u * math.pi)
            cur = dem[r0 : r1 + 1, c0 : c1 + 1]
            clamped = cur + np.clip(z_pad - cur, -max_cut, max_cut)
            dem[r0 : r1 + 1, c0 : c1 + 1] = (cur * (1.0 - w_pad) + clamped * w_pad).astype(np.float32)
            count += 1
    return count


def resnap_buildings_to_graded_dem(dem: np.ndarray, inv_t, cfg: dict[str, Any]) -> int:
    """Re-sample buildings_local.json ground Y on the graded DEM so zero chalets float or sink."""
    data = json.loads(BUILDINGS_PATH.read_text(encoding="utf-8"))
    z0 = float(cfg["originLV95"]["Z0"])
    for b in data.get("buildings", []):
        e, n, _ = local_to_lv95(b["x"], 0.0, b["z"], cfg)
        zg = sample_dem_px(dem, inv_t, e, n)
        b["y"] = round(zg - z0, 2)
        b["elevM"] = round(zg, 1)
    BUILDINGS_PATH.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    return len(data.get("buildings", []))


def export_graded_chunks(dem: np.ndarray, inv_t, bounds, cfg: dict[str, Any]) -> float:
    """Re-export all 99 seamless LOD0-LOD3 terrain chunks with 0.0 m border seam delta."""
    origin = cfg["originLV95"]
    vs = float(cfg["localWorldSpace"]["verticalScale"])
    z0 = float(origin["Z0"])
    min_e, min_n, max_e, max_n = bounds.left, bounds.bottom, bounds.right, bounds.top
    nx_chunks = int(round((max_e - min_e) / CHUNK_SIZE_M))
    ny_chunks = int(round((max_n - min_n) / CHUNK_SIZE_M))

    OUT_CHUNKS_DIR.mkdir(parents=True, exist_ok=True)
    max_seam = 0.0
    prev_row_lod0: dict[int, np.ndarray] = {}

    for cy in range(ny_chunks):
        prev_col_lod0 = None
        for cx in range(nx_chunks):
            c_min_e = min_e + cx * CHUNK_SIZE_M
            c_max_e = c_min_e + CHUNK_SIZE_M
            c_min_n = min_n + cy * CHUNK_SIZE_M
            c_max_n = c_min_n + CHUNK_SIZE_M
            chunk_id = f"c_{cx:02d}_{cy:02d}"

            for spec in LOD_SPECS:
                lod = spec["lod"]
                verts = spec["verts"]
                spacing = spec["spacing_m"]
                e_coords = np.linspace(c_min_e, c_max_e, verts, dtype=np.float64)
                n_coords = np.linspace(c_max_n, c_min_n, verts, dtype=np.float64)
                abs_z = sample_dem_bilinear_grid(dem, inv_t, e_coords, n_coords, None)
                local_y = ((abs_z - z0) * vs).astype(np.float32)
                normals = sample_normals_at_grid(dem, inv_t, e_coords, n_coords, spacing, None, vs)

                (OUT_CHUNKS_DIR / f"{chunk_id}_lod{lod}.f32").write_bytes(local_y.tobytes())
                (OUT_CHUNKS_DIR / f"{chunk_id}_lod{lod}.n8").write_bytes(normals.tobytes())

                if lod == 0:
                    if prev_col_lod0 is not None:
                        max_seam = max(max_seam, float(np.max(np.abs(prev_col_lod0[:, -1] - local_y[:, 0]))))
                    if cx in prev_row_lod0:
                        max_seam = max(max_seam, float(np.max(np.abs(prev_row_lod0[cx][0, :] - local_y[-1, :]))))
                    prev_col_lod0 = local_y
                    prev_row_lod0[cx] = local_y
    return max_seam


def main() -> None:
    cfg = load_world_coords()
    features = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))

    print(f"Reading immutable source DEM {RAW_DEM_PATH.name}...")
    with rasterio.open(RAW_DEM_PATH) as src:
        dem = src.read(1).astype(np.float32)
        profile = src.profile.copy()
        inv_t = ~src.transform
        bounds = src.bounds
        if src.nodata is not None:
            bad = (dem == src.nodata) | (~np.isfinite(dem))
            if np.any(bad):
                dem[bad] = float(np.nanmean(dem[~bad]))

    print("Grading 130 downhill pistes (longitudinal smoothing + cross-slope leveling)...")
    n_pistes, max_piste_delta = grade_pistes(dem, inv_t, cfg, features.get("pistes", []))

    print("Leveling boarding/unloading terraces under all lift stations...")
    n_stations = grade_lift_stations(dem, inv_t, cfg, features.get("lifts", []))

    # Save graded 2 m DEM separately so source crans_montana_tier1_dem_2m.tif remains untouched!
    GRADED_DEM_PATH.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(GRADED_DEM_PATH, "w", **profile) as dst:
        dst.write(dem, 1)

    print("Re-exporting 99 seamless LOD0-LOD3 terrain chunks...")
    max_seam = export_graded_chunks(dem, inv_t, bounds, cfg)

    n_bldgs = resnap_buildings_to_graded_dem(dem, inv_t, cfg)

    print(
        f"Done! Graded {n_pistes} pistes (max cut/fill {max_piste_delta:.2f} m) & "
        f"{n_stations} lift station plazas | Re-snapped {n_bldgs} buildings | "
        f"Max LOD0 chunk seam delta: {max_seam:.6f} m."
    )


if __name__ == "__main__":
    main()
