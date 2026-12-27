# Crans-Montana World Identity & Geographic Refinement — Audit & Plan

**Date:** 2026-12-27  
**Branch:** `main` (`bdfacc2`) — working tree clean before this audit  
**Scope:** Stage A complete audit (repo, docs, systems, visual baseline, GIS data, assets, performance) and phased implementation plan.

---

## 1. Repository & Documentation Reconciliation

| Document | Claimed Status | Actual State | Action |
| --- | --- | --- | --- |
| `README.md` | Phase 3 complete, Phase 4 next | Matches codebase (`viewer/` + `data/processed/tier1/` + `reports/`) | Keep; update as new milestone lands |
| `PROGRESS.md` | Section 1 says "unborn branch / empty repo"; table lists Phase 3 complete | Stale Section 1 contradicts real Git history (`bdfacc2`) and exceeds concise bullet guideline | Rewrite cleanly (<= 8 top-level progress bullets) |
| `ARCHITECTURE.md` | "Status: Planning document only" | Outdated — Python pipeline & Three.js viewer are implemented | Update in later doc pass |
| `DATA_SCHEMA.md` | "Proposed schema only" | Outdated — `features_local.json`, `buildings_local.json`, `piste_props.json`, `manifest.json` exist | Update when piste width schema lands |
| `DATA_SOURCES.md` | "No raster datasets have been downloaded yet" | Outdated — 99 `swissALTI3D` 2 m tiles & OSM snapshots exist locally | Update with `swissBUILDINGS3D 3.0` / `swissTLM3D` findings |
| `VALIDATION.md` | "No validation scripts have been written or executed" | Outdated — reports M1A–M4G exist in `reports/` | Update when piste topology/width audit lands |

**Local tools verified:**
- `git`, `node` / `npm`, `uv` (Python 3.13 venv with `rasterio`, `pyproj`, `shapely`, `numpy`, `PIL`, `requests`) — **Installed**
- `Blender` — **Not installed**
- `QGIS` / `qgis_process` — **Not installed**

---

## 2. Existing System Classification

| Subsystem | Key Files | Verdict | Reasoning |
| --- | --- | --- | --- |
| **CRS & local origin** | `config/world_coords.json`, `scripts/coords.py`, `viewer/src/coords.js` | **Keep** | Frozen LV95 (`E0=2604000, N0=1131000, Z0=1500`), 0.0 m round-trip error verified |
| **DEM & LOD chunking** | `scripts/build_terrain_m4a.py`, `viewer/src/terrain.js` | **Keep** | 99 seamless `1000×1000 m` chunks, LOD0–LOD3 with `-18 m` edge skirts, fast LOD2 startup + lazy streaming |
| **Macro terrain baker** | `scripts/bake_terrain_maps.py` | **Improve** | Strong Sky-View AO + signed cross-track corduroy foundation; needs variable/polygon-derived piste widths |
| **Rock texture & horizon projection** | `viewer/src/utils.js` (`getAlpineRockTexture`), `viewer/src/terrain.js`, `viewer/src/horizon.js` | **Replace** | Confirmed synthetic 12×12 Voronoi cell tiles + horizontal `sin()` strata; distant peak shows stretched diamond tiling |
| **Snow shading & lighting presets** | `viewer/src/config.js`, `viewer/src/terrain.js` | **Improve** | Noon reads flat/cool-grey; Golden Hour fails to read warm amber/peach on sunlit snow faces due to cool fill dominance |
| **Piste geometry & width model** | `viewer/src/pistes.js`, `scripts/bake_terrain_maps.py` | **Replace / Improve** | Uses fixed difficulty-based widths (`22/19/15 m`); ignores **19 OSM `area=yes` piste polygons**; tapered ends risk junction gaps |
| **Piste & lift connection audit** | `scripts/build_m4g_buildings_and_audit.py`, `reports/m4g_connection_audit.json` | **Improve** | Good non-destructive baseline (7 piste gaps, 7 surface-lift gaps); needs topology classification (true junctions vs. grade-separated crossings vs. splits/merges) |
| **Lifts, pylons & catenary cables** | `viewer/src/lifts.js` | **Keep** | 0/25 DEM clips, twin-strand catenary sag, instanced pylons & carriers; minor sub-pixel cable aliasing at far overview |
| **Buildings & asset pipeline** | `viewer/src/assets.js`, `viewer/src/environment.js`, `viewer/public/models/` | **Replace (hybrid)** | `assets.js` already has 11 `.glb` slots, but **0 `.glb` files** exist; `buildings_local.json` misclassifies stations (`Les Violettes`, `Bellalui`, `Ancienne gare...`) as `apartment`/`chalet` |
| **Alpine forest** | `viewer/src/environment.js`, `viewer/src/assets.js` | **Improve** | Good noise-clustered instancing with GPU sway; visually reads as sparse dark pepper dots in Village/Overview |
| **Navigation & camera** | `viewer/src/navigation.js` | **Keep** | Unified mouse/trackpad/touch/WASD rig with 5-point terrain anti-clipping and smooth flights |
| **World labels** | `viewer/src/labels.js` | **Improve** | Crisp priority-culled pills, but non-interactive (`pointer-events: none`), `"Cry d'Er"` missing/eclipsed by `"Chetseron"`, edge clipping in close views |
| **UI & Layers drawer** | `viewer/index.html`, `viewer/src/ui.js` | **Improve** | Clean matte chrome overall; fix bright native scrollbar, bottom overlap with telemetry pill, and hide QA toggles when in Showcase mode |

---

## 3. Visual Audit Summary (Verified via Live Screenshots at `http://localhost:5175/`)

Runtime health: **0 console errors**, **0 failed network requests** (50/50 OK). Production build (`npm --prefix viewer run build`) succeeds in `2.13 s`.

- **Confirmed visual issues:**
  1. **Synthetic rock texture:** Upper cliff bands below `Plaine Morte`, `Bella Lui`, and left escarpment show blocky Voronoi-cell cracks and artificial horizontal strata bands. Background Wildstrubel peak shows visible diamond/grid tiling.
  2. **Flat Noon / cold Golden Hour lighting:** Noon snow lacks crisp sunlit warmth vs. cool alpine-blue shadow separation. Golden Hour darkens the sky to twilight blue while sunlit snow ridges remain cold neutral-grey.
  3. **Pistes visually too faint by default / fixed widths when tinted:** Baked corduroy grooves are subtle in close-ups and nearly invisible in Overview; `Trail color tint` defaults OFF.
  4. **Sparse dark conifer dots:** Village and mid-slope forest reads slightly peppery rather than lush Valais alpine stands.
  5. **Uniform buildings & station misclassification:** All 2,529 buildings use stretched procedural gable-box fallbacks; several lift stations are typed as apartments/chalets.
  6. **Label/UI defects:** `"Cry d'Er"` label missing in Overview/Cry d'Er; `"Montana - Arnouvaz"` sits close to the bottom dock; Layers drawer shows QA toggles in Showcase mode, overlaps the LV95 telemetry pill, and uses a bright native scrollbar.
- **Unverified / to test later:**
  - Close-up ground-level (`< 20 m`) shader detail and shadow-cascade stability during rapid WASD movement.
  - Exact frame time / GPU draw-call breakdown across all 7 sector views.

---

## 4. Geographic Data Audit & Gaps

Inspecting `data/raw/osm/crans_montana_overpass.json` (`317` piste ways, `33` relations) and `data/processed/tier1/buildings_local.json` (`2,529` buildings):

- **Piste width evidence (verified via `scripts/analyze_piste_polygons_and_topology.py` & `scripts/build_piste_widths.py`):**
  - **19 `area=yes` piste polygons** exist in raw OSM with **0 pairwise overlaps**. **18** are usable (`17` downhill + `1` `snow_park` `way/96044548`), matching **45/137** downhill entries (~`25.8%` of downhill length, `1,583/7,598` = `20.8%` of vertices). The remaining polygon (`way/207103296`, `389 m²`) is too small for downhill ribbon modeling.
  - **7 closed polygon outlines excluded from centerlines:** `features_local.json` contained 7 unnamed `osm_way_*` entries derived from closed `area=yes` rings rather than actual ski centerlines. They are now excluded from ribbon/pole generation and rendered directly via their mapped polygon interiors.
  - **5 ways carry `width` tags**, all summer `highway=track` widths (`2.5–3 m`) — flagged as `summer_track_width_unreliable_for_winter` and NOT applied as winter piste widths.
  - **Topology classified (`reports/piste_polygon_topology_audit.json`):** `58` endpoint junction clusters (`36` continuations, `8` merges, `3` splits, `3` multi-junctions, `7` branch starts, `1` branch end) and `36` interior crossings kept separate (`crossing_keep_separate`).
  - **Integrated provenance counts across `137` downhill features (`data/processed/tier1/piste_widths.json`):** `15` `osm_polygon_area` (`high`), `29` `hybrid_polygon_and_inferred` (`medium`), `79` `inferred_slope_estimate` (`low_approx`), `7` `un_groomed_or_missing`, `7` `osm_polygon_area_outline`.
- **Unresolved geographic gaps:**
  - `79` downhill runs (~`74%` of length) still lack polygon/measured winter width evidence and remain explicitly labeled `inferred_slope_estimate`.
  - `66` unnamed / `76` unnumbered downhill ways; total downhill 3D length `80.35 km` vs. ~`140 km` marketed resort total.
  - `7` disconnected downhill piste endpoints (`> 25 m`) and `7` surface-lift gaps (`> 50 m`) documented in `reports/m4g_connection_audit.json`.
  - `swissTLM3D` (verified forest/rock polygons) and `swissBUILDINGS3D 3.0` (verified 3D roof/wall geometry for Valais) are **not yet downloaded**.
  - **Building reclassification & hybrid architecture complete (`reports/building_classification_audit.json`, `scripts/audit_and_reclassify_buildings.py --apply`):** Reclassified `920` of `2,529` buildings while preserving exact footprints, positions, orientations, and dimensions. Recovered **`12` `station_landmark` buildings** (*Ancienne gare de la télécabine*, *Bellalui*, *Ancienne gare du téléphérique*, *Marolires*, *Cry d'Er*, *Merbé*, *Intermédiaire*, *Les Marolies*, *Crans Le Signal*, etc.), plus `26` `hotel`, `19` `restaurant`, `42` `civic_commercial`, `52` `mountain_hut`, `872` `apartment`, and `1,506` `chalet` (`49` landmarks flagged). Added modular `InstancedMesh` pools for `station_landmark`, `hotel`, `civic_commercial`, and alternating-ridge `chalet_b` (`+0.63 KB` gzip).
  - **`swissBUILDINGS3D 3.0` expanded 4-tile integration verified (`reports/swissbuildings3d_expanded_audit.json`):** Acquired `2020_1287-13`, `2020_1286-24`, `2020_1286-42`, and `2020_1287-31` (`45.6 MB` raw total, gitignored with SHA-256 sidecars, Swiss OGD `© swisstopo`). Extracted native `wkbTINZ` `Wall` + `Roof` geometry via `pyogrio`'s bundled `gdal*.dll` with UUID de-duplication.
    - **Multi-factor matching & confidence:** **`2,301` integrated real buildings** replacing **`1,909 / 2,529` (`75.5%`)** of procedural OSM boxes. Confidence breakdown: **`1,790` high**, **`123` medium**, **`37` low (rejected → kept procedural)**, **`388` unmatched real added (`>= 16 m` clear)**, **`33` unmatched skipped (overlap guard)**. Mean centroid error: **`2.11 m`**, median: **`1.61 m`**, real-minus-OSM height delta: **`+3.17 m`**.
    - **Performance & winter appearance:** **`236,272` tris** (`102.7 tris/bldg`), **`8.11 MB`** packed binary, **2 batched draw calls**. Added slope-aware winter roof snow caps (`abs(y)` smoothstep with drift breakup, zero wall leakage) matching Noon, Morning, and Golden Hour lighting (`0` console/WebGL/network errors).
    - **Minor remaining note:** One tall steep-slope building on the center-left of the Montana close-up shows a prominent dark grey downhill foundation skirt (solid contact, no floating gap).

---

## 5. External Tools, Data & Asset Research Summary

| Source | Provides | License / Constraints | Effort | Recommendation |
| --- | --- | --- | --- | --- |
| **swisstopo `swissBUILDINGS3D 3.0` (Beta)** | Real 3D building footprints, roof forms, overhangs for Valais via STAC (`data.geo.admin.ch/api/stac/v1/`) | Swiss OGD — free incl. commercial, cite `© swisstopo` | Medium (FileGDB/DXF -> GLB/instanced) | **Test & Use** for authentic Valais roof silhouettes & heights |
| **swisstopo `swissTLM3D`** | Verified forest, sparse forest, rock/scree, water, and cableway vector polygons | Swiss OGD (`© swisstopo`) | Medium (clip to Tier 1 early) | **Test** to replace procedural forest/rock guesses |
| **Poly Haven** | PBR textures, HDRIs, small nature props (logs, rocks, debris) — **no full chalets/buildings** | CC0 | Low | **Use selectively** for reference/small props & textures |
| **Sketchfab (CC BY filter)** | Individual downloadable alpine chalets, mountain huts, ski lift stations | Per-model CC BY (requires attribution; check redistribution) | Medium (manual curation, polygon/LOD cleanup) | **Test selectively** for 3–5 hero landmarks once reviewed |
| **BlenderKit (Free RF / CC0)** | Alpine chalets, mountain huts | Royalty-Free (cannot redistribute standalone model) or CC0; requires Blender | High (Blender not currently installed) | **Defer** unless Blender is installed locally |
| **Custom modular GLB / procedural** | Coherent Valais architectural kit tuned directly to diorama palette & Three.js instancing | Owned by repo | Low–Medium | **Use now** alongside real `swissBUILDINGS3D` roof/height data |

---

## 6. Phased Implementation Plan

1. **Phase 1 — Miniature Diorama Identity Prototype (Start Immediately)**
   - *Targets:* `viewer/src/utils.js`, `viewer/src/horizon.js`, `viewer/src/config.js`, `viewer/src/terrain.js`, `viewer/src/assets.js`, `viewer/src/labels.js`, `viewer/index.html`, `viewer/src/ui.js`.
   - *Goals:* Replace synthetic Voronoi rock with organic domain-warped Valais gneiss/granite; eliminate horizon diamond tiling; recalibrate Noon/Morning/Golden lighting for crisp architectural diorama contrast (warm sunlit snow vs. cool alpine shadows); enrich conifer color/crown cohesion; restore `Cry d'Er` label & clean Layers drawer scrollbar/QA visibility.
   - *Verify:* Rebuild + capture matching Overview, Bella Lui, Cry d'Er, Village, and Golden Hour screenshots.
2. **Phase 2 — Piste Width Provenance, Polygons & Topology**
   - *Targets:* New `scripts/audit_piste_widths.py`, `scripts/bake_terrain_maps.py`, `viewer/src/pistes.js`.
   - *Goals:* Extract & classify the 19 OSM `area=yes` piste polygons and 5 summer `width` tags; emit provenance + confidence metadata; support variable widths and clean junction blending without blunt gaps.
3. **Phase 3 — Hybrid Architectural Asset Pipeline**
   - *Targets:* `buildings_local.json` landmark reclassification, `swissBUILDINGS3D 3.0` feasibility test, refined modular Valais chalet/apartment/restaurant/station assets and `.glb` landmark slots.
4. **Phase 4 — Map Exploration & Interactive UI (Completed)**
   - *Targets:* `viewer/src/labels.js`, `viewer/src/ui.js`, `viewer/src/main.js`, `viewer/index.html`.
   - *Delivered:* Clickable world labels (pointer events only on pills so drags never stall, cyan selected ring + hover state), compact Search popover (`/`) indexing sectors, lifts, named/numbered pistes (enriched with variable-width provenance), and classified landmarks/restaurants/hotels with keyboard nav (`↑`/`↓`/`Enter`/`Esc`), unified `selectFeature()` handler, and `sector`/`landmark` Inspector cards. Two live-test issues fixed: `searchInput.blur()` on close so `Esc` closes Inspector immediately, and passing enriched `pisteWidthsData` into Search/labels so width provenance matches 3D clicks.
5. **Phase 5 — Performance Profiling & Final Validation (Completed)**
   - *Delivered:* [PERFORMANCE_AUDIT.md](./PERFORMANCE_AUDIT.md), zero-overhead `window.__CM_PERF__()`, QA-only `#qa-perf-readout`, full 7-sector & 3-lighting visual QA (`0` console/WebGL errors), `Esc`-after-Search regression fix, and conservative `LOD_THRESHOLDS` tightening (`1850/3800/6800` → `1350/2900/5200 m`).

**Recommended first action:** Proceed directly into **Phase 1** (rock texture, horizon tiling, Noon/Golden lighting, forest cohesion, label & Layers drawer fixes) + run the non-destructive **piste width provenance audit** (`scripts/audit_piste_widths.py`) so Phase 2 starts from verified data.
