# Phase 4 Visual Audit — 35 km² Crans-Montana World

**Date:** 2026-12-27  
**Baseline Captures:** `reports/phase_4_qa/before/` (`13` views, `1280×800`, headless Edge D3D11, **`0` console/WebGL errors**)  
**Coverage:** `E: 2,602–2,607`, `N: 1,129–1,136` (`35.0 km²` unified Swiss prototype band inside `9×11 km` `swissALTI3D` Tier 1 domain)

---

## 1. Area-by-Area Evaluation (from Actual Rendered Pixels)

| # | Area / Screenshot | Terrain & Snow | Forest | Rocks / Cliffs | Architecture / Infra | Verdict & Key Defect |
| --- | --- | --- | --- | --- | --- | --- |
| `01` | [Overview](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/01_overview_35km2.png) | Strong massif, crisp snow | Continuous canopies, slightly neon green | Crisp lateral strata on *Bella Lui* / *Bonvin* | Village dissolves into white roofs | **Good (Polish)** — roof contrast & tree hue |
| `02` | [Crans-Montana Village](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/02_village_crans_montana.png) | Clean slope snow | Flat bright-green plastic trees (`T2` no snow dust) | Clean | **Patchwork checkerboard walls & flat grey-white roofs** | **WEAKEST (#1)** — highest visual impact fix |
| `03` | [Arnouva](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/03_arnouva.png) | Good carpets & slope | Vivid Kelly-green cones; inconsistent snow dust | Minor dark patches on low cuts | Base buildings pale/checkerboard | **Weak (#2)** — unify forest & building warmth |
| `04` | [Cry d'Er](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/04_cry_der.png) | Crisp groomed bowl | Good fringe, too bright lime | Good west cliff | Good hero hub (`Cry d'Er` restaurant/station) | **Good (Minor)** — slight tree & rock warmth |
| `05` | [Bella Lui](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/05_bella_lui.png) | Sculpted snow | Cohesive high fringe | Strong strata & couloirs | Station grounded cleanly | **Strong (Protect)** — preserve silhouette |
| `06` | [Les Violettes](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/06_violettes.png) | Clean groomed corridors | Good edge | Crisp ledges; slight dark bench under station | `Les Violettes` mis-typed as `mountain_hut` | **Good (Polish)** — hero station identity |
| `07` | [Aminona](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/07_aminona.png) | Good slope | Bright green vs crisp dark-roof chalets | Dark straight cut left side | **Iconic *Diadème / Églantine / Gentianes* `28 m` towers are plain stretched boxes** | **Weak (#3)** — Aminona towers + forest tone |
| `08` | [Plaine Morte](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/08_plaine_morte.png) | Distinct glacier plateau | Correctly treeless | Clean strata rim & *Wildstrubel* | Top station clean | **Strong (Protect)** — distinct alpine identity |
| `09` | [Mont Bonvin](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/09_mont_bonvin.png) | Clean glacier bowl | Treeless above `2,240 m` | Good peak; **dark diagonal road-cut line** | Visible hard blue sky-horizon band | **Good (Polish)** — sky band & road-cut mask |
| `10` | [Piste Close-Up (Nationale)](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/10_piste_closeup_nationale.png) | Crisp corduroy & berms | **Faceted low-poly `T2` cones, bright lime hue** | Dark slope scar on left | *Nationale Express* clean | **Weak (#4)** — rounded T2 silhouette & hue |
| `11` | [Forest Transition](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/11_forest_transition.png) | Good clearing | Bright scattered green cones | **Stark horizontal cliff-cut band under *Gina*** | Clean cables | **Weak (#5)** — soften narrow bench rock-mask |
| `12` | [Rock Formations](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/12_rock_formations.png) | Clean snowfields | Good | **Serrated dark zipper on *Bellalui* edge & *Col du Pochet* zig-zag tracks** | Stations clean | **Good (Polish)** — calm curvature amplification |
| `13` | [Village Golden Hour](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_4_qa/before/13_village_golden.png) | Warm/cool drama | Good | Good | **68% bright orange honeycomb windows overwhelm roofs** | **Weak (#1b)** — calm window glow & ratio |

---

## 2. Confirmed Root Causes (Ranked by Visual Impact)

1. **`swissBUILDINGS3D` World-Grid Patchwork Bug (`assets.js` & `environment.js`):**
   - Walls compute `floor(vBldgWorldPos.xz * 0.042)` (`23.8 m` grid) and roofs compute `floor(vSbRoofPos.xz * 0.045)` (`22.2 m` grid), splitting **single real buildings** into mismatched color stripes.
   - Roofs apply `snowCov = smoothstep(0.62, 0.90, ...) * 0.78`, painting almost every flat/low-pitch roof pale white so Crans-Montana loses its architectural silhouette against snow.
2. **Over-Lit Honeycomb Windows (`assets.js`):**
   - `isLit = step(0.32, litSeed)` illuminates **68%** of all `3.4 × 3.1 m` window cells at full Golden Hour glow (`1.95`), turning the village into speckled orange blocks instead of warm, selective Alpine hospitality.
3. **Unmatched Landmark Archetypes (`buildings_local.json` / `environment.js`):**
   - *Aminona*'s iconic `28 m` towers (*Diadème*, *Églantine*, *Gentianes*), *Les Violettes* (`45×65 m`), and *Plaine Morte* (`40×62 m`) summit station are unmatched in `swissBUILDINGS3D` and render as oversized generic boxes (`apartment` / `mountain_hut`).
4. **Inconsistent & Faceted Forest Trees (`environment.js` & `prototypeCorridor.js`):**
   - `createSwayingConiferMaterial()` (used outside the prototype, including *Crans-Montana Village* & *Arnouva*) omits upward snow-dusting (`topDust`), creating bright Kelly-green plastic conifers against winter snow.
   - `buildStandardTreeGeo()` (`T2`, active `480–2,600 m`) uses sharp 5–6 sided cones and un-subdivided dodecahedra, reading as low-poly facets in `10_piste_closeup_nationale.png` and `03_arnouva.png`.
5. **Over-Aggressive Curvature Rock Exposure on Narrow DEM Cuts (`terrain.js`):**
   - `ridgeVsCouloir = (curvature - 0.50) * 26.0` amplifies narrow 2–4 m mountain roads and piste-edge berms (*Col du Pochet*, *Bellalui* ridge edge, *Gina* bench) into stark charcoal zippers/bands cutting through smooth snowfields.
6. **Sky-Horizon Seam & Warm/Cool Rock Balance (`horizon.js`, `config.js`, `environment.js`):**
   - Steep-angle views (`09_mont_bonvin.png`, `12_rock_formations.png`) show a faint horizontal band where `skyDome` meets the far `horizonRing` haze.
   - Warming sunlit Valais limestone faces subtly improves figure-ground separation against cool cerulean snow shadows.

---

## 3. Decision on Handcrafted Blender `.glb` Cliff Assets

**Decision: Deferred (not warranted for this phase).** Inspection of `05_bella_lui.png`, `06_violettes.png`, and `08_plaine_morte.png` confirms that the `2 m` DEM + lateral Valais strata normal atlas + `135` flush-topped dihedral buttresses already deliver strong macro silhouettes without floating seams. Introducing a manual `.glb` asset-production pipeline would yield far less visual return than fixing the `2,301` village buildings, landmark towers, forest silhouettes/palette, narrow road-cut scars, and sky/lighting cohesion.

---

## 4. Prioritized Implementation Plan

1. **Per-building UUID baking for `swissBUILDINGS3D 3.0`** (`build_swissbuildings3d_expanded.py` → `swissbuildings3d_expanded.bin`) + unified dark-slate/cedar/terracotta winter roofs (reduced low-pitch snow washout) + restrained warm Alpine window glow (`~34%` lit, softer Golden Hour).
2. **Landmark architecture & Aminona towers** (`environment.js`, `assets.js`): add dedicated stepped-balcony alpine tower silhouette for tall (`≥ 20 m`) residential landmarks (*Diadème*, *Églantine*, *Gentianes*), promote *Les Violettes* & *Plaine Morte* summit buildings to proper station/lodge architecture, and keep *Crans*, *Montana*, and *Arnouva* cohesive.
3. **Forest silhouette & palette unification** (`environment.js`, `prototypeCorridor.js`, `assets.js`): harmonize deep Valais pine-spruce-larch winter greens + natural upward snow dusting across ALL `99` chunks, and upgrade `buildStandardTreeGeo()` (`T2`) to fuller, rounded organic crowns (`~2×` smoother profile, negligible triangle impact).
4. **Terrain cliff-scar cleanup & snow warmth** (`terrain.js`, `config.js`): calm narrow-cut curvature amplification (`26.0 → 16.5`, gentler `slopeDeg` entry `32.5–40.0°`, stronger `pisteMask` suppression near piste edges so *Bellalui* / *Col du Pochet* / *Gina* stay clean snowy terrain), and warm sunlit rock highlights slightly.
5. **Sky-horizon & lighting polish** (`horizon.js`, `config.js`, `environment.js`, `main.js`): soften the sky-to-horizon fog blend at steep views and sync preset UI pill state in `window.__CM_NAV__.setPreset()`.
6. **Re-capture all 13 identical views (`reports/phase_4_qa/after/`), benchmark performance, and verify `0` console/WebGL errors.**
