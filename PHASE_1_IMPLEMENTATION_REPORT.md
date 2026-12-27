# Phase 1 Implementation Report — Core Runtime Foundation

**Date:** 2026-12-27  
**Benchmark Device:** Headless Microsoft Edge `1280×800`, `ANGLE (Direct3D11)` on `Intel Arc 140V` dev baseline *(secondary lower-spec target: `Intel UHD 630` via `integrated` profile)*  
**Production Build:** `npm --prefix viewer run build` — **clean (`1.80 s`, `36` modules, `dist/assets/index-CnbYshPs.js`)**  
**Functional Suite:** [scripts/test_phase1_foundation.mjs](./scripts/test_phase1_foundation.mjs) — **`7/7` PASS, `0` console/WebGL errors**  
**Raw Benchmark Data:** [bench_before.json](./reports/phase_1_foundation/bench_before.json) · [bench_after_medium.json](./reports/phase_1_foundation/bench_after_medium.json) · [bench_after_integrated.json](./reports/phase_1_foundation/bench_after_integrated.json) · [test_phase1_results.json](./reports/phase_1_foundation/test_phase1_results.json)

---

## 1. What Changed

1. **Memory-Aware Terrain LRU Cache & Controlled GPU Upload Queue ([viewer/src/terrain.js](./viewer/src/terrain.js)):**
   - Tracks exact CPU (`Float32` heights + `Int8` normals) and estimated GPU (`position` + `normal` + `Uint32` index) bytes per cached non-baseline LOD entry (`LOD0`, `LOD1`, `LOD3`); baseline `LOD2` (`~2.8 MB` total across `99` chunks) remains pinned for hole-free fallback.
   - Evicts least-recently-used entries whenever `cachedNonBaseBytes > maxCacheBytes` OR `residentLod0 > maxResidentLod0` OR `residentLod1 > maxResidentLod1`, protecting `rec.currentLod`, `rec.loadingLod`, and chunks within `protectedRadiusM`. Properly calls `geom.dispose()`, updates `chunkLookup` to the highest still-resident LOD, and reloads cleanly when revisited.
   - Decoupled async fetch (`fetchChunkLodData`) from geometry build & GPU upload (`processUploadQueue`), capping uploads per frame (`maxUploadsPerFrame`, `uploadBudgetMs`), prioritizing closest/highest-priority chunks, and dropping stale uploads when the player moves past a chunk.
   - Added `applyQualityProfile(profile)` and `getCacheStats()`.
2. **Centralized Quality Profiles ([viewer/src/qualityProfiles.js](./viewer/src/qualityProfiles.js)):**
   - Added `integrated` (`Intel UHD 630` target), `medium` (`Intel Arc 140V` default), and `high` profiles controlling DPR cap, shadow map size/interval/extent, terrain LOD scale, memory-based cache budgets, upload caps, texture anisotropy, forest tier/shadow distances, and GPU snow particle draw fraction.
   - Exposed via `window.__CM_QUALITY__` (`getProfile`, `setProfile`, `listProfiles`), URL param `?quality=integrated|medium|high`, and `localStorage` persistence.
3. **Small, Scoped World Query Facade ([viewer/src/worldQuery.js](./viewer/src/worldQuery.js)):**
   - Delegates directly to existing `sampleTerrain`, `sampleSurface`, `queryTreeCollision`, `getChunkZone`, and `isCollisionEnabled` without duplicating queries.
   - Provides `registerObstacleSource(fn)` hook for future outer-forest trees, lift pylons, stations, buildings, and snowpark features. Exposed as `window.__CM_WORLD__`.
4. **Lightweight Environment State ([viewer/src/environmentState.js](./viewer/src/environmentState.js)):**
   - Plain-data shared record for `wind` (`dirX`, `dirZ`, `speedMs`, `gustiness`), `weather`, `timeOfDay`, `snowCondition`, `temperatureC`, and `visibilityM`.
   - Safely synced with existing lighting preset changes (`timeOfDay`) and existing swaying conifer shader (`setWindStrength`) without rewriting `environment.js`. Exposed as `window.__CM_ENV__`.
5. **Skier Pose Contract ([viewer/src/skiing/skierPoseContract.js](./viewer/src/skiing/skierPoseContract.js)):**
   - Defines renderer-independent `SKIER_POSE_SCHEMA_VERSION = "1.0.0"` snapshot (`position`, `velocity`, `travelYaw`, `bodyYaw`, `isSwitch`, `normal`, `crouch`, `leanAngle`, `edgeAngle`, `skis.left/right` roll/pitch/yaw/flex, `jump`, `landing`, `stumble`, reserved `tricks` and `lift` slots, `spray`, `surface`).
   - Zero-allocation `fillSkierPoseFromState(state, out)` integrated in `skiController.js` and exposed via `window.__CM_SKI__.getPose()`.

---

## 2. Important Architectural Decisions

- **No Web Worker added yet:** Measured chunk geometry build + upload times were **`0.45–0.87 ms` avg (`≤ 3.4 ms` max)**. A simple per-frame upload queue (`max 1` upload/frame on `integrated`/`medium`) eliminated upload bursts with zero worker serialization complexity.
- **Keep baseline `LOD2` pinned:** All `99` `LOD2` chunks occupy only `~2.8 MB` total and guarantee zero holes or missing terrain during fast camera jumps or evictions.
- **Small plain interfaces over frameworks:** `worldQuery.js`, `environmentState.js`, and `skierPoseContract.js` use plain objects and direct delegation so future Phase 2–7 modules integrate cleanly without extra abstraction layers.
- **Deferred intentionally (per Phase 1 scope):** Outer-forest tree collision, lift pylon/station/building colliders, Snowpark reconstruction, new rigged character mesh, freestyle physics, and functional lifts remain deferred to Phases 2–6.

---

## 3. Files Added & Modified

- **Added:**
  - [viewer/src/qualityProfiles.js](./viewer/src/qualityProfiles.js)
  - [viewer/src/environmentState.js](./viewer/src/environmentState.js)
  - [viewer/src/worldQuery.js](./viewer/src/worldQuery.js)
  - [viewer/src/skiing/skierPoseContract.js](./viewer/src/skiing/skierPoseContract.js)
  - [scripts/bench_phase1.mjs](./scripts/bench_phase1.mjs)
  - [scripts/test_phase1_foundation.mjs](./scripts/test_phase1_foundation.mjs)
  - [PHASE_1_IMPLEMENTATION_REPORT.md](./PHASE_1_IMPLEMENTATION_REPORT.md)
- **Modified:**
  - [viewer/src/terrain.js](./viewer/src/terrain.js)
  - [viewer/src/environment.js](./viewer/src/environment.js) *(minimal `setQualitySettings`, `setWindStrength`, `setDrawFraction` hooks)*
  - [viewer/src/skiing/skiController.js](./viewer/src/skiing/skiController.js) *(optional `worldQuery` input + `getPose()`)*
  - [viewer/src/main.js](./viewer/src/main.js) *(wired profiles, env state, worldQuery, upload queue, diagnostics)*

---

## 4. Before / After Performance Comparison (`1280×800`, Headless Edge D3D11)

| Scenario | Before (Baseline) | After (`medium` — Arc 140V) | After (`integrated` — UHD 630 target) |
| --- | --- | --- | --- |
| **Ski Mode — Dense Forest (`forest_offpiste`)** | `31.5 fps` (`31.8 ms` avg, `50.0 ms` p95), `421` geos, `198.4 MB` | **`55.4 fps`** (`18.0 ms` avg, `33.3 ms` p95), `423` geos | **`57.5 fps`** (`17.4 ms` avg, **`17.0 ms` p95**), `423` geos |
| **Fast Chunk Crossing (`nationale_steep`)** | `31.4 fps` (`31.8 ms` avg, `50.0 ms` p95), `438` geos | **`60.0 fps`** (`16.7 ms` avg, **`16.8 ms` p95**), `439` geos | **`57.8 fps`** (`17.3 ms` avg, **`16.9 ms` p95**), `436` geos |
| **Revisit Hop (`nationale_start_revisit`)** | `33.4 ms` p95, `484` geos, `266.2 MB` | `50.2 ms` p95 *(GC/reload)*, `450` geos, **`72` evictions** | **`16.8 ms` p95**, `449` geos, **`60` evictions** |
| **Long Session Plateau (2× 6-hop loop)** | `34.1 fps` (`50.0 ms` p95), `493` geos, `270.0 MB` | **`51.7 fps`** (`33.4 ms` p95), **`453` geos** (`105` evictions, `76.8/144 MB`) | **`53.4 fps`** (`33.4 ms` p95), **`462` geos**, **`215.1 MB` (`-54.9 MB`)** |
| **Map Mode — Overview** | `11.3 fps` (`88.4 ms` avg, `100.1 ms` p95), `511` geos | **`19.2 fps`** (`52.1 ms` avg, `66.8 ms` p95), `481` geos | **`21.5 fps`** (`46.5 ms` avg, `50.1 ms` p95), `478` geos |
| **Map Mode — Village** | `13.2 fps` (`75.6 ms` avg, `83.4 ms` p95), `521` geos, `287.9 MB` | **`19.3 fps`** (`51.7 ms` avg), `481` geos (`120` evictions) | **`25.5 fps`** (`39.2 ms` avg, `50.1 ms` p95), `474` geos, **`238.2 MB` (`-49.7 MB`)** |
| **Upload Queue Timing** | Unbounded sync on fetch completion | `maxUploadMs = 2.7 ms`, `avg = 0.72 ms`, `2` stale dropped | `maxUploadMs = 3.0 ms`, `avg = 0.68 ms`, `3` stale dropped |
| **Console / WebGL Errors** | `0` | **`0`** | **`0`** |

*Note on headless vs. real browser:* Headless Edge ANGLE/D3D11 can exhibit compositor throttling, so treat these as apples-to-apples relative regressions/improvements; real hardware testing on a visible desktop window (`Intel Arc 140V` and `Intel UHD 630`) is recommended before final release tuning.

---

## 5. Known Limitations & Unresolved Issues

1. **Draw calls (`593–659` in Ski Mode) & triangles (`6.0–7.2M`):** Phase 1 focused on memory bounding, upload pacing, and profile wiring rather than merging forest species pools or replacing the `~42`-mesh procedural skier. Those draw-call reductions will come naturally in Phase 3 (rigged character `≤ 3` draw calls) and Phase 2/forest consolidation.
2. **Outer obstacle collision:** `worldQuery.js` exposes `registerObstacleSource()`, but outer-forest trees, lift pylons, stations, and buildings are not yet registered.
3. **Quality selector UI:** Quality switching works via `window.__CM_QUALITY__`, `?quality=`, and `localStorage`; a compact UI dropdown inside the Layers drawer is left for polish.
4. **Occasional single-frame reload spike (`nationale_start_revisit` `medium` `50.2 ms`):** Triggered during rapid multi-hop teleports + eviction/GC; normal continuous skiing stayed locked at `16.7–16.8 ms`.

---

## 6. Recommended Next Implementation Step

Proceed to **Phase 2 (Track A)** and **Phase 3 (Track B)** in parallel — starting with:
- **Track A Step 0:** Actual source-availability audit for **`7b Easy Snowpark`** and **`7c Snowpark`** (official piste maps, `SWISSIMAGE`, historical aerial imagery, `swissALTI3D`/`swissSURFACE3D`, recent ground refs) before building `scripts/verify_snowpark_gis.py`.
- **Track B Kickoff:** Blender-authored rigged `SkinnedMesh` freestyle skier prototype aligned to the newly frozen `skierPoseContract.js` (`viewer/src/skiing/skierPoseContract.js`).
