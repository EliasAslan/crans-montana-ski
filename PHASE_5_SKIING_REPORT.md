# Phase 5 Completion Report — First Playable Skiing Experience

**Date:** 2026-12-27  
**World Domain:** Existing Crans-Montana `9×11 km` LV95 / EPSG:2056 terrain (`99` chunks, `35.0 km²` unified Swiss data band; zero GIS/terrain data rebuilt)  
**Production Build:** `npm --prefix viewer run build` — clean (`4.69 s`, `dist/assets/index-DbZ8NMQ2.js`)  
**Automated Gameplay Suite:** **`11/11` PASS** ([test_phase5_skiing.mjs](./scripts/test_phase5_skiing.mjs) → [phase5_test_results.json](./reports/phase_5_skiing/phase5_test_results.json))  
**Console / WebGL Errors:** **`0`**  
**Final Status:** **`READY FOR PLAYTESTING`**

---

## 1. Implemented Skiing Physics & Controls

A decoupled, deterministic, fixed-timestep (`120 Hz` accumulator with `maxFrameDt = 0.05 s`, `maxSubsteps = 8`) skiing physics engine lives in [skiPhysics.js](./viewer/src/skiing/skiPhysics.js) with zero Three.js rendering dependencies.

- **Downhill movement & momentum:** Slope-tangent gravity acceleration, surface-aware glide friction (groomed red/blue/black vs. off-piste powder), quadratic aerodynamic drag (reduced while tucking with `W`), static friction hold on gentle terrain (`< 3.5°`) so the skier stands still cleanly, and `W`/Up skate push at low speed.
- **Turning & carving:** Smooth heading response blended by speed (`turnRateLow → turnRateHigh`), auto-alignment toward travel direction when releasing steering, lateral edge-grip damping scaled by `terrain_surface_grid.bin` `edgeGrip`, momentum redirection along the skis when carving, and speed-proportional edge-scrub drag on tight high-speed turns.
- **Braking & snowplough:** Progressive speed-dependent deceleration via `S`/Down (never an instant stop), automatically transitioning into a beginner-friendly V-wedge **snowplough** below `9.5 m/s` and holding stationary at rest.
- **Jumping & landing:** Edge-triggered jump (`Space`) with `0.14 s` jump buffer, `0.10 s` coyote time, and `0.28 s` cooldown so holding `Space` mid-air never triggers accidental double jumps. Launches along a blended up + terrain-normal vector, uses gravity ballistics in air, detects touchdown reliably, projects velocity onto the landing slope, and applies sensible speed loss for hard/misaligned landings.
- **Terrain interaction & collision zones:** Exact barycentric triangle height sampling matching `buildChunkGeometry`'s quad diagonal `(b–d)` plus bilinearly interpolated packed normals (`*.n8`) from the chunk's **currently rendered LOD**. Preloads `LOD0` (`3.91 m`) around the spawn on boot, handles chunk boundaries seamlessly, supports both groomed pistes and adjacent off-piste terrain, and enforces existing `terrain_zones.json` `collisionEnabled` flags (smooth axis-sliding block at `scenery` boundaries).
- **Visual representation & lightweight feedback:** Temporary procedural skier ([skierModel.js](./viewer/src/skiing/skierModel.js)) communicating forward direction, ski orientation, turn lean, crouch/tuck/landing compression, snowplough V-wedge, and airborne flare, plus a 1-draw-call `96`-puff instanced snow spray pool for carving, braking, and landings.
- **Third-person camera:** Smooth chase camera ([skiCamera.js](./viewer/src/skiing/skiCamera.js)) blending heading and velocity yaw, slope-aware height, speed-reactive FOV (`48°–57°`), softer vertical follow during jumps/landings, and 5-point terrain footprint anti-clipping.

### Controls
| Input | Action |
| --- | --- |
| `W` / `↑` | Skate push (low speed) / Tuck accelerate (at speed) |
| `A` / `←` | Carve / Turn Left |
| `D` / `→` | Carve / Turn Right |
| `S` / `↓` | Brake / Snowplough (below `9.5 m/s`) |
| `Space` | Jump (when grounded) |
| `R` | Reset skier to active spawn point |
| `F3` / `` ` `` | Toggle dev telemetry & live physics tuning overlay |

All inputs clear cleanly on `blur`, `visibilitychange` (tab hidden), or exiting Ski Mode. Bindings live centrally in `SKI_KEYBINDINGS` inside [skiConfig.js](./viewer/src/skiing/skiConfig.js).

---

## 2. Architecture & Files Changed

### New Modules (`viewer/src/skiing/`)
- [skiConfig.js](./viewer/src/skiing/skiConfig.js) — Centralized spawn presets, keybindings, physics defaults, and camera config.
- [skiInput.js](./viewer/src/skiing/skiInput.js) — Decoupled keyboard/override input handler with edge-triggered jump/reset and focus-loss clearing.
- [skiPhysics.js](./viewer/src/skiing/skiPhysics.js) — Pure fixed-timestep skiing physics & telemetry state machine.
- [skierModel.js](./viewer/src/skiing/skierModel.js) — Temporary procedural skier rig & instanced snow spray pool.
- [skiCamera.js](./viewer/src/skiing/skiCamera.js) — Third-person chase camera with 5-point terrain anti-clipping.
- [skiDebugOverlay.js](./viewer/src/skiing/skiDebugOverlay.js) — Hidden-by-default dev telemetry overlay (`F3` / `` ` `` / `?debug=1`), spawn selector, and live tuning sliders.
- [skiController.js](./viewer/src/skiing/skiController.js) — Orchestrator bridging physics, visuals, camera, HUD, mode toggling, and `window.__CM_SKI__`.

### Existing Files Modified
- [terrain.js](./viewer/src/terrain.js) — Exact barycentric `sampleTerrain` reading the chunk's active LOD data (`rec.activeData`), returning `{ y, absElev, slopeDeg, nx, ny, nz, chunkId, lod, zone, collisionEnabled }`, plus `preloadAreaLod0(x, z, radiusM)`.
- [navigation.js](./viewer/src/navigation.js) — Added `setEnabled(bool)` / `isEnabled()` so Map Mode controls cleanly pause during Ski Mode.
- [ui.js](./viewer/src/ui.js) — Wired `#btn-ski-mode` toggle and guarded `R` / `1–7` shortcuts when skiing.
- [index.html](./viewer/index.html) — Added `#btn-ski-mode` header toggle, minimal `#ski-hud` (`km/h` + hint, `12px`), `#ski-boundary-pill`, and Skiing Mode controls in `#help-popover`.
- [main.js](./viewer/src/main.js) — Preloads `LOD0` around spawn, starts directly in Ski Mode (use `?mode=map` or click **Map View** to return to the aerial explorer), tightens Ski Mode shadow frustum (`120 m` extent, `12 m` snap, `normalBias: 0.18`), and exposes `window.__CM_SKI__`.

### Test Harness
- [test_phase5_skiing.mjs](./scripts/test_phase5_skiing.mjs) — Self-contained headless Edge D3D11 + CDP keyboard gameplay verification & screenshot capture.

---

## 3. Spawn Locations

Default spawn (`nationale_start`) uses real Crans-Montana terrain on **Piste Nationale**:
- **Coordinates (local world):** `x = -327.4 m`, `z = -381.2 m`, `heading = 1.26 rad` (`~72°` ENE)
- **Elevation / Chunk / Zone:** `2,023 m`, `c_03_05` (`LOD0`, `3.91 m` mesh spacing), `playable` (`collisionEnabled: true`)
- **Surface:** `groomed_red` (`40–71 m` wide groomed corridor)
- **Why chosen:** Flat `~3°` launch bench (lets the player stand still cleanly), immediately rolling over into `12°–23°` carving pitches, natural jump rollers, adjacent off-piste powder and conifers, flatter glide sections, and the `c_03_05 → c_03_04` (`z = 0`) chunk boundary downstream.

Additional dev-selectable spawns in `SKI_SPAWNS`: `nationale_steep` (`-148.7, -287.5`, `1,964 m`, immediate `17.7°` pitch) and `cry_der_top` (`-972.5, -566.1`, `2,258 m` summit pad).

---

## 4. Key Physics Parameters (`DEFAULT_SKI_PHYSICS`)

| Parameter | Value | Purpose |
| --- | ---: | --- |
| `fixedDt` | `1 / 120 s` | Deterministic simulation step decoupled from render FPS |
| `gravity` | `10.8 m/s²` | Tuned alpine downhill acceleration (feels brisk yet controllable) |
| `staticFrictionAngleDeg` | `3.5°` | Keeps skier stationary on flat launch benches without creep |
| `baseGlideFriction` | `0.042` | Baseline longitudinal snow glide resistance |
| `offPisteDragMultiplier` | `1.38` | Extra drag when leaving groomed corduroy into off-piste snow |
| `airDragCoeff` | `0.0082` | Caps cruising speeds naturally (`~50–70 km/h` carving, `~85+` tucked) |
| `maxSpeed` | `28.0 m/s` | Hard safety ceiling (`~100 km/h`) |
| `turnRateLow` / `turnRateHigh` | `2.55 / 1.80 rad/s` | Nimble low-speed pivots, stable high-speed carving arcs |
| `carveGripBase` | `9.2` | Lateral edge grip redirecting momentum smoothly into turns |
| `carveRedirectFactor` | `0.62` | Share of lateral energy preserved as forward carve momentum |
| `carveSpeedLossCoeff` | `0.72` | Speed scrubbed by tight high-speed carving turns |
| `brakeDecel` / `brakeSpeedCoeff` | `12.0 / 0.30` | Progressive braking control from high speed |
| `snowploughSpeedThreshold` | `9.5 m/s` | Speed below which braking engages visual snowplough V-wedge |
| `jumpSpeed` | `6.2 m/s` | Natural alpine airtime along blended up + normal vector |
| `groundStickDist` | `0.45 m` | Prevents accidental micro-hopping while allowing crest launches |

---

## 5. Automated Gameplay Test Results (`11/11` PASS)

Run via `node scripts/test_phase5_skiing.mjs` (`1280×800`, Headless Edge D3D11, real CDP keyboard events):

| # | Test | Result | Key Measured Metrics |
| --- | --- | --- | --- |
| 1 | Standing still at default spawn | **PASS** | `0.0 km/h`, `idle`, `grounded`, `clearance: 0.000 m`, `c_03_05 LOD0`, `2,023 m`, `3.0°` |
| 2 | Accelerating downhill under gravity | **PASS** | `54.2 km/h`, `16.2°` slope, `11.9 m` vertical drop, `clearance: 0.000 m` |
| 3 | Turning left & right (heading + velocity) | **PASS** | Left: `dHdg +95.4°`, `dVel +80.8°`, `lean -0.48`; Right: `dHdg -100.1°`, `dVel -70.3°`, `lean +0.45` (`42.8 km/h`) |
| 4 | Linking consecutive carving turns | **PASS** | Turn speeds `[44.6, 53.6, 64.7, 62.8] km/h`, grounded throughout |
| 5 | Progressive braking & snowplough | **PASS** | `48.4 → 31.1 km/h` (`snowplough`, spray `0.49`) → `0.0 km/h` (`idle`) |
| 6 | Traversing across slope | **PASS** | `dx: 13.5 m`, `dz: 2.0 m`, `slip: -0.3°`, `33.7 km/h` on `17.4°` slope |
| 7 | Momentum retention on flatter terrain | **PASS** | `35.4 km/h` (`9.5°`) → `40.3 km/h` (`11.2°`), smooth roll |
| 8 | Leaving piste & skiing off-piste | **PASS** | `groomed_red → offpiste_snow` (`Off-piste snow`), `49.8 km/h`, `27.0 m` |
| 9 | Jump, no double-jump & reliable landing | **PASS** | `air1Clearance: 1.93 m`, `Vy: 2.33 → -5.87` (no double jump), landed `clearance: 0.000 m`, `impact: 8.12`, `42.3 km/h` |
| 10 | Crossing terrain chunk boundary | **PASS** | `c_03_05 → c_03_04` (`z: -24.0 → +4.9`), `LOD0`, `clearance: 0.000 m`, `51.7 km/h` |
| 11 | Scenery boundary, blur, `R` reset, toggle & FPS | **PASS** | `boundaryBlocked: true` at `x = 3000`, `blur: accelerating → gliding`, `R` reset `6.3 → 0.10 m`, `0` console errors |

**Performance:** Locked at **`16.7 ms` median (`58.2 avg fps`, `p95: 17.2 ms`)** in steady-state run; headless D3D11 occasionally drops to a `33.3 ms` vsync step (`37.5 fps` on final automated run). Scene: `528` draw calls, `5.79M` tris, `198.9–222.2 MB` JS heap, `LOD: { 0: 7, 1: 19, 2: 41, 3: 32 }`, **zero `LOD0/LOD1` on `scenery` chunks**.

---

## 6. Known Limitations

1. **No obstacle collision yet:** Phase 5 focuses strictly on terrain interaction & collision zones (`playable`/`explorable`/`restricted` vs. `scenery`); trees, lift pylons, and buildings do not collide with the skier yet.
2. **Pre-existing world visual quirks visible at skier height:** Close-range `T1` conifers remain low-segment faceted silhouettes, and two tiny distant trees float slightly on the steep far wall visible from off-piste (`06_offpiste_skiing.png`).
3. **Skier shadow crispness:** Under `1536×1536` `PCFSoftShadowMap` from a distant directional sun, the thin temporary skier silhouette casts a soft/subtle shadow; adding a lightweight grounded blob contact shadow decal would sharpen ground-readability further.
4. **Coarse surface grid resolution:** `terrain_surface_grid.bin` (`512×512` over `9×11 km`) gives ~18–21 m per cell, so piste-to-off-piste drag transitions lag slightly compared to the high-res terrain shader mask.
5. **Pre-existing Three.js console warnings:** `BufferGeometry.toNonIndexed()` warnings originate from existing world asset builders (unrelated to Phase 5; `0` errors).

---

## 7. Gameplay Screenshots (`reports/phase_5_skiing/`)

- [01_spawn_standing.png](./reports/phase_5_skiing/01_spawn_standing.png) — Spawn on Piste Nationale launch bench (`0 km/h`, `2,023 m`, `LOD0`).
- [02_accelerating_downhill.png](./reports/phase_5_skiing/02_accelerating_downhill.png) — Gravity acceleration onto the main pitch (`54 km/h`).
- [03_carving_turn.png](./reports/phase_5_skiing/03_carving_turn.png) — Left carve lean past Valais chalet & red piste marker (`46 km/h`).
- [04_linked_turns.png](./reports/phase_5_skiing/04_linked_turns.png) — Linked carve with snow spray roost (`65 km/h`).
- [05_braking_spray.png](./reports/phase_5_skiing/05_braking_spray.png) — Progressive snowplough braking plume (`27 km/h`).
- [06_offpiste_skiing.png](./reports/phase_5_skiing/06_offpiste_skiing.png) — Off-piste powder descent beneath chairlift cable (`50 km/h`).
- [07_jump_airborne.png](./reports/phase_5_skiing/07_jump_airborne.png) — Mid-air jump above Piste Nationale (`41 km/h`, arms flared).
- [08_landing_dev_telemetry.png](./reports/phase_5_skiing/08_landing_dev_telemetry.png) — Landed state with unobtrusive `F3` dev telemetry overlay open.
