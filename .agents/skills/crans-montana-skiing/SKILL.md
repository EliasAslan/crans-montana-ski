---
name: crans-montana-skiing
description: Project-specific guide for developing, tuning, rigging, and testing the Crans-Montana Three.js skiing game (viewer/src/skiing/). Use when modifying ski carving/edge physics, friction/snow conditions, jumps, freestyle spins/flips/grabs/butters, landing quality, skier IK rig alignment, chase/FP cameras, carved tracks/spray VFX, snowpark rails/kickers, or skiing regression tests.
---

# Crans-Montana Skiing Engineering Guide

Anchored directly to the existing pure-JS, fixed-timestep skiing engine in `viewer/src/skiing/`. Do **not** introduce a competing physics engine (e.g., Rapier/Jolt) or duplicate state outside `skiPhysics.js` and `skierPoseContract.js`.

## 1. Architecture & Coordinate Invariants

| Module | Ownership | Rule |
| --- | --- | --- |
| `viewer/src/skiing/skiConfig.js` | Centralized `SKI_SPAWNS`, `SKI_KEYBINDINGS`, `DEFAULT_SKI_PHYSICS`, `SKI_CAMERA_PRESETS`, `DEFAULT_SKI_CAMERA` | Put all tunable constants here; no scattered magic numbers. |
| `viewer/src/skiing/skiInput.js` | Keyboard/override intents, edge-triggered jump/reset, blur clearing | Clear inputs on `blur`, `visibilitychange`, and exiting Ski Mode. |
| `viewer/src/skiing/skiPhysics.js` | Deterministic `120 Hz` fixed-timestep simulation (`maxFrameDt = 0.05 s`, `maxSubsteps = 8`) | **Zero Three.js rendering dependencies.** Zero per-step heap allocations (use scratch objects). |
| `viewer/src/skiing/skierPoseContract.js` | Renderer-independent pose snapshot (`SKIER_POSE_SCHEMA_VERSION = "1.0.0"`) | Single bridge from physics to character rig, tracks, audio, and future park/lift states. |
| `viewer/src/skiing/skierRig.js` | Analytical 2-bone leg IK driving `viewer/public/models/freestyle_skier.glb` v3 (28 bones) | Preserve boot/ski ground contact and zero clipping during carving, crouch, and butter pivots. |
| `viewer/src/skiing/skierModel.js` | Procedural fallback skier & `720`-pt instanced powder spray pool | Keep spray pooled; avoid per-frame allocations. |
| `viewer/src/skiing/skiCamera.js` | Chase (`Default`/`Close`/`Wide`/`Front`), RMB free-look, scroll zoom (`2.3–16 m`), `First Person` `EyeSocket` | Enforce 5-point terrain clearance & tree clearance (`1.25 m`); return smoothly after RMB release. |
| `viewer/src/skiing/skiTracks.js` | 3-strip carved track ribbon using `addUpdateRange` | Drive strip width/depth from `edgeAngle`, `skid`, and `grounded`. |
| `viewer/src/skiing/skiAudio.js` | Procedural Web Audio snow/wind synth (`M` mute) | Event-driven impacts + continuous edge/speed modulation. |
| `viewer/src/skiing/skiDebugOverlay.js` | Hidden-by-default telemetry (`F3` / `` ` `` / `?debug=1`), spawn selector, live sliders | Keep live tuning wired to `createSkiConfig()`. |
| `viewer/src/skiing/skiController.js` | Orchestrator + `window.__CM_SKI__` test/diagnostic handle | Expose read-only state cleanly for automated CDP tests. |

**World coordinate conventions (`config/world_coords.json`):**
- Right-handed Y-up local metric frame: `+X` = East, `+Y` = Up, `+Z` = South.
- `heading = 0` faces `+Z` (South). Left (`steer = -1`) increases heading toward `+X`; Right (`steer = +1`) decreases heading toward `-X`.
- Always sample terrain via `sampleTerrain(x, z, out)` from `viewer/src/terrain.js` (exact barycentric triangle height matching the active rendered LOD quad diagonal `(b–d)`).

## 2. Ski Dynamics & Carving Physics

Model alpine carving as a coupled **sidecut-geometry + snow-shear-limit** system (grounded in LeMaster/Morawetz ideal carving & Komissarov `arXiv:1812.02539`):

- **Ideal carving radius:** When a ski of sidecut radius `sidecutRadius` (`23.0 m`) is rolled to edge angle $\theta$, effective arc radius tightens toward $r \approx R \cos(\theta)$.
- **Lateral grip vs. skid transition:** Keep clean rail carving while lateral force stays below `edgeGripMaxLatAccel` (`22.5 m/s²`) scaled by surface `edgeGrip` from `terrain_surface_grid.bin`. Exceeding the limit transitions smoothly into `skid` (carved energy kept: `carveEnergyKeepClean = 0.96` vs. `carveEnergyKeepSkid = 0.68`).
- **Progressive edge response:** Separate `edgeBuildRate` (`5.2`), `edgeSwitchRate` (`8.0` for snappy transition unweighting), and `edgeReleaseRate` (`5.4`). Preserve flowing S-turn rhythm rather than instant heading snaps.
- **Braking, hockey stop & snowplough:** High-speed `S`/Down pivots into a sideways hockey stop (`hockeyStopAngle = 1.24 rad`, `hockeyStopSkidDecel = 11.5`); below `snowploughSpeedThreshold` (`7.5 m/s`), smoothly blend into a V-wedge snowplough and hold cleanly stationary on `< 3.5°` benches (`staticFrictionAngleDeg`).
- **Terrain & snow conditions:** Keep `offPisteDragMultiplier` (`1.32`) and surface-driven `edgeGrip` visibly and physically distinct between groomed pistes and off-piste powder. Check chunk-border continuity (`c_03_05 → c_03_04`) and `scenery` boundary sliding (`collisionEnabled: false`).

## 3. Jumping, Aerial Freestyle & Landing Quality

- **Hold-to-load / release-to-pop (`Space`):** Preserve `jumpBufferSec` (`0.14 s`), `coyoteTimeSec` (`0.10 s`), `jumpCooldownSec` (`0.28 s`), and `groundStickDist` (`0.45 m`) so holding `Space` mid-air never double-jumps and natural rollers launch ballistically above `crestLaunchMinSpeed` (`8.5 m/s`).
- **No accidental flips:** Normal `W + Space` jumps must keep pitch stabilized (zero unintended flips). Intentional flips require `Shift + W/S` (`airFlipSpeedDeg = 330°/s`).
- **Spins & grabs:** `A/D` spins (`airSpinSpeedDeg = 340°/s`) with `airSpinAccelRate` / `airSpinBrakeRate` and gentle landing `airSpotAssistDeg` (`38°`). Grabs (`E`) boost spin/flip rate (`airSpinGrabBoost = 1.26`, `airFlipGrabBoost = 1.24`) as a conservation-of-angular-momentum cue (tucking lowers moment of inertia $I$, increasing $\omega$ for fixed $\vec{L}$).
- **Future off-axis tricks (corks/rodeos/bios):** Reference the **Yeadon twisting somersault model** (`Milllr/axis-visualizer`): keep total angular momentum vector fixed in air and express tilt/precession rather than naively summing independent Euler degrees.
- **Butters & switch stance:** `Shift + W/S` on snow pivots around tip/tail contact points (`butterMaxPitch = 0.36 rad`, `butterDragMultiplier = 1.18`) with zero ski clipping. `Q` toggles switch stance (`switchEdgeMultiplier = 0.92`).
- **Landing quality & wipeouts:** Project velocity onto the landing slope normal at touchdown. Classify impact against `heavyLandingImpact` (`9.5`) and `roughLandingImpact` (`14.5`), drive harmonic compression (`landingCompressionScale = 0.11`), penalize misaligned yaw (`landingMisalignPenalty = 0.18`), and trigger wipeout recovery beyond `wipeoutSpinErrDeg` (`65°`) / `wipeoutFlipErrDeg` (`70°`) when `airTime >= 0.25 s`.

## 4. Character Rig, Camera & Game Feel

- **Skier IK & contact:** Read all visual state from `skierPoseContract.js` (never reach directly into private physics variables). Align both skis independently (`skis.left/right.{roll,pitch,yaw,flex}`) to the local terrain normal. Keep `First Person` `EyeSocket` completely unobstructed by head/goggle meshes.
- **Camera feel:** Match speed-reactive FOV (`58°–68°` default, `68°–78°` FP), subtle carve roll (`carveRollAmount = 0.045`, clamped at `0.055 rad`), landing dip (`landingDipScale = 0.032`), and softer airborne vertical follow (`airYFollowRate = 5.8`). Never clip below terrain (`minTerrainClearance = 1.15 m`).
- **Audio-visual sync:** Trigger spray burst, landing thud, and track indentation on the exact frame `justLanded` / `justJumped` / `justHitTree` fires.

## 5. Upcoming Snowpark (`7b`/`7c`) Integration Checklist

The `skierPoseContract.js` already reserves `tricks.grindSplineId` and `tricks.grindBalance`. When adding kickers, boxes, and rails:
- Derive kicker lip launch angle strictly from the feature's spline tangent so ballistic arcs clear the knuckle and hit the downward landing transition.
- Lock ski Y/heading to the rail spline during grind contact, drive lateral balance via `A/D`, and allow clean `Space` pop-off.
- Keep all park collision queries pure-JS inside `skiPhysics.js` (no Three.js mesh raycasts in the 120 Hz loop).

## 6. Debugging & Repeatable Verification

1. **Live tuning:** Press `F3` (or append `?debug=1`) to inspect speed, slope, edge angle, skid, ground clearance, chunk ID, LOD, and tweak sliders live.
2. **Automated suite:** Run `node scripts/test_phase5_skiing.mjs` (Headless Edge D3D11 + CDP real keyboard inputs) after any physics/camera/rig change; verify `0` console/WebGL errors.
3. **Mandatory invariants to verify:**
   - Standing still on `nationale_start` (`3.0°` bench): `0.0 km/h`, `clearance: 0.000 m`.
   - Linked left/right carving turns stay grounded with opposite `edge`/`lean` signs.
   - Jump (`Space`): single launch, no double-jump on hold, clean `clearance: 0.000 m` on landing.
   - Normal `W + Space` jump: zero accidental flip.
   - Intentional `Shift + W/S` flip & `A/D` spin land cleanly or wipeout predictably.
   - Chunk boundary (`c_03_05 → c_03_04`) & `scenery` boundary slide without tunneling or falling through terrain.
   - `window.blur` clears held keys; `R` resets position, velocity, tricks, and timers cleanly.

## 7. Reference Literature & Codebases

- **LeMaster / Morawetz** — *Physics of skiing: the ideal-carving equation and its applications* (Can. J. Phys., 2004).
- **Komissarov** — *Modelling of carving turns in alpine skiing* (`arXiv:1812.02539`).
- **Milllr/axis-visualizer** — Open-source Yeadon twisting somersault model for off-axis freestyle rotations.
- **sloth-os/3D-Ski (Fallline)** — Browser Three.js ski/snowboard movement study & PSIA-AASI carving/edge biomechanics.
- **mechmotum/skijumpdesign** — Open-source Python jump-trajectory & landing-hill dynamics tool.
