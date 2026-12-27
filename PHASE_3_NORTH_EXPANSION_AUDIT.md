# Phase 3 North Expansion Audit — Plaine Morte / Glacier Ridge (`35 km²` Band)

**Date:** 2026-12-27  
**Added Corridor:** `E: 2,602,000–2,607,000`, `N: 1,133,000–1,136,000` (`5 × 3` = **`15.0 km²`**)  
**Combined Band:** `E: 2,602,000–2,607,000`, `N: 1,129,000–1,136,000` (`5 × 7` = **`35.0 km²`**, `2500 × 3500 px @ 2.0 m/px`)  
**CRS:** `EPSG:2056` / `LN02` (frozen `world_coords.json` origin)

---

## 1. Verified Swiss Data Coverage & Alignment

| Dataset | Tiles / Format | Overlap | Vertical / CRS | Notes & Vintage |
| --- | --- | ---: | --- | --- |
| **`swissALTI3D` 2 m DTM** | Local Tier 1 | **`100.0%`** | `EPSG:2056` / `LN02` | **`877.7 – 2,994.4 m`** |
| **`swissSURFACE3D` 0.5 m DSM** | `35` (`20` cached + **`15` new**) | **`100.0%`** | `EPSG:2056` / `LN02` | `2021–2022` COGs, `~220 MB` added |
| **`SWISSIMAGE` 2.0 m RGB** | `35` (`20` cached + **`15` new**) | **`100.0%`** | `EPSG:2056` | Deduped latest vintage per tile (`2020/2017` returned for larger STAC bbox) |
| **`swissTLM3D Forest` WMS** | 1 seamless PNG (`2500×3500`) | **`100.0%`** | `EPSG:2056` | `464.9 KB`, zero tile seam |

- **Open-ground `DSM − DTM` residual:** median **`+0.003 m`** (`3 mm`), IQR **`[-0.024, +0.034] m`**, P95 **`3.818 m`**.

---

## 2. Forest, Glacier & Infrastructure Audit (`35.0 km²`)

| Metric | Value | Notes |
| --- | ---: | --- |
| `swissTLM3D` Dense Forest (*Wald*) | **`17.70%`** | Lowered across `35 km²` because north `15 km²` is high-alpine glacier! |
| `swissTLM3D` Sparse / Bush | **`1.17%` / `0.15%`** | Treeline fringe (`≤ 2,240 m`) |
| **`swissTLM3D` Total Forest** | **`19.02%`** | vs. OSM **`21.37%`** (`IoU = 0.752`) |
| Dense Forest CHM Height | **`10.51 m` median** | `p25: 3.57 m`, `p75: 16.91 m`, `p95: 23.73 m` (`80.5% ≥ 2 m`) |
| Internal CHM Clearings (`< 2 m`) | **`21.7%`** | Preserved glades, tracks, and ski corridors |
| Buildings Masked | **`807`** | `+7` high-alpine stations/refuges |
| Pistes Gradient-Clamped (`>25 m` raw) | **`23`** | Non-polygon widths remain tagged `inferred_slope_estimate` |

**Preserved artifacts & limitations:**
- `4.65%` tall non-forest objects outside TLM/building mask.
- `1.09%` steep-cliff mismatch (`≥ 35°`), `769` extreme outliers `> 45 m`, `25,497` negative pixels `< -1 m` (expected over 2021–2022 glacier melt/ablation & sheer cliffs!).
