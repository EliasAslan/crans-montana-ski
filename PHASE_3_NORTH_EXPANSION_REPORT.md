# Phase 3 North Expansion Report — 35 km² Crans-Montana World

**Date:** 2026-12-27  
**Coverage:** `E: 2,602,000–2,607,000`, `N: 1,129,000–1,136,000` (`5 × 7` chunks = **`35.0 km²`**)  
**Final Status:** **`READY WITH LIMITATIONS`**

---

## 1. Key Phase 3 Achievements

- **Glacier-Specific Visual Identity (`Plaine Morte`):**
  - Explicitly excluded the flat glacier plateau (`elev ≥ 2,600 m` & `slope < 14°`) from cliff rib generation and enforced a hard alpine treeline ceiling (`2,240 m`).
  - Result verified in [02_plaine_morte.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/02_plaine_morte.png): broad, clean, wind-scoured snow plateau with **zero artificial trees or misplaced boulders**, framed by dramatic exposed cliff rims descending toward *19 · Kandahar* and *Les Violettes*.
- **Full `35.0 km²` Unified Asset Pack (`2500 × 3500 px @ 2.0 m/px`, fits WebGL `4096` limit):**
  - **`19,022` CHM-driven blue-noise trees** (`spruce: 4,723`, `pine: 7,674`, `larch: 2,805`, `snow_spruce: 3,820`) preserving full Phase 2 southern forest density.
  - **`420` glacier- & piste-aware irregular fractured cliff ribs** (`29` Tier-A piste-side + `391` Tier-B surrounding alpine walls, **`12,288` tris**, **`1` draw call**, `384 KB`).
  - **`19` northern pistes** (*Kandahar*, *Dérupe*, *La Noire*, *Col du Pochet*, *Les Bosses*, *Petit Mont Bonvin*, *Dahu*) and **`6` lifts** integrated seamlessly.
- **Reversibility Confirmed:** `window.__CM_PROTO__.setEnabled(false)` → `false`, `setEnabled(true)` → `true` verified live in headless Edge CDP.

---

## 2. 7-View Performance & Telemetry (`1280×800`, Headless Edge D3D11)

From [north_expansion_perf.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/north_expansion_perf.json):

| View | Draw Calls | Triangles | Forest Chunks (`62` total) | JS Heap |
| --- | ---: | ---: | --- | ---: |
| `01_overview_35km2.png` (`1`) | `334` | `3.76M` | `41` vis / `21` proto (`T2:2, T3:39`) | `142.4 MB` |
| `02_plaine_morte.png` (`2`) | **`52`** | **`1.40M`** | `41` vis / `21` proto (`T2:2, T3:39`) | `181.5 MB` |
| `03_bella_lui.png` (`3`) | `156` | `2.26M` | `41` vis / `21` proto (`T2:4, T3:37`) | `197.8 MB` |
| `04_cry_der.png` (`4`) | `219` | `3.10M` | `41` vis / `21` proto (`T2:9, T3:32`) | `219.5 MB` |
| `05_violettes.png` (`5`) | `158` | `2.58M` | `41` vis / `21` proto (`T2:1, T3:40`) | `208.7 MB` |
| `06_aminona.png` (`6`) | `212` | `3.41M` | `41` vis / `21` proto (`T2:9, T3:32`) | `239.3 MB` |
| `07_village.png` (`7`) | `337` | `4.12M` | `41` vis / `21` proto (`T2:17, T3:24`) | `272.9 MB` |

- **`0` console errors, `0` WebGL errors.**

---

## 3. Visual QA Captures

- [01_overview_35km2.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/01_overview_35km2.png) — Unified `35.0 km²` massif from *Village / Aminona* (`878 m`) to *Plaine Morte* (`2,994 m`).
- [02_plaine_morte.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/02_plaine_morte.png) — Clean *Plaine Morte* glacier plateau & rim cliffs descending toward *19 · Kandahar*.
- [03_bella_lui.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/03_bella_lui.png) — Original benchmark preserved with zero regressions.

---

## 4. Remaining Limitations & Recommended Next Steps

1. **Sheer plateau-rim vertical texture stretching:** Faint vertical DEM striping appears on the steepest rim walls of `02_plaine_morte.png` and west of *Bella Lui*. Handcrafted Blender `.glb` cliff overhangs remain the best hero upgrade for close-ups.
2. **Distant horizon peak detail:** Background *Wildstrubel* peak (`horizon.js`) is softer than the foreground `2 m` DEM.
3. **Minor *Cry d'Er* overhang shadow seam** and **`inferred_slope_estimate` non-polygon piste widths** remain logged.
4. **Recommended next phase:** Complete the **South — Village / Arnouva** pass (refining `swissBUILDINGS3D` roof-snow contrast & winter plaza toning) OR move directly into **Playable Skiing Mode** prototype on our verified `35.0 km²` upper/mid ski domain!
