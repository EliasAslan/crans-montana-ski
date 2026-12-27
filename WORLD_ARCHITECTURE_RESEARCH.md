# Crans-Montana — World Architecture Research

**Date:** 2026-12-27  
**Baseline Commit:** `main @ bdfacc2` (with uncommitted visual-identity prototype files already in repo)  
**Scope:** Code-level audit of the current world, official Swiss data verification, technology evaluation, and recommended architecture supporting both **Miniature Map Mode** (primary priority) and future **Ski Mode** from one canonical geographic world.  
**Constraint:** Research & architecture only — zero production rendering code modified.

---

## 1. Existing Architecture (Code-Verified)

The project preserves a clean, deterministic Swiss LV95 (`EPSG:2056`) local metric coordinate frame (`E0 = 2604000`, `N0 = 1131000`, `Z0 = 1500` in [world_coords.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/config/world_coords.json)). World bounds span **`9,000 m × 11,000 m` (`99 km²`, X: `-4000..5000`, Z: `-6000..5000`)**.

| Layer | Actual Implementation | Verified Scale / Footprint |
| --- | --- | --- |
| **Terrain** | [terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js), `data/processed/tier1/terrain/` | 99 chunks (`1,000 × 1,000 m`), 4 LODs (`257²` `3.91 m`, `129²` `7.81 m`, `65²` `15.63 m`, `33²` `31.25 m`) + `-18 m` edge skirts. Total processed `tier1/` on disk: **`309.47 MB`** (`817` files). |
| **Terrain Shading & Snow** | `onBeforeCompile` GLSL in [terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js), baked by [bake_terrain_maps.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/bake_terrain_maps.py) | `terrain_macro.png` (`2048×2048`: R=`skyAO`, G=`curvature`, B=`snowDepth`); `terrain_piste_mask.png` (`2048×2048`: R=`groomedMask`, G=`crossU`, B=`surfCode`); `terrain_forest_mask.png` (`1024×1024`). |
| **Forest** | [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js), [assets.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/assets.js), [bake_forest_mask.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/bake_forest_mask.py) | 4 monolithic `InstancedMesh`es (`spruce`, `pine`, `larch`, `snow_spruce`), `19 m` jittered grid inside `747` OSM forest polygons via `forest_mask_grid.bin` (`256×256` Uint8). GPU vertex wind sway. |
| **Pistes** | [pistes.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/pistes.js), [build_piste_widths.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_piste_widths.py) | 154 OSM pistes (`137` downhill). `18` usable `area=yes` polygons (`19` outline IDs excluded). Separate floating translucent `ribbonGroup` (`+0.62..0.86 m` above terrain) + baked `terrain_piste_mask.png`. Props: `1,861` poles, `194` fences, `11` signposts. |
| **Lifts & Buildings** | [lifts.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/lifts.js), [environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js) | 25 lifts (0/25 DEM clips), instanced pylons & carriers. `2,301` `swissBUILDINGS3D 3.0` real buildings (2 batched draw calls, `236,272` tris) + remaining procedural OSM footprints. |
| **Camera & Renderer** | [navigation.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/navigation.js), [main.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/main.js) | Three.js `0.172.0`, `ACESFilmic`, `PCFSoftShadowMap` (`1536×1536`, `autoUpdate=false`), DPR cap `1.5`. Unified mouse/trackpad/touch/WASD spherical rig. |

---

## 2. Official Swiss Data Verification & Quality Assessment

Only datasets whose coverage, format, resolution, and OGD licensing were verified are listed as available.

| Dataset | Coverage (Crans-Montana) | Resolution / Accuracy | Format & Access | License | Suitability & Caveats |
| --- | --- | --- | --- | --- | --- |
| **`swissALTI3D`** *(already downloaded)* | Full Tier 1 (`99` 1 km² tiles) | `2 m` grid (`0.5 m` available selectively) | COG GeoTIFF via swisstopo STAC | Swiss OGD (`© swisstopo`) | **Core DEM.** Bare earth only; no canopy or boulders. `0.5 m` is ~26 MB/km² — reserve for hero Ski Mode corridors or prototype slice only. |
| **`swissTLM3D Forest`** *(acquired for prototype corridor!)* | Full Switzerland incl. Valais; verified `100%` overlap on prototype `3×4 km` box | `2.0 m/px` WMS (`1–3 m` 3D accuracy) | Official WMS `ch.swisstopo.swisstlm3d-wald` (`241 KB`) · national `.gpkg.zip` is `4.57 GB` | Swiss OGD (`© swisstopo`) | **Verified superior to OSM:** `25.79%` forest (`23.63%` dense, `1.79%` sparse, `0.37%` bush) vs OSM `30.16%` (IoU `0.741`; OSM over-predicts `+4.37%`). |
| **`swissSURFACE3D Raster`** *(acquired for prototype corridor!)* | **Full Valais (`12` 2021–2022 tiles, `177.1 MB`)**, `100%` overlap | **`0.5 m` DSM** (±20 cm XY / ±10 cm Z) | COG GeoTIFF via STAC (`ch.swisstopo.swisssurface3d-raster`) | Swiss OGD (`© swisstopo`) | **Verified CHM (`DSM − DTM`):** Open-ground residual median **`+0.004 m`** (IQR `[-0.023, +0.037] m`). Dense forest median height **`12.27 m`**, p95 **`25.11 m`**, **`22.2%` internal clearings**. |
| **`SWISSIMAGE 10 cm`** *(2 m QA tiles acquired for prototype!)* | Full Switzerland (`12` 2023 tiles, `2.1 MB`) | `10 cm` plains / `20–25 cm` Alps (`2.0 m` COG asset used) | COG GeoTIFF via STAC (`ch.swisstopo.swissimage-dop10`, `_2_2056.tif`) | Swiss OGD (`© swisstopo`) | **Verified for QA:** Crystal-clear summer reference for forest edges, pistes, and rock bands without 63 GB download. |
| **`swissBUILDINGS3D 3.0`** *(already partially integrated)* | 4 tiles integrated (`2,301` buildings) | Native `wkbTINZ` Wall + Roof | FileGDB via `data.geo.admin.ch` | Swiss OGD (`© swisstopo`) | **Keep.** `75.5%` of OSM footprints replaced in 2 draw calls. Roof snow coverage still needs slope/pitch tuning. |
| **OSM Overpass** *(already downloaded)* | Full resort pistes, lifts, landuse | Crowd-sourced vector | JSON / GeoJSON | ODbL (`© OpenStreetMap contributors`) | **Good for piste topology/names, unreliable for widths.** Only `18` usable `area=yes` polygons; `5` `width` tags are summer `highway=track` (`2.5–3 m`) and invalid for winter. |
| **Official CMA Piste Map** | Reference only | Stylized cartography | PDF / Web UI | **Copyrighted** | **Reference only** for run names/numbers/sectors. Never trace blindly or bundle. |

### Measured vs. Inferred Data Boundaries
- **Measured:** `swissALTI3D` 2 m bare-earth DEM, `swissBUILDINGS3D 3.0` Wall+Roof geometry, 18 OSM `area=yes` piste polygons (position/boundary only), lift endpoints (25 lifts).
- **Inferred / Approximate:** `79 / 137` downhill pistes (`inferred_slope_estimate`, ~74% of downhill length), snowpack depth model (`bake_terrain_maps.py`), tree placement inside polygons (`19 m` jittered grid), procedural rock crevices/foliation.
- **Artistic:** Stylized warm-sun / cool-shadow palette, organic rounded conifer crowns, corduroy shading contrast, piste berm tinting.

---

## 3. Identified Problems (Root-Cause Audit)

### 3.1 Terrain & Snow
1. **Why snow looks like a 2D overlay:**
   - The `2048×2048` `terrain_piste_mask.png` covers `9 km × 11 km`, giving **`4.39 m/px` (E–W) × `5.37 m/px` (N–S)**. A `15 m` black piste is only **~3 pixels wide**. Bilinear filtering creates soft, blurry/staircased berm shadows (`bermEdge` in [terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js)).
   - Snow lacks **geometric relief**: snow drifts, sastrugi, rock ledges, and groomed piste berms exist only as flat diffuse/normal perturbations on a `3.91 m` (`LOD0`) grid.
   - Rock cliffs (`slopeDeg > 22°`) have **zero 3D rock outcrop geometry** — they are shaded pixels on smooth heightfield slopes, making steep faces look painted rather than sculpted.
2. **Forest-floor mask resolution is too coarse:**
   - `terrain_forest_mask.png` (`1024×1024`) is **`8.79 × 10.74 m/px`**.
   - `forest_mask_grid.bin` (`256×256`) is **`35.16 × 42.97 m/cell`** — wider than an entire ski piste (`15–22 m`). Tree placement along forest-lined pistes cannot align tightly to real tree lines at this resolution.
3. **Uncompressed macro texture:** `terrain_macro.png` (`7.26 MB`) is lossless PNG; `terrain_piste_mask.png` lacks crisp per-chunk resolution.

### 3.2 Forest
1. **Grid regularity & sparse canopy feel:**
   - `createAlpineForest` ([environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js)) uses a single **`19 m` jittered grid** (`FOREST_STYLE.gridSpacingM = 19`) across the entire mountain. Close-up views reveal individual isolated trees sitting on bare tinted ground rather than a **continuous layered alpine forest canopy**.
2. **No spatial chunking, no frustum culling, no LOD, no impostors:**
   - All trees across the entire `99 km²` world live inside just **4 monolithic `InstancedMesh`es**, all with **`castShadow = true`**. Even when viewing a single village corner or Plaine Morte, the GPU processes and shadow-renders every distant tree across the whole resort.
3. **Source quality gap:** OSM forest polygons (`747` polygons) miss sparse treeline pockets, clearings, and exact canopy height. Adding `swissTLM3D Forest` + `swissSURFACE3D` CHM fixes this at the root.

### 3.3 Ski Pistes — Root Causes of Swirls, Jumps & Artificial Edges
Code inspection of [bake_terrain_maps.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/bake_terrain_maps.py), [build_piste_widths.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_piste_widths.py), and [pistes.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/pistes.js) uncovered **four compounding defects**:
1. **Swirling corduroy (`crossU` discontinuities):** In `bake_terrain_maps.py` lines 259–269, `cross_u` is assigned per-segment by nearest pixel distance (`closer = dist < sub_best`). At every bend and every intersection/merge, `cross_u` jumps discontinuously between segments/pistes. Feeding discontinuous `crossU` into `sin(crossU * 169.646)` and `dFdx/dFdy(crossU)` produces **swirling moiré artifacts and pinch creases**.
2. **Wild width swings (empirically verified):** `sample_polygon_width` casts a single perpendicular ray across `area=yes` polygons without clamping rate-of-change or handling forks/bowls. **24 downhill pistes currently exhibit > 2.5× min-to-max width jumps** (e.g., *Piste Nationale* `osm_way_208126913`: **`7.6 m → 40.8 m → 74.2 m`**; `osm_way_910616546`: **`13.4 m → 79.4 m`**; `osm_way_31956456`: **`17.2 m → 82.1 m`**). Only a 3-tap blur (`0.25, 0.5, 0.25`) is applied before baking.
3. **Floating double-edge ribbon (`pistes.js`):** `ribbonGroup` draws a second translucent mesh floating `0.62–0.86 m` above the terrain with miter clamping (`Math.min(1.0/dot, 1.25)`) and fallback fixed widths. Where the ribbon edge disagrees with the baked `terrain_piste_mask.png`, viewers see **artificial double borders**.
4. **Low mask resolution:** `4.39 × 5.37 m/px` cannot represent clean crisp piste edges or snowcat berms.

### 3.4 Performance (Measured Baseline & Root Causes)
From [PERFORMANCE_AUDIT.md](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/PERFORMANCE_AUDIT.md) (`1280×800`, Vite dev, Three.js `0.172.0`, `QA / Debug` mode):

| Fixed View | FPS | Draw Calls | Triangles | Terrain LOD Split (`99` chunks) | JS Heap |
| --- | ---: | ---: | ---: | --- | ---: |
| `1` Overview | `21–24` | `346` | `3,154k` | `L0:9 L1:38 L2:51 L3:1` | `196.9 MB` |
| `4` Cry d'Er | `22` | `267` | `2,584k` | `L0:12 L1:39 L2:46 L3:2` | `205.8 MB` |
| `7` Village | `23` | `350` | `3,165k` | `L0:15 L1:25 L2:47 L3:12` | `238.2 MB` |

*(Note: Live re-profiling after the recent `LOD_THRESHOLDS` tweak to `1350/2900/5200 m` was not re-run in the previous audit; we must capture a reproducible **Showcase-mode** benchmark script across fixed camera views before/after prototyping — see [PROTOTYPE_PLAN.md](./PROTOTYPE_PLAN.md).)*

**Actual root causes (NOT just tree geometry):**
1. **Shadow map redraws every frame during navigation:** In [main.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/main.js#L254-L263), `lastShadowTarget.distanceToSquared(nav.target) > 9.0` triggers a full `1536×1536` `PCFSoftShadowMap` redraw whenever the camera target moves **`> 3 m`** — which is **every frame** during pan, orbit, zoom, or WASD glide. Combined with monolithic `castShadow=true` trees and `2,301` real buildings, shadow pass cost dominates frame time during movement.
2. **Terrain over-tessellation:** Even after tightening `LOD_THRESHOLDS`, nearby `LOD0` chunks are `257×257` (~`131k` tris each). From Overview, terrain accounts for `> 2M` triangles where many triangles are sub-pixel.
3. **Synchronous geometry swaps in `updateDynamicLod`:** Fetching/uploading `Float32Array` heights + `Int8Array` normals and swapping `mesh.geometry` on the main thread causes periodic zoom/pan micro-stutters.
4. **QA-mode tube spam:** `137` individual piste tubes inflate QA draw calls (`267–350`).

### 3.5 Camera & Touch Controls
Code inspection of [navigation.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/navigation.js) reveals:
1. **Touch gesture cross-coupling:** Two-finger `pointermove` applies pan (`applySmoothPan`), pinch zoom (`applyCursorZoom`), and rotation (`desiredSpherical.theta -= dAng * 0.9`) **simultaneously on every event** with no deadzone or intent lock. Minor finger jitter feels slippery and unpredictable.
2. **Zoom stuttering causes:**
   - Every wheel/pinch tick calls `cancelFlight()` and pulls `desiredTarget` across the ground plane, immediately exceeding the `3 m` shadow-dirty threshold → full shadow map redraw every frame.
   - `camera.near` recalculates and calls `camera.updateProjectionMatrix()` whenever `|camera.near - desiredNear| > 0.08` during zoom glides.
3. **Tilt-dependent pan sensitivity:** `applySmoothPan` multiplies forward pan by `1.0 / Math.max(Math.cos(spherical.phi), 0.38)` (capped at `2.2`), making drag feel faster at low pitch than top-down.

---

## 4. Technology Evaluation

| Technology | Problem Solved | Fits Current Arch? | Perf Impact | Complexity | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Chunked `InstancedMesh` (per-sector/chunk)** | Enables frustum culling, distance LOD, and selective shadow casting for forests | **Yes** (drop-in refactor of `environment.js`) | **High gain** (cuts off-screen + shadow-pass trees dramatically) | Low | **ADOPT** |
| **Cross-billboard / Octahedral Tree Impostors** | Continuous dense forest canopy at `> 600–1,200 m` without millions of tris | **Yes** (pairs with chunked `InstancedMesh`) | **Very high gain** (2–8 tris/tree at distance) | Medium | **ADOPT** |
| **Hybrid Forest-Underlay + 3D Canopy** | Eliminates bare-ground "pepper dot" look; unifies dense stands visually | **Yes** (per-chunk mask + higher-res albedo/normal canopy bed) | **Zero draw-call cost** (baked into terrain shader) | Low | **ADOPT** |
| **Official Swiss Datasets (`swissTLM3D Forest`, `swissSURFACE3D` CHM)** | Accurate forest boundaries, sparse zones, real canopy heights & clearings | **Yes** (Python pipeline via `rasterio`/`pyogrio`) | Neutral runtime (offline bake) | Low–Medium | **ADOPT** |
| **WebGPU (`WebGPURenderer` + TSL)** | Lower driver overhead, compute shaders | **Poor right now** (requires rewriting *all* `onBeforeCompile` GLSL shaders in TSL) | Unproven win until CPU/shadow/LOD bottlenecks are fixed | **Very High** | **DEFER** (re-evaluate only if WebGL2 draw-call/GPU limits remain after optimization) |
| **Terrain-Aware Snow Shader + Selective Snow/Rock Geometry** | Eliminates 2D overlay feel; adds sculptural snow drifts, berms, and 3D rock outcrops | **Yes** (per-chunk `InstancedMesh` rock/cliff formations + richer normal/parallax snow) | Low–Medium (instanced rocks, distance-culled) | Medium | **ADOPT** |
| **Blender (Handcrafted GLB Assets)** | Hero stylized trees, iconic lift stations (*Cry d'Er*, *Les Violettes*, *Plaine Morte*), rock kits, chalets | **Yes** (`assets.js` already supports `.glb` slots!) | Positive (clean topology, proper UVs, shared atlases) | Medium *(Blender not yet installed locally)* | **ADOPT** (for hero assets & stylized rock/tree kits; do NOT route terrain through Blender) |
| **AI-Assisted 3D (Meshy / Tripo)** | Fast ideation/blocking for organic boulders or specialty props | **Partial** — AI meshes often have messy topology, noisy UVs, and inconsistent art style | Risk of high poly/texture bloat unless decimated & retopologized in Blender | Low to generate, Medium to clean | **OPTIONAL / SELECTIVE** (only for rough rock/prop base concepts; never as unedited hero architecture or trees) |

---

## 5. Recommended Target Architecture

One canonical geospatial core feeding **two presentation modes**:

```text
[Official Swiss OGD + OSM]
  swissALTI3D (2 m / 0.5 m hero) · swissSURFACE3D (0.5 m CHM) · swissTLM3D Forest
  swissBUILDINGS3D 3.0 · OSM Pistes/Lifts (QA'd against SWISSIMAGE 10 cm)
          │
          ▼  (Offline Python Pipeline — deterministic, LV95 -> local origin)
[Canonical World Data Store]
  • Chunked DEM heightfields + normals (LOD0–LOD3 + canonical 2 m collision grid)
  • Per-chunk surface masks (high-res piste distance SDF + forest/canopy/rock/scree)
  • Reconstructed variable-width piste polygons (smoothed, topology-aware, provenance-tagged)
  • Tree instance catalog (CHM-driven height, species, density tier, chunk ID)
  • Rock outcrop anchor catalog (curvature + slope + scree polygon)
          │
          ├──► MODE A: Miniature Map Mode (Primary Priority)
          │      • Terrain shader driven by crisp per-chunk SDF masks (zero moiré)
          │      • 3-tier chunked forest: Hero/Std 3D trees -> Impostors -> Canopy underlay
          │      • Stylized instanced 3D rock formations along cliff bands
          │      • Stabilized shadow frustum + quantized shadow updates (no redraw jitter)
          │      • Refined touch/mouse camera rig with gesture intent locking
          │
          └──► MODE B: Ski Mode (Future Phase — not implemented here)
                 • Reuses exact DEM heightfield, piste polygons & forest coordinates
                 • Local high-res snow patch mesh (ski tracks, spray, deformation)
                 • Ground-level shrubs/branches/collision capsules
                 • Gameplay-focused culling & forward follow-camera
```

### Top-Impact Priority Order
1. **Fix shadow-pass & chunked forest performance** (eliminates pan/zoom stutter before adding detail).
2. **Rebuild piste polygon & SDF mask pipeline** (eliminates `crossU` swirls, `2.5×+` width jumps, and floating double-edges).
3. **Integrate `swissTLM3D Forest` + `swissSURFACE3D` CHM** into a **3-tier hybrid forest** (underlay + impostors + hero/standard stylized 3D trees).
4. **Add 3D stylized rock outcrops & sculpted snow-on-rock transitions** (solves the "2D overlay" problem).
5. **Refine hero assets in Blender** (lift hubs, 3–4 hero tree prototypes, stylized rock kit).
6. **Tune camera gesture locking & zoom stability** for touch and trackpad.
