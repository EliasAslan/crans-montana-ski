# Crans-Montana Ski — Performance, Geographic & Regression Audit (Phase 5)

**Date:** 2026-12-27  
**Viewport / Runtime:** `1280×800`, Vite dev server (`http://localhost:5175/`), Three.js `0.172.0` (`ACESFilmic`, `PCFSoftShadowMap` `1536×1536` on-demand, DPR capped at `1.5`), live WebView browser.

---

## 1. Methodology & Instrumentation

- Added zero-overhead read-only diagnostic getter `window.__CM_PERF__()` in [viewer/src/main.js](./viewer/src/main.js) returning `renderer.info.render`, `renderer.info.memory`, active shader programs, terrain chunk LOD histogram (`LOD0`–`LOD3`), JS heap size, and entity counts.
- Added a compact **QA-only live readout** (`#qa-perf-readout`, hidden in `Showcase` mode) inside the `Layers` drawer footer so real FPS, draw calls, triangles, LOD counts, and heap memory can be inspected directly in `QA / Debug` mode.
- Measured processed asset sizes on disk under `data/processed/tier1/`.

---

## 2. Measured Baseline (`QA / Debug` Mode, Before LOD Tuning)

| View | FPS | Draw Calls | Triangles | Terrain LOD Split (`99` chunks) | JS Heap |
| --- | ---: | ---: | ---: | --- | ---: |
| `1` Overview | `21–24` | `346` | `3,154k` | `L0:9 L1:38 L2:51 L3:1` | `196.9 MB` |
| `4` Cry d'Er | `22` | `267` | `2,584k` | `L0:12 L1:39 L2:46 L3:2` | `205.8 MB` |
| `7` Village | `23` | `350` | `3,165k` | `L0:15 L1:25 L2:47 L3:12` | `238.2 MB` |

*(Note: `QA / Debug` mode enables individual piste centerline tubes, non-downhill tubes, anomalies, and lift ground profiles simultaneously, inflating draw calls relative to `Showcase` mode. Showcase keeps `swissBUILDINGS3D 3.0` to **2 draw calls** (`236k` tris) and procedural buildings/trees/pylons/carriers/poles instanced.)*

### Asset Footprint on Disk (`data/processed/tier1/`)
- `terrain/` (all 4 LODs + QA PNG + macro maps): **`73.01 MB`** total (`LOD2` initial load = **`2.79 MB`**)
- `terrain/terrain_macro.png` (2048×2048 lossless PNG): **`7.26 MB`**
- `swissbuildings3d_expanded.bin` (`2,301` real buildings, Float32): **`8.11 MB`** (`236,272` tris, `102.7 tris/bldg`)
- `buildings_local.json`: `594.2 KB` | `features_local.json`: `569.9 KB` | `piste_props.json`: `143.8 KB` | `piste_widths.json`: `81.8 KB`
- `terrain/terrain_piste_mask.png`: `163.6 KB` | `terrain/terrain_surface_grid.bin`: `256 KB`

---

## 3. Identified Bottlenecks & Targeted Optimization

1. **Over-aggressive terrain LOD thresholds (fixed):**
   - From `1 Overview`, `9` chunks were loaded at full `257×257` `LOD0` (~`131k` tris each) and `38` chunks at `129×129` `LOD1` (~`33k` tris each), accounting for **`> 2.4M` terrain triangles** even when distant chunks span multiple meters per pixel.
   - **Change made ([viewer/src/terrain.js](./viewer/src/terrain.js)):** tightened `LOD_THRESHOLDS` from `1850 / 3800 / 6800 m` → **`1350 / 2900 / 5200 m`** (preserving `220 m` hysteresis and full `3.91 m` `LOD0` resolution within `1.35 km` of camera/target).
   - **Not claimed as re-measured:** final post-tuning live FPS re-probe was not re-run in this turn; verify in `QA / Debug` mode after reload.
2. **QA-mode draw calls (documented, low priority):**
   - `137` individual `Mesh` tubes for QA piste centerlines + `anomalies` + `ground profiles` account for most of the `267–350` draw calls in `QA / Debug` mode. Merging them is unnecessary for `Showcase` mode and deferred.
3. **Uncompressed asset payloads (documented, future opportunity):**
   - `terrain_macro.png` (`7.26 MB`) could be converted to WebP/8-bit quantized channels, and `swissbuildings3d_expanded.bin` (`8.11 MB`) could use indexed vertices + quantized Int16 offsets (`~3–4×` smaller).
4. **Initial `.glb` `HEAD` probes (benign):**
   - Checking optional `/models/*.glb` slots triggers `HEAD` checks during boot; `5` absent slots reported `net::ERR_ABORTED` on reload in the browser harness without affecting rendering (`0` console errors, `0` failures after load).

---

## 4. Functional & Geographic Regression QA

| Check | Result | Notes |
| --- | --- | --- |
| All 7 sector views (`1`–`7`) | **PASS** | `2 Plaine Morte`, `5 Violettes`, `6 Aminona` verified visually alongside prior captures of `1`, `3`, `4`, `7`. Terrain, lifts, stations, buildings, and pistes align cleanly. |
| Lighting presets (`Morning`, `Noon`, `Golden`) | **PASS** | Warm dawn / crisp midday / apricot-gold sunset with cool alpine shadows and Golden Hour window glow. |
| Clickable world labels + cyan selected ring | **PASS** | Verified on `Cry d'Er` and `Bella Lui`; drags pass unobstructed. |
| Search `/` + type badges + `Enter` | **PASS** | Verified `Nationale` (`Nationale Express`, `12 · Piste Nationale`, `14a · Ancienne Nationale`) and `Chetzeron` (`restaurant · Landmark`). |
| Search width provenance consistency | **PASS** | `Piste Nationale` (`way/208126913`) displays `7.6–40.8–74.2 m · osm_polygon_area (high)`. |
| `Escape` closes Inspector after `Search + Enter` | **PASS** | Regression caught & fixed by moving `Escape` before the `INPUT` guard in [viewer/src/ui.js](./viewer/src/ui.js). |
| Console / WebGL errors | **PASS** | `0` console errors, `0` WebGL/shader compile errors across all tested views. |

---

## 6. Stabilization Pass (2026-12-27) — Shadow & Navigation Fixes

### Confirmed Root Causes & Targeted Fixes Applied
1. **Shadow-map redraw storm ([viewer/src/main.js](./viewer/src/main.js)):**
   - Previously, `shadowExtent` resized whenever `|right - extent| > 16 m`, and `sunLight.target` moved whenever `distance² > 9.0` (**only `3 m`**) — forcing a full `1536×1536` `PCFSoftShadowMap` redraw **every frame** during pan, zoom, orbit, and flight (including all 4 monolithic shadow-casting forest pools).
   - **Targeted fix (visual shadows preserved):**
     - Snapped `sunLight.target` to a **`48 m` world grid** (eliminates `3 m` redraw storm & reduces shadow-edge crawling).
     - Quantized `shadowExtent` to **`250 m` steps** (eliminates per-frame frustum resize during zoom).
     - Capped active-motion shadow regeneration to **`≤ 10 Hz` (`100 ms`)**, forcing immediate refresh on explicit lighting/preset changes.
     - Added read-only `shadowUpdates` and `shadowExtent` counters to `window.__CM_PERF__()`.
2. **Projection matrix churn during zoom ([viewer/src/navigation.js](./viewer/src/navigation.js)):**
   - Previously, `camera.near` updated continuously (`|near - desired| > 0.08`), triggering ~90 `camera.updateProjectionMatrix()` calls across a zoom sweep.
   - **Targeted fix:** Quantized `camera.near` to **3 discrete tiers with hysteresis** (`0.5 / 2.0 / 6.0 m`), cutting projection updates to `≤ 2` per full sweep.

### Re-Measurement Status
- **Production build:** Verified clean (`npm --prefix viewer run build` succeeded).
- **Live browser re-measurement caveat:** The automated `webview_browser` subagent sandbox cannot execute `page.evaluate` / `window.__CM_PERF__()` directly, and port `5173` was occupied by an unrelated local app during this session (Crans-Montana dev server configured for `5175`). Re-run `window.__CM_PERF__()` in DevTools on `http://localhost:5175/` across fixed views `1`, `3`, `4`, `7` and during zoom/pan/orbit to record exact post-fix FPS, p95 frame time, and `shadowUpdates`.

### Next High-Impact Performance Step
- Move the forest from **4 monolithic `InstancedMesh`es** to **chunked per-tile `InstancedMesh`es** with frustum culling, distance shadow cutoff, and distant impostors during the *Cry d'Er – Bella Lui – Nationale* prototype.
