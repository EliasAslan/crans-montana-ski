# Crans-Montana Ski — Architecture Audit

**Status:** Technical audit — **Phase 1 Core Runtime Foundation Implemented** (`terrain.js` LRU + upload queue, `qualityProfiles.js`, `worldQuery.js`, `environmentState.js`, `skierPoseContract.js`; see [PHASE_1_IMPLEMENTATION_REPORT.md](./PHASE_1_IMPLEMENTATION_REPORT.md))  
**Scope:** Existing Crans-Montana Three.js skiing prototype (`viewer/` + `scripts/` + `data/processed/tier1/`) evaluated as the foundation for an expanded, geographically grounded open-world freestyle & alpine skiing game.  
**Authoritative CRS:** Swiss LV95 (`EPSG:2056`) / LN02 (`EPSG:5728`), frozen origin `E0 = 2,604,000`, `N0 = 1,131,000`, `Z0 = 1,500`, `verticalScale = 1.0` ([config/world_coords.json](./config/world_coords.json)).

---

## 1. Current System Inventory

| Subsystem | Primary Files & Key Exports | Backing Data / Assets | Current Runtime State |
| --- | --- | --- | --- |
| **Coordinate & Config Layer** | [viewer/src/coords.js](./viewer/src/coords.js), [scripts/coords.py](./scripts/coords.py), [viewer/src/config.js](./viewer/src/config.js) (`FOREST_STYLE`, `BUILDING_STYLE`, `PISTE_POLE_STYLE`, `SKIER_STYLE`, `LIFT_STYLE`) | [config/world_coords.json](./config/world_coords.json) | Frozen, consistent transform `x = E - E0`, `y = Z - Z0`, `z = -(N - N0)`. |
| **App Shell, Loop & Diagnostics** | [viewer/src/main.js](./viewer/src/main.js), [viewer/src/ui.js](./viewer/src/ui.js), [viewer/src/navigation.js](./viewer/src/navigation.js), [viewer/index.html](./viewer/index.html) | `window.__CM_PERF__()`, `window.__CM_SKI__()`, `window.__CM_PROTO__`, `window.__CM_BOB__` | Working dual-mode app (`Map Mode` + `Ski Mode`), `1536×1536` `PCFSoftShadowMap` snapped to `48 m` grid / `250 m` extent steps (`≤ 10 Hz` active regen), 3-tier quantized `camera.near` (`0.5 / 2.0 / 6.0 m`). |
| **Chunked Terrain & LOD** | [viewer/src/terrain.js](./viewer/src/terrain.js) (`sampleTerrain(x, z, out)`, `preloadAreaLod0()`), [viewer/src/snowPhysics.js](./viewer/src/snowPhysics.js) | `data/processed/tier1/terrain/manifest.json`, [terrain_zones.json](./data/processed/tier1/terrain/terrain_zones.json), `chunks/` (`.f32` / `.n8`), `terrain_macro.png` (`7.26 MB`), `terrain_piste_mask.png` (`163.6 KB`), `terrain_surface_grid.bin` (`256 KB`, `512×512`) | `9×11 = 99` `1,000 m` chunks (`99 km²`), 4 nested LODs (`257 / 129 / 65 / 33` verts/side; `LOD0 = 3.91 m`). Zones: `playable: 29`, `explorable: 32`, `restricted: 2`, `scenery: 36` (`minLod: 2`, `collisionEnabled: false`). |
| **Offline Terrain Grading Pipeline** | [scripts/build_terrain_m4a.py](./scripts/build_terrain_m4a.py), [scripts/grade_game_terrain.py](./scripts/grade_game_terrain.py), [scripts/bake_terrain_maps.py](./scripts/bake_terrain_maps.py) | `crans_montana_tier1_dem_2m.tif` (immutable), `crans_montana_tier1_dem_graded_2m.tif` (derived) | Non-destructive grader levels aerial (`18 m`) & surface (`9 m`) lift pads and smooths `130` downhill pistes (`blue: 26 m`, `red: 22 m`, `black: 18 m` hardcoded widths). **Skips `pisteType == "snow_park"`.** |
| **High-Detail Swiss Band (`35.0 km²`)** | [viewer/src/prototypeCorridor.js](./viewer/src/prototypeCorridor.js) (`queryTreeCollision`, `buildStandardTreeGeo`, `buildImpostorTreeGeo`) | `swissSURFACE3D` (`0.5 m` DSM), `SWISSIMAGE` (`2 m`), `swissTLM3D` forest, `36,007` CHM-driven trees, `2500×3500 px` (`2.0 m/px`) masks, fractured cliff ribs | Covers `E: 2602–2607 km`, `N: 1129–1136 km` (`X: -2000..+3000`, `Z: -5000..+2000`). Includes `10 m` spatial hash `treeGrid` (`trunkRadius = max(0.32, 0.42 × scaleXZ)`). |
| **Pistes & Lifts Data** | [viewer/src/pistes.js](./viewer/src/pistes.js), [viewer/src/lifts.js](./viewer/src/lifts.js) (`createLiftLayers`, `buildCatenaryStrandPoints`, `setPylonHiddenNear`, `updateCarriers`) | [features_local.json](./data/processed/tier1/features_local.json) (`154` pistes, `25` lifts), `piste_widths.json` (`81.8 KB`), `piste_props.json` (`143.8 KB`) | `145/154` pistes fully inside `35 km²` (`7` partial, `2` outside). `22/25` lifts inside (`1` partial: `Crans-Merbé-Cry d'Er`, `2` small platters outside). Twin sagged cables, `134` instanced pylons, `4` instanced station pools (`hero`, `chair`, `surface`, `surface_top`), `3` instanced visual-only carrier pools (`gondola`, `chair`, `funitel`). |
| **Environment, Buildings & Atmosphere** | [viewer/src/environment.js](./viewer/src/environment.js), [viewer/src/assets.js](./viewer/src/assets.js) (`ASSET_SLOTS`, `createWindowGlowMaterial`, `mergeColoredParts`) | `swissbuildings3d_expanded.bin` (`8.11 MB`, `2,301` buildings, `2` draw calls), `buildings_local.json` (`594.2 KB`), `forest_mask_grid.bin` (`256×256`) | `62` populated `1×1 km` forest chunks (`T1/T2/T3` LODs w/ GPU wind sway), Swiss SKUS piste poles/fences/signposts, GPU `createSnowSpindrift` (`1,800` pts), `createRidgeSpindrift`, `createChimneySmoke`, `createValleyClouds`, `createSkyDome`, `createSunLensFlare`, `createAmbientSkiers`, `createLakeLayer`. |
| **Skiing Simulation & Input** | [viewer/src/skiing/skiConfig.js](./viewer/src/skiing/skiConfig.js), [viewer/src/skiing/skiInput.js](./viewer/src/skiing/skiInput.js), [viewer/src/skiing/skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [viewer/src/skiing/skiController.js](./viewer/src/skiing/skiController.js), [viewer/src/skiing/skiDebugOverlay.js](./viewer/src/skiing/skiDebugOverlay.js) | Spawns: `nationale_start`, `nationale_steep`, `cry_der_top`, `forest_offpiste` | Pure `120 Hz` fixed-timestep physics (zero Three.js rendering deps): asymmetric edge angle, sidecut carving (`R = 21 m`), grip clamp, `hockey_stop` / `snowplough` / `idle`, hold-to-load / release-to-pop jump + crest launch, `clean` / `heavy` / `rough` landing, scenery boundary axis-slide, `queryTreeCollision`. `F3`/`` ` `` dev overlay + tuning sliders. |
| **Skier Rig, Tracks, Camera & Audio** | [viewer/src/skiing/skierModel.js](./viewer/src/skiing/skierModel.js), [viewer/src/skiing/skiTracks.js](./viewer/src/skiing/skiTracks.js), [viewer/src/skiing/skiCamera.js](./viewer/src/skiing/skiCamera.js), [viewer/src/skiing/skiAudio.js](./viewer/src/skiing/skiAudio.js) | Procedural geometry & procedural Web Audio (zero external audio files) | Sculpted Swiss racer (`bib 27`, `1.76 m`, `~42` separate `MeshPhongMaterial` meshes, 2-bone leg IK, pole plant, contact shadow, `720`-pt shader spray). `3,600`-quad ring-buffer 3-strip carved tracks (`1` draw call, `addUpdateRange`). RMB free-look + damped return (`0.14 s` delay + `3.6/s` decay) + `V` presets (`Default/Close/Wide/Front`) + scroll zoom (`2.3–16.0 m`) + 5-point terrain/tree anti-clipping. Procedural snow hiss / wind / landing & tree thuds (`M` mute). |
| **Asset Pipeline & AI Tooling** | [scripts/convert_and_inspect_ai_assets.mjs](./scripts/convert_and_inspect_ai_assets.mjs), `viewer/gallery.html`, `bob.exe v1.3.2` | `data/raw/ai_assets/` (4 Meshy `.fbx` + 4 Gemini `.jpeg`), `data/processed/bob_poc/` | Raw Meshy `.fbx` assets are `75k–340k` tris with no UVs/textures. Bob PoC decimated gondola `116,966 → 4,000` tris (`66×` smaller, `0.12 MB`), built `700`-tri tower & `2,210`-tri evergreen. |

---

## 2. Existing Capabilities Worth Preserving

Do **not** replace or rewrite these proven foundations:

1. **Frozen Swiss LV95 Coordinate System** (`config/world_coords.json`, `coords.js`, `coords.py`) — ensures every future piste, lift, verified snowpark boundary, and expanded chunk aligns to real swisstopo and OSM coordinates with zero drift.
2. **Decoupled `120 Hz` Fixed-Timestep Physics** (`skiPhysics.js`) — clean separation between simulation and Three.js rendering makes adding switch stance, freestyle angular momentum, rail grinding, and physics-driven skeletal animation straightforward.
3. **Barycentric Active-LOD Terrain Sampling & 4-Zone Policy** (`terrain.js`, `terrain_zones.json`) — exact match between rendered mesh triangles and skier elevation/normal without duplicating heightfields, plus explicit `collisionEnabled: false` enforcement for `36` distant `scenery` chunks.
4. **Non-Destructive Offline Terrain Grader** (`scripts/grade_game_terrain.py`) — keeps `crans_montana_tier1_dem_2m.tif` immutable while generating seamless `0.0 m`-seam graded chunks and re-snapping buildings.
5. **Instanced Catenary Lift Geometry & Stations** (`lifts.js`) — accurate twin sagged strands (`buildCatenaryStrandPoints`), `134` azimuth-aligned pylons in `1` draw call, `4` instanced station pools, and `3` instanced carrier pools ready to be upgraded with production-quality models and loop simulation.
6. **Single-Draw-Call Carved Snow Tracks** (`skiTracks.js`) — `3,600`-quad ring buffer with partial GPU uploads (`addUpdateRange`), jump breaks, and skid widening.
7. **RMB Free-Look & Anti-Clipping Camera Base** (`skiCamera.js`) — damped smooth return, carve banking, turn look-ahead, landing dip, and 5-point terrain/sightline/tree clearance already work reliably.
8. **Analytical Leg-IK & Ski-Flex Math Basis** (`skierModel.js`) — while the procedural primitive mesh itself must be replaced (see Section 3 evaluation), its right-handed basis (`+X Right, +Y Up, -Z Forward`), 2-bone leg IK formulation, and camber-flex equations are sound and carry forward directly onto the rigged character.
9. **Cohesive Alpine Palette & Built-In Telemetry** (`VISUAL_STYLE_GUIDE.md`, `window.__CM_PERF__()`, `window.__CM_SKI__()`, `F3` overlay) — establishes a strong stylized-alpine look and enables repeatable headless Edge verification.

---

## 3. Technical Weaknesses, Character Evaluation & Architectural Risks

### Terrain, Snowpark Geography & Streaming
- **Unverified Snowpark Data in Local Tier 1 (Critical Correction):** [features_local.json](./data/processed/tier1/features_local.json) currently contains only **one** unnamed OSM `snow_park` polygon (`osm_way_96044548`, `2,133–2,236 m`, `13.4°` avg slope, `958 m` perimeter) and piste **`7 · Merignou`** (`osm_way_29906609`, `2,111–2,224 m`, `9.49°` avg slope). **Neither official run `7b Easy Snowpark` nor `7c Snowpark` is verified or independently mapped in OSM.** Treating OSM polygons as definitive truth risks placing the snowpark on the wrong corridor or merging two distinct zones; OSM must be treated strictly as **supporting evidence**, never definitive truth.
- **Resolved in Phase 1 — `LOD0`/`LOD1` Cache Eviction & Upload Queue (`viewer/src/terrain.js`):** Memory-aware LRU cache (CPU + GPU bytes + chunk-count caps, pinning baseline `LOD2`) and controlled per-frame GPU upload queue (`maxUploadMs 2.7–3.0 ms`, stale upload drops) are now implemented and verified (`120–124` evictions, `61–62` clean reloads, `-40` to `-50` GPU geometries & `-50 MB` heap in long sessions).
- **Coarse Physics Surface Grid (`terrain_surface_grid.bin`):** Only `512×512` over `9×11 km` (`~18–21 m`/cell), visibly lagging behind `2 m/px` visual piste edges and far too coarse for groomed/ice/powder transitions or verified snowpark aprons.
- **Prototype Mega-Texture Ceiling (`prototypeCorridor.js`):** The `35 km²` corridor already bakes `2500×3500 px` (`2.0 m/px`) textures. Expanding naively east/west/south exceeds WebGL's guaranteed `4096×4096` texture limit on integrated GPUs.
- **Incomplete Terrain Grading (`scripts/grade_game_terrain.py`):** Hardcodes `blue: 26 m, red: 22 m, black: 18 m` instead of reading `piste_widths.json`, lacks intentional rollers/banking/side-hit shaping, and skips `pisteType == "snow_park"`.

### Procedural Character Evaluation (`viewer/src/skiing/skierModel.js`) — Extend vs. Replace?

| Requirement | Current Procedural `skierModel.js` | Gap Assessment | Verdict |
| --- | --- | --- | --- |
| **Proper skeletal rig (`SkinnedMesh`)** | None — `~42` rigid parented primitives | Cannot deform fabric, shoulders, hips, gloves, or boots seamlessly | **FAIL — Replace** |
| **Freestyle proportions & baggy volume** | Tight Swiss Alpine racer (`bib 27`) | Lacks oversized jacket/trouser silhouette, drape, and cuff folds | **FAIL — Replace** |
| **Helmet, goggles, gloves, boots & bindings** | Basic geometric shapes | No articulated boot-to-binding clip, glove fingers, or helmet/goggle PBR detail | **PARTIAL — Replace** |
| **Twin-tip skis, articulation & flex** | Parabolic flexing skis, right-handed basis | Good flex math, needs true twin-tip rocker + independent yaw/pitch/roll + flex bones | **KEEP MATH / REBUILD MESH** |
| **PBR materials & textures** | Un-textured `MeshPhongMaterial` | Missing roughness/normal detail for technical fabric, cordura cuffs, ski topsheet, lens reflection | **FAIL — Replace** |
| **Full physics-driven animation range** | Carve, pole plant, crouch, landing spring | Cannot convincingly drive grabs, tweaked spins/flips, butters, crashes, recovery, or seated lift riding | **FAIL — Replace** |
| **First-Person visibility architecture** | Rigid head obstructs eye camera | No clean toggleable head/helmet mesh group or `EyeSocket` bone framing torso/arms/skis | **FAIL — Replace** |
| **Integrated-GPU draw-call budget** | `~42` separate draw calls for 1 character | `14×` higher than target (`≤ 3` draw calls) | **FAIL — Replace** |

**Clear Architectural Recommendation:** **Do NOT extend the procedural primitive body geometry.** Preserve the proven math (`+X Right, +Y Up, -Z Forward` basis, analytical 2-bone leg IK equations, dynamic ski camber-flex calculation) and **replace the visual rig with a Blender-authored, properly rigged `THREE.SkinnedMesh` `.glb` freestyle skier** with procedural physics-driven animation and IK (plus optional authored clips for secondary motion and transitions — tricks remain player-controlled and physics-driven). Do **not** rigidly lock a 6,000–9,500 triangle cap: use provisional LOD budgets refined against actual **in-motion** visual quality and integrated-GPU frame-time benchmarks (`Intel Arc 140V`). Start authoring as a **first-class parallel workstream immediately**, keeping the existing procedural model strictly as a temporary load-failure fallback.

### Skiing Physics, Lifts, Atmosphere & Assets
- **Scalar-Heading Air Model (`viewer/src/skiing/skiPhysics.js`):** Tracks only scalar `heading` and `airPitch`. Cannot represent `isSwitch` stance (decoupling body facing from velocity vector), 3D airborne spin/flip/cork angular momentum, butter/press pitch balance, or rail/box grind spline locking.
- **Heightfield-Only Contact:** `sampleTerrain()` cannot represent overhanging kickers, elevated rails/boxes, fun-box decks, or wooden bridge lips.
- **Incomplete Obstacle Collision:** `queryTreeCollision()` only indexes the `35 km²` prototype corridor trees — trees in outer `environment.js` chunks, all `134` lift pylons, lift stations, and `2,301` buildings have **zero** collision.
- **No First-Person or Lift-Ride Camera (`viewer/src/skiing/skiCamera.js`):** `V` cycles 4 third-person presets only.
- **Placeholder Visual-Only Lifts with Modulo Teleport (`viewer/src/lifts.js`):** Carriers have no lift/slot identity, wrap instantaneously at cable endpoints with no station slowdown or bullwheel turnaround, omit surface-lift carriers (`Snowpark` platter `osm_way_462136142`), lack articulated safety bars / high-craft multi-material finishes, and lack boarding/riding/disembarking logic.
- **Disconnected Environment, VFX & Audio (`environment.js`, `skiAudio.js`):** Wind vectors, snowfall density, fog, snow condition, audio timbre, and ski grip use separate hardcoded constants instead of one shared state bus. `skiAudio.js` lacks surface-specific timbre (ice vs. powder vs. metal rail) and lift machinery/sheave sounds.
- **World Asset Quality Gaps:** Forest draws `~180–240` chunk/species calls with faceted close-range `T1` trees; raw Meshy `.fbx` lift assets lack UVs/textures and `station_alpine_gondola.glb` has fused cabins/pylon/cables; sheer *Plaine Morte* rim shows vertical DEM texture stretching; `swissBUILDINGS3D` low-pitch roofs need crisper snow-vs-slate contrast.

### Keybinding Conflict Audit (Verified from `ui.js`, `navigation.js`, `skiConfig.js`, `skiInput.js`)
- **Global (reserved, do not override):** `L` (Layers), `/` (Search), `H` (Help), `1–7` (Sector views), `Esc` (Close overlays), `F3`/`` ` `` (Ski debug).
- **Map Mode only (safe to reuse in Ski Mode):** `Q`, `E`, `Shift`.
- **Ski Mode existing:** `W/A/S/D`, Arrows, `Space`, `R`, `V`, `M`, `RMB` (free-look), `Wheel` (zoom).
- **Available conflict-free Ski Mode keys:** `Q`/`E` (grabs in air, quick switch revert tap on ground), `Shift` (butter/press modifier on ground, cork/tweak in air, `1×`/`3×` lift cruise), `F` (board/disembark lift), `C` (instant TP↔FP toggle), `Ctrl`/`X` (optional manual switch or sharp carve).

---

## 4. Missing Data & Assets

### Missing Geographic & GIS Verification Evidence (High Priority)
- **Geographically verified `7b Easy Snowpark` and `7c Snowpark` dataset (does NOT yet exist):**
  - Currently available locally: only supporting OSM records `osm_way_96044548` (unnamed `snow_park`, `2,133–2,236 m`, `13.4°`), `osm_way_462136142` (`Snowpark` platter `ref F`), `osm_way_29906609` (`7 · Merignou` blue, `2,111–2,224 m`, `9.49°`), and `osm_way_29901685` (`Mérignou` platter `ref E`), plus *Arnouva / Verdets* (`osm_way_29984993` + `4` magic carpets at `1,713–1,733 m`). Note: `way 51191977` (`FlyPark`) in raw Overpass is neighboring Anzère and properly excluded.
- **Track A Progress (2026-12-27):** [SNOWPARK_SOURCE_AUDIT.md](./SNOWPARK_SOURCE_AUDIT.md) + [scripts/verify_snowpark_gis.py](./scripts/verify_snowpark_gis.py) + [snowpark_verified_gis.json](./data/processed/tier1/snowpark_verified_gis.json) complete using local `SWISSIMAGE 2020/2023`, `swissALTI3D 2 m DTM`, `swissSURFACE3D 0.5 m DSM`, and supporting OSM. **Key discovery:** Permanent excavated halfpipe walls confirmed to **`high` confidence** inside `7c Snowpark` (`osm_way_96044548`), extending `~25 m` south past OSM boundary; `7b Easy Snowpark` corridor mapped along `7 · Merignou` at `low–medium` confidence (missing official winter piste PDF / winter orthophoto).
- **Track B Prototype Note (2026-12-27):** Blender is not installed locally. Built reproducible pure-Python glTF 2.0 `SkinnedMesh` exporter [scripts/build_freestyle_skier_glb.py](./scripts/build_freestyle_skier_glb.py) → [freestyle_skier.glb](./viewer/public/models/freestyle_skier.glb) (`28` bones, `3` skinned meshes, `3,544` tris, `373.9 KB`), wired via [skierRig.js](./viewer/src/skiing/skierRig.js) + `skierPoseContract.js`. Architecture keeps bone names clean for an optional future Blender sculpt upgrade.
    1. Official Crans-Montana piste maps explicitly distinguishing **`7b Easy Snowpark`** and **`7c Snowpark`** and their feeder lifts/runs.
    2. `SWISSIMAGE` orthophotos (`0.1–0.5 m` tiles covering the park sector; confirm whether winter-campaign imagery exists).
    3. Available **scanned historical aerial photographs** (`SWISSIMAGE HIST` / `LUBIS` — confirm date coverage & resolution before relying on them).
    4. `swissALTI3D` (`2 m` DTM) + `swissSURFACE3D` (`0.5 m` DSM) earthwork/slope profiles over the candidate zones (already available for the `35 km²` band).
    5. Recent ground-level photographs / video references (where available) documenting line layout, signage, and feature archetypes.
  - **Outputs missing:** Source-availability matrix + georeferenced LV95 inputs + reproducible `data/processed/tier1/snowpark_verified_gis.json` + QA overlay PNGs (showing boundaries, individual features, elevation, and confidence) distinguishing **confirmed geography** from **gameplay reconstruction** with per-feature provenance & confidence (`high / medium / low`). Never silently substitute inferred locations for confirmed geography.
- **Peripheral high-detail tiles outside `35 km²`:** `swissSURFACE3D`, `SWISSIMAGE`, and `swissTLM3D` are missing for West (`X < -2000`, *Chetseron* blue/red/black + *Crans-Merbé-Cry d'Er* base at `[-1791, 4, 2424]`) and East lower (`X > +3000`, *23 Aminona inferieure* & *23b Arbiche inferieure*).
- **High-resolution per-chunk surface classification grids** (`~2 m`/cell) distinguishing groomed corduroy, packed hardpack, boilerplate ice, wind-scoured crest, deep powder, verified park decks, and village apron.

### Missing Production-Quality 3D, Rigging & Audio Assets
- **Rigged Freestyle Skier `.glb` (First-Class Asset):** Blender-authored stylized-realistic baggy jacket & trousers with real deformation and volume/folds, helmet, reflective goggles, gloves, articulated ski boots, bindings, poles, twin-tip skis (`1.78 m`), full humanoid + cloth + ski-flex rig + toggleable `Head_Helmet_Goggles` mesh (`≤ 3` draw-call target; provisional triangle LOD budget tuned by in-motion quality & iGPU cost, not rigidly capped at `6–9.5k` tris).
- **Functional Lift Assets (Production Quality, Not Placeholders):** Multi-material Omega gondola cabin (dark tinted glass, ski racks, grip/hanger), detailed 6-seat bubble chair with articulated safety bar, Funitel twin-grip cabin, surface platter/T-bar carrier, single-mesh galvanized pylon with sheave trains & ladder, and clean non-fused station terminals with visible rotating bullwheels (`station_alpine_gondola.glb` from Meshy has fused cabins/pylon/cables and is **rejected**).
- **Modular Snowpark Props:** Low-poly chamfered rails (flat/down/kink/rainbow/cannon), flat/down/dance-floor boxes, buried snow-anchor footings, bamboo lip markers, safety netting, and `7b` / `7c` entrance gantries/signage.
- **Close-Range Natural & Infrastructure Assets:** Skirt-free decimated `T0/T1` hero conifer `.glb` (`< 200 m`), Valais cliff overhang `.glb`s, and minor mountain infrastructure details (snowmaking lances/hydrants, boundary ropes).
- **Optional Audio Layering Assets:** Short seamless compressed loops (or expanded Web Audio DSP) for lift drive motor hum, pylon sheave rhythmic clatter, metal rail grind ring, and icy-edge chatter.

---

## 5. Recommended Target Architecture

```mermaid
flowchart TD
    ENV["AlpineEnvironmentState Bus<br/>(wind vector, weather preset, timeOfDay,<br/>snowCondition, temp, visibility)"]
    GIS["Verified Snowpark & World GIS<br/>(7b/7c verified boundaries, entrances/exits,<br/>provenance & confidence tags)"]
    WQ["WorldQuery / FeatureCollisionRegistry<br/>(sampleTerrain LOD-exact + high-res surfaceGrid +<br/>parkFeatures SDF/splines + chunked trees +<br/>pylon/station/building colliders)"]
    SIM["SkiSimulation (120 Hz Pure JS)<br/>(Ground / Switch / Butter / Air 3D Quat /<br/>Grind Spline / Crash & Recovery / LiftRide)"]
    LIFT["LiftSystem (lifts.js + liftRideController.js)<br/>(multi-material carriers, safety bar, slowdown,<br/>bullwheel turnaround, platters, ride zones)"]
    POSE["SkierPoseController + Skinned SkierRig<br/>(baggy freestyle GLB, 28-34 bones, leg/hand IK,<br/>independent ski flex, cloth sway, FP head mask)"]
    CAM["SkiCamera (TP + True FP + Lift Ride)<br/>(EyeSocket mount, RMB free-look, damped return,<br/>FOV/shake, terrain/tree/prop clearance)"]
    VFX["Contextual VFX Bus<br/>(skiTracks, powder spray, rail sparks,<br/>dynamic snowfall, blowing drift, fog)"]
    AUD["Layered AudioEngine (Web Audio)<br/>(surface-keyed ski hiss, rail grind, wind,<br/>lift motor/sheave, landing/crash thuds)"]

    GIS --> WQ
    ENV --> SIM
    ENV --> VFX
    ENV --> AUD
    ENV --> POSE
    WQ --> SIM
    WQ --> CAM
    LIFT <--> SIM
    LIFT --> POSE
    LIFT --> CAM
    LIFT --> AUD
    SIM --> POSE
    POSE --> CAM
    SIM --> CAM
    SIM --> VFX
    SIM --> AUD
```

**Core Design Principles (Architecture Discipline):**
- Keep simulation pure (`skiPhysics.js` has zero Three.js rendering imports).
- Keep **`WorldQuery` and shared state interfaces small and clearly scoped** — pass focused plain structs (`AlpineEnvironmentState`, `WorldQuery`, `SkierState` snapshot, and `AudioEventBus`) rather than building heavy abstraction layers, service locators, or generic event frameworks.
- **Preserve working systems** unless a specific, measured technical limitation justifies changing them.
- **Single Character Architecture:** Both Third-Person AND First-Person cameras mount to and render the **exact same `SkierRig` + `SkierPoseController`** so every carve, grab, butter, crash, and chairlift ride reads consistently from either perspective.
- **Confirmed Geography vs. Gameplay Reconstruction:** `snowpark_verified_gis.json` strictly tags every zone/feature with source provenance & confidence before `parkFeatures.js` consumes it. Never silently substitute inferred locations for confirmed geography.

---

## 6. Critical Dependencies

1. **Terrain LRU eviction + draw-call budget + `WorldQuery` + `SkierPoseContract` (Phase 1)** MUST land first so all parallel tracks build against stable interfaces and safe iGPU budgets.
2. **Character, Equipment & Animation (Track B — Phase 3)** starts **immediately in parallel with Phase 2** (not postponed after physics!) so the skinned rig, `EyeSocket` FP camera, and physics-driven animation contract co-evolve with Phase 4 physics.
3. **Multi-Source GIS Snowpark Verification (`7b Easy Snowpark` & `7c Snowpark`)** in Phase 2 MUST finish and pass provenance QA **before** Phase 5 Snowpark grading/placement can begin or be accepted.
4. **Per-chunk tiled surface maps** must replace the single `2500×3500` prototype mega-texture before adding West (*Crans/Merbé/Chetseron*) or East lower (*Aminona*) high-detail data.
5. **Production lift assets (non-fused stations, multi-material carriers, single-mesh pylons) + bullwheel turnaround simulation** MUST be completed together so the lift vertical slice never ships with placeholder cabins.

---

## 7. Major Performance Risks (Integrated GPU Target)

Measured baseline (`1280×800`, headless Edge D3D11 on dev `Intel Arc 140V 16GB`):
- **Map Mode:** `176–449` draw calls, `2.2–4.1M` tris, `42–58 fps` (`16.7 ms` median, `33.4 ms` p95 on `LOD0` streaming spikes), `142–273 MB` JS heap.
- **Current Ski Mode:** **`528–637` draw calls**, **`5.7–6.8M` tris**, **`33.3–33.5 ms` (`~30 fps`)**.

Key risks if unaddressed *(treat draw-call, triangle, and cache numbers as **initial provisional budgets**, not universal quality measures — always validate actual frame times, memory, loading stalls, and GPU costs in representative gameplay scenes on the primary **`Intel Arc 140V`** benchmark)*:
1. **Draw-call inflation:** Current Ski Mode adds `~42` skier meshes + `~180–240` forest chunk/species draws + `99` terrain chunks. Integrated GPUs (`Arc 140V`, `Iris Xe`, `AMD Vega`) degrade sharply when CPU draw-submission overhead spikes.
2. **Triangle & shader cost:** `5.7–6.8M` tris/frame in Ski Mode is substantially above our initial integrated-GPU target (`~2.2M` provisional budget). **High polygon counts do NOT equal high visual quality** — silhouette clarity, weighted normals, PBR roughness contrast, and grounded pivots outperform bloated meshes (e.g., raw `117k`-tri Meshy gondola vs. `4k`-tri decimated PBR gondola).
3. **Unbounded `LOD0` RAM/VRAM growth:** Missing LRU eviction in `terrain.js` guarantees eventual GC stutters or WebGL context loss during long cross-mountain sessions. **Prefer memory-based cache budgets (CPU/GPU bytes)** alongside chunk-count safety caps so the world expands without loading the whole mountain at full detail.
4. **Texture memory & `4096` limit:** Scaling `prototypeCorridor.js`'s single `2500×3500` map will fail WebGL texture limits on older iGPUs.
5. **Overdraw from weather & spray:** Full-screen falling snow + ridge spindrift + dense powder plumes + fog layering can saturate iGPU fill rate unless particle counts, point sizes, and depth-based fades scale via quality presets.

---

## 8. Finalized Architectural Decisions & Remaining Unresolved Items

### Finalized Decisions (Locked)

| # | Area | Finalized Decision | Key Implementation Implications |
| --- | --- | --- | --- |
| 1 | **Character** | **Blender-authored, properly rigged `SkinnedMesh` GLB** with procedural physics-driven animation and IK | Preserve useful math basis, leg-IK & ski-flex equations. Do **not** rigidly enforce `6,000–9,500` tris — use provisional LOD budgets tuned by **in-motion** visual quality & iGPU perf. Baggy clothing, helmet, goggles, gloves, boots, bindings, twin-tip skis, real deformation, cloth movement & independent ski articulation required. Authored clips allowed for secondary motion/transitions; **tricks stay player-controlled & physics-driven**. Require live demonstration scenes. |
| 2 | **Snowpark Geography** | **Mandatory multi-source verification of `7b Easy Snowpark` and `7c Snowpark`** | Establish **actual source availability FIRST** (do not assume imagery exists). Use official piste maps, available `SWISSIMAGE`, historical aerial imagery where available, `swissALTI3D`, `swissSURFACE3D`, and recent ground photos/videos. OSM is **supporting evidence only**. Georeference into frozen LV95; produce QA overlays (boundaries, features, elevation, confidence); separate verified geography from reconstructed gameplay features; never silently substitute inferred locations. |
| 3 | **Crash System** | **Physics-driven stumble and controlled wipeout animations with recovery** | Brief stumble for sketchy landings; controlled wipeout + stand-up recovery for failed landings. **Defer full ragdoll physics.** |
| 4 | **Lifts** | **Real-time operation by default, optional accelerated travel as a convenience** | **Do NOT prioritize instant summit teleportation.** Natural boarding, riding, station slowdown/bullwheel transitions, and disembarking must work cleanly first; accelerated travel (e.g., `3×`) is secondary convenience only. |
| 5 | **First-Person** | **Stabilized `EyeSocket` camera with optional goggle rim (disabled by default)** | Show believable body, arms, poles, grabs, and skis. Share the **exact same underlying skier rig and simulation** as third-person. |
| 6 | **Audio** | **Hybrid Web Audio DSP + small recorded audio assets** | Zero-latency procedural DSP paired with compact contextual recordings for skiing surfaces, wind, lifts, rails, landings, and impacts. |
| 7 | **Progression** | **Defer scoring, missions, and multiplayer** | Preserve internal trick telemetry (`trickTracker.js`) for future use, audio/VFX triggers, and debug inspection only. |
| 8 | **Quality Profiles** | **Integrated-GPU-first (`integrated`, `medium`, `high`)** | **`Intel Arc 140V` is the primary development benchmark.** Define separate measurable **performance AND visual-quality gates** for all three settings; treat draw-call/tri/cache numbers as initial provisional budgets, not universal quality measures. |

### Remaining Unresolved Decisions (To Confirm Before Affected Phases)

| # | Open Question | Needed By | Options / Next Step |
| --- | --- | --- | --- |
| U1 | **Exact `7b` / `7c` imagery availability** | Phase 2 (start) | Audit which official piste maps, winter/summer `SWISSIMAGE` tiles, `SWISSIMAGE HIST` / `LUBIS` frames, and recent photo/video refs actually exist before finalizing `verify_snowpark_gis.py`. |
| U2 | **Blender character sourcing/authoring workflow** | Phase 3 (Track B) | Confirm whether `freestyle_skier.glb` is modeled/rigged fully in-house in Blender or adapted from an existing base mesh with custom baggy clothing, equipment, and rigging. |
| U3 | **Lift accelerated-travel multiplier & UI** | Phase 6 | Pick exact convenience speed (`2×` vs. `3×` vs. `4×`) and confirm whether mid-station disembarking triggers automatically or via prompt. |
| U4 | **Recorded audio asset sourcing & licensing** | Phase 7 | Confirm source (original field recordings vs. CC0/licensed library) and bundle size target for compact OGG/MP3 loops (surfaces, lift motor/sheaves, rail metal, impacts). |
| U5 | **Final lower-spec reference GPU** | Phase 8 | Identify exact secondary non-Arc integrated GPU model (e.g., `Intel Iris Xe` or `AMD Radeon 680M/780M`) for release-gate verification alongside `Arc 140V`. |

---

## 9. Recommended First Implementation Phase & Immediate Parallel Starts

**Recommended First Milestone — Phase 1 (Core Runtime Foundation), ready to begin once authorized (do NOT start automatically).** Launch **Track B (Character Rig & Equipment Design/Authoring)** and **Snowpark Source-Availability Audit (`7b` / `7c`)** as parallel planning/prep tracks alongside Phase 1.

Rationale:
- Phase 1 removes the measured runtime blockers (Ski Mode's `528–637` draw calls / `5.7–6.8M` tris, unbounded `LOD0` cache, `33.4 ms` chunk-crossing stalls, missing outer obstacle colliders) while keeping `WorldQuery` and shared state interfaces **small and clearly scoped**.
- Auditing actual `7b`/`7c` imagery availability **before** writing `verify_snowpark_gis.py` prevents designing a GIS pipeline around unconfirmed sources.
- Starting character/rig/animation authoring early ensures **in-motion** freestyle quality is never postponed behind physics.
- **Concrete Milestone 1 Deliverables:** Memory-budgeted + chunk-capped terrain LRU streaming (`terrain.js`), `qualityProfiles.js` (`integrated / medium / high` targeting `Arc 140V` first), small scoped `worldQuery.js` (terrain, surface, outer trees, pylons, stations, buildings), minimal `environmentState.js`, frozen `skierPoseContract.js`, baseline frame-time/memory/stall/GPU measurements, and the `7b/7c` source-availability audit checklist.
