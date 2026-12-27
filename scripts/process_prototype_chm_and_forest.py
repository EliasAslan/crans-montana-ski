"""Process official Swiss prototype corridor datasets into CHM, forest masks & visual QA images.

No production viewer files are modified by this script.

Inputs:
  - data/processed/tier1/crans_montana_tier1_dem_2m.tif  (swissALTI3D 2 m DTM)
  - data/raw/prototype_corridor/swisssurface3d_raster/*.tif  (12 x 0.5 m DSM COGs)
  - data/raw/prototype_corridor/swissimage_2m/*.tif          (12 x 2.0 m RGB COGs)
  - data/raw/prototype_corridor/swisstlm3d_wald/*.png        (2.0 m WMS RGBA)
  - data/processed/tier1/buildings_local.json                (building footprint masking)
  - data/processed/tier1/features_local.json                 (piste/lift QA overlay)
  - data/processed/tier1/forest_polygons_local.json          (existing OSM forest comparison)

Outputs:
  - data/processed/prototype_corridor/:
      dtm_2m.tif, dsm_2m.tif, chm_2m.tif, swissimage_2m.tif
      forest_mask_tlm_2m.png        (R=dense forest, G=sparse forest, B=bush forest)
      forest_mask_hybrid_2m.png     (R=TLM+CHM verified canopy, G=CHM height 0..35m, B=building mask)
      chm_qa_stats.json
  - reports/prototype_qa/:
      01_swissimage_2m_overview.png
      02_swisstlm3d_forest_vs_osm.png
      03_chm_raw_and_building_masked.png
      04_canopy_composite_qa.png
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.merge import merge
from rasterio.transform import from_bounds
from rasterio.windows import from_bounds as window_from_bounds

ROOT = Path(__file__).resolve().parent.parent
RAW_PROTO = ROOT / "data" / "raw" / "prototype_corridor"
TIER1 = ROOT / "data" / "processed" / "tier1"
OUT_DATA = ROOT / "data" / "processed" / "prototype_corridor"
OUT_QA = ROOT / "reports" / "prototype_qa"

MIN_E, MAX_E = 2602000.0, 2607000.0
MIN_N, MAX_N = 1129000.0, 1136000.0
WIDTH_PX = 2500
HEIGHT_PX = 3500
CELL_M = 2.0


def lv95_to_px(e: float, n: float) -> tuple[float, float]:
    c = (e - MIN_E) / CELL_M
    r = (MAX_N - n) / CELL_M
    return c, r


def make_heatmap_rgb(arr: np.ndarray, vmin: float = 0.0, vmax: float = 32.0) -> np.ndarray:
    """Perceptually clear blue -> teal -> emerald -> gold -> coral height heatmap."""
    t = np.clip((arr - vmin) / max(vmax - vmin, 1e-6), 0.0, 1.0)
    stops = np.array([
        [0.00, 0.14, 0.19, 0.27],
        [0.10, 0.16, 0.36, 0.44],
        [0.30, 0.18, 0.56, 0.42],
        [0.60, 0.52, 0.78, 0.32],
        [0.85, 0.94, 0.72, 0.22],
        [1.00, 0.92, 0.32, 0.24],
    ], dtype=np.float32)
    r = np.interp(t, stops[:, 0], stops[:, 1])
    g = np.interp(t, stops[:, 0], stops[:, 2])
    b = np.interp(t, stops[:, 0], stops[:, 3])
    return np.round(np.stack([r, g, b], axis=-1) * 255.0).astype(np.uint8)


def main() -> None:
    OUT_DATA.mkdir(parents=True, exist_ok=True)
    OUT_QA.mkdir(parents=True, exist_ok=True)
    coords_cfg = json.loads((ROOT / "config" / "world_coords.json").read_text(encoding="utf-8"))
    e0, n0 = float(coords_cfg["originLV95"]["E0"]), float(coords_cfg["originLV95"]["N0"])
    dst_transform = from_bounds(MIN_E, MIN_N, MAX_E, MAX_N, WIDTH_PX, HEIGHT_PX)

    # 1. Crop swissALTI3D 2 m DTM directly from verified local Tier 1 GeoTIFF
    dtm_src_path = TIER1 / "crans_montana_tier1_dem_2m.tif"
    with rasterio.open(dtm_src_path) as src:
        dtm_crs = str(src.crs)
        dtm_res = src.res
        dtm_bounds = src.bounds
        win = window_from_bounds(MIN_E, MIN_N, MAX_E, MAX_N, transform=src.transform)
        dtm = src.read(1, window=win, out_shape=(HEIGHT_PX, WIDTH_PX), resampling=Resampling.bilinear).astype(np.float32)
        dtm_nodata = src.nodata
    if dtm_nodata is not None:
        dtm = np.where(dtm == dtm_nodata, np.nan, dtm)

    # Deduplicate by tile key keeping latest vintage per 1 km² tile
    def latest_tiles(folder: Path) -> list[Path]:
        by_key: dict[str, Path] = {}
        for p in sorted(folder.glob("*.tif")):
            parts = p.stem.split("_")
            key = next((x for x in parts if "-" in x and len(x) == 9), p.stem)
            by_key[key] = p
        return [by_key[k] for k in sorted(by_key)]

    # 2. Mosaic swissSURFACE3D 0.5 m DSM tiles -> exact aligned 2.0 m grid
    dsm_paths = latest_tiles(RAW_PROTO / "swisssurface3d_raster")
    dsm_srcs = [rasterio.open(p) for p in dsm_paths]
    dsm_crs = str(dsm_srcs[0].crs)
    dsm_native_res = dsm_srcs[0].res
    dsm_mosaic, dsm_tf = merge(
        dsm_srcs,
        bounds=(MIN_E, MIN_N, MAX_E, MAX_N),
        res=(CELL_M, CELL_M),
        resampling=Resampling.average,
        nodata=np.nan,
    )
    for s in dsm_srcs:
        s.close()
    dsm = dsm_mosaic[0].astype(np.float32)
    # Guard exact shape
    dsm = dsm[:HEIGHT_PX, :WIDTH_PX]

    # 3. Mosaic SWISSIMAGE 2.0 m RGB tiles (latest vintage per tile key)
    img_paths = latest_tiles(RAW_PROTO / "swissimage_2m")
    img_srcs = [rasterio.open(p) for p in img_paths]
    img_crs = str(img_srcs[0].crs)
    img_mosaic, _ = merge(
        img_srcs,
        bounds=(MIN_E, MIN_N, MAX_E, MAX_N),
        res=(CELL_M, CELL_M),
        resampling=Resampling.bilinear,
    )
    for s in img_srcs:
        s.close()
    ortho_rgb = np.transpose(img_mosaic[:3, :HEIGHT_PX, :WIDTH_PX], (1, 2, 0)).astype(np.uint8)

    # 4. Compute raw CHM = DSM - DTM
    valid = np.isfinite(dtm) & np.isfinite(dsm)
    chm_raw = np.where(valid, dsm - dtm, np.nan).astype(np.float32)

    # 5. Parse swissTLM3D Forest WMS classes (exact opaque RGB colors verified from WMS output)
    tlm_rgba = np.asarray(
        Image.open(RAW_PROTO / "swisstlm3d_wald" / "swisstlm3d_wald_2m_2602-1129_2607-1136.png").convert("RGBA")
    )
    opaque = tlm_rgba[:, :, 3] >= 200
    rgb = tlm_rgba[:, :, :3].astype(np.int16)
    # Nearest-class classification inside opaque pixels (handles slight antialiasing cleanly)
    c_dense = np.array([26, 110, 17], dtype=np.int16)
    c_sparse = np.array([146, 181, 134], dtype=np.int16)
    c_bush = np.array([149, 201, 89], dtype=np.int16)
    d_dense = np.linalg.norm(rgb - c_dense, axis=-1)
    d_sparse = np.linalg.norm(rgb - c_sparse, axis=-1)
    d_bush = np.linalg.norm(rgb - c_bush, axis=-1)
    tlm_dense = opaque & (d_dense <= d_sparse) & (d_dense <= d_bush)
    tlm_sparse = opaque & (d_sparse < d_dense) & (d_sparse <= d_bush)
    tlm_bush = opaque & (d_bush < d_dense) & (d_bush < d_sparse)
    tlm_any = tlm_dense | tlm_sparse | tlm_bush

    # 6. Rasterize existing OSM forest mask into the exact same 2.0 m grid for comparison
    osm_forest_data = json.loads((TIER1 / "forest_polygons_local.json").read_text(encoding="utf-8"))
    osm_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    osm_draw = ImageDraw.Draw(osm_img)
    for poly in osm_forest_data.get("forests", []):
        outer = [lv95_to_px(e0 + pt[0], n0 - pt[1]) for pt in poly["outer"]]
        if len(outer) >= 3:
            osm_draw.polygon(outer, fill=255)
        for inner in poly.get("inners", []):
            hole = [lv95_to_px(e0 + pt[0], n0 - pt[1]) for pt in inner]
            if len(hole) >= 3:
                osm_draw.polygon(hole, fill=0)
    osm_forest = np.asarray(osm_img) > 127

    # 7. Rasterize building footprints (+3 m buffer) to separate buildings from trees in CHM
    bldg_data = json.loads((TIER1 / "buildings_local.json").read_text(encoding="utf-8"))
    bldg_img = Image.new("L", (WIDTH_PX, HEIGHT_PX), 0)
    bldg_draw = ImageDraw.Draw(bldg_img)
    bldg_count_in_box = 0
    for b in bldg_data.get("buildings", []):
        be = e0 + b["x"]
        bn = n0 - b["z"]
        if be < MIN_E - 60 or be > MAX_E + 60 or bn < MIN_N - 60 or bn > MAX_N + 60:
            continue
        bldg_count_in_box += 1
        cx, cy = lv95_to_px(be, bn)
        hw = (max(b["w"], 4.0) * 0.5 + 3.0) / CELL_M
        hl = (max(b["l"], 4.0) * 0.5 + 3.0) / CELL_M
        yaw = float(b.get("yaw") or 0.0)
        ca, sa = math.cos(yaw), math.sin(yaw)
        corners = []
        for sx, sz in ((-hw, -hl), (hw, -hl), (hw, hl), (-hw, hl)):
            px = cx + sx * ca - sz * sa
            py = cy + sx * sa + sz * ca
            corners.append((px, py))
        bldg_draw.polygon(corners, fill=255)
    bldg_mask = np.asarray(bldg_img) > 127

    # Compute slope from DTM to identify steep-cliff DSM/DTM mismatch artifacts
    gy, gx = np.gradient(dtm, CELL_M)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)

    # 8. Separate CHM metrics honestly
    open_ground = valid & (~tlm_any) & (~bldg_mask) & (slope_deg < 25.0)
    open_res = chm_raw[open_ground]
    chm_bldg_masked = np.where(valid & (~bldg_mask), chm_raw, np.nan)
    chm_clean = np.clip(np.where(np.isfinite(chm_bldg_masked), chm_bldg_masked, 0.0), 0.0, 45.0)

    # Detect non-forest tall objects (remaining unmapped buildings, pylons, cables, cliffs)
    tall_outside_forest = valid & (~bldg_mask) & (~tlm_any) & (chm_raw > 3.0)
    tall_on_steep_rock = tall_outside_forest & (slope_deg >= 35.0)
    extreme_outliers = valid & (chm_raw > 45.0)
    negative_anomalies = valid & (chm_raw < -1.0)

    # Forest interior CHM stats
    forest_chm = chm_raw[valid & tlm_dense & (~bldg_mask)]
    sparse_chm = chm_raw[valid & tlm_sparse & (~bldg_mask)]
    bush_chm = chm_raw[valid & tlm_bush & (~bldg_mask)]

    # Agreement stats: TLM3D vs OSM
    inter_tlm_osm = int((tlm_any & osm_forest).sum())
    union_tlm_osm = int((tlm_any | osm_forest).sum())
    iou_tlm_osm = inter_tlm_osm / max(union_tlm_osm, 1)

    # Hybrid preliminary canopy mask:
    # Dense/sparse TLM forest where CHM >= 2.0 m (actual canopy), OR TLM core with low undergrowth flagged
    chm_canopy_2m = valid & (~bldg_mask) & (chm_raw >= 2.0) & (chm_raw <= 45.0)
    hybrid_verified_canopy = tlm_any & chm_canopy_2m
    tlm_clearings = tlm_any & valid & (~bldg_mask) & (chm_raw < 2.0)

    stats = {
        "corridorLV95": {"minE": MIN_E, "maxE": MAX_E, "minN": MIN_N, "maxN": MAX_N, "crs": "EPSG:2056"},
        "grid": {"widthPx": WIDTH_PX, "heightPx": HEIGHT_PX, "cellM": CELL_M, "totalAreaKm2": 35.0},
        "alignment": {
            "dtmSourceCRS": dtm_crs,
            "dtmNativeResM": list(dtm_res),
            "dtmTier1Bounds": [dtm_bounds.left, dtm_bounds.bottom, dtm_bounds.right, dtm_bounds.top],
            "dsmSourceCRS": dsm_crs,
            "dsmNativeResM": list(dsm_native_res),
            "dsmTileCount": len(dsm_paths),
            "swissimageCRS": img_crs,
            "swissimageTileCount": len(img_paths),
            "openGroundResidualMedianM": round(float(np.nanmedian(open_res)), 3),
            "openGroundResidualIQR_M": [
                round(float(np.nanpercentile(open_res, 25)), 3),
                round(float(np.nanpercentile(open_res, 75)), 3),
            ],
            "openGroundResidualP95AbsM": round(float(np.nanpercentile(np.abs(open_res), 95)), 3),
            "validOverlapPct": round(float(valid.mean() * 100.0), 2),
        },
        "elevationRangeM": {
            "dtmMin": round(float(np.nanmin(dtm)), 1),
            "dtmMax": round(float(np.nanmax(dtm)), 1),
            "dsmMin": round(float(np.nanmin(dsm)), 1),
            "dsmMax": round(float(np.nanmax(dsm)), 1),
        },
        "forestComparison": {
            "tlmDenseForestPct": round(float(tlm_dense.mean() * 100.0), 2),
            "tlmSparseForestPct": round(float(tlm_sparse.mean() * 100.0), 2),
            "tlmBushForestPct": round(float(tlm_bush.mean() * 100.0), 2),
            "tlmTotalForestPct": round(float(tlm_any.mean() * 100.0), 2),
            "osmForestPct": round(float(osm_forest.mean() * 100.0), 2),
            "tlmVsOsmIoU": round(float(iou_tlm_osm), 3),
            "tlmOnlyPct": round(float((tlm_any & ~osm_forest).mean() * 100.0), 2),
            "osmOnlyPct": round(float((osm_forest & ~tlm_any).mean() * 100.0), 2),
        },
        "canopyHeightsM": {
            "denseForest": {
                "p25": round(float(np.nanpercentile(forest_chm, 25)), 2),
                "median": round(float(np.nanpercentile(forest_chm, 50)), 2),
                "p75": round(float(np.nanpercentile(forest_chm, 75)), 2),
                "p95": round(float(np.nanpercentile(forest_chm, 95)), 2),
                "pctAbove2m": round(float((forest_chm >= 2.0).mean() * 100.0), 1),
            },
            "sparseForest": {
                "median": round(float(np.nanpercentile(sparse_chm, 50)), 2),
                "p75": round(float(np.nanpercentile(sparse_chm, 75)), 2),
                "pctAbove2m": round(float((sparse_chm >= 2.0).mean() * 100.0), 1),
            },
            "bushForest": {
                "median": round(float(np.nanpercentile(bush_chm, 50)), 2),
                "p75": round(float(np.nanpercentile(bush_chm, 75)), 2),
                "pctAbove2m": round(float((bush_chm >= 2.0).mean() * 100.0), 1),
            },
            "tlmClearingsUnder2mPctOfTlm": round(float(tlm_clearings.sum() / max(tlm_any.sum(), 1) * 100.0), 1),
        },
        "artifactsAndLimitations": {
            "buildingsMaskedCount": bldg_count_in_box,
            "buildingMaskAreaPct": round(float(bldg_mask.mean() * 100.0), 2),
            "tallOutsideForestPct": round(float(tall_outside_forest.mean() * 100.0), 2),
            "tallOnSteepRockPct": round(float(tall_on_steep_rock.mean() * 100.0), 2),
            "extremeOutliersGt45mPx": int(extreme_outliers.sum()),
            "negativeAnomaliesLtNeg1mPx": int(negative_anomalies.sum()),
        },
    }

    # Save aligned GeoTIFF data products
    tif_profile = {
        "driver": "GTiff", "height": HEIGHT_PX, "width": WIDTH_PX,
        "count": 1, "dtype": "float32", "crs": "EPSG:2056",
        "transform": dst_transform, "compress": "deflate",
    }
    with rasterio.open(OUT_DATA / "dtm_2m.tif", "w", **tif_profile) as dst:
        dst.write(dtm, 1)
    with rasterio.open(OUT_DATA / "dsm_2m.tif", "w", **tif_profile) as dst:
        dst.write(dsm, 1)
    with rasterio.open(OUT_DATA / "chm_2m.tif", "w", **tif_profile) as dst:
        dst.write(chm_raw, 1)
    rgb_profile = {**tif_profile, "count": 3, "dtype": "uint8"}
    with rasterio.open(OUT_DATA / "swissimage_2m.tif", "w", **rgb_profile) as dst:
        dst.write(np.transpose(ortho_rgb, (2, 0, 1)))

    # Save preliminary forest masks (NOT loaded by production viewer)
    tlm_mask_rgb = np.stack([
        (tlm_dense.astype(np.uint8) * 255),
        (tlm_sparse.astype(np.uint8) * 255),
        (tlm_bush.astype(np.uint8) * 255),
    ], axis=-1)
    Image.fromarray(tlm_mask_rgb, mode="RGB").save(OUT_DATA / "forest_mask_tlm_2m.png", optimize=True)

    chm_u8 = np.round(np.clip(chm_clean / 35.0, 0.0, 1.0) * 255.0).astype(np.uint8)
    hybrid_rgb = np.stack([
        (hybrid_verified_canopy.astype(np.uint8) * 255),
        chm_u8,
        (bldg_mask.astype(np.uint8) * 255),
    ], axis=-1)
    Image.fromarray(hybrid_rgb, mode="RGB").save(OUT_DATA / "forest_mask_hybrid_2m.png", optimize=True)
    (OUT_DATA / "chm_qa_stats.json").write_text(json.dumps(stats, indent=2), encoding="utf-8")

    # --- Generate Visual QA Images (downscaled cleanly 750x1000 per panel for crisp inspection) ---
    features = json.loads((TIER1 / "features_local.json").read_text(encoding="utf-8"))

    def draw_pistes(pil_img: Image.Image, color=(60, 175, 255), width=2) -> None:
        dr = ImageDraw.Draw(pil_img)
        for p in features.get("pistes", []):
            if p.get("pisteType") != "downhill":
                continue
            pts = [lv95_to_px(e0 + q[0], n0 - q[2]) for q in p.get("pointsLocal") or []]
            pts = [(x * 0.5, y * 0.5) for x, y in pts]
            if len(pts) >= 2:
                dr.line(pts, fill=color, width=width)

    def half_img(arr: np.ndarray) -> Image.Image:
        return Image.fromarray(arr).resize((1250, 1000), Image.Resampling.BILINEAR)

    # QA 1: SWISSIMAGE aerial overview + pistes
    qa1 = half_img(ortho_rgb)
    draw_pistes(qa1, color=(255, 80, 70), width=2)
    qa1.save(OUT_QA / "01_swissimage_2m_overview.png", optimize=True)

    # QA 2: TLM3D Forest vs OSM Forest (Green=Agree, Cyan=TLM only, Magenta=OSM only)
    diff_vis = np.full((HEIGHT_PX, WIDTH_PX, 3), 24, dtype=np.uint8)
    diff_vis[tlm_any & osm_forest] = [44, 178, 92]      # Both agree
    diff_vis[tlm_any & ~osm_forest] = [46, 198, 224]    # TLM3D only
    diff_vis[osm_forest & ~tlm_any] = [224, 72, 168]    # OSM only
    p_left = half_img(tlm_mask_rgb)
    p_mid = half_img(np.stack([osm_forest * 50, osm_forest * 190, osm_forest * 90], axis=-1).astype(np.uint8))
    p_right = half_img(diff_vis)
    qa2 = Image.new("RGB", (1250 * 3, 1000))
    qa2.paste(p_left, (0, 0))
    qa2.paste(p_mid, (1250, 0))
    qa2.paste(p_right, (2500, 0))
    qa2.save(OUT_QA / "02_swisstlm3d_forest_vs_osm.png", optimize=True)

    # QA 3: Raw CHM vs Building-Masked CHM
    chm_raw_vis = make_heatmap_rgb(np.clip(np.where(np.isfinite(chm_raw), chm_raw, 0.0), 0.0, 32.0), 0, 32)
    chm_masked_vis = make_heatmap_rgb(chm_clean, 0, 32)
    chm_masked_vis[bldg_mask] = [235, 64, 52]  # red = masked buildings
    qa3 = Image.new("RGB", (1250 * 2, 1000))
    qa3.paste(half_img(chm_raw_vis), (0, 0))
    qa3.paste(half_img(chm_masked_vis), (1250, 0))
    qa3.save(OUT_QA / "03_chm_raw_and_building_masked.png", optimize=True)

    # QA 4: 4-panel composite (Aerial | TLM3D | CHM Canopy | Hybrid Verified Forest)
    hyb_vis = ortho_rgb.copy()
    # Tint verified canopy emerald, TLM clearings amber, buildings red
    hyb_vis[hybrid_verified_canopy] = np.clip(hyb_vis[hybrid_verified_canopy] * 0.45 + np.array([28, 195, 95]) * 0.55, 0, 255).astype(np.uint8)
    hyb_vis[tlm_clearings] = np.clip(hyb_vis[tlm_clearings] * 0.45 + np.array([245, 178, 52]) * 0.55, 0, 255).astype(np.uint8)
    hyb_vis[bldg_mask] = [230, 60, 50]
    p4 = half_img(hyb_vis)
    draw_pistes(p4, color=(80, 200, 255), width=2)
    qa4 = Image.new("RGB", (1250 * 2, 1000 * 2))
    qa4.paste(qa1, (0, 0))
    qa4.paste(p_left, (1250, 0))
    qa4.paste(half_img(chm_masked_vis), (0, 1000))
    qa4.paste(p4, (1250, 1000))
    qa4.save(OUT_QA / "04_canopy_composite_qa.png", optimize=True)

    print(json.dumps(stats, indent=2))
    print(f"\nSaved data products to {OUT_DATA.relative_to(ROOT)} and visual QA PNGs to {OUT_QA.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
