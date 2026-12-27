# Crans-Montana Ski — Complete Game Development Roadmap

**Status:** Master architecture & phased implementation plan — **Phase 1 Core Runtime Foundation COMPLETE** ([PHASE_1_IMPLEMENTATION_REPORT.md](./PHASE_1_IMPLEMENTATION_REPORT.md)); Phases 2–8 pending  
**Companion Audit:** [ARCHITECTURE_AUDIT.md](./ARCHITECTURE_AUDIT.md)  
**Authoritative Geography:** Swiss LV95 (`EPSG:2056`) / LN02 (`EPSG:5728`), frozen origin `E0 = 2,604,000`, `N0 = 1,131,000`, `Z0 = 1,500`, `verticalScale = 1.0` ([config/world_coords.json](./config/world_coords.json)).

---

## 1. The Game We Are Building (Cohesive Player Loop)

Crans-Montana Ski is a **geographically grounded, stylized-realistic open-world Alpine & freestyle skiing game** — not a GIS viewer with a character bolted onto it.

A complete play session flows seamlessly through one continuous mountain:
1. **Spawn & Read the Mountain:** Start at *Cry d'Er* (`2,266 m`) in crisp morning light or fresh snowfall. Wind shifts the conifer canopies, bends blowing ridge spindrift, moves baggy jacket fabric, and drives layered ambient audio.
2. **Carve & Explore:** Drop into groomed corduroy on *12 · Piste Nationale* (with real variable widths, smooth transitions, banking, rollers, and side hits), or cut off-piste through *CHM*-placed spruce glades with deeper powder drag and soft spray.
3. **Freestyle in the Verified Snowpark:** Session the **geographically verified `7c Snowpark` and `7b Easy Snowpark`** (distinguished via multi-source GIS verification — official piste maps, `SWISSIMAGE`, historical aerial imagery, and `swissALTI3D`/`swissSURFACE3D` — not blindly copied from OSM), linking physics-driven ollies, switch riding, butters, spins/flips/grabs, and rail/box grinds.
4. **One Character, Two Perspectives:** Switch cleanly between third-person chase cameras (with RMB free-look and damped return) and a **true First-Person skiing camera** driven by the exact same rigged freestyle skier — showing twin-tip skis, bindings, baggy sleeves, gloves, poles, grabs, and carving spray.
5. **Ride Production-Quality Lifts Back Up:** Ski into the *Nationale Express* base apron (`[426, 146, 549]`), press `F` to board a detailed 6-seat bubble chairlift with an animated safety bar, ride in **real time by default** (with optional accelerated travel as a convenience — no prioritized summit teleportation), hear drive-motor hum and cable sheave chatter fade behind the wind across all `14` real pylons, and unload cleanly onto the *Cry d'Er* ridge to traverse east toward *Violettes / Plaine Morte* or west toward *Chetseron / Crans*.

**Guiding Principle:** Build **complete vertical slices** with hard quality gates — geographically verified terrain, rigged physics-driven character animation, and convincing lift models — never half-built placeholders.

---

## 2. System Cohesion & Shared Data Architecture

### Shared State Buses (Small, Clearly Scoped — No Unnecessary Abstractions)

Keep interfaces focused and plain-data driven. Do **not** introduce generic service locators, plugin registries, or deep abstraction layers; preserve working modules unless a specific technical limitation justifies changing them.

| Bus / Contract | Owner Module (New / Existing) | Published State | Consumers |
| --- | --- | --- | --- |
| **`AlpineEnvironmentState`** | `viewer/src/environmentState.js` *(new)* | `windDir`, `windSpeedMs`, `weatherPreset` (`clear`/`overcast`/`snowfall`/`storm`), `snowCondition` (`groomed_firm`/`packed`/`powder`/`icy`/`slush`), `timeOfDay`, `visibilityM`, `temperatureC` | `terrain.js` shader, `environment.js` trees/snow/spindrift/clouds/fog, `skiPhysics.js` grip/drag/wind, `skierPoseController.js` cloth sway, `skiAudio.js` wind/ambience |
| **`WorldQuery` / `FeatureCollisionRegistry`** | `viewer/src/worldQuery.js` *(new facade)* | `sampleSurface(x, z, out)` (height, normal, `surfaceType`, `gripMul`, `dragMul`, `audioClass`), `queryObstacleCollision(x, y, z, r, out)` (chunked trees, pylons, stations, buildings), `queryParkFeature(x, y, z, prevY)` (verified park kickers/decks/rail splines) | `skiPhysics.js`, `skiCamera.js`, `skiTracks.js`, `skierPoseController.js`, `skiVfx.js` |
| **`SkierPoseContract` & `SkierState`** | `viewer/src/skiing/skiPhysics.js` *(expanded)* | Position, velocity, `travelYaw`/`bodyYaw` (`isSwitch`), 3D air quat & angular velocity, independent L/R ski roll/pitch/yaw/flex load, crouch/butter pitch, grab socket target, grind spline & balance, landing quality/compression, crash/recovery phase, `ridingLift` pose & sway | `skierPoseController.js` (TP + FP + lift), `skiCamera.js`, `skiTracks.js`, `skiVfx.js`, `skiAudio.js`, `skiDebugOverlay.js`, HUD |
| **`AudioEventBus`** | `viewer/src/skiing/skiAudio.js` *(expanded)* | Transient events: `pop`, `land(quality, vel)`, `crash`, `recover`, `railMount`, `railExit`, `treeHit`, `edgeSnap`, `liftBoard`, `liftPylonPass`, `liftDisembark` | Layered Web Audio engine (zero coupling inside physics) |

### Conflict-Free Ski Mode Control Scheme

Checked directly against existing bindings in [viewer/src/ui.js](./viewer/src/ui.js), [viewer/src/navigation.js](./viewer/src/navigation.js), [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), and [viewer/src/skiing/skiInput.js](./viewer/src/skiing/skiInput.js). Global keys `L`, `/`, `H`, `1–7`, `Esc`, and `F3`/`` ` `` remain untouched.

| Input | Grounded | Airborne | Grinding (Rail/Box) | Lift Queue / Riding |
| --- | --- | --- | --- | --- |
| `W` / `↑` | Tuck / Accelerate | Frontflip pitch | Slight lean forward | — |
| `S` / `↓` | Brake (`hockey_stop` → `snowplough`) | Backflip pitch | Slight lean back | — |
| `A` / `D` or `←` / `→` | Carve left / right *(pre-wind if holding `Space`)* | Spin left / right | Lateral rail balance | — |
| `Space` | Hold = Load crouch / Release = Ollie pop | — | Pop off rail | — |
| `Shift` (Left) | **Butter / Press modifier** (`+W` nose, `+S` tail, `+A/D` surface revert) | **Cork / off-axis tweak modifier** | Style tweak | Toggle `1×` / `3×` cruise speed |
| `Q` / `E` *(Map-only today)* | Tap: quick switch `180°` revert | Hold: Grab Left (Indy/Mute) / Grab Right (Nose/Tail) | Style grab tweak | — |
| `F` | Context action: **Board lift** inside apron | — | — | **Disembark** at station *(natural unloading; no prioritized instant teleport)* |
| `V` / `C` | `V`: cycle `Default → Close → Wide → First Person → Front` · `C`: quick **TP ↔ FP** | Same | Same | Cycle lift cabin / chase / FP view |
| `RMB` + Drag / `Wheel` | Free-look (damped return) / Zoom | Same | Same | Free-look / Zoom |
| `R` / `M` | Reset spawn / Mute audio | Same | Same | Exit ride to base / Mute |

*Input bindings stay data-driven in `SKI_KEYBINDINGS` so a Gamepad API adapter drops cleanly into `skiInput.js` later without touching `skiPhysics.js`.*

---

## 3. Parallel Tracks & Phase Dependency Graph

Character/Equipment/Animation (**Track B**) and Multi-Source Snowpark GIS Verification (**Track A**) are **first-class parallel workstreams starting immediately alongside Phase 1**, never postponed behind physics.

```mermaid
flowchart LR
    P1["Phase 1<br/>Runtime Foundation:<br/>iGPU Perf, LRU Terrain,<br/>WorldQuery & PoseContract"]
    P2["Phase 2 (Track A)<br/>7b/7c Snowpark GIS Verif.,<br/>Piste Grading v2 & Expansion"]
    P3["Phase 3 (Track B — First-Class)<br/>Rigged Freestyle Skier,<br/>Full Physics Anim & True FP"]
    P4["Phase 4<br/>Hybrid Skiing &<br/>Freestyle Physics<br/>(Co-driven w/ Track B)"]
    P5["Phase 5 (Slice #1)<br/>Verified 7b/7c Snowpark<br/>& Rail Grinding"]
    P6["Phase 6 (Slice #2)<br/>Production Lift Models &<br/>Functional Lift System"]
    P7["Phase 7<br/>Integrated Atmosphere,<br/>Weather, VFX & Audio"]
    P8["Phase 8<br/>Full Resort Loop QA,<br/>Tuning & iGPU Gate"]

    P1 --> P2
    P1 --> P3
    P1 --> P4
    P3 <--> P4
    P2 --> P5
    P4 --> P5
    P1 --> P6
    P3 --> P6
    P2 --> P7
    P5 --> P7
    P6 --> P7
    P7 --> P8
```

- **Character Rig & GIS Verification kick off on Day 1** alongside Phase 1 (authoring/data-gathering requires zero runtime wait).
- **Phase 3 (Character, Equipment & Animation)** and **Phase 4 (Hybrid Freestyle Physics)** co-develop through `SkierPoseContract` so animation never lags behind physics.
- **Phase 6 (Lifts)** depends on Phase 1 + Phase 3 seated/standing/tow poses and production lift assets, so it can overlap Phases 4–5.

---

## 4. World Asset Quality Pipeline & Standards

**Core Quality Principle:** *High polygon counts do NOT automatically mean high quality.* Asset quality is governed by **silhouette clarity, exact `1:1` metric scale, clean welded topology, purposeful weighted normals, coherent PBR roughness/albedo contrast, grounded pivots, and zero non-manifold/degenerate geometry** — fitting comfortably inside integrated-GPU budgets.

### Universal Technical Standards
- **Scale & Coordinate Alignment:** `1 unit = 1 meter`, right-handed Y-up (`+X Right, +Y Up, -Z Forward`), pivots matched strictly to `viewer/public/models/README.md` (no floating origins or baked world offsets).
- **Topology & Draw-Call Rules:** Watertight or clean open-back indexed meshes (`0` degenerate tris, welded vertices). Static multi-part assets placed via `InstancedMesh` **MUST be merged by material into 1–2 draw calls** before mass placement across `134` pylons or `36,007` trees.
- **Authoring Split (Hybrid Proven Pipeline):**
  - **`Bob v1.3.2` (`bob.exe`):** Parametric architectural/village props, lift pylons/towers, modular snowpark rails/boxes/gantries, signage, collision proxies, automated `bob inspect --json` QA, and decimation (`117k → 4k` tris in `~1.2 s`).
  - **`Blender`:** Rigged/skinned freestyle skier (`SkinnedMesh`, bone weights, eye/pole/ski sockets), UV unwrapping & multi-material PBR painting (e.g., gondola red paint + dark mullions + tinted glass), splitting fused AI meshes (never ship fused `station_alpine_gondola.glb`), and organic hero cliff/tree sculpting.
- **Mandatory Pre-Integration QA Gate:** Every `.glb` MUST pass `bob inspect --json` (or Blender cleanup check) AND visual inspection inside `viewer/gallery.html` across `Studio`, `Alpine Noon`, and `Golden Hour` lighting with wireframe, axes, and bounding-box overlays enabled **before** merging into the live world.

### Category Specifications & Integrated-GPU Budgets

| Asset Category | Visual & Structural Quality Requirements | LOD0 / LOD1 / LOD2 Tri Budget | Material & Texture Budget | Rigging / Articulation & Collision Proxy |
| --- | --- | --- | --- | --- |
| **1. Freestyle Character & Equipment** | Stylized-realistic baggy jacket & trousers with real deformation and volume/folds, helmet, reflective goggles, gloves, articulated boots, bindings, poles, twin-tip skis (`1.78 m`) | *Provisional:* `~6–12k` tris LOD0 *(tuned by **in-motion** visual quality & `Arc 140V` frame time, not rigidly capped)* | `1–2` PBR mats, `1024 px` atlas (matte shell fabric, cordura cuffs, glossy ski topsheet, specular lens, brushed metal bindings) | Full humanoid rig + `2–4` cloth hem bones + L/R ski flex bones + `EyeSocket` + toggleable `Head_Helmet_Goggles` mesh; authored secondary/transition clips allowed (tricks stay physics-driven); capsule collision proxy |
| **2. Functional Lift Models** | Multi-material Omega gondolas (tinted glass, ski racks, grip/hanger), 6-seat bubble chairs w/ safety bar, Funitel cabins, surface platters/T-bars, single-mesh galvanized pylons w/ sheave batteries & ladder, clean non-fused stations w/ visible bullwheels | Gondola: `2.5–4.0k` / `900` · Chair: `2.0–3.2k` / `700` · Pylon: `700–3.5k` / `400` · Platter: `350–600` · Station: `3.5–6.0k` | Shared `1024 px` lift trim/metal atlas or vertex colors + `createWindowGlowMaterial` strip; zero dynamic cabin lights | Articulated chair **safety bar pivot**, hanger pendulum sway, rotating station **bullwheel**; box/cylinder collision proxies on pylons & station plinths |
| **3. Snowpark Features (`7b` / `7c`)** | Chamfered brushed-steel & HDPE rails/boxes (flat, down, kink, rainbow, cannon, dance-floor), buried snow-anchor footings, bamboo lip markers, safety padding, `7b`/`7c` entrance gantries & signage | Rail/Box: `250–1,200` tris · Arch/Sign: `400–1,200` · Bamboo marker: `< 60` (instanced) | Shared `512–1024 px` park atlas (scuffed steel, waxed plastic, high-vis vinyl banners) | Exact **3D polyline spline** collider for rails/boxes + **analytic height/normal override** for snow kickers/landings (zero mesh-vs-physics gap) |
| **4. Trees & Vegetation** | Skirt-free close-range `T0/T1` hero conifers (`< 200 m`), smooth-shaded rounded `T2` crowns (`spruce`, `pine`, `larch`, `snow_spruce`), `T3` cross-billboard impostors (`6` tris); unified Valais winter snow-dusting | `T0/T1`: `800–1,800` tris · `T2`: `250–500` · `T3`: `6` tris | Shared conifer vertex palette + subtle bark/needle noise; zero per-tree material clones | Base-anchored GPU vertex wind sway (`AlpineEnvironmentState`); cylinder trunk proxy (`max(0.32, 0.42 × scaleXZ)`) |
| **5. Mountain Infrastructure** | 1:1 Swiss SKUS piste poles (`-0.8 m` buried collars, uphill discs), see-through B-netting safety fences, directional trail signposts, snowmaking lances/hydrants, boundary ropes | Pole: `80–140` · Fence panel: `4–12` (alpha cutout) · Signpost: `80–200` · Lance: `180–350` | Instanced vertex colors + shared `512 px` timber/signage/B-netting cutout textures | Light cylinder proxy on rigid hydrants/posts; soft flex/no hard stop on B-netting visual poles |
| **6. Resort Structures** | `swissBUILDINGS3D 3.0` real footprints (`2,301` buildings) w/ crisp slate/cedar/terracotta vs. wind-drifted roof snow contrast; hero restaurants (*Cry d'Er*, *Les Violettes*, *Chetzeron*, *Arnouva*) w/ sunny terraces & umbrellas; deep slope-retaining plinths | Batched `sb3d`: `~100 tris/bldg` (`2` draw calls) · Hero chalet/restaurant: `800–2,200` tris | World-space triplanar concrete/larch/standing-seam roof/glass atlases (`512 px` tileable) + Golden Hour window glow | Grounded footprints expanded to `worldQuery` AABB/OBB collision proxies; chimney anchor points for GPU smoke |
| **7. Snow & Environmental Materials** | Anti-moiré cross-track corduroy on groomed runs, matte high-roughness powder w/ subtle sun sparkle, glossy blue-tinted ice patches, triplanar Valais gneiss/slate on steep walls (`normal.y < 0.78`), cohesive `VISUAL_STYLE_GUIDE.md` palette | Shader-driven on existing terrain LODs (`0` extra geo) | Per-chunk `512×512` (`≤ 2 m/px`) tiled surface maps (never exceed `1024 px` / tile) | Exact same tiled byte grid drives `worldQuery.sampleSurface()` grip, drag, spray, and audio class |

---

## Phase 1 — Core Runtime Foundation *(COMPLETE — 2026-12-27)*

> **Completed:** Implemented memory-aware terrain LRU cache + controlled per-frame upload queue (`viewer/src/terrain.js`), `qualityProfiles.js` (`integrated`/`medium`/`high`), `worldQuery.js`, `environmentState.js`, and `skierPoseContract.js`. Build clean (`1.80 s`), `7/7` functional tests pass (`0` errors). Remaining from Phase 1 into subsequent phases: registering outer-forest/pylon/station/building colliders on `worldQuery.registerObstacleSource()` and draw-call consolidation via Phase 3 rigged skier + forest batching. See [PHASE_1_IMPLEMENTATION_REPORT.md](./PHASE_1_IMPLEMENTATION_REPORT.md).

### 1. Objective
Establish integrated-GPU performance headroom, bounded streaming memory, the shared `AlpineEnvironmentState` bus, the unified `WorldQuery` / `FeatureCollisionRegistry` facade, and the `SkierPoseContract` interface — **and kick off Track B character/equipment authoring + `7b/7c` Snowpark GIS source gathering immediately in parallel**.

### 2. Systems and files affected
- **Modify:** [viewer/src/terrain.js](./viewer/src/terrain.js), [viewer/src/snowPhysics.js](./viewer/src/snowPhysics.js), [viewer/src/environment.js](./viewer/src/environment.js), [viewer/src/prototypeCorridor.js](./viewer/src/prototypeCorridor.js), [viewer/src/lifts.js](./viewer/src/lifts.js), [viewer/src/skiing/skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [viewer/src/skiing/skiController.js](./viewer/src/skiing/skiController.js), [viewer/src/skiing/skierModel.js](./viewer/src/skiing/skierModel.js), [viewer/src/main.js](./viewer/src/main.js), [viewer/src/config.js](./viewer/src/config.js).
- **Create:** `viewer/src/environmentState.js`, `viewer/src/worldQuery.js`, `viewer/src/qualityProfiles.js`, `viewer/src/skiing/skierPoseContract.js`.

### 3. Dependencies
- None (first mandatory runtime phase). Character rig authoring & `7b/7c` Snowpark GIS data collection start concurrently outside the runtime critical path.

### 4. Implementation tasks
- Add **memory-based LRU eviction** (primary budget in MB for CPU typed arrays + estimated GPU buffer bytes, **paired with** chunk-count safety caps) for `rec.geomCache` and `rec.lodData` in `terrain.js` (e.g., initial provisional `≤ 128 MB` terrain cache / `maxResidentLod0 = 24`, `maxResidentLod1 = 36` on `integrated`, respecting `terrain_zones.json` `minLod`). Dispose GPU `BufferGeometry` cleanly on eviction; add a per-frame **upload time budget** (`max 1` chunk rebuild/frame) to eliminate `33.4 ms` p95 loading stalls so the world can expand without loading the entire mountain at full detail.
- Introduce **`qualityProfiles.js`** (`integrated`, `medium`, `high`) governing DPR cap, shadow map size/distance, terrain LOD thresholds, memory-based cache budgets, forest tier cutoffs, particle counts, and track ring-buffer size (`Intel Arc 140V` as primary dev benchmark).
- Cut baseline Ski Mode overhead: optimize forest chunk/species pools in `environment.js` (lower `T1`/`T2` cutoffs under `integrated` profile), cull rear-terrain chunks aggressively, and batch static sub-meshes temporarily in `skierModel.js` until Phase 3 swaps in the rigged character.
- Implement a **small, clearly scoped `worldQuery.js`** unifying `sampleTerrain()`, pluggable per-chunk surface grid fallback, chunked tree collision extending **beyond** the `35 km²` corridor into outer `environment.js` forest chunks, and lightweight cylinder/AABB colliders for all `134` lift pylons, lift stations, and `buildings_local.json` / `swissBUILDINGS3D` footprints. Avoid unnecessary wrapper layers.
- Create **`environmentState.js`** holding central weather/wind/time-of-day/snow-condition state wired to existing sky, fog, spindrift, forest wind uniform, and `skiAudio` wind.
- Freeze **`skierPoseContract.js`** specifying bone/socket names, physics-to-rig pose fields (carve, crouch, butter, air quat, grab targets, crash/recovery, seated/standing/tow lift states), and FP head-mask hooks.

### 5. Acceptance criteria
- Roaming continuously across `30+` chunk transitions keeps resident terrain cache within both the **memory budget** and chunk-count cap, with flat steady-state JS heap (no monotonic growth after warm-up).
- Representative Ski Mode runs meet the **initial provisional `integrated` profile benchmark** on `Intel Arc 140V` (`≤ 22 ms` p95 frame time, reduced loading stalls; draw-call/tri counts tracked as diagnostic guides, not sole quality measures).
- Skier collides cleanly with outer-forest trees, lift pylons, lift station plinths, and building footprints (tangential slide + brief stumble, never trapped).
- Zero change to `AlpineEnvironmentState` defaults reproduces the existing visual look.

### 6. Testing and verification
- Extend `window.__CM_PERF__()` with `lruEvictions`, `residentLod0`, `activeObstacleCells`, and `qualityProfile`.
- Automated headless Edge sweep across spawns (`nationale_start`, `cry_der_top`, `forest_offpiste`, outer chunk) verifying heap plateau, `0` console/WebGL errors, and p95 frame-time reduction.
- Physics collision tests against outer trees, a `Nationale Express` pylon, a station pad, and a Crans chalet.

### 7. Performance considerations
- Target `integrated` dev machine (`Arc 140V`): `16.7–22 ms` p95 (`45–60 fps`), `≤ 280` draw calls, `≤ 2.8M` tris.
- Spatial hashes (`10–25 m` cells) keep obstacle queries `O(1)` (`< 0.05 ms/frame`, zero hot-loop allocations).

### 8. What must not be changed
- Frozen LV95 origin (`world_coords.json`, `coords.js`), `terrain_zones.json` collision semantics (`scenery` stays `collisionEnabled: false`), `120 Hz` simulation step, and Map Mode UX (`L`, `/`, `H`, `1–7`, `Esc`).

---

## Phase 2 — Multi-Source Snowpark GIS Verification (`7b` / `7c`), Piste Grading v2 & Mountain Expansion *(Track A GIS Step Complete — Grading & Expansion Pending)*

> **Track A Completed (2026-12-27):** Source audit ([SNOWPARK_SOURCE_AUDIT.md](./SNOWPARK_SOURCE_AUDIT.md)), reproducible script ([scripts/verify_snowpark_gis.py](./scripts/verify_snowpark_gis.py)), `snowpark_verified_gis.json`, and 4 LV95 QA overlays complete. Confirmed permanent halfpipe earthwork inside `7c Snowpark` (`high` confidence); `7b Easy Snowpark` remains `low–medium` pending official winter piste map PDF. Piste Grading v2, tiled surface maps & West/East expansion remain pending.

### 1. Objective
Produce a **reproducible, multi-source geographically verified GIS dataset** distinguishing official **`7b Easy Snowpark`** and **`7c Snowpark`** (treating OSM strictly as supporting evidence), upgrade pistes with variable-width grading and tiled `≤ 2 m/px` surface maps, and expand high-detail terrain coverage cleanly across neighboring ski sectors.

### 2. Systems and files affected
- **Modify:** [scripts/grade_game_terrain.py](./scripts/grade_game_terrain.py), [scripts/bake_terrain_maps.py](./scripts/bake_terrain_maps.py), [scripts/build_terrain_m4a.py](./scripts/build_terrain_m4a.py), [scripts/build_prototype_corridor.py](./scripts/build_prototype_corridor.py), [viewer/src/terrain.js](./viewer/src/terrain.js), [viewer/src/prototypeCorridor.js](./viewer/src/prototypeCorridor.js), [viewer/src/worldQuery.js](./viewer/src/worldQuery.js), [data/processed/tier1/terrain/terrain_zones.json](./data/processed/tier1/terrain/terrain_zones.json).
- **Create:** `scripts/verify_snowpark_gis.py`, `data/processed/tier1/snowpark_verified_gis.json`, `reports/snowpark_gis_qa/` (LV95 overlay maps + orthophoto/DSM comparisons), `scripts/bake_chunk_surface_tiles.py`, `scripts/build_piste_gameplay_features.py`.

### 3. Dependencies
- **Requires:** Phase 1 (`worldQuery.js`, terrain LRU eviction).
- **Parallel with:** Phase 3 (First-Class Character, Equipment, Animation & First-Person).

### 4. Implementation tasks
- **Reproducible Multi-Source Snowpark GIS Verification (`scripts/verify_snowpark_gis.py`):**
  - **Step 0 — Source-Availability Audit FIRST:** Before building the pipeline, confirm and document exact availability, date, resolution, and license/access of each source (do **not** assume imagery exists until confirmed):
    1. **Official Crans-Montana piste maps** explicitly distinguishing **`7b Easy Snowpark`** and **`7c Snowpark`** and their relationship to `Snowpark` platter (`ref F`), `Mérignou` (`ref E`), and *Cry d'Er* lifts.
    2. **Available `SWISSIMAGE` orthophotos** from swisstopo (`0.1–2.0 m` summer/winter ortho tiles).
    3. **Historical aerial imagery** (`SWISSIMAGE HIST` / `LUBIS` archive imagery where available) showing recurring earthworks, graded takeoff/landing decks, halfpipe/kicker cuts, and lift aprons.
    4. **Swiss elevation & surface models** (`swissALTI3D` 2 m DTM + `swissSURFACE3D` 0.5 m DSM) for exact slope, aspect, elevation profile, and earthwork curvature.
    5. **Recent ground-level photographs & video references** (where available) documenting line flow, signage, and feature archetypes.
    6. **Existing OSM data** (`osm_way_96044548`, `osm_way_462136142`, `osm_way_29906609`) as **supporting evidence ONLY — never definitive truth**.
  - **Step 1 — Georeferencing into Frozen LV95:** Georeference official maps and all confirmed imagery into the project's frozen LV95 (`EPSG:2056`) coordinate system with recorded control points and registration residual errors.
  - **Step 2 — Independent Mapping & QA Overlays:** Explicitly investigate and document whether **`7b Easy Snowpark`** and **`7c Snowpark`** can be independently mapped and represented accurately (plus any seasonal overlap/shift or uncertainty). Generate **QA overlays** showing boundaries, individual features, elevation contours/stats, and confidence tags.
  - Export **`data/processed/tier1/snowpark_verified_gis.json`** containing:
    - Independently verified boundary polygons for `7b` and `7c` (plus *Arnouva / Verdets* beginner zone reference separately).
    - Verified entrance and exit locations connecting to feeder pistes and lift base aprons.
    - Feature locations, footprints, and orientations **only where imagery/DSM evidence establishes them**.
    - Exact elevation & slope stats (`min`, `max`, `mean`, `p95` slope) from `swissALTI3D` / `swissSURFACE3D`.
    - Mandatory **`sourceProvenance`** and **`confidence`** (`high / medium / low`) on **every** polygon, entrance/exit, and feature, tagging each as `confirmed_orthophoto`, `confirmed_dsm_earthwork`, `official_map_corroborated`, `osm_supporting_only`, or `gameplay_reconstruction`.
  - **Anti-Fabrication Rule:** Never fabricate exact feature coordinates where imagery cannot establish them, and **never silently substitute inferred locations for confirmed geography**. Clearly separate **confirmed geography** from **gameplay reconstruction**.
- **Piste Grading v2 (`grade_game_terrain.py`):**
  - Replace hardcoded widths (`blue: 26, red: 22, black: 18`) with real vertex widths from `piste_widths.json` (clamped sensibly for playability).
  - Add smooth **fall-line banking** on high-curvature turns (`±1.8 m`) and subtle optional **rollers & natural side hits** along marquee runs (*12 · Piste Nationale*, *19 · Kandahar*, *7 · Merignou*) preserving recognizable geography.
  - Add grading hook consuming **verified** `7b`/`7c` polygons from `snowpark_verified_gis.json` (preparing Phase 5 once verified).
- **Tiled High-Res Surface Maps (`bake_chunk_surface_tiles.py`):**
  - Replace the single `2500×3500 px` mega-texture with **`1×1 km` per-chunk `512×512` (`1.95 m/px`) tiles** storing `groomedMask`, `crossTrackU`, `surfaceClass` (`groomed_blue/red/black`, `packed`, `powder`, `ice_patch`, `park_7b`, `park_7c`, `rock_scree`, `village`), and `snowDepth`.
  - Drive `worldQuery.sampleSurface()` from the exact same tiled byte grid (`< 2 m` visual/physics match).
- **Phased Geographic Expansion:**
  - **Wave 2.1 — Consolidate Core `35 km²`:** Triplanar rock shader fixing *Plaine Morte* rim stretching (`normal.y < 0.78`), fix *Cry d'Er* overhang shadow seam, refresh `swissBUILDINGS3D` roof snow-vs-slate contrast.
  - **Wave 2.2 — West Sector (`Crans / Merbé / Chetseron`):** Acquire `swisstopo` tiles west of `X = -2000` and south of `Z = +2000` to cover `Chetseron` (blue/red/black) and full `Crans-Merbé-Cry d'Er` gondola base (`[-1791, 4, 2424]`).
  - **Wave 2.3 — East Lower Sector (`Aminona`):** Acquire tiles east of `X = +3000` for *23 Aminona inferieure* and *23b Arbiche inferieure*.

### 5. Acceptance criteria
- **`snowpark_verified_gis.json` + QA overlays published** with verified LV95 boundaries, entrances/exits, elevation/slope profiles, source provenance, and confidence tags independently addressing **`7b Easy Snowpark`** and **`7c Snowpark`** (explicitly distinguishing confirmed geography from gameplay reconstruction).
- Zero visual/physics seam between groomed snow edge and `surfaceClass` transition (`≤ 2 m`).
- All per-chunk surface textures stay `≤ 512×512` (no `4096` WebGL ceiling risk); chunk border elevation delta equals **`0.00 m`**.
- *Chetseron* (`3` variants), *Crans-Merbé-Cry d'Er* base, and *Aminona* lower runs are continuously skiable with zero grading cliff walls.

### 6. Testing and verification
- Reproducible run of `scripts/verify_snowpark_gis.py` outputting side-by-side LV95 overlays (`SWISSIMAGE` vs. historical imagery vs. `swissSURFACE3D` hillshade vs. official piste-map reference vs. OSM overlay) in `reports/snowpark_gis_qa/`.
- Python validation check verifying `0.00 m` chunk border delta, max cut/fill clamps, and `buildings_local.json` re-snap error `< 0.05 m`.
- Side-by-side captures across *Piste Nationale*, *Kandahar*, *Plaine Morte* rim, *Chetseron*, and *Aminona*.

### 7. Performance considerations
- Per-chunk `512×512` tiles load/evict with the terrain LRU cache (`~0.25 MB` CPU + GPU per active `playable` chunk).
- Triplanar rock shader executes **only** on steep walls (`normal.y < 0.78`).

### 8. What must not be changed
- `crans_montana_tier1_dem_2m.tif` (read-only), `config/world_coords.json`, OSM/swisstopo provenance metadata, and verified piste/lift centerlines in `features_local.json`.

---

## Phase 3 — First-Class Character, Equipment, Physics-Driven Animation & First-Person Architecture *(Hero v3, 2-Bone IK, Freestyle & FP Complete)*

> **Track B Hero v3 + Phase 4 Freestyle Core Completed (2026-12-27):** Rebuilt watertight `14/14 WT=ok` [freestyle_skier.glb](./viewer/public/models/freestyle_skier.glb) (`1,460.2 KB`, `28` bones, `9,808` tris, `1024 px` pine-teal/warm-sand/terracotta parka, bronze-gold mirrored goggles w/ 360° strap, draped hood, 4-buckle boots, beveled twin-tips w/ bindings); added analytical 2-bone leg IK, snow-contact nose/tail butter pivots, harmonic landing spring, safe normal jumps (`W+Space`), intentional `Shift+W/S` air flips, responsive `A/D` spins w/ spot-assist, 5 grabs (`E`), `Q` switch, unobstructed `EyeSocket` First Person, and verified Phase 6 rideable lifts (`9/9` checks + lift suite, `0` errors). **Next:** Phase 5 (`7b`/`7c` Snowpark features & terrain grading).

### 1. Objective
Deliver the **rigged, textured, stylized-realistic freestyle skier**, complete equipment suite, **full physics-driven animation system** (zero canned trick loops), and unified **First-Person visibility/camera architecture** as a first-class workstream co-developed with physics — NOT postponed until after gameplay.

### 2. Systems and files affected
- **Modify:** [viewer/src/skiing/skierModel.js](./viewer/src/skiing/skierModel.js), [viewer/src/skiing/skiCamera.js](./viewer/src/skiing/skiCamera.js), [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), [viewer/src/skiing/skiInput.js](./viewer/src/skiing/skiInput.js), [viewer/src/skiing/skiController.js](./viewer/src/skiing/skiController.js).
- **Create:** `viewer/public/models/freestyle_skier.glb` *(Blender-authored skinned rig — keep existing procedural model strictly as load-failure fallback)*, `viewer/src/skiing/skierPoseController.js` *(full physics-driven skeletal + IK + secondary cloth + ski-flex solver)*.

### 3. Dependencies
- **Requires:** Phase 1 (`SkierPoseContract`, `AlpineEnvironmentState` wind hook).
- **Parallel with / Co-developed with:** Phase 2 and Phase 4 (`SkierPoseContract` binds directly to live physics variables!).

### 4. Implementation tasks
- **Complete Character & Equipment Pipeline (`freestyle_skier.glb`):**
  - **Proportions & clothing:** Stylized-realistic freestyle skier (`~1.76 m`), **oversized baggy insulated jacket & wide snow trousers with convincing fabric volume and folds** (matching [VISUAL_STYLE_GUIDE.md](./VISUAL_STYLE_GUIDE.md)).
  - **Equipment:** Matte freestyle helmet, reflective ski goggles, chunky insulated gloves, articulated ski boots, detailed toe/heel bindings, lightweight ski poles, and **`1.78 m` twin-tip freestyle/all-mountain skis** with raised tip & tail rockers.
  - **Skeletal Rig:** `28–34` humanoid bones (`Root/Hips`, `Spine1/2`, `Chest`, `Neck`, `Head`, `EyeSocket`, `L/R Clavicle–UpperArm–Forearm–Hand–PoleSocket`, `L/R Thigh–Shin–Ankle–Foot–BootSocket`), **`L/R SkiRoot` + tip/tail flex deformation bones**, and `2–4` secondary spring bones (baggy jacket hem, hood, trouser cuffs). Separate toggleable `Head_Helmet_Goggles` mesh group for First-Person.
  - **PBR Materials & Textures:** `1024 px` atlas (matte technical shell fabric roughness/normal, cordura cuff wear, glossy topsheet skis, specular tinted goggle lens, brushed metal bindings); low draw-call target (`≤ 3` draw calls provisional; **do not rigidly lock a 6,000–9,500 triangle cap** — tune provisional LOD budgets against actual **in-motion** visual quality and `Intel Arc 140V` performance).
  - **Authored Secondary Clips Allowed:** Small authored animation clips are allowed for **secondary movement and transitions** (idle breathing, stand-up recovery, lift seating transition, subtle pole/arm settle). **Tricks themselves (spins, flips, grabs, butters, grinding) MUST remain player-controlled and physics-driven.**
  - **Independent Ski Articulation & Believable Flex:** Independent left/right ski roll (edge angle), pitch (terrain normal & butter press), yaw (snowplough wedge, hockey stop, air shifty), and dynamic tip/tail/camber flex driven by carving load, butter CoM shift, and landing compression.
- **Full Physics-Driven Animation Matrix (`skierPoseController.js`, Zero Canned Trick Loops):**

| Animation State | Live Physics / Input Drivers | Visible Body & Equipment Response |
| --- | --- | --- |
| **Skiing / Cruising** | `speed`, slope normal, micro-bump oscillation | Balanced athletic stance, gentle pole swing, hem/hood wind ripple |
| **Carving** | `edgeAngle`, lateral G-force, `travelYaw` | Progressive hip angulation, upper-body counter-lean, independent ski roll + loaded camber flex, turn-switch pole plant |
| **Braking** | `brakeMode`, `skidVel` | High-speed sideways **hockey stop** pivot & lean OR low-speed **snowplough** toe-in wedge (`yaw` per ski) |
| **Jumps & Pop** | `jumpLoad`, `windupCharge`, `verticalVel` | Pre-pop deep crouch + shoulder wind-up → explosive extension on release → compact air tuck |
| **Spins & Flips** | `angVel` (yaw/pitch/roll), `airQuat` | Continuous spotting head/shoulders + hip counter-rotation tracking actual player-controlled angular velocity |
| **Grabs** | Active grab ID (`Indy/Mute/Nose/Tail`) | **Live 2-bone hand IK** reaching directly to the actual flexing ski edge/tip/tail socket (no fixed baked pose!) |
| **Butters / Presses** | `butterPitch`, `isSwitch`, CoM offset | Fore/aft weight shift over nose or tail, extreme believable **twin-tip ski rocker flex**, counter-balancing arms |
| **Landings** | `landingQuality`, `impactVel`, `slopeNormal` | Impact-scaled harmonic knee/hip compression + boot/ski rebound; `sketchy` triggers asymmetric arm flail & wobble |
| **Crashes & Recovery** | `bailPhase`, `recoveryTimer`, ground normal | Controlled physics-oriented wipeout tumble along slope vector → push-up / stand-up recovery returning smoothly to stance |
| **Lift Riding** | `liftType` (`chair`/`gondola`/`platter`), `sway` | `seated_chair` (hips on bench, boots/twin-tips dangling with pendulum sway + safety bar lowered), `standing_gondola`, `surface_tow` (leaned platter pull, skis tracking snow) |

- **Unified First-Person Architecture (`skiCamera.js` + `skierPoseController.js`):**
  - Add `first_person` preset (`V` cycle + `C` instant **TP ↔ FP** toggle) mounted directly to the rig's stabilized **`EyeSocket` bone**.
  - Hide **`Head_Helmet_Goggles` only** in FP; render lower baggy torso, sleeves, gloves, poles, **live hand grabs reaching toward skis**, pants, boots, and twin-tip skis identically in FP (`FOV 78–82°`, discrete FP `camera.near = 0.08–0.12 m` tier preventing ski clipping without z-fighting distant peaks).
  - Horizon stabilization damps high-frequency slope chatter while preserving carve bank, jump hang, landing dip, and optional toggleable goggle-frame vignette (off by default).

### 5. Acceptance criteria *(Hard Gate D)*
- **NOT satisfied merely by displaying a visible model or static preview — must be evaluated in motion.** Complete ONLY when:
  1. `freestyle_skier.glb` passes `viewer/gallery.html` QA (clean deformation, PBR textures, baggy freestyle silhouette, helmet/goggles/gloves/boots/bindings/twin-tip skis, cloth & ski-flex rigs) and stays within provisional `Arc 140V` in-game budgets.
  2. All **11 physics-driven animation domains** (skiing, carving, braking, jumps, spins, grabs, butters, landings, crashes, recovery, lift riding) respond live to physics inputs; authored clips are restricted strictly to secondary movement/transitions (no canned trick loops).
  3. **Live demonstration scenes** are captured and verified in motion for: **carving, braking, grabs, spins, landings, crashes, recovery, and lift riding** in both Third-Person and First-Person.
  4. First-Person view uses the exact same rigged character & simulation, showing believable body/arms/poles/grabs/twin-tips with optional goggle rim **disabled by default**, zero head-mesh clipping, zero near-plane clipping, and stable horizon response.
  5. Procedural fallback remains intact if `.glb` fails to load.

### 6. Testing and verification
- `viewer/gallery.html` rig/deformation/material/wireframe audit across `Studio`, `Alpine Noon`, and `Golden Hour`.
- Dedicated in-world **motion demonstration scenes** (carving, braking, grabs, spins, landings, crashes, recovery, lift riding) captured in **both Third-Person and First-Person**, plus distant *Plaine Morte* z-fighting check in FP.

### 7. Performance considerations
- Skinning `≤ 9.5k` tris on `1` character costs `< 0.2 ms` on iGPU; consolidating `~42 → ≤ 3` draw calls **saves `~39` draw calls**.
- Secondary cloth uses 4 damped spring bones in JS (`< 0.01 ms`), never real-time vertex cloth simulation.

### 8. What must not be changed
- `skiCamera.js` RMB free-look, damped return (`0.14 s` delay + `3.6/s` decay), scroll zoom limits, and 5-point anti-clipping in third-person presets.
- Right-handed world basis (`+X Right, +Y Up, -Z Forward`).

---

## Phase 4 — Hybrid Skiing & Freestyle Physics Upgrade

### 1. Objective
Evolve `skiPhysics.js` into a rewarding **hybrid alpine + freestyle simulation** tightly coupled to `skierPoseController.js` via `SkierPoseContract` — intuitive on slopes, deeply expressive and player-controlled across switch riding, butters, 3D air, landings, and bail recovery.

### 2. Systems and files affected
- **Modify:** [viewer/src/skiing/skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), [viewer/src/skiing/skiInput.js](./viewer/src/skiing/skiInput.js), [viewer/src/skiing/skiDebugOverlay.js](./viewer/src/skiing/skiDebugOverlay.js), [viewer/src/skiing/skierPoseController.js](./viewer/src/skiing/skierPoseController.js), [viewer/src/skiing/skiTracks.js](./viewer/src/skiing/skiTracks.js).
- **Create:** `viewer/src/skiing/trickTracker.js` *(lightweight transient stunt telemetry for audio/VFX/debug — no scoring UI yet)*.

### 3. Dependencies
- **Requires:** Phase 1 (`WorldQuery`, `SkierPoseContract`), co-developed directly with Phase 3 (`skierPoseController.js`).

### 4. Implementation tasks
- **Decouple Body Facing vs. Travel Velocity (`isSwitch`):** Track `travelYaw` and `bodyYaw` independently (`|wrap(bodyYaw - travelYaw)| > 100°` → `isSwitch`), enabling authentic twin-tip regular & switch carving plus `Q`/`E` tap `180°` reverts.
- **Surface-Dependent Ground Physics:** Read `gripMul` and `dragMul` from `worldQuery.sampleSurface()` (`groomed`, `packed`, `ice_patch`, `powder`, `park_7b`, `park_7c`), plus sharp-carve high-edge rail acceleration.
- **Ollies, Pre-Wind & Butters:** Add simultaneous `A`/`D` pre-wind during `Space` crouch-load; add `Shift` + `W`/`S` nose/tail butter balance physics driving real ski rocker flex in `skierPoseController.js`.
- **Player-Controlled 3D Airborne Physics:** Replace scalar `airPitch` with quaternion `airQuat` + angular velocity (`angVel`) driven directly by `A`/`D` spin, `W`/`S` flip, `Shift` cork/off-axis tweak, and `Q`/`E` grab tuck inertia boost.
- **Landing Alignment, Crashes & Recovery:** Score landing against local slope normal & travel vector (supporting regular & switch landings). Tiers: `clean` (flow boost + spring dip), `sketchy` (wobble/stumble + drag), `failed` (controlled wipeout phase along slope vector → automatic recovery after `1.4 s` or instant `R`).
- **Telemetry:** Expose all constants in `skiConfig.js` and add `Stance`, `Air Spin/Flip`, `Grab`, `Butter`, and `Bail` readouts to `F3` overlay.

### 5. Acceptance criteria
- Player can carve regular AND switch smoothly, hold nose/tail butters, execute player-timed `180/360/540`, front/backflips, and corked grabs with every motion visibly reflected by the rigged character.
- Failed landings enter controlled crash + clean stand-up recovery with zero underground clipping.
- `skiPhysics.js` passes standalone Node unit tests with **zero Three.js rendering imports**.

### 6. Testing and verification
- Headless Node unit suite covering: carving stability, switch revert, butter equilibrium, 3D air angular integration, regular/switch clean landings, sketchy stumble, and failed-landing recovery.
- Live browser test verifying synchronized physics state → `skierPoseController` animation in both TP and FP.

### 7. Performance considerations
- Quaternion math + trick state runs inside existing `120 Hz` loop at `< 0.03 ms/frame` (pre-allocated scratch objects, zero GC).

### 8. What must not be changed
- Comfortable beginner carving/hockey-stop feel using plain `WASD` + `Space` (modifiers strictly optional).
- `skiInput.js` focus-loss (`blur`/`visibilitychange`) clearing.

---

## Phase 5 — Vertical Slice #1: Geographically Verified Crans-Montana Snowpark (`7b` & `7c`) & Rail Grinding

### 1. Objective
Construct and connect the **geographically verified `7b Easy Snowpark` and `7c Snowpark`** (strictly driven by Phase 2's `snowpark_verified_gis.json`) as a complete, joyous freestyle destination with analytic feature colliders, rail/box grinding, and production-quality park assets — clearly distinguishing **confirmed geography** from **gameplay reconstruction**.

### 2. Systems and files affected
- **Modify:** [scripts/grade_game_terrain.py](./scripts/grade_game_terrain.py), [scripts/bake_chunk_surface_tiles.py](./scripts/bake_chunk_surface_tiles.py), [viewer/src/worldQuery.js](./viewer/src/worldQuery.js), [viewer/src/skiing/skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), [viewer/src/skiing/skierPoseController.js](./viewer/src/skiing/skierPoseController.js), [viewer/src/skiing/skiAudio.js](./viewer/src/skiing/skiAudio.js), [viewer/src/environment.js](./viewer/src/environment.js) (clear poles/trees inside verified park polygons).
- **Create:** `data/processed/tier1/snowpark_layout.json` *(declarative layout referencing `snowpark_verified_gis.json` provenance IDs)*, `scripts/build_snowpark_assets.py` *(or Bob `.pipe` scripts)*, `viewer/src/skiing/parkFeatures.js`, `viewer/public/models/park/*.glb`.

### 3. Dependencies
- **Requires:** Phase 2 (`snowpark_verified_gis.json` **signed off**, park grading hook, tiled surface maps), Phase 3 & 4 (rigged character, grab/grind/switch/air physics).

### 4. Implementation tasks
- **Build Strictly Inside Verified Boundaries (`snowpark_verified_gis.json`):**
  - Place **`7c Snowpark`** and **`7b Easy Snowpark`** strictly at their GIS-verified coordinates, entrances, exits, and elevation/slope envelopes. Tag any seasonal kicker/rail/box placed without direct imagery confirmation as **`gameplay_reconstruction`** in `snowpark_layout.json` — **zero unflagged fabrication**.
  - Integrate *Arnouva / Verdets* beginner snow island (`osm_way_29984993` + magic carpets) separately as a distinct beginner learning area (never mislabeled as `7b`).
  - Calibrate every kicker approach speed, lip angle, deck length, and landing slope mathematically against live `skiPhysics.js` gravity/drag curves.
- **Analytic Feature Colliders & Rail/Box Grinding (`parkFeatures.js`):**
  - Analytic height/normal overrides matching sculpted snow kickers/decks/landings `1:1` (`0.00 m` seam).
  - 3D polyline spline colliders for flat/down/dance-floor boxes and flat/down/kink/rainbow/cannon rails (`width`, `material: metal/plastic`, `entryHeight`) driving `grinding` state, `A`/`D` balance meter, `50-50` & boardslide leg/torso twist, `Space` pop-off, and `Q`/`E` tweaks.
- **Production Park Assets (Bob v1.3.2 → Gallery QA):** Build chamfered rails/boxes w/ buried footings, bamboo lip markers, safety netting, and `7b` / `7c` entrance gantries matching Section 4 standards.

### 5. Acceptance criteria *(Hard Gate D)*
- **Cannot be marked complete until `7b Easy Snowpark` and `7c Snowpark` placement is geographically verified** via Phase 2's reproducible multi-source GIS workflow (`snowpark_verified_gis.json` + QA overlays published, confirmed geography explicitly separated from gameplay reconstruction).
- Verified entrances and exits connect cleanly to real feeder pistes and lift base aprons with zero fence/tree/cliff obstruction.
- Every kicker clears its sweet-spot landing at realistic tuck/no-brake approach speed; rails/boxes lock, balance, tweak, pop off, and play metal-vs-plastic audio reliably (`< 0.05 m` visual/collider alignment).

### 6. Testing and verification
- GIS provenance audit verifying 100% of park polygons/features carry `sourceProvenance` & `confidence`.
- Automated physics launch sweep down every `7b` & `7c` kicker line + automated grind lock/balance/pop-off test suite.
- Visual captures of `7b` and `7c` entrance gantries, side-profile kickers, mid-rail grind (TP + FP), and exit run-outs.

### 7. Performance considerations
- Instanced markers/banners/stanchions; park adds **`≤ 18` draw calls** and **`≤ 45k` tris**, culled outside `1.2 km`.

### 8. What must not be changed
- Authoritative LV95 coordinates, verified feeder lift endpoints, and surrounding *Cry d'Er* / *Mérignou* pistes.

---

## Phase 6 — Vertical Slice #2: Production-Quality Lift Models & Functional Lift System

### 1. Objective
Replace placeholder/visual-only lift carriers with **convincing, production-quality multi-material lift models** and deliver a reusable **interactive transport system** — shipping **`Nationale Express` chairlift** as the first complete vertical slice, then reusing the engine for the verified snowpark lift(s) and major gondolas.

### 2. Systems and files affected
- **Modify:** [viewer/src/lifts.js](./viewer/src/lifts.js), [viewer/src/assets.js](./viewer/src/assets.js), [viewer/src/skiing/skiController.js](./viewer/src/skiing/skiController.js), [viewer/src/skiing/skiCamera.js](./viewer/src/skiing/skiCamera.js), [viewer/src/skiing/skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [viewer/src/skiing/skierPoseController.js](./viewer/src/skiing/skierPoseController.js), [viewer/src/skiing/skiAudio.js](./viewer/src/skiing/skiAudio.js), [viewer/index.html](./viewer/index.html) (`F · Board` / `F · Disembark` prompt).
- **Create:** `viewer/src/liftRideController.js`, `viewer/src/liftConfigs.js`, `viewer/public/models/gondola.glb`, `viewer/public/models/chair_6.glb`, `viewer/public/models/pylon.glb`, `viewer/public/models/platter.glb`, clean non-fused station shells (`station_hero.glb`, `station_chair.glb`).

### 3. Dependencies
- **Requires:** Phase 1 (`worldQuery`, station/pylon collision), Phase 3 (`seated_chair`, `standing_gondola`, `surface_tow` animations + FP/lift camera).

### 4. Implementation tasks
- **Production Lift Asset Pass (Section 4 Standards, Bob + Blender):**
  - Clean/texture multi-material Omega `gondola.glb` (`2.5–4.0k` tris, dark tinted glass, ski racks, grip/hanger — replacing raw single-color clay), detailed 6-seat bubble `chair_6.glb` (`2.0–3.2k` tris, **articulated safety bar**), single-mesh galvanized `pylon.glb` (`700–3.5k` tris, ladder + sheave trains), surface `platter.glb`, and clean non-fused station shells with **visible rotating bullwheels** (rejecting fused Meshy station export).
- **Addressable Closed-Loop Lift Simulation (`lifts.js`):**
  - Assign `{ liftId, carrierIndex, strand, stationState, worldPos, heading, sway }` per carrier; replace endpoint modulo teleport with smooth **station deceleration (`~1.2 m/s`) → bullwheel turnaround (`r = 2.6 m`) → smooth acceleration** onto twin catenary strands.
  - Add surface-lift carrier pool (platters/T-bars) following DEM elevation for `Snowpark` (`osm_way_462136142`) and `Mérignou` (`osm_way_29901685`).
- **Vertical Slice #1 — `Nationale Express` (`osm_way_29919602`):**
  - Base queue box (`[426, 146, 549]`) → `F` prompt → smooth boarding path → `seated_chair` animation + lowered safety bar + dangling ski pendulum sway → **real-time operation by default** with `14` real pylon sheave audio thumps + drive-motor hum + optional accelerated travel (`Shift`, convenience only — **do not prioritize instant summit teleportation**) → smooth natural unloading ramp at `Cry d'Er` (`[-914, 766, -704]`) right into *Piste Nationale* OR verified `7b`/`7c` Snowpark.
- **Reuse Across Next Profiles:** `Snowpark` platter (`osm_way_462136142`, standing `surface_tow` skis gliding on snow) + `Crans-Merbé-Cry d'Er` (`osm_way_29727631`) & `Violettes Express` (`1549239745` + `29919592`) enclosed gondolas (muffled interior audio, mid-station exit).

### 5. Acceptance criteria *(Hard Gate D)*
- **NOT satisfied by a moving placeholder cabin.** Complete ONLY when:
  1. Multi-material carriers (with safety bar animation on chairs), single-mesh pylons, surface platters, and clean non-fused stations with rotating bullwheels pass `viewer/gallery.html` QA.
  2. Smooth slowdown/bullwheel turnaround (zero endpoint teleporting) and catenary cable tracking across all real pylons, operating in **real time by default** (optional accelerated travel secondary).
  3. Full natural board → ride (TP & FP) → pylon sheave audio → station transition → disembark → resume skiing loop verified on `Nationale Express`, `Snowpark` platter, and `Crans-Merbé-Cry d'Er` gondola.

### 6. Testing and verification
- Automated end-to-end headless Edge test boarding `Nationale Express`, tracking all `14` pylons (real-time + optional accelerated cruise), unloading cleanly, and resuming skiing; smoke tests on platter & gondola.
- Close-up gallery + in-world visual captures of chair safety bar, gondola glazing/racks, pylon sheave contact, and bullwheel station interior.

### 7. Performance considerations
- All carriers stay inside `InstancedMesh` pools; bullwheel math `< 0.08 ms/frame`; zero dynamic lights inside cabins.

### 8. What must not be changed
- Real OSM station coordinates, pylon positions (`pylonsLocal`), and twin-strand catenary sag math in `lifts.js`.

---

## Phase 7 — Integrated Alpine Atmosphere, Dynamic Weather, Snow Materials, VFX & Audio

### 1. Objective
Unify weather, snow surfaces, vegetation, cloth motion, VFX, and layered spatial audio under the shared **`AlpineEnvironmentState`** bus so every sensory cue on the mountain responds as one coherent world.

### 2. Systems and files affected
- **Modify:** [viewer/src/environmentState.js](./viewer/src/environmentState.js), [viewer/src/environment.js](./viewer/src/environment.js), [viewer/src/terrain.js](./viewer/src/terrain.js), [viewer/src/skiing/skierPoseController.js](./viewer/src/skiing/skierPoseController.js), [viewer/src/skiing/skiTracks.js](./viewer/src/skiing/skiTracks.js), [viewer/src/skiing/skiAudio.js](./viewer/src/skiing/skiAudio.js), [viewer/src/ui.js](./viewer/src/ui.js).
- **Create:** `viewer/src/audio/alpineAmbience.js`, `viewer/src/skiing/skiVfx.js`.

### 3. Dependencies
- **Requires:** Phase 2 (tiled surface classes), Phase 3 (cloth bones), Phase 5 (park rail/box materials), Phase 6 (lift audio/events).

### 4. Implementation tasks
- **Weather Presets (`environmentState.js`):** `Bluebird Crisp`, `Alpine Overcast`, `Fresh Powder Snowfall`, and `Ridge Squall` with smooth `6–10 s` cross-fades combining with `Morning` / `Noon` / `Golden Hour`.
- **Unified Motion & Snow Materials:** Drive forest GPU wind sway, ridge spindrift drift vector, chimney smoke curl, falling snow velocity, carrier pendulum sway, and jacket-hem/hood sway from the **same** `windDir` + `windSpeedMs`. Enhance snow shader with directional sun crystal glints (suppressed in overcast/fog), cool-blue track shadow depth, and crisp corduroy/ice/powder contrast.
- **Contextual VFX (`skiVfx.js`):** Surface-keyed powder rooster-tails, fine groomed spray, glossy ice shavings, subtle metal rail sparks, landing impact clouds, and subtle peripheral speed lines above `75 km/h`. Integrate skirt-free hero `T0/T1` conifer `.glb` strictly `< 200 m`.
- **Layered Hybrid Audio (`skiAudio.js` + `alpineAmbience.js`):** Combine zero-latency **Web Audio DSP** with **small recorded audio assets** (`OGG`/`MP3` loops) for contextual ski surfaces (groomed rasp, soft powder, icy chatter), wind roar (muffled inside gondolas), lift drive-motor hum & rhythmic pylon sheave thumps, hollow metal rail ring vs. plastic box buzz, forest rustle, and quality-keyed landing/crash impacts.

### 5. Acceptance criteria
- Weather transitions simultaneously update sky, fog, snow/spindrift, tree/carrier/jacket sway, grip, spray, and wind audio.
- Surface transitions (`groomed` → `ice` → `powder` → `metal rail`) change visual texture, spray, grip, AND audio timbre together.
- `M` mute and tab-hide/Map Mode auto-suspend work cleanly with zero audio pops.

### 6. Testing and verification
- Multi-weather capture matrix at *Cry d'Er* and verified `7c Snowpark`; manual desktop listening QA covering lift station falloff, gondola muffling, and rail grind differentiation.

### 7. Performance considerations
- Weather particles remain **100% GPU vertex-shader wrapped** (zero CPU uploads); scaled via `qualityProfiles.js` (`integrated: 900` snow / `400` spray pts, `high: 2,400` / `900`). Single `AudioContext`, `≤ 12` active nodes.

### 8. What must not be changed
- `VISUAL_STYLE_GUIDE.md` warm-sun / cool-shadow palette, `ACESFilmic` tone-mapping balance, and existing lighting preset identity.

---

## Phase 8 — Full Resort Loop QA, Tuning & Integrated-GPU Release Gate

### 1. Objective
Validate the complete interconnected game across a continuous end-to-end Crans-Montana session, tighten feel/balance, and certify performance budgets on target integrated graphics.

### 2. Systems and files affected
- **Modify:** [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), [viewer/index.html](./viewer/index.html), [viewer/src/ui.js](./viewer/src/ui.js), [PROGRESS.md](./PROGRESS.md) (keeping 8 top-level bullets).
- **Create:** `scripts/test_full_game_loop.mjs`, `GAME_RELEASE_CHECKLIST.md`.

### 3. Dependencies
- **Requires:** Phases 1–7 complete and all Hard Acceptance Gates (D) signed off.

### 4. Implementation tasks
- End-to-end automated & manual resort loop: *Cry d'Er* → *12 · Piste Nationale* → *Nationale Express* chairlift → verified **`7b Easy Snowpark` & `7c Snowpark`** (+ *Snowpark* platter) → *Violettes Express* → *Plaine Morte* rim → *Chetseron* / *Crans-Merbé-Cry d'Er* gondola → *Arnouva* beginner snow island.
- Feel & balance polish: carving bite, switch stability, kicker sweet spots, rail balance forgiveness, landing/crash recovery timing, FP horizon stabilization, weather visibility minimums, audio mix.
- Accessibility & controls: minimal toggleable HUD, camera-shake slider, optional goggle rim toggle, reduced-motion / lower-FOV option, Gamepad API verification, graceful WebGL/Audio fallbacks.
- Payload optimization: compress `terrain_macro.png` (WebP/quantized PNG) and index/quantize `swissbuildings3d_expanded.bin` (`~3–4×` smaller).

### 5. Acceptance criteria
- Full resort loop passes with **`0` console errors, `0` WebGL errors, `0` stuck collisions, `0` missing textures/models**.
- All Hard Acceptance Gates confirmed: verified `7b`/`7c` Snowpark provenance, full rigged 11-state physics-driven character (TP + FP), and production-quality functional lifts.
- Cold load to playable *Cry d'Er* spawn `≤ 5 s` on baseline connection.

### 6. Testing and verification
- `scripts/test_full_game_loop.mjs` + real-hardware playtest on dev `Intel Arc 140V` AND lower-spec `Intel Iris Xe` / `AMD Vega` (`1280×720` & `1920×1080`).
- Production build (`npm --prefix viewer run build`) + preview smoke test.

### 7. Performance considerations
- 20-minute continuous roam/park/lift session keeps steady-state heap delta `< 15 MB`.

### 8. What must not be changed
- Authoritative LV95 coordinate mapping, immutable source DEM/OSM datasets, and clean separation between `Map Mode` and `Ski Mode`.

---

## 5. Integrated-GPU Quality Profiles, Provisional Budgets & Benchmarking Gates

**Primary Development Benchmark:** **`Intel Arc 140V`** (integrated GPU).  
Draw-call, triangle, and cache numbers below are **initial provisional budgets**, **not** universal quality measures. Every phase must measure **actual frame times (median / p95), JS/GPU memory, chunk-loading stalls, and GPU costs** in representative gameplay scenes (steep piste carving, off-piste forest, Snowpark, lift ride, First-Person). Use **memory-based cache budgets** alongside chunk-count caps so the world expands without loading the entire mountain at full detail.

### Separate Performance & Visual-Quality Gates by Profile

| Gate / Provisional Metric | Baseline *(Dev `Arc 140V`, `1280×800`)* | **`integrated` *(Target Lower iGPU, `1280×720`)* ** | **`medium` *(Primary Dev `Arc 140V`, `1280×800`)* ** | **`high` *(Dev `Arc 140V` / Stronger GPU, `1080p`)* ** |
| --- | ---: | ---: | ---: | ---: |
| **Performance Gate — Frame Time (med / p95)** | `33.3 ms` *(headless)* | **`≤ 25 ms` / `≤ 33.3 ms`** (`30–40 fps`) | **`≤ 16.7 ms` / `≤ 22 ms`** (`45–60 fps`) | **`≤ 16.7 ms` / `≤ 20 ms`** (`60 fps` target) |
| **Loading Stall Gate (chunk cross)** | `33.4 ms` spikes | **`≤ 8 ms` spike** (max `1` upload/frame) | **`≤ 6 ms` spike** | **`≤ 4 ms` spike** |
| **Memory Gate — Terrain LRU Cache** | Unbounded | **`≤ 96 MB`** *(cap `≤ 16` `LOD0`)* | **`≤ 144 MB`** *(cap `≤ 24` `LOD0`)* | **`≤ 224 MB`** *(cap `≤ 36` `LOD0`)* |
| **Memory Gate — Total JS Heap** | `210–273 MB` | **`≤ 260 MB`** steady state | **`≤ 320 MB`** steady state | **`≤ 420 MB`** steady state |
| **Provisional Draw Calls / Tris** | `528–637` / `5.7–6.8M` | `~220` / `~2.2M` | `~320` / `~3.5M` | `~420` / `~4.8M` |
| **Shadow Map / DPR Cap** | `1536` (`≤ 10 Hz`) / `1.5` | `1024` (`≤ 6 Hz`) / `1.0` | `1536` (`≤ 10 Hz`) / `1.25` | `2048` (`≤ 10 Hz`) / `1.5` |
| **Weather / Spray Pts** | `1,800` + `720` | `900` + `400` | `1,800` + `720` | `2,400` + `900` |
| **Tile Texture Ceiling** | `2500×3500` *(near 4K)* | `≤ 512×512` tiled | `≤ 512–1024` tiled | `≤ 1024×1024` tiled |
| **Visual-Quality Gate (Required)** | Prototype baseline | Clean readable silhouettes, crisp piste/park contrast, smooth shadows without acne, zero pop-in stalls, full rigged skier in motion | Full atmospheric haze, crisp corduroy & ice/powder contrast, smooth `T1→T2→T3` forest transitions, rich weather & spray | Max shadow crispness, full directional snow glint, longest `T1` hero tree distance, densest snowfall & spray |

**Benchmarking Caveat:** Headless Edge ANGLE/D3D11 introduces compositor throttling (`~30 fps` floor). Use headless runs for **relative A/B regression checks** (memory, stalls, draw calls, tris, evictions) and verify **true FPS / p95 frame time & GPU costs** in a visible desktop browser on **`Intel Arc 140V`** and a lower-spec integrated GPU.

---

## 6. Technical Difficulty & Deferral Register (Honest Scoping)

| Feature / Problem | Reality / Risk | Decision |
| --- | --- | --- |
| **Full Ragdoll Physics** | Unstable on steep Alpine terrain, CPU-heavy, complex bone-capsule tuning | **Defer.** Use controlled physics-oriented wipeout animation + stand-up recovery. |
| **Real-Time Vertex Cloth Sim** | Expensive on iGPU, clips through baggy trousers & boots | **Defer.** Use `2–4` damped secondary hem/hood bones driven by velocity + wind. |
| **Persistent Deformable Snow (`35 km²`)** | Huge render-target memory & tessellation cost | **Defer.** Retain `3,600`-quad `skiTracks.js` ring buffer + spray + contact shadow. |
| **AI NPC Skier Physics / Avoidance** | Pathfinding across `154` pistes distracts from core game feel | **Defer.** Keep instanced `createAmbientSkiers` visual traffic. |
| **Trick Scoring, Leaderboards & Missions** | Premature UI locks tuning too early | **Defer.** Track transient stunt telemetry internally first; score UI post-Phase 8. |
| **Multiplayer** | Sync/hosting infrastructure out of scope | **Out of scope.** |
| **Full `99 km²` Micro-Detailing** | Excess asset size for empty outer valleys | **Defer.** Concentrate detail on playable ski sectors (`35 km²` → West → East lower). |
| **In-World Park Editor** | High UI complexity | **Defer.** Keep verified parks declarative in `snowpark_layout.json`. |

---

## 7. Recommended Implementation Order & First Concrete Milestone

### Recommended Sequence
1. **Phase 1 — Core Runtime Foundation** *(mandatory first)* **+** **Day-1 parallel kickoffs** for **Track B Character Rig/Equipment authoring** and **Track A `7b/7c` Snowpark GIS source gathering**.
2. **Phase 2 (Track A: `7b/7c` GIS Verification, Grading v2 & Expansion) + Phase 3 (Track B: Rigged Freestyle Skier, 11-State Physics-Driven Animation & True FP)** *(parallel)*.
3. **Phase 4 — Hybrid Skiing & Freestyle Physics** *(co-developed with Phase 3 via `SkierPoseContract`)*.
4. **Phase 5 — Vertical Slice #1: Verified `7b`/`7c` Snowpark & Rail Grinding** *(gated on Phase 2 GIS sign-off)*.
5. **Phase 6 — Vertical Slice #2: Production Lift Models & Functional Lifts** *(can overlap Phases 4–5 after Phases 1 & 3)*.
6. **Phase 7 — Integrated Alpine Atmosphere, Dynamic Weather, Snow Materials, VFX & Audio**.
7. **Phase 8 — Resort Loop QA, Tuning & Integrated-GPU Release Gate**.

### First Concrete Development Milestone — **Milestone 1**
- Memory-budgeted + chunk-capped terrain LRU eviction (`terrain.js`) + throttled chunk GPU upload budget (`max 1` upload/frame, no loading the full mountain at full detail).
- `qualityProfiles.js` (`integrated`, `medium`, `high`) anchored to **`Intel Arc 140V`** as primary dev benchmark with separate performance & visual-quality gates.
- Small, clearly scoped `worldQuery.js` unifying terrain, surface, outer-forest trees, lift pylons, stations, and building collisions (no unnecessary abstraction layers).
- Minimal `environmentState.js` shared state bus wired to existing sky, fog, spindrift, forest wind, and wind audio.
- `skierPoseContract.js` finalized, baseline frame-time / memory / loading-stall / GPU metrics recorded, and **`7b`/`7c` Snowpark source-availability audit** opened before designing `verify_snowpark_gis.py`.

*Planning only — do not begin Phase 1 or any parallel workstream until instructed.*
