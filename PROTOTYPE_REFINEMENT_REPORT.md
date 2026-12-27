# Crans-Montana — Prototype Refinement Report

**Date:** 2026-12-27  
**Hardware / Renderer:** Headless Microsoft Edge `1280×800`, `ANGLE (Intel(R) Arc(TM) 140V GPU 16GB Direct3D11)`  
**Benchmark Script:** [run_ab_perf_benchmark.mjs](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/run_ab_perf_benchmark.mjs) · **Data:** [perf_ab_before.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_before.json) → [perf_ab_after.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_after.json)  
**Rock QA Overlay:** [05_rock_placement_qa.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/05_rock_placement_qa.png)

---

## 1. Confirmed Performance Bottlenecks

Before modifying code, the controlled 7-case A/B benchmark revealed the **true** dominant bottleneck — which was **not** the camera rig or prototype corridor:

1. **25.3M–26.9M Triangles / Frame (Primary GPU Bottleneck):**
   - Even with the prototype **completely disabled** (`1_orig_stationary`), the scene was submitting **`25,336,870` triangles per frame** (`12.5 fps`).
   - Root cause: Replacing simple cones with smooth-shaded organic conifers (`buildOrganicBoughTier` with `heightSegs=3` + `buildOrganicLobe` with `IcosahedronGeometry(1, 1)` = `80` tris/lobe) across the **monolithic, un-culled resort-wide forest pools** in [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js) exploded total geometry by **`~8×`** relative to the old `PERFORMANCE_AUDIT.md` figure (`3.1M` tris).
   - Moreover, `transformed *= 0.0` in the hide-box vertex shader still submitted every triangle to WebGL.
2. **Excessive Rock Geometry:** `2,579` prototype rock instances added **`~833k` triangles** (+ shadow pass) across steep AND gentle slopes.
3. **Shadow Pass Overhead:** Monolithic `99 km²` forest pools had `castShadow = true`. Disabling shadows alone previously gained `+2.4 fps` (`13.0 → 15.4 fps`) and cut `p95` from `100.1 ms` → `83.6 ms`.
4. **Prototype Chunked Forest Was Already Cheap:** Toggling prototype trees off (`6_proto_no_trees_moving`) only dropped **`-340k` tris** (`1.2%` of total!) because the 3-tier LOD + cross-billboard impostors were already working well.

---

## 2. Targeted Fixes Applied

1. **Organic Tree Geometry Optimization ([assets.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/assets.js)):**
   - Reduced `buildOrganicBoughTier` `heightSegments` `3 → 1` and radial segments to `6–7` (preserving smooth normals).
   - Reduced `buildOrganicLobe` from `IcosahedronGeometry(1, 1)` (`80` tris) → `IcosahedronGeometry(1, 0)` (`20` tris, smooth-shaded).
   - Removed harsh horizontal white stripes on `buildSnowSpruceFallback` at the geometry source.
2. **Disabled Distant Monolithic Forest Shadow Casting ([environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js)):**
   - Kept real selective shadows on chunked prototype/nearby trees & buildings without choking the shadow map on un-culled trees `6 km` away.
3. **Shadow Bias Tuning ([main.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/main.js)):** Adjusted `bias = -0.0008`, `normalBias = 0.85` to reduce sawtooth acne under *Cry d'Er* eaves & steep slopes.
4. **Selective Data-Driven Rock Placement ([build_prototype_corridor.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_prototype_corridor.py)):**
   - Replaced loose `slope >= 31°` / `24° ridge` rule (`29.47%` of corridor, **`2,579` rocks**) with verified **`SWISSIMAGE` 2 m bare-rock spectral mask** (`3.68%`) + **OSM `scree`/`bare_rock` polygons** (`3.03%`) + steep cliffs `>= 42°`, `elev >= 1,750 m`, strictly outside dense forest, pistes, lifts, and buildings (`7.61%` mask — **`-74.2%` reduction in false rock area**).
   - Increased minimum spacing `14 m → 26 m` and deepened vertical seating (`-3.4 m`), yielding **`575` selective cliff/scree formations (`-77.7%`)**.

---

## 3. Before-and-After A/B Benchmark (Identical `1280×800` View `4` Cry d'Er, `2.2 s` Each)

| Test Case | Before FPS | **After FPS** | Gain | Before Tris | **After Tris** | Before p95 | **After p95** | Shadow Updates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `1_orig_stationary` | `12.5` | **`21.4`** | **`+71%`** | `25.34M` | **`9.91M`** | `100.0 ms` | **`66.6 ms`** | `1` |
| `2_orig_moving` | `13.7` | **`24.8`** | **`+81%`** | `25.80M` | **`10.37M`** | `116.6 ms` | **`66.6 ms`** | `2` |
| `3_proto_stationary` | `11.5` | **`21.7`** | **`+89%`** | `26.39M` | **`10.38M`** | `133.2 ms` | **`50.1 ms`** | `3` |
| `4_proto_moving` | `13.0` | **`23.5`** | **`+81%`** | `26.97M` | **`10.87M`** | `100.1 ms` | **`50.1 ms`** | `2` |
| `5_proto_no_shadows_moving` | `15.4` | **`26.0`** | **`+69%`** | `26.97M` | **`10.87M`** | `83.6 ms` | **`50.1 ms`** | `0` |
| `6_proto_no_trees_moving` | `13.0` | **`21.9`** | **`+68%`** | `26.63M` | **`10.56M`** | `83.6 ms` | **`50.2 ms`** | `0` |
| `7_proto_no_rocks_moving` | `13.5` | **`23.0`** | **`+70%`** | `26.14M` | **`10.68M`** | `83.6 ms` | **`50.2 ms`** | `0` |

- **Total geometry reduced by `16.1M` triangles/frame (`-60%`).**
- **Moving prototype FPS nearly doubled (`13.0 → 23.5 fps`), with p95 frame-time cut in half (`100.1 → 50.1 ms`).**
- **Camera findings:** The camera rig itself is NOT the lag source — shadow updates stayed at only **`2` total** over the entire `2.2 s` orbit+zoom sweep.

---

## 4. Remaining Honest Defects & Path to 60 FPS

1. **Monolithic Resort-Wide Forest Still Submits `~8M+` Triangles:** Even with the prototype disabled, `1_orig_stationary` renders **`9.91M` tris**. Reaching `55–60 fps` requires chunking + impostors across the **remaining `87` terrain chunks**, not just the `12`-chunk prototype corridor.
2. **Rock Mesh Craft:** Placement is now geographically accurate (`05_rock_placement_qa.png`), with zero scattered boulders in lower forest or gentle pistes. However, the procedural dodecahedron clusters still lack the crisp fractured silhouette of **handcrafted Blender `.glb` Valais gneiss cliffs**.
3. **Forest Silhouette & Floor Cohesion:** Removing horizontal white stripes on `snow_spruce` and deepening the prototype canopy floor (`0.86`) improved unity; Blender-authored hero conifers and slightly stronger soft AO around tree clusters will elevate it further.
