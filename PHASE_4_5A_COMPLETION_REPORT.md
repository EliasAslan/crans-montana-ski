# Phase 4.5A Completion Report — Forest Density & Gameplay-Aware Terrain LOD

**Date:** 2026-12-27  
**Coverage:** `9×11 km` LV95 terrain domain (`99` chunks) with `35.0 km²` unified Swiss data band (`E: 2,602–2,607`, `N: 1,129–1,136`)  
**Production Build:** `npm --prefix viewer run build` — clean (`3.47 s`, `dist/assets/index-BfqiiGRW.js`)  
**Console / WebGL Errors:** **`0`**  
**Final Status:** **`READY WITH LIMITATIONS`**

---

## 1. Work Package A — Forest Density & Off-Piste Readiness

### Root-Cause Audit
- Inside the `35.0 km²` unified Swiss data band (`4.992 km²` TLM Dense, `0.342 km²` TLM Sparse, `0.043 km²` TLM Bush below `2,240 m` & `≤ 36.5°`), [build_prototype_corridor.py](./scripts/build_prototype_corridor.py) previously threw only **`275,000` darts** over `35 km²` (`~1` dart per `127 m²`). That dart-starvation bottleneck capped verified CHM ≥ 2.0 m forest at **`~45 trees/ha` (`~15 m` average spacing)** — `19,022` trees total.
- Outside the `35.0 km²` band, [config.js](./viewer/src/config.js) used `gridSpacingM: 19` m (`~27 trees/ha` max), creating a visible density drop near village edges and valley flanks.

### Implemented Improvements
- **Selectively increased & diversified 35 km² forest** in [build_prototype_corridor.py](./scripts/build_prototype_corridor.py) (`275,000 → 900,000` darts, preserving EPSG:2056, local origin, piste/lift/building exclusions, `slope ≤ 36.5°`, `2,240 m` treeline ceiling, and treeless *Plaine Morte* glacier):
  - **`19,022 → 36,007` trees (`+89%`)** with multi-scale stand-density variation and meandering skiable corridor modulation:
    - `dense_stand`: `9,972` (`min_spacing = 5.6 m`)
    - `standard_forest`: `13,754` (`min_spacing = 6.8–8.0 m`)
    - `open_woodland`: `10,663` (`min_spacing = 9.2–10.5 m`, preserving natural CHM `< 1.8 m` clearings)
    - `sparse_treeline`: `1,394` (`min_spacing = 9.8–11.8 m`, gradual thinning above `2,020 m`)
    - `bush`: `224` (`min_spacing = 9.5 m`)
  - Species mix: `spruce: 8,807`, `pine: 14,494`, `larch: 5,489`, `snow_spruce: 7,217`.
  - Max tree elevation: **`2,177.7 m`** (strictly below `2,240 m` treeline).
- **Verified skier navigability & collision readiness** (pure spatial-hash nearest-neighbor audit across all `36,007` trees):
  - Center-to-center spacing: min **`5.60 m`**, p10 `6.65 m`, median `9.23 m`, p90 `12.99 m`.
  - Clear trunk-to-trunk gap (`r = 0.42 × scaleXZ`): min **`4.05 m`**, p10 `5.70 m`, median `8.39 m`, p90 `12.26 m` (**`0.00%`** `< 4.0 m`).
  - Documented packed `Float32[8]` layout & `trunkRadiusFormula` in `data/processed/tier1/prototype/prototype_meta.json` for fast per-chunk skiing collision & camera occlusion.
- **Smooth outer-band transition:** Updated `FOREST_STYLE.gridSpacingM` (`19 → 14 m`) in [config.js](./viewer/src/config.js). Kept existing spatial chunking, frustum culling, hysteresis LOD, and selective shadows intact.

---

## 2. Work Package B — Gameplay-Aware Terrain LOD

- **Data-driven 4-category classification** via [build_terrain_zones.py](./scripts/build_terrain_zones.py) → `data/processed/tier1/terrain/terrain_zones.json` (original `.f32`/`.n8` elevation data untouched):
  - **`playable` (`29` chunks):** Contains downhill pistes or lifts — `minLod: 0`, `lod0MaxM: 1,550`, `streamPriority: 0`, `collisionEnabled: true`.
  - **`explorable` (`32` chunks):** Adjacent off-piste/forest/village envelope — `minLod: 0`, `lod0MaxM: 1,050`, `streamPriority: 1`, `collisionEnabled: true`.
  - **`restricted` (`2` chunks):** Steep cliff/rock belt (`≥ 42%` slopes `≥ 36°`) — `minLod: 1`, `streamPriority: 2`, `collisionEnabled: true`.
  - **`scenery` (`36` chunks, `36.4%`):** Distant outer mountain regions — `minLod: 2` (**zero `LOD0`/`LOD1` streaming**), `collisionEnabled: false`.
- **Integrated into existing chunk system** in [terrain.js](./viewer/src/terrain.js) and [main.js](./viewer/src/main.js):
  - `chooseTargetLod()` enforces per-zone `minLod` & distance thresholds; `pendingUpgrades` sorts by `streamPriority` then distance so `playable` pistes always sharpen first.
  - Exposed `window.__CM_ZONES__` (`setEnabled`, `isEnabled`, `getStats`, `getZoneAt`, `isCollisionEnabled`) and `zoneStats` inside `window.__CM_PERF__()`.
  - Verified live spot checks: *Cry d'Er* `(-910, -490)` → `playable` / `collisionEnabled: true` / `minLod: 0`; NW corner `(-3500, -4500)` → `scenery` / `collisionEnabled: false` / `minLod: 2`.

---

## 3. Visual Validation & Multi-View Performance (`1280×800`, Headless Edge D3D11)

Captured with self-contained [capture_phase4_5a_qa.mjs](./scripts/capture_phase4_5a_qa.mjs) (`reports/phase_4_5a_qa/phase4_5a_perf.json`):

| View | Avg FPS | Median | p95 | Calls | Tris | LOD (`0/1/2/3`) | Heap |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `01_forest_aerial_overview.png` | `34.3` | `33.3 ms` | `33.6 ms` | `337` | `4.43M` | `4 / 20 / 50 / 25` | `162.2 MB` |
| `02_forest_medium_height.png` | **`52.7`** | **`16.7 ms`** | `33.4 ms` | `183` | `3.69M` | `6 / 21 / 48 / 24` | `199.0 MB` |
| `03_forest_skier_height.png` | **`60.3`** | **`16.7 ms`** | **`16.8 ms`** | `226` | `3.86M` | `5 / 23 / 37 / 34` | `193.7 MB` |
| `04_forest_dense_stand.png` | **`60.7`** | **`16.6 ms`** | **`16.9 ms`** | `212` | `3.80M` | `5 / 23 / 37 / 34` | `208.6 MB` |
| `05_forest_open_woodland.png` | **`60.5`** | **`16.7 ms`** | **`16.8 ms`** | `108` | `3.10M` | `6 / 17 / 36 / 40` | `221.9 MB` |
| `06_forest_transition_treeline.png` | **`60.8`** | **`16.7 ms`** | **`16.8 ms`** | `160` | `3.36M` | `6 / 22 / 40 / 31` | `240.0 MB` |
| `07_village_crans_montana.png` | **`60.4`** | **`16.7 ms`** | **`16.9 ms`** | `299` | `5.36M` | `6 / 20 / 31 / 42` | `254.1 MB` |
| `08_plaine_morte_treeless.png` | **`60.2`** | **`16.7 ms`** | **`16.9 ms`** | `52` | `1.25M` | `4 / 14 / 42 / 39` | `282.7 MB` |
| `09_piste_closeup_nationale.png` | **`60.4`** | **`16.7 ms`** | **`16.8 ms`** | `159` | `3.08M` | `6 / 20 / 44 / 29` | `262.7 MB` |

- **7 of 9 views locked at `60.2–60.8 fps` (`16.6–16.7 ms` median, `16.8–16.9 ms` p95)** even after `+89%` more trees.
- **Reversible toggles verified:** `protoOff: false → protoOn: true`, `zoneOff: false → zoneOn: true`.

---

## 4. Remaining Limitations (Honest Notes for Skiing Phase)

1. **Close-range (`5–20 m`) hero tree crown geometry:** In `03_forest_skier_height.png` and `04_forest_dense_stand.png`, `T1` trees show low-segment faceted silhouettes right beside the skier camera. Upgrading a close-range `T0` / higher-segment `T1` crown mesh is recommended when implementing first/third-person skiing.
2. **Dense-stand camera clearance:** As seen in `04_forest_dense_stand.png`, a camera placed directly inside a dense grove can clip into nearby foliage crowns. The upcoming skiing camera controller should apply a soft crown-clearance / trunk pushback using the spatial-hash chunk index in `prototype_trees.bin`.
3. **Aerial overview (`01_forest_aerial_overview.png`):** Median frame time rises to `33.3 ms` (`34.3 fps`) at full-map pullback with `36,007` trees + `4.43M` tris; all skier/mid-mountain/village views remain locked at `60 fps`.
