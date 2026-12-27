# Crans-Montana — Forest Rendering Optimization Report

**Date:** 2026-12-27  
**Hardware / Renderer:** Headless Microsoft Edge `1280×800`, `ANGLE (Intel(R) Arc(TM) 140V GPU 16GB Direct3D11)`  
**Benchmark Data:** [perf_ab_before.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_before.json) → [perf_ab_after.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_after.json) → [perf_ab_chunked.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_chunked.json) · Multi-view: [perf_forest_multiview_after.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_forest_multiview_after.json)

---

## 1. Architecture Changes

Refactored [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js) to reuse the chunked 3-tier LOD architecture from [prototypeCorridor.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/prototypeCorridor.js) across **all `99` terrain chunks** (`62` populated forest chunks):

- **Shared LOD Geometries:** Exported `buildStandardTreeGeo()` (Tier 2) and `buildImpostorTreeGeo()` (Tier 3, `6` tris/tree cross-billboards) from `prototypeCorridor.js` — zero duplicated mesh builders.
- **Spatial `1×1 km` Chunking:** Replaced 4 monolithic `InstancedMesh`es covering `99 km²` with `62` populated `1×1 km` chunk groups aligned to `manifest.chunkGrid` (`9×11`). Native bounding-sphere frustum culling works automatically per chunk.
- **Distance LOD with Hysteresis (`±90 m`):**
  - **Tier 1 (Hero):** `< 520 m` — smooth-shaded stylized conifers, selective shadow casting (`≤ 1,100 m`).
  - **Tier 2 (Standard):** `520–1,400 m` — simplified organic crowns sharing exact palette & wind sway.
  - **Tier 3 (Impostor):** `1,400–9,500 m` — lightweight cross-billboard canopy silhouettes (zero flat green patches, continuous lush forest at Overview scale).
- **Zero-Cost Prototype Hide-Box:** Replaced the GPU vertex-shader `transformed *= 0.0` discard with exact chunk visibility toggling (`11` interior chunks cleanly hidden when `window.__CM_PROTO__` is ON; instant lossless A/B toggle).
- **Live Telemetry:** Exposed `forestStats` (`totalChunks`, `visibleChunks`, `hiddenByProto`, `t1`/`t2`/`t3`) in `window.__CM_PERF__()`.

---

## 2. Controlled 7-Case A/B Comparison (`4` Cry d'Er, `1280×800`, `2.2 s`)

| Case | Original Baseline | Tree Geo Opt | **99-Chunk Spatial Forest** | Total Speedup | Total Tri Reduction |
| --- | ---: | ---: | ---: | ---: | ---: |
| `1_orig_stationary` | `12.5 fps` (`25.34M`) | `21.4 fps` (`9.91M`) | **`60.0 fps` (`2.62M`)** | **`4.8×`** | **`-89.7%`** |
| `2_orig_moving` | `13.7 fps` (`25.80M`) | `24.8 fps` (`10.37M`) | **`60.0 fps` (`3.42M`)** | **`4.4×`** | **`-86.7%`** |
| `3_proto_stationary` | `11.5 fps` (`26.39M`) | `21.7 fps` (`10.38M`) | **`60.0 fps` (`2.80M`)** | **`5.2×`** | **`-89.4%`** |
| `4_proto_moving` | `13.0 fps` (`26.97M`) | `23.5 fps` (`10.87M`) | **`60.0 fps` (`3.62M`)** | **`4.6×`** | **`-86.6%`** |
| `5_proto_no_shadows_moving` | `15.4 fps` (`26.97M`) | `26.0 fps` (`10.87M`) | **`60.0 fps` (`3.62M`)** | **`3.9×`** | **`-86.6%`** |
| `6_proto_no_trees_moving` | `13.0 fps` (`26.63M`) | `21.9 fps` (`10.56M`) | **`60.0 fps` (`3.31M`)** | **`4.6×`** | **`-87.6%`** |
| `7_proto_no_rocks_moving` | `13.5 fps` (`26.14M`) | `23.0 fps` (`10.68M`) | **`60.0 fps` (`3.43M`)** | **`4.4×`** | **`-86.9%`** |

*Every single A/B case hit **`16.7 ms` median / `16.8 ms` p95** (`60.0 fps` locked).*

---

## 3. Multi-View Validation Across All Major Sectors (`1280×800`)

| View | Avg FPS | Median | p95 | Draw Calls | Triangles | Forest Chunks (`62` total) | JS Heap |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `overview_stationary` (`1`) | `42.3` | **`16.7 ms`** | `33.4 ms` | `368` | `3.06M` | `51` vis / `11` proto (`T3:51`) | `154.7 MB` |
| `overview_moving` (`1`) | `54.1` | **`16.7 ms`** | `33.3 ms` | `449` | `3.31M` | `51` vis / `11` proto (`T3:51`) | `146.0 MB` |
| `bella_lui_stationary` (`3`) | `57.7` | **`16.7 ms`** | **`16.8 ms`** | `176` | `2.19M` | `51` vis / `11` proto (`T2:1, T3:50`) | `172.8 MB` |
| `cry_der_stationary` (`4`) | `46.4` | **`16.7 ms`** | `33.4 ms` | `249` | `2.82M` | `51` vis / `11` proto (`T3:51`) | `177.5 MB` |
| `cry_der_moving` (`4`) | `58.2` | **`16.7 ms`** | **`16.8 ms`** | `449` | `3.64M` | `51` vis / `11` proto (`T3:51`) | `168.4 MB` |
| `village_stationary` (`7`) | `45.5` | **`16.7 ms`** | `33.4 ms` | `359` | `3.13M` | `51` vis / `11` proto (`T2:4, T3:47`) | `212.3 MB` |
| `village_moving` (`7`) | `55.0` | **`16.7 ms`** | `33.3 ms` | `432` | `3.45M` | `51` vis / `11` proto (`T2:2, T3:49`) | `202.5 MB` |

---

## 4. Remaining Bottlenecks & Visual Notes

- **Terrain LOD streaming spikes (`33.4 ms` p95 on stationary views right after teleport):** Pressing `1`/`4`/`7` immediately triggers background `LOD0/LOD1` terrain chunk fetches and synchronous GPU uploads inside `terrain.js`, causing 2–3 frames at `33 ms` before settling back to `16.7 ms`.
- **Draw calls during Overview/Village (`359–449`):** Driven by `62` chunked forest pools × up to `4` species (`~180–240` calls) plus `99` terrain chunks. Still runs comfortably at `54–58 fps` moving (`16.7 ms` median); merging species into a single per-chunk geometry would cut draw calls further if needed for mobile.
- **Visual trade-off:** Distant Tier 3 chunks use cross-billboard impostors (`6` tris/tree), which preserve dense canopy volume and color at Overview scale (`1.4–9.5 km`) without flat patches; up close (`< 520 m`), full organic trees take over seamlessly with `±90 m` hysteresis.
- **Next visual priority:** Replace procedural rock slab clusters in `prototypeCorridor.js` with handcrafted Blender `.glb` Valais cliff/outcrop meshes, and decide whether to expand `swissTLM3D + CHM` data acquisition beyond the `12 km²` prototype corridor.
