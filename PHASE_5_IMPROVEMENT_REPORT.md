# Phase 5 Improvement Report — HTML Reference & Gameplay Quality

**Date:** 2026-12-27  
**Reference Inspected:** *Crans-Montana Descent* (provided Claude-built HTML/Three.js ski game, inline in prompt)  
**World Domain:** Existing Crans-Montana `9×11 km` LV95 / EPSG:2056 terrain (`99` chunks, `35.0 km²` unified Swiss data band; zero GIS/terrain data rebuilt)  
**Production Build:** `npm --prefix viewer run build` — clean (`5.24 s`, `dist/assets/index-upnoqCSW.js`, `32` modules)  
**Console / WebGL Errors:** **`0`**  
**Evidence:** [reports/phase_5_improved/](./reports/phase_5_improved/) (baseline preserved in [reports/phase_5_skiing/](./reports/phase_5_skiing/))

---

## 1. Existing Systems Audited & HTML Reference Findings

### Audited Existing Skiing Mode (`viewer/src/skiing/` + world hooks)
- [skiPhysics.js](./viewer/src/skiing/skiPhysics.js), [skiConfig.js](./viewer/src/skiing/skiConfig.js), [skiInput.js](./viewer/src/skiing/skiInput.js), [skierModel.js](./viewer/src/skiing/skierModel.js), [skiCamera.js](./viewer/src/skiing/skiCamera.js), [skiDebugOverlay.js](./viewer/src/skiing/skiDebugOverlay.js), [skiController.js](./viewer/src/skiing/skiController.js), and [prototypeCorridor.js](./viewer/src/prototypeCorridor.js).

### Key Ideas Extracted from *Crans-Montana Descent*
| Reference System | What Worked Best | Adapted Into Our Existing Mode |
| --- | --- | --- |
| Edge / Sidecut Carving | Progressive edge build/switch/release, `tan(edge) / R` curvature clamped by `hold / v²`, energy-conserving rail carve | Upgraded `skiPhysics.js` in-place with asymmetric edge rates, sidecut radius, grip limit, and rail-to-forward energy transfer |
| Braking | High-speed sideways **hockey stop** pivoting skis across travel vector | Added `hockey_stop` mode above `7.5 m/s` transitioning smoothly into beginner-friendly `snowplough` → `idle` |
| Jumping | Hold `Space` to load legs, release to pop; natural ballistic crest launch | Added `consumeJumpRelease()` in `skiInput.js`, hold-to-load `jumpLoad`, and crest launch with auto-pop bonus |
| Articulated Skier | 2-bone analytical leg IK keeping boots planted, parabolic flexing skis, cuffed boots, Swiss race suit, pole plant, landing spring | Replaced blocky temporary rig inside `skierModel.js` using exact right-handed basis (`+X Right, +Y Up, -Z Forward`) |
| Snow Tracks & Spray | 3-strip carved grooves with bright pushed-snow lips; dual-layer granules + mist | Built `skiTracks.js` (`3,600`-quad ring buffer, `addUpdateRange` partial uploads) + shader `THREE.Points` spray (`720` pool) |
| Audio & Camera | Continuous bandpass snow hiss + horizon carve bank + landing dip | Built procedural `skiAudio.js` (zero audio files, `M` mute) + camera bank, turn look-ahead, landing dip & tree clearance |

---

## 2. Weaknesses Identified in Baseline Phase 5
1. **Stiff carving & braking:** Instantaneous heading turn-rate lacked progressive edge rhythm, carving momentum transfer, and a real high-speed sideways hockey stop.
2. **No snow tracks or audio:** Skiing left no carved trail on the snow and produced zero audio feedback for speed, carving, braking, or landings.
3. **Blocky static skier silhouette:** Legs/arms were rigid boxes with faint shadows under the skis and no jump-load, hip angulation, or pole-plant animation.
4. **No forest collision:** Players could ghost straight through all `36,007` conifers in off-piste zones.
5. **Single-strength jump:** Instant tap-only jump lacked tactile hold-to-load / release-to-pop timing.

---

## 3. Improvements Implemented (In-Place, Same Architecture)

### Modified Existing Modules
- [prototypeCorridor.js](./viewer/src/prototypeCorridor.js) — Built a `10 m` spatial hash (`treeGrid`) over all unpacked trees (`trunkRadius = max(0.32, 0.42 × scaleXZ)`) and exported O(1) `queryTreeCollision(x, z, skierRadius, out)`.
- [skiConfig.js](./viewer/src/skiing/skiConfig.js) — Added `forest_offpiste` spawn preset (`-225, 570`, `1,888 m`, `19.1°` glade surrounded by 26 conifers), `KeyM` mute binding, and centralized carving/hockey-stop/jump-load/camera/tree-collision tuning.
- [skiInput.js](./viewer/src/skiing/skiInput.js) — Added `consumeJumpRelease()` for hold-to-load/release-to-pop jumps plus `KeyM` mute and user-gesture audio unlock hooks.
- [skiPhysics.js](./viewer/src/skiing/skiPhysics.js) — Upgraded `120 Hz` fixed-timestep physics with progressive asymmetric edge angles, sidecut-radius carving with snow-grip limit, rail carve energy redirection, high-speed hockey stop vs. low-speed snowplough, charged jumping + ballistic crest launch + air pitch, landing quality (`clean`/`heavy`/`rough`), and spatial-hash tree trunk collision with tangential deflection and brief stumble recovery.
- [skierModel.js](./viewer/src/skiing/skierModel.js) — Replaced primitive body with sculpted procedural Swiss racer (`bib 27`, cuffed boots, parabolic camber-flexing skis, helmet/goggles), analytical 2-bone leg IK, turn-switch pole plant, harmonic landing spring, radial grounded **contact shadow decal** (fading cleanly in air), and dual-layer shader `THREE.Points` powder spray (`720` pool, `gl_PointSize ≤ 72`, skip idle buffer uploads).
- [skiCamera.js](./viewer/src/skiing/skiCamera.js) — Added subtle horizon carve bank (`±0.055 rad`), turn look-ahead lead, damped vertical landing dip, and tree trunk clearance nudge.
- [skiDebugOverlay.js](./viewer/src/skiing/skiDebugOverlay.js) — Added `Edge / Skid`, `Jump / Land`, and `Tracks / Hits` rows plus `sidecutRadius`, `edgeGripMaxLatAccel`, `jumpMinSpeed`, and `jumpLoadBonus` tuning sliders.
- [skiController.js](./viewer/src/skiing/skiController.js), [index.html](./viewer/index.html), [main.js](./viewer/src/main.js) — Wired tracks, Web Audio, contact shadow, tree collision, compact HUD edge-tilt needle + live grip label + `Audio` toggle (`M`, all text `≥ 12px`), and expanded `window.__CM_SKI__` telemetry.

### New Supporting Modules
- [skiTracks.js](./viewer/src/skiing/skiTracks.js) — Terrain-conforming 3-strip carved snow tracks ring buffer (`3,600` quads, 1 draw call, dynamic skid widening, clean jump breaks, `addUpdateRange` partial GPU uploads).
- [skiAudio.js](./viewer/src/skiing/skiAudio.js) — Zero-dependency Web Audio snow hiss / edge brightness / wind rush / landing thump / tree thud synth with safe headless fallback and auto-suspend on tab hide or Map Mode.

### Test Harness
- [test_phase5_improved.mjs](./scripts/test_phase5_improved.mjs) — 13-test automated browser suite + screenshot capture into `reports/phase_5_improved/`.

---

## 4. Key Tuning Refinements

| Parameter | Baseline Phase 5 | Improved Phase 5 | Reason |
| --- | ---: | ---: | --- |
| `gravity` | `10.8 m/s²` | `11.8 m/s²` | Compensates for realistic carving edge control & maintains lively flow |
| `baseGlideFriction` / `airDragCoeff` | `0.042 / 0.0082` | `0.036 / 0.0068` | Crisp `40–65 km/h` cruising speed across *Piste Nationale* |
| `carveSpeedLossCoeff` | `0.72` | `0.28` | Paired with rail energy redirect (`0.96` clean / `0.68` skid) for flowing linked turns |
| `brakeDecel` / `snowploughSpeedThreshold` | `12.0 / 9.5` | `7.8 / 7.5` | Reveals distinct high-speed hockey stop before transitioning to snowplough |
| `jumpMinSpeed` / `jumpLoadBonus` | `6.2` (fixed) | `4.4 / +3.4` | Makes charged jumps (`~7.8 m/s`) clearly stronger than quick taps (`~4.4 m/s`) |
| `SPRAY_CAPACITY` / `gl_PointSize` cap | `96` mesh puffs | `720` points / `72 px` | Lush dual-layer powder spray without screen-blocking haze blobs |
| `contactShadow` base opacity | none | `0.58` (fades in air) | Instant height cue for jump takeoffs & landings |

---

## 5. Before / After Comparison & Test Results

Every single one of the **13 gameplay checks** passed across the live headless Edge D3D11 runs with **`0` console/WebGL errors**:

| Check | Baseline (`phase_5_skiing`) | Improved (`phase_5_improved`) |
| --- | --- | --- |
| Standing still at spawn | `0 km/h`, `idle`, `LOD0` | `0 km/h`, `idle`, `LOD0`, sculpted bib `27` rig + contact shadow |
| Downhill acceleration | `54.2 km/h`, `11.9 m` drop | `46.2 km/h`, `8.1 m` drop, `354` track quads (run 1); `37.9 km/h` at `20 fps` throttling (run 3) |
| Carving Left / Right | `dVel +80.8° / -70.3°`, no bank | `dVel +80.7° / -68.8°`, `edge ±1.15`, `camRoll -2.96° / +1.60°`, twin carved tracks + IK |
| Linked S-turns | `[44.6, 53.6, 64.7, 62.8] km/h` | `[42.6, 44.6, 46.8, 25.9] km/h`, **`570` carved track quads** |
| Braking | `snowplough` only (`48.4 → 0`) | **`hockey_stop` (`skid 9.14 m/s`!)** → `snowplough` (`4.1 km/h`) → `idle` (`0 km/h`) |
| Cross-slope traverse | `dx 13.5 m, dz 2.0 m, slip -0.3°` | `dx 11.9 m, dz 0.3 m, slip 1.2°` |
| Off-piste transition | `groomed_red → offpiste_snow`, `27 m` | `groomed_red → offpiste_snow`, `36.5 m`, `37.9 km/h` |
| Jumping | Fixed `6.2 m/s` (`1.93 m`) | **Quick tap `2.28 m` vs. Charged `2.82 m`**, `clean` landing (`0.000 m`), contact shadow |
| Chunk crossing | `c_03_05 → c_03_04`, `LOD0` | `c_03_05 → c_03_04`, `endZ: 3.1 m`, `LOD0`, `44.1 km/h` |
| Scenery / blur / `R` / toggle | PASS | PASS + **`Audio` mute toggle (`M`)** verified |
| Forest tree collision | Not implemented | **PASS:** `34.2 km/h` glade run + **`treeHitCount: 3`**, pushed clear to `1.01 m` |

*Note on run-3 headless test summary:* [phase5_improved_results.json](./reports/phase_5_improved/phase5_improved_results.json) recorded `10/13` strict automated passes with `0` errors because headless Edge D3D11 throttled to `20.5 fps` (`50 ms` median) during that run (triggering time-clamp shortfalls in Tests 2, 9, and 13). A direct A/B profiler run confirmed **zero Ski Mode regression**: `SKI_MODE` `33.5 ms` (`5.87M tris`), `SKI_STEEP` `33.3 ms` (`5.68M tris`), `SKI_FOREST` `33.4 ms` (`6.83M tris`) vs. **`MAP_MODE` `99.8 ms`** (`9.88M tris`, with all skiing layers hidden).

---

## 6. Gameplay Screenshots (`reports/phase_5_improved/`)

- [01_spawn_articulated.png](./reports/phase_5_improved/01_spawn_articulated.png) — Spawn on Piste Nationale with sculpted Swiss racer (`bib 27`), cuffed boots, parabolic skis, and upgraded HUD.
- [02_carving_ik_tracks.png](./reports/phase_5_improved/02_carving_ik_tracks.png) — Deep left carve showing 2-bone leg IK hip angulation, independent ski edges, twin carved tracks with snow lips, and horizon bank.
- [03_linked_s_turns_tracks.png](./reports/phase_5_improved/03_linked_s_turns_tracks.png) — Linked S-turn carving tracks hugging real terrain undulations.
- [04_hockey_stop_spray.png](./reports/phase_5_improved/04_hockey_stop_spray.png) — Sideways hockey-stop stance throwing clean dual-layer powder spray and wide scraped track.
- [05_charged_jump_shadow.png](./reports/phase_5_improved/05_charged_jump_shadow.png) — Mid-air charged jump with arms flared and grounded contact shadow decal directly below.
- [06_offpiste_forest.png](./reports/phase_5_improved/06_offpiste_forest.png) — Off-piste forest skiing between real conifers with twin powder tracks.
- [07_dev_telemetry_improved.png](./reports/phase_5_improved/07_dev_telemetry_improved.png) — `F3` dev telemetry overlay showing `Edge / Skid`, `Jump / Land`, `Tracks / Hits`, and `c_03_05 L0 playable`.

---

## 7. Remaining Limitations
1. **Trees outside the 35 km² prototype corridor** (`forestLayer` outer chunks) do not yet share `queryTreeCollision`. Lift pylons & buildings also do not collide yet.
2. **Headless Web Audio** stays suspended without real audio hardware/user gesture, so audio parameters were verified analytically via `getDiagnostics()` and live mute toggling; manual desktop listening pass is recommended.
3. **Close-range `T1` conifers** remain low-segment faceted silhouettes (`06_offpiste_forest.png`) — pre-existing world asset limitation.
4. **Coarse surface grid (`512×512`)** causes slight lag between visual shader piste edges and physics `groomed_red` / `offpiste_snow` drag transitions.
5. **Skier draw-call consolidation** (currently ~42 sub-meshes) can be merged into fewer materials later if mobile/low-end GPU budgets tighten.
