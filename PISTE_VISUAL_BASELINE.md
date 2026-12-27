# Piste Visual Baseline — Cry d'Er–Bella Lui–Nationale Corridor

**Date:** 2026-12-27  
**Capture Script:** [capture_piste_visual_baseline.mjs](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/capture_piste_visual_baseline.mjs) (`1280×800`, headless Edge D3D11)  
**Reference Sets:** `reports/visual_baseline/before/` (baseline) · `reports/visual_baseline/after/` (post-polish)

---

## 1. Selected Representative Views (6 Consistent Shots)

| # | View | Landscape Covered | Before Shot | After Shot |
| --- | --- | --- | --- | --- |
| `01` | **Overview (`1`)** | Wide massif, forest-to-snow transition, horizon ring | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/01_overview.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/01_overview.png) |
| `02` | **Bella Lui (`3`, Noon)** | Rocky ridge, *Bellalui* black run, steep west cliff | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/02_bella_lui_rocky_ridge.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/02_bella_lui_rocky_ridge.png) |
| `03` | **Cry d'Er (`4`, Noon)** | Open snow hub, multi-piste merge, lift stations | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/03_cry_der_open_hub.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/03_cry_der_open_hub.png) |
| `04` | **Cry d'Er Skiing Close-Up** | Steep ridge transition, *Ski Club / T2 / Cry d'Er* hub | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/04_cry_der_closeup_ski.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/04_cry_der_closeup_ski.png) |
| `05` | **Village / Forest Edge (`7`)** | Forest-lined lower slopes, buildings, clearings | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/05_village_forest_transition.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/05_village_forest_transition.png) |
| `06` | **Bella Lui (`3`, Golden)** | Low-sun warm/cool sculptural rock & snow relief | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/before/06_bella_lui_golden.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/visual_baseline/after/06_bella_lui_golden.png) |

---

## 2. What Already Works (Protect from Unnecessary Changes)

- **Overall diorama composition & lighting** (`01`, `02`, `06`): Crisp warm-sun / cool-cobalt shadow separation, soft Rhône Valley mist, and convincing Golden Hour rock relief.
- **Piste geometry & snow surface readability** (`03`, `04`): Clean groomed corridors (*Bellalui*, *Boulevard*, *Merignou*, *T2*, *Skivideo*) with zero swirling `crossU` artifacts and `0` close (`< 18 m`) cliff-wall conflicts across all `85` corridor segments.
- **Navigation & 99-chunk forest architecture:** Locked `0 m` XZ drift on wobble zoom and orbit; `62` populated chunks running cleanly (`156` calls, `~2.1M` tris in baseline snapshot).
- **Lifts, pylons & village `swissBUILDINGS3D 3.0`:** Grounded accurately with `0/25` DEM clips.
