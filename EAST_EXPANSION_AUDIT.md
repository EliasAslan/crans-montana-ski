# East Expansion Audit — Violettes / Aminona (`8 km²` Addition)

**Date:** 2026-12-27  
**Added Corridor:** `E: 2,605,000–2,607,000`, `N: 1,129,000–1,133,000` (`8` × `1 km²` tiles)  
**Combined Prototype Band:** `E: 2,602,000–2,607,000`, `N: 1,129,000–1,133,000` (**`20.0 km²`**, `5 × 4` chunks, `2500 × 2000 px @ 2.0 m/px`)  
**Local Space:** `X: -2,000 .. +3,000`, `Z: -2,000 .. +2,000` (`EPSG:2056` / frozen `world_coords.json`)

---

## 1. Verified Swiss Data Coverage & Alignment

| Dataset | Tiles | Coverage | CRS / Vertical | Notes |
| --- | --- | --- | --- | --- |
| **`swissALTI3D` 2 m DTM** | Local Tier 1 | **`100.0%`** | `EPSG:2056` / `LN02` | `877.7 – 2,543.3 m` (captures deep eastern Aminona valley!) |
| **`swissSURFACE3D` 0.5 m DSM** | `20` (`12` cached + **`8` new**) | **`100.0%`** | `EPSG:2056` / `LN02` | `2021–2022` vintage, `~120 MB` added |
| **`SWISSIMAGE` 2.0 m RGB** | `20` (`12` cached + **`8` new**) | **`100.0%`** | `EPSG:2056` | `2023` vintage, `~1.5 MB` added |
| **`swissTLM3D Forest` WMS** | 1 seamless PNG (`2500×2000`) | **`100.0%`** | `EPSG:2056` | `441.1 KB`, zero tile seam across `5×4 km` band |

- **Open-ground `DSM − DTM` residual:** median **`+0.006 m`** (`6 mm`), IQR **`[-0.022, +0.044] m`**.

---

## 2. Forest, Canopy & Infrastructure Audit (`20.0 km²`)

| Metric | Value | Notes |
| --- | ---: | --- |
| `swissTLM3D` Dense Forest (*Wald*) | **`30.83%`** | Up from `23.63%` in western `12 km²` (heavily forested Aminona!) |
| `swissTLM3D` Sparse Forest (*Wald offen*) | **`1.95%`** | Natural treeline & mid-slope transitions |
| `swissTLM3D` Bush Forest (*Gebüschwald*) | **`0.26%`** | Subalpine scrub |
| **`swissTLM3D` Total Forest** | **`33.04%`** | vs. OSM **`37.17%`** (`IoU = 0.754`; OSM over-predicts `+4.13%`) |
| Dense Forest CHM Height | **`10.53 m` median** | `p25: 3.58 m`, `p75: 16.93 m`, `p95: 23.74 m` (`80.5% ≥ 2 m`) |
| Internal CHM Clearings (`< 2 m`) | **`21.6%`** | Real glades, tracks, and ski shoulders |
| Buildings Masked | **`800`** | `+138` eastern buildings vs. `662` western |
| Pistes Adjusted (`> 25 m` raw swing) | **`23`** | Gradient-clamped `|dw/ds| ≤ 0.22 m/m` |

**Explicit limitations & artifacts preserved:**
- `7.63%` tall non-forest objects outside TLM/building mask (hedgerows, pylons, unmapped sheds).
- `1.77%` steep-cliff mismatch (`≥ 35°`), `762` extreme outliers `> 45 m`, `9,265` negative pixels `< -1 m`.
- Non-polygon piste widths remain explicitly tagged as `inferred_slope_estimate` in `piste_widths.json`.
