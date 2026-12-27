# Official Swiss Data Acquisition & Coverage Report — Prototype Corridor

**Date:** 2026-12-27  
**Prototype Area:** *Cry d'Er – Bella Lui – Nationale Corridor*  
**Exact LV95 Bounding Box (`EPSG:2056`):** `E: 2,602,000 – 2,605,000` (`3,000 m`), `N: 1,129,000 – 1,133,000` (`4,000 m`) → **`12.0 km²`** (`12 × 1 km²` tiles)  
**Local World Space Equivalents (`config/world_coords.json`):** `X: -2,000 .. +1,000`, `Z: -2,000 .. +2,000`  
**Manifest:** [acquisition_manifest.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/data/raw/prototype_corridor/acquisition_manifest.json) · **Script:** [acquire_prototype_swiss_data.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/acquire_prototype_swiss_data.py)

---

## 1. Acquired & Verified Datasets

| Dataset | Source & Method | CRS / Vertical | Native Res | Vintage | Tiles / Size | License |
| --- | --- | --- | --- | --- | --- | --- |
| **`swissTLM3D Forest`** | Official swisstopo WMS (`ch.swisstopo.swisstlm3d-wald`) | `EPSG:2056` | `2.0 m/px` (`1500×2000` RGBA) | Live official layer | 1 PNG (`241.1 KB`) | Swiss OGD (`© swisstopo`) |
| **`swissSURFACE3D Raster` (DSM)** | STAC (`ch.swisstopo.swisssurface3d-raster`) | `EPSG:2056` / `EPSG:5728` (LN02) | `0.5 m` COG GeoTIFF | `2021–2022` | 12 tiles (`177.1 MB`) | Swiss OGD (`© swisstopo`) |
| **`SWISSIMAGE` (RGB QA)** | STAC (`ch.swisstopo.swissimage-dop10`, `_2_2056.tif` asset) | `EPSG:2056` | `2.0 m` COG GeoTIFF | `2023` | 12 tiles (`2.1 MB`) | Swiss OGD (`© swisstopo`) |
| **`swissALTI3D` (DTM)** | **Already local** (`crans_montana_tier1_dem_2m.tif`) | `EPSG:2056` / `LN02` | `2.0 m` GeoTIFF | Existing Tier 1 | Cropped to `1500×2000` | Swiss OGD (`© swisstopo`) |

*Note on `swissTLM3D` vector bundle:* The full national `swisstlm3d_2026-02` package is `2,749.3 MB` (`.gdb.zip`) / `4,573.7 MB` (`.gpkg.zip`). Using swisstopo's official WMS `ch.swisstopo.swisstlm3d-wald` returns the exact 3 forest classes (*Closed*, *Sparse*, *Bush*) aligned to our integer LV95 box in `241 KB`. If full vector attributes/polygons are needed later for Ski Mode, the national archive remains available via STAC.

---

## 2. Verified Overlap & Alignment

- **Valid overlap across all 4 datasets:** **`100.0%`** over the `1,500 × 2,000` (`2.0 m`) grid (`12.0 km²`).
- **Elevation range:** DTM `1,295.8 – 2,543.3 m`, DSM `1,295.7 – 2,543.3 m` (LN02 meters).
- **Vertical registration (`DSM − DTM` on open ground `< 25°`, non-forest, non-building):**
  - Median residual: **`+0.004 m`** (`4 mm`)
  - IQR (`p25–p75`): **`[-0.023, +0.037] m`**
- **No dataset conflicts** — CRS is uniformly `EPSG:2056` across all four sources, and all 12 `1 km²` tile edges (`2602..2604 × 1129..1132`) mosaic seamlessly with zero gaps.

---

## 3. Storage Summary

- Raw acquired (`data/raw/prototype_corridor/`): **`~179.5 MB`** (SHA-256 recorded in manifest; gitignored per repo policy).
- Processed preliminary products (`data/processed/prototype_corridor/`): aligned `dtm_2m.tif`, `dsm_2m.tif`, `chm_2m.tif`, `swissimage_2m.tif`, `forest_mask_tlm_2m.png`, `forest_mask_hybrid_2m.png`, and `chm_qa_stats.json`.
- **Production viewer untouched** — none of these preliminary products are loaded at runtime yet.
