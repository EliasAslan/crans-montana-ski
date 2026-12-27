# Phase 4 Visual Completion Report — 35 km² Crans-Montana World

**Date:** 2026-12-27  
**Coverage:** `E: 2,602–2,607`, `N: 1,129–1,136` (`35.0 km²` unified Swiss prototype band inside `9×11 km` `swissALTI3D` Tier 1 domain)  
**Production Build:** `npm --prefix viewer run build` — clean (`1.48 s`, `dist/assets/index-CaKjXrYq.js`)  
**Console / WebGL Errors:** **`0`** · **Reversible Toggle:** `window.__CM_PROTO__.setEnabled(false → true)` verified  
**Final Status:** **`READY WITH LIMITATIONS`**

---

## 1. Main Visual Weaknesses Identified & Resolved

Based on the 13-view baseline audit ([PHASE_4_VISUAL_AUDIT.md](./PHASE_4_VISUAL_AUDIT.md), `reports/phase_4_qa/before/`):

### Architecture (`swissBUILDINGS3D 3.0` + Key Landmarks)
- **Eliminated 22–24 m checkerboard wall & roof patching:** Added deterministic per-building FNV-1a UUID identity + height ranges (`wallRanges` / `roofRanges`) inside [build_swissbuildings3d_expanded.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_swissbuildings3d_expanded.py) and rebuilt `swissbuildings3d_expanded.json` (`2,301` real buildings, `236,272` tris, zero change to `.bin` geometry or footprints).
- **Crisp Valais village rooflines:** Deepened `swissBUILDINGS3D` slate/blue-slate/cedar/terracotta roof palette in [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js) and replaced uniform white washout (`0.78`) with patchy wind-drifted snow (`0.44`), so **Crans**, **Montana**, and **Les Barzettes** pop cleanly against snow ([02_village_crans_montana.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/02_village_crans_montana.png)).
- **Cozy, selective Golden Hour windows:** Refined facade window proportions (`3.8×3.3 m`), lowered lit ratio (`68% → 32%`), and balanced `LIGHTING_PRESETS` glow (`golden: 1.95 → 1.22`, `noon: 0.34 → 0.16`, `morning: 0.85 → 0.48`) in [assets.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/assets.js) and [config.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/config.js) ([13_village_golden.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/13_village_golden.png)).
- **Iconic *Aminona* towers & station landmarks:** Added `buildAlpineTowerFallback()` (stepped concrete balcony ribbons + dark penthouse crown) for tall unmatched residential towers (*Diadème*, *Églantine*, *Gentianes*, `h ≥ 20 m`, [07_aminona.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/07_aminona.png)) and promoted unmatched *Les Violettes* (`way/214359863`) & *Plaine Morte* summit (`way/243101279`) from `mountain_hut` to `station_landmark` ([06_violettes.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/06_violettes.png)).

### Forest, Cliffs, Snow & Atmosphere
- **Unified winter Valais conifer palette & snow dusting:** Added matching deep pine-spruce color calibration + natural upward snow dusting (`topDust`) to `createSwayingConiferMaterial()` in [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js) and `createProtoTreeMaterial()` in [prototypeCorridor.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/prototypeCorridor.js) — eliminating plastic Kelly-green conifers in *Village*, *Arnouva*, and *Aminona*.
- **Rounded, lightweight `T2` crowns:** Upgraded `buildStandardTreeGeo()` (`T2`) from sharp cones to smooth-shaded scalloped boughs + pillowy spheres tuned to `SphereGeometry(6,4)/(5,3)` & `softTier(6)` for rounded silhouettes at minimal triangle cost.
- **Softened narrow DEM rock-cut transitions & sky horizon:** Calmed curvature amplification (`26.0 → 16.0`), widened `rockMask` transition (`32.5–43.2°`), ramped normal bump across `smoothstep(0.0, 0.42, rockMask)` in [terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js), warmed `TERRAIN_PALETTE.rockFace` / `rockHighlight`, and softened far horizon mist in [horizon.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/horizon.js).
- **Handcrafted `.glb` cliff decision:** Deferred — rendered pixel inspection confirmed `2 m` DEM + lateral strata normals + `135` flush buttresses already hold crisp geological silhouettes across *Bella Lui*, *Les Violettes*, and *Plaine Morte* rim without seam risk.
- **Reproducible QA harness:** Added `window.__CM_NAV__` (`setView`, `getView`, `setPreset`, `setLabelsVisible`) with preset pill sync in [main.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/main.js) and [capture_phase4_qa.mjs](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/capture_phase4_qa.mjs).

---

## 2. Before-and-After 13-View Comparison (`1280×800`, Headless Edge D3D11)

| # | View | Before (`reports/phase_4_qa/before/`) | After (`reports/phase_4_qa/after/`) | Calls | Tris |
| --- | --- | --- | --- | ---: | ---: |
| `01` | Full 35 km² Overview | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/01_overview_35km2.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/01_overview_35km2.png) | `335` | `3.52M` |
| `02` | Crans-Montana Village | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/02_village_crans_montana.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/02_village_crans_montana.png) | `297` | `4.02M` |
| `03` | Arnouva | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/03_arnouva.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/03_arnouva.png) | `248` | `3.10M` |
| `04` | Cry d'Er | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/04_cry_der.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/04_cry_der.png) | `187` | `2.55M` |
| `05` | Bella Lui | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/05_bella_lui.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/05_bella_lui.png) | `156` | `2.05M` |
| `06` | Les Violettes | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/06_violettes.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/06_violettes.png) | `132` | `2.31M` |
| `07` | Aminona | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/07_aminona.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/07_aminona.png) | `205` | `3.39M` |
| `08` | Plaine Morte | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/08_plaine_morte.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/08_plaine_morte.png) | `52` | `1.39M` |
| `09` | Mont Bonvin | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/09_mont_bonvin.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/09_mont_bonvin.png) | `86` | `2.19M` |
| `10` | Piste Close-Up (Nationale) | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/10_piste_closeup_nationale.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/10_piste_closeup_nationale.png) | `155` | `2.51M` |
| `11` | Forest Transition | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/11_forest_transition.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/11_forest_transition.png) | `157` | `2.55M` |
| `12` | Rock Formations | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/12_rock_formations.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/12_rock_formations.png) | `121` | `2.12M` |
| `13` | Village Golden Hour | [before](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/13_village_golden.png) | [after](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/13_village_golden.png) | `297` | `4.02M` |

---

## 3. Multi-View Performance Impact ([perf_multiview.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/after/perf_multiview.json))

| View | Avg FPS | Median | p95 | Calls | Triangles | JS Heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `overview_stationary` (`1`) | **`41.5`** | **`16.8 ms`** | `33.5 ms` | `335` | `3.52M` | `165.8 MB` |
| `overview_moving` (`1`) | **`50.9`** | **`16.8 ms`** | `33.4 ms` | `416` | `3.76M` | `155.7 MB` |
| `bella_lui_stationary` (`3`) | **`50.5`** | **`16.7 ms`** | `33.5 ms` | `156` | `2.10M` | `160.8 MB` |
| `cry_der_stationary` (`4`) | **`43.2`** | **`16.8 ms`** | `33.5 ms` | `220` | `3.00M` | `190.6 MB` |
| `cry_der_moving` (`4`) | **`50.5`** | **`16.7 ms`** | `33.5 ms` | `416` | `4.00M` | `178.0 MB` |
| `village_stationary` (`7`) | **`47.4`** | **`16.8 ms`** | `33.4 ms` | `338` | `4.20M` | `215.1 MB` |
| `village_moving` (`7`) | **`48.6`** | **`16.7 ms`** | `33.6 ms` | `411` | `4.82M` | `203.5 MB` |

- **All 7 views locked at `16.7–16.8 ms` median frame time** (`+1` draw call for `osm_buildings_alpine_towers`; `jsHeapMB` rises smoothly across first visits because `terrain.js` caches LOD0–LOD3 `BufferGeometry` per chunk for instant revisits).
- **Note:** Initial Phase 4 `T2` pass (`SphereGeometry(7,5)`) dropped `village_stationary` to `18.6 fps` / `5.04M` tris; tuning `T2` to `SphereGeometry(6,4)/(5,3)` + `softTier(6)` restored **`47.4 fps` (`2.5×` faster)** with visually identical rounded silhouettes.

---

## 4. Remaining Limitations & Recommendations for Skiing Phase

1. **Narrow `2 m` DEM road/retaining cuts:** Subtle grey escarpments remain visible along the real steep embankment cuts beneath *Gina* (`11_forest_transition.png`), *Col du Pochet* zig-zag tracks (`12_rock_formations.png`), and `LOD1` diagonal edges beside `12b · Mont Lachaux` (`10_piste_closeup_nationale.png`). During the future skiing phase, higher local terrain resolution (`LOD0` radius expansion around the player skier) will smooth those diagonals immediately.
2. **Missing frozen village lakes & roads (`lakes: 0`):** Importing real OSM polygons for *Lac Grenon*, *Étang Long*, and *Lac de Moubra* plus main village road vectors is a high-value optional polish for Crans-Montana's plateau center.
3. **Minor *Cry d'Er* overhang shadow aliasing** (`1536×1536` map) and **`inferred_slope_estimate` non-polygon piste widths** remain honestly documented.
4. **Skiing-mode readiness:** The **`35.0 km²` world is visually cohesive, geographically accurate, smooth (`16.7 ms` median), and ready** to begin the **Playable Skiing Mode** foundation (player camera/physics, local snow deformation/tracks, ground-level collision, and expanded `LOD0` streaming bubble around the skier).
