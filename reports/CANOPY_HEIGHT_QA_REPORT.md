# Canopy-Height Model (CHM) & Forest Mask QA Report

**Date:** 2026-12-27  
**Corridor:** *Cry d'Er – Bella Lui – Nationale* (`12.0 km²`, `1500 × 2000 px @ 2.0 m/px`)  
**Script:** [process_prototype_chm_and_forest.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/process_prototype_chm_and_forest.py) · **Stats:** [chm_qa_stats.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/data/processed/prototype_corridor/chm_qa_stats.json)

---

## 1. Visual QA Products

Generated under `reports/prototype_qa/`:
1. [01_swissimage_2m_overview.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/01_swissimage_2m_overview.png) — 2023 `SWISSIMAGE` 2 m aerial imagery overlaid with OSM downhill pistes.
2. [02_swisstlm3d_forest_vs_osm.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/02_swisstlm3d_forest_vs_osm.png) — 3-panel comparison: `swissTLM3D Forest` (R=closed, G=sparse, B=bush) | existing OSM forest | Agreement diff (green=agree, cyan=TLM-only, magenta=OSM-only).
3. [03_chm_raw_and_building_masked.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/03_chm_raw_and_building_masked.png) — Raw vs. building-masked CHM (`0–32 m`, red = masked buildings).
4. [04_canopy_composite_qa.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/04_canopy_composite_qa.png) — 4-panel composite (Aerial | TLM3D Forest | Building-Masked CHM | Hybrid Verified Canopy + Clearings + Pistes).

---

## 2. Quantitative Findings

### A. `swissTLM3D Forest` vs. Existing OSM Forest
| Metric | Value | Notes |
| --- | ---: | --- |
| `swissTLM3D` Dense Forest (*Wald*) | **`23.63%`** | `[26, 110, 17]` WMS class |
| `swissTLM3D` Sparse Forest (*Wald offen*) | **`1.79%`** | `[146, 181, 134]` WMS class |
| `swissTLM3D` Bush Forest (*Gebüschwald*) | **`0.37%`** | `[149, 201, 89]` WMS class |
| **`swissTLM3D` Total Forest** | **`25.79%`** | Official authoritative boundary |
| Existing OSM Forest | **`30.16%`** | Over-predicts by **`+4.37%`** |
| **IoU Agreement** | **`0.741`** | `1.98%` TLM-only, `6.35%` OSM-only |

### B. Building-Masked Canopy Heights (`CHM = DSM − DTM`)
- **Open ground vertical error:** median **`+0.004 m`**, IQR **`[-0.023, +0.037] m`**.
- **Dense Forest (*Wald*):** median **`12.27 m`** · p25 `3.78 m` · p75 `18.91 m` · p95 **`25.11 m`** (`80.3%` ≥ 2 m).
- **Sparse Forest (*Wald offen*):** median **`2.08 m`** · p75 `7.36 m` (`50.5%` ≥ 2 m).
- **Bush Forest (*Gebüschwald*):** median **`2.08 m`** · p75 `6.71 m` (`50.9%` ≥ 2 m).
- **Internal forest clearings (`< 2 m` inside TLM polygons):** **`22.2%`** — real glades, ski corridors, tracks, and meadows revealed by CHM.

---

## 3. Known Artifacts & Honest Limitations

Do **not** treat raw `CHM > 2 m` blindly as trees:
1. **Buildings:** `662` building footprints (`2.72%` of corridor area) were masked using `buildings_local.json` (+3 m buffer). Unmapped small sheds/annexes can still appear as short height bumps outside the mask.
2. **Tall objects outside forest (`6.85%` of corridor):** Includes isolated courtyard trees, hedgerows, lift pylons, cable towers, and unmapped structures.
3. **Steep cliff / rock mismatch (`1.95%` of corridor, slope `≥ 35°`):** Where `0.5 m` LiDAR DSM averages sharply against `2.0 m` bare-earth DTM on vertical walls/ledges (e.g., *Bella Lui* escarpment), `DSM − DTM` can produce false positive spikes (`openGroundResidualP95AbsM = 6.102 m`).
4. **Extreme & negative outliers:** `445` pixels `> 45 m` (cables/masts/birds) and `7,591` pixels `< -1.0 m` (`0.25%` of grid, mainly steep edges or 2021–2022 excavation differences).

**Recommendation for prototype tree placement:** Intersect **`swissTLM3D Forest` class** with **clamped building-masked CHM (`2 m – 32 m`, slope `< 36.5°`)** to determine true canopy presence, glade clearings, and per-tree height scaling. Do **not** place trees from raw CHM alone on steep rock faces.
