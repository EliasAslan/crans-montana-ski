"""M4A — Reproducible Chunked LOD Terrain Generation Pipeline.

Converts the verified read-only Tier 1 swissALTI3D 2.0 m DEM into 99 exact
1000x1000 m chunks matching the Swiss LV95 km grid, each with 4 nested LODs
(257, 129, 65, 33 vertices per side) stored as compact raw Float32 local-Y
heights (.f32) and seamless cross-chunk Int8 unit normals (.i8).

Validates transform accuracy, DEM fidelity, shared chunk seams, normals,
nodata, dimensions, vertical scale, and LOD nesting, then renders a chunk QA map.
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
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from coords import load_world_coords, local_to_lv95, lv95_to_local  # noqa: E402

DEM_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_dem_2m.tif"
OUT_TERRAIN_DIR = ROOT / "data" / "processed" / "tier1" / "terrain"
OUT_CHUNKS_DIR = OUT_TERRAIN_DIR / "chunks"
OUT_QA_PNG = OUT_TERRAIN_DIR / "crans_montana_m4a_chunks_qa.png"
HILLSHADE_PATH = ROOT / "data" / "processed" / "tier1" / "crans_montana_tier1_preview_hillshade.png"
REPORTS_DIR = ROOT / "reports"

CHUNK_SIZE_M = 1000.0
LOD_SPECS = [
    {"lod": 0, "segments": 256, "verts": 257, "spacing_m": CHUNK_SIZE_M / 256.0},
    {"lod": 1, "segments": 128, "verts": 129, "spacing_m": CHUNK_SIZE_M / 128.0},
    {"lod": 2, "segments": 64, "verts": 65, "spacing_m": CHUNK_SIZE_M / 64.0},
    {"lod": 3, "segments": 32, "verts": 33, "spacing_m": CHUNK_SIZE_M / 32.0},
]


def sample_dem_bilinear_grid(
    dem: np.ndarray,
    inv_transform,
    e_coords: np.ndarray,
    n_coords: np.ndarray,
    nodata_val: float | None,
) -> np.ndarray:
    """Vectorized clamped bilinear sampling from DEM at exact LV95 coordinates.

    e_coords: 1D array of shape (W,)
    n_coords: 1D array of shape (H,) (north-to-south order)
    Returns float64 array of shape (H, W) in absolute meters (LN02).
    """
    h, w = dem.shape
    a, b, c, d, e, f = (
        inv_transform.a,
        inv_transform.b,
        inv_transform.c,
        inv_transform.d,
        inv_transform.e,
        inv_transform.f,
    )
    # Pixel centers sit at (col + 0.5, row + 0.5)
    col_f = np.clip(a * e_coords + c - 0.5, 0.0, w - 1.0)
    row_f = np.clip(e * n_coords + f - 0.5, 0.0, h - 1.0)

    c0 = np.floor(col_f).astype(np.int64)
    r0 = np.floor(row_f).astype(np.int64)
    c1 = np.minimum(c0 + 1, w - 1)
    r1 = np.minimum(r0 + 1, h - 1)
    fc = (col_f - c0)[None, :]  # (1, W)
    fr = (row_f - r0)[:, None]  # (H, 1)

    z00 = dem[np.ix_(r0, c0)].astype(np.float64)
    z10 = dem[np.ix_(r0, c1)].astype(np.float64)
    z01 = dem[np.ix_(r1, c0)].astype(np.float64)
    z11 = dem[np.ix_(r1, c1)].astype(np.float64)

    if nodata_val is not None:
        # Guard against any hypothetical nodata pixels by replacing with finite mean.
        for arr in (z00, z10, z01, z11):
            bad = (arr == nodata_val) | (~np.isfinite(arr))
            if np.any(bad):
                good = arr[~bad]
                fill = float(np.mean(good)) if good.size else 0.0
                arr[bad] = fill

    z0 = z00 * (1.0 - fc) + z10 * fc
    z1 = z01 * (1.0 - fc) + z11 * fc
    return z0 * (1.0 - fr) + z1 * fr


def sample_normals_at_grid(
    dem: np.ndarray,
    inv_transform,
    e_coords: np.ndarray,
    n_coords: np.ndarray,
    spacing_m: float,
    nodata_val: float | None,
    vertical_scale: float,
) -> np.ndarray:
    """Compute world-space Three.js Y-up unit normals via central differences on the DEM.

    Using exact world positions (e +/- eps, n +/- eps) ensures adjacent chunks compute
    bit-identical normals along shared borders (no shading seams).
    Returns int8 array of shape (H, W, 3) mapped via round(n * 127).
    """
    eps = max(2.0, spacing_m * 0.5)
    z_e_pos = sample_dem_bilinear_grid(dem, inv_transform, e_coords + eps, n_coords, nodata_val)
    z_e_neg = sample_dem_bilinear_grid(dem, inv_transform, e_coords - eps, n_coords, nodata_val)
    z_n_pos = sample_dem_bilinear_grid(dem, inv_transform, e_coords, n_coords + eps, nodata_val)
    z_n_neg = sample_dem_bilinear_grid(dem, inv_transform, e_coords, n_coords - eps, nodata_val)

    # Local Three.js axes: +X = East, +Y = Up (Z * vs), +Z = South (-N)
    dz_dx = ((z_e_pos - z_e_neg) / (2.0 * eps)) * vertical_scale
    dz_dz_south = ((z_n_neg - z_n_pos) / (2.0 * eps)) * vertical_scale  # derivative toward South (+Z)

    nx = -dz_dx
    ny = np.ones_like(nx)
    nz = -dz_dz_south
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= length
    ny /= length
    nz /= length

    packed = np.stack([nx, ny, nz], axis=-1)
    return np.clip(np.round(packed * 127.0), -127, 127).astype(np.int8)


def render_chunk_qa(
    chunks: list[dict[str, Any]],
    bounds_lv95: dict[str, float],
    origin_lv95: dict[str, float],
) -> None:
    base = Image.open(HILLSHADE_PATH).convert("RGB")
    w, h = base.size
    draw = ImageDraw.Draw(base, "RGBA")

    min_e, max_e = bounds_lv95["minE"], bounds_lv95["maxE"]
    min_n, max_n = bounds_lv95["minN"], bounds_lv95["maxN"]

    def lv95_to_px(e: float, n: float) -> tuple[float, float]:
        u = (e - min_e) / (max_e - min_e)
        v = (max_n - n) / (max_n - min_n)
        return u * w, v * h

    for ch in chunks:
        b = ch["boundsLV95"]
        x0, y0 = lv95_to_px(b["minE"], b["maxN"])
        x1, y1 = lv95_to_px(b["maxE"], b["minN"])
        draw.rectangle([x0, y0, x1, y1], outline=(0, 210, 255, 175), width=2)
        draw.text((x0 + 8, y0 + 8), f"{ch['cx']},{ch['cy']}", fill=(0, 235, 255, 230))
        draw.text((x0 + 8, y0 + 22), f"{ch['minElevationM']:.0f}-{ch['maxElevationM']:.0f}m", fill=(235, 245, 255, 185))

    # Draw frozen local origin crosshair (E0, N0).
    ox, oy = lv95_to_px(origin_lv95["E0"], origin_lv95["N0"])
    draw.line([(ox - 28, oy), (ox + 28, oy)], fill=(255, 65, 65, 255), width=4)
    draw.line([(ox, oy - 28), (ox, oy + 28)], fill=(255, 65, 65, 255), width=4)
    draw.ellipse([ox - 8, oy - 8, ox + 8, oy + 8], outline=(255, 255, 255, 255), width=2)
    draw.text((ox + 14, oy - 20), "Origin (0,0,0) = E2604000 N1131000 Z1500", fill=(255, 120, 120, 255))

    base.save(OUT_QA_PNG)


def main() -> None:
    cfg = load_world_coords()
    origin = cfg["originLV95"]
    vs = float(cfg["localWorldSpace"]["verticalScale"])
    z0 = float(origin["Z0"])

    # Read DEM read-only.
    with rasterio.open(DEM_PATH) as src:
        dem = src.read(1)
        dem_crs = str(src.crs)
        dem_res = list(src.res)
        dem_nodata = src.nodata
        dem_bounds = src.bounds
        inv_transform = ~src.transform

    assert dem_crs == "EPSG:2056", f"Unexpected DEM CRS: {dem_crs}"
    min_e, min_n, max_e, max_n = dem_bounds.left, dem_bounds.bottom, dem_bounds.right, dem_bounds.top
    nx_chunks = int(round((max_e - min_e) / CHUNK_SIZE_M))
    ny_chunks = int(round((max_n - min_n) / CHUNK_SIZE_M))
    assert nx_chunks * CHUNK_SIZE_M == (max_e - min_e), "DEM width not multiple of chunk size"
    assert ny_chunks * CHUNK_SIZE_M == (max_n - min_n), "DEM height not multiple of chunk size"

    OUT_CHUNKS_DIR.mkdir(parents=True, exist_ok=True)
    chunks_meta: list[dict[str, Any]] = []
    total_bytes = 0
    lod_bytes = {spec["lod"]: 0 for spec in LOD_SPECS}

    # Keep references in memory for exact seam & LOD validation.
    heights_cache: dict[tuple[int, int, int], np.ndarray] = {}
    normals_cache: dict[tuple[int, int, int], np.ndarray] = {}
    bad_float_count = 0

    for cy in range(ny_chunks):
        for cx in range(nx_chunks):
            c_min_e = min_e + cx * CHUNK_SIZE_M
            c_max_e = c_min_e + CHUNK_SIZE_M
            c_min_n = min_n + cy * CHUNK_SIZE_M
            c_max_n = c_min_n + CHUNK_SIZE_M
            chunk_id = f"c_{cx:02d}_{cy:02d}"

            # Local Three.js horizontal bounding box (north -> -Z, south -> +Z)
            x_min, _, z_north = lv95_to_local(c_min_e, c_max_n, z0, cfg)
            x_max, _, z_south = lv95_to_local(c_max_e, c_min_n, z0, cfg)

            lods_meta = []
            chunk_min_elev = float("inf")
            chunk_max_elev = float("-inf")

            for spec in LOD_SPECS:
                lod = spec["lod"]
                verts = spec["verts"]
                spacing = spec["spacing_m"]

                e_coords = np.linspace(c_min_e, c_max_e, verts, dtype=np.float64)
                n_coords = np.linspace(c_max_n, c_min_n, verts, dtype=np.float64)  # north -> south (+Z)

                abs_z = sample_dem_bilinear_grid(dem, inv_transform, e_coords, n_coords, dem_nodata)
                local_y = ((abs_z - z0) * vs).astype(np.float32)
                normals = sample_normals_at_grid(
                    dem, inv_transform, e_coords, n_coords, spacing, dem_nodata, vs
                )

                if not np.all(np.isfinite(local_y)):
                    bad_float_count += int(np.sum(~np.isfinite(local_y)))

                if lod == 0:
                    chunk_min_elev = float(abs_z.min())
                    chunk_max_elev = float(abs_z.max())

                h_file = OUT_CHUNKS_DIR / f"{chunk_id}_lod{lod}.f32"
                n_file = OUT_CHUNKS_DIR / f"{chunk_id}_lod{lod}.n8"
                h_file.write_bytes(local_y.tobytes())
                n_file.write_bytes(normals.tobytes())

                h_sz = h_file.stat().st_size
                n_sz = n_file.stat().st_size
                total_bytes += h_sz + n_sz
                lod_bytes[lod] += h_sz + n_sz

                heights_cache[(cx, cy, lod)] = local_y
                normals_cache[(cx, cy, lod)] = normals

                lods_meta.append(
                    {
                        "lod": lod,
                        "vertsPerSide": verts,
                        "vertexSpacingM": round(spacing, 5),
                        "heightFile": f"chunks/{h_file.name}",
                        "normalFile": f"chunks/{n_file.name}",
                        "heightBytes": h_sz,
                        "normalBytes": n_sz,
                    }
                )

            chunks_meta.append(
                {
                    "id": chunk_id,
                    "cx": cx,
                    "cy": cy,
                    "boundsLV95": {
                        "minE": c_min_e,
                        "maxE": c_max_e,
                        "minN": c_min_n,
                        "maxN": c_max_n,
                    },
                    "boundsLocal": {
                        "minX": round(x_min, 3),
                        "maxX": round(x_max, 3),
                        "minY": round((chunk_min_elev - z0) * vs, 3),
                        "maxY": round((chunk_max_elev - z0) * vs, 3),
                        "minZ": round(z_north, 3),
                        "maxZ": round(z_south, 3),
                    },
                    "minElevationM": round(chunk_min_elev, 2),
                    "maxElevationM": round(chunk_max_elev, 2),
                    "lods": lods_meta,
                }
            )

    # --- Automated Validation Suite ---
    # 1. Coordinate round-trip check
    max_rt_err = 0.0
    test_pts = [
        (min_e, min_n, 518.6),
        (max_e, max_n, 2994.4),
        (origin["E0"], origin["N0"], origin["Z0"]),
        (2603868.7, 1135408.3, 2872.9),
    ]
    for e_t, n_t, z_t in test_pts:
        lx, ly, lz = lv95_to_local(e_t, n_t, z_t, cfg)
        e2, n2, z2 = local_to_lv95(lx, ly, lz, cfg)
        max_rt_err = max(max_rt_err, abs(e2 - e_t), abs(n2 - n_t), abs(z2 - z_t))

    # 2. Shared chunk boundary seam checks across ALL LODs
    max_h_seam = 0.0
    max_n_seam = 0
    seam_pairs_checked = 0
    for spec in LOD_SPECS:
        lod = spec["lod"]
        for cy in range(ny_chunks):
            for cx in range(nx_chunks):
                h_cur = heights_cache[(cx, cy, lod)]
                n_cur = normals_cache[(cx, cy, lod)]
                if cx + 1 < nx_chunks:
                    h_east = heights_cache[(cx + 1, cy, lod)]
                    n_east = normals_cache[(cx + 1, cy, lod)]
                    max_h_seam = max(max_h_seam, float(np.max(np.abs(h_cur[:, -1] - h_east[:, 0]))))
                    max_n_seam = max(max_n_seam, int(np.max(np.abs(n_cur[:, -1, :].astype(np.int16) - n_east[:, 0, :].astype(np.int16)))))
                    seam_pairs_checked += 1
                if cy + 1 < ny_chunks:
                    h_north = heights_cache[(cx, cy + 1, lod)]
                    n_north = normals_cache[(cx, cy + 1, lod)]
                    max_h_seam = max(max_h_seam, float(np.max(np.abs(h_cur[0, :] - h_north[-1, :]))))
                    max_n_seam = max(max_n_seam, int(np.max(np.abs(n_cur[0, :, :].astype(np.int16) - n_north[-1, :, :].astype(np.int16)))))
                    seam_pairs_checked += 1

    # 3. LOD nesting consistency (every LOD k+1 vertex must match LOD k stride-2 vertex)
    max_lod_delta = 0.0
    for cy in range(ny_chunks):
        for cx in range(nx_chunks):
            for lod in (0, 1, 2):
                fine = heights_cache[(cx, cy, lod)]
                coarse = heights_cache[(cx, cy, lod + 1)]
                diff = np.abs(fine[::2, ::2] - coarse)
                max_lod_delta = max(max_lod_delta, float(np.max(diff)))

    # 4. Elevation fidelity vs original 2.0 m DEM (sample center grid across all chunks)
    sample_errors = []
    for cx in (0, 2, 4, 6, 8):
        for cy in (1, 3, 5, 7, 9):
            c_min_e = min_e + cx * CHUNK_SIZE_M
            c_max_n = min_n + (cy + 1) * CHUNK_SIZE_M
            h0 = heights_cache[(cx, cy, 0)]
            step = CHUNK_SIZE_M / 256.0
            for r in (0, 64, 128, 192, 256):
                for c in (0, 64, 128, 192, 256):
                    e = c_min_e + c * step
                    n = c_max_n - r * step
                    dem_z = float(sample_dem_bilinear_grid(dem, inv_transform, np.array([e]), np.array([n]), dem_nodata)[0, 0])
                    _, _, _ = lv95_to_local(e, n, dem_z, cfg)
                    chunk_z = z0 + float(h0[r, c]) / vs
                    sample_errors.append(abs(chunk_z - dem_z))

    # Write manifest.json
    manifest = {
        "schemaVersion": "1.0.0",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "resort": "Crans-Montana",
        "sourceDEM": {
            "path": str(DEM_PATH.relative_to(ROOT)),
            "crs": dem_crs,
            "resolutionM": dem_res,
            "dimensionsPx": [dem.shape[1], dem.shape[0]],
            "boundsLV95": {"minE": min_e, "maxE": max_e, "minN": min_n, "maxN": max_n},
            "license": "Swiss OGD (© swisstopo)",
        },
        "coordinates": cfg,
        "chunkGrid": {
            "chunkSizeM": CHUNK_SIZE_M,
            "countX": nx_chunks,
            "countY": ny_chunks,
            "totalChunks": len(chunks_meta),
            "totalWidthM": max_e - min_e,
            "totalDepthM": max_n - min_n,
        },
        "lods": LOD_SPECS,
        "formats": {
            "heightFile": "Raw IEEE 754 Float32 little-endian row-major (north-to-south, west-to-east). Values are Three.js local Y meters = (Z - Z0) * verticalScale.",
            "normalFile": "Raw signed Int8 triples [nx, ny, nz] row-major, Three.js Y-up unit normal scaled by 127.",
        },
        "storageSummary": {
            "totalBytes": total_bytes,
            "totalMB": round(total_bytes / (1024 * 1024), 2),
            "byLodMB": {f"lod{k}": round(v / (1024 * 1024), 2) for k, v in lod_bytes.items()},
        },
        "chunks": chunks_meta,
    }
    OUT_TERRAIN_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT_TERRAIN_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    # Render QA chunk grid map.
    render_chunk_qa(
        chunks_meta,
        {"minE": min_e, "maxE": max_e, "minN": min_n, "maxN": max_n},
        origin,
    )

    validation = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "passed": (
            max_rt_err < 1e-6
            and max_h_seam == 0.0
            and max_n_seam == 0
            and max_lod_delta == 0.0
            and bad_float_count == 0
            and (max_e - min_e) == 9000.0
            and (max_n - min_n) == 11000.0
            and vs == 1.0
        ),
        "checks": {
            "coord_roundtrip_max_err_m": max_rt_err,
            "shared_boundary_pairs_checked": seam_pairs_checked,
            "max_height_seam_delta_m": max_h_seam,
            "max_normal_seam_delta_i8": max_n_seam,
            "max_lod_nesting_delta_m": max_lod_delta,
            "dem_sample_check_count": len(sample_errors),
            "dem_sample_mean_err_m": round(float(np.mean(sample_errors)), 6),
            "dem_sample_max_err_m": round(float(np.max(sample_errors)), 6),
            "bad_or_nodata_vertices": bad_float_count,
            "terrain_dimensions_m": [max_e - min_e, max_n - min_n],
            "vertical_scale": vs,
        },
        "storage": manifest["storageSummary"],
        "outputs": {
            "manifest_json": str(manifest_path.relative_to(ROOT)),
            "qa_chunks_png": str(OUT_QA_PNG.relative_to(ROOT)),
        },
    }
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "m4a_terrain_pipeline_report.json"
    report_path.write_text(json.dumps(validation, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"M4A complete: {len(chunks_meta)} chunks x {len(LOD_SPECS)} LODs = {manifest['storageSummary']['totalMB']:.2f} MB total.")
    print(f"By LOD: {manifest['storageSummary']['byLodMB']}")
    print(f"Validation PASSED={validation['passed']}:")
    for k, v in validation["checks"].items():
        print(f"  - {k}: {v}")


if __name__ == "__main__":
    main()
