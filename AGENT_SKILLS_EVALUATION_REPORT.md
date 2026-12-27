# Agent Skills Research, Evaluation & Installation Report

**Date:** 2026-12-27  
**Project:** Crans-Montana Ski (`viewer/`, Three.js `^0.172.0` `WebGLRenderer`, Vite `^6.0.0`, pure ES modules JS, Python `uv` GIS pipeline, optional Blender GLB hero pipeline)  
**Scope:** Research, evaluate, and install project-level Antigravity skills in `.agents/skills/` without modifying existing game implementation.

---

## 1. Project Technical Baseline (Verified from Source)

- **Rendering:** Three.js `0.172.0` `WebGLRenderer` (`ACESFilmicToneMapping`, `PCFSoftShadowMap`, procedural PMREM sky env maps). **No WebGPU/TSL, no React, no TypeScript.**
- **World & Terrain:** `9×11 km` LV95 (`EPSG:2056`) real DEM (`swissALTI3D` 2 m → 99 chunks, LOD0–LOD3 with hysteresis), `35.0 km²` unified band (`swissSURFACE3D` 0.5 m DSM + `SWISSIMAGE` 2 m + `swissTLM3D Forest`). Exact barycentric terrain sampling matching rendered LOD quad diagonal `(b–d)`.
- **Forest:** `62` populated `1×1 km` chunked `InstancedMesh` pools (`36,007` trees), 3-tier LOD (`T1 < 520 m`, `T2 520–1400 m`, `T3` cross-billboard impostors), `10 m` spatial-hash trunk collision.
- **Skiing Engine (`viewer/src/skiing/`):** Pure `120 Hz` fixed-timestep simulation (`skiPhysics.js`, zero Three.js deps), `skierPoseContract.js` bridge, analytical 2-bone leg IK (`skierRig.js`) driving `freestyle_skier.glb` v3 (28 bones, 9,808 tris), `skiCamera.js` (preset/RMB/FP `EyeSocket`), `skiTracks.js` (`addUpdateRange`), `720`-pt spray pool, Web Audio synth (`skiAudio.js`), `skiDebugOverlay.js`.
- **Known Constraints:** Terrain LOD streaming spikes (`33.4 ms` p95), draw calls (`250–528`), uncompressed payloads (`terrain_macro.png` 7.26 MB, `swissbuildings3d_expanded.bin` 8.11 MB), shadow redraw sensitivity, upcoming **Snowpark (`7b`/`7c`)** milestone. Blender binary is **not** currently on `PATH`.

---

## 2. Evaluation of the Four Target Repositories

| Repository | Last Commit | Skills Count | Verdict | Technical Rationale & Limitations |
| --- | --- | ---: | --- | --- |
| [`majidmanzarpour/threejs-game-skills`](https://github.com/majidmanzarpour/threejs-game-skills) | 2026-12-10 | 10 | **Partial Install (1/10)** | Strong progressive-disclosure design. Installed **`threejs-debug-profiler`** (3 files; practical WebGL/HDR/GLB triage playbook). Rejected `threejs-gameplay-systems` (scaffolds TS+Rapier, conflicts with pure `120 Hz` engine), `threejs-aaa-graphics-builder` (targets `three ^0.184`, overlaps with `awesome-graphics`), and 3 generator skills (require paid Tripo/Gemini/ElevenLabs API keys). |
| [`scottstts/threejs-awesome-graphics-agent-skills`](https://github.com/scottstts/threejs-awesome-graphics-agent-skills) | 2026-12-04 | 28 | **Selective Install (5/28, lean)** | Best graphics depth of all four: concrete geological rock/cliff rules, slope-driven snow, shadow clipmaps/bias, conifer LOD/wind, aerial perspective. **Windows limitation:** full checkout hits `MAX_PATH` (`Filename too long`) in nested `examples/` + heavy 4K assets. Installed only `SKILL.md` + `references/*.md` for the 5 alpine-relevant skills. |
| [`majidmanzarpour/blender-game-skills`](https://github.com/majidmanzarpour/blender-game-skills) | 2026-12-03 | 1 | **Install (1/1)** | High-depth reproducible `bpy` pipeline (`blender-image-to-3d`) with calibration, silhouette IoU gating, `validate.py`, `bake_maps.py`, `export_delivery.py`, and `roundtrip.py`. Useful for future hero GLBs (lift stations, Valais cliffs, snowpark props). Requires Blender 4.2+ installed locally when executing scripts. |
| [`wolffe/three.js-skills`](https://github.com/wolffe/three.js-skills) *(note dot in URL; `Wolffe/threejs-skills` 404s)* | 2026-12-15 | 30 | **Reject Direct Install (Study 2)** | **Incompatible runtime:** strictly Three.js `0.187.0` **WebGPU + TSL only** (no WebGL fallback, no GLSL strings, no external GLBs, Jolt WASM physics). **Worth adapting:** `far-shade` (toroidal RGBA8 height+canopy atlas with 8-tap vertex sun march → portable to GLSL WebGL2) and `snow-weather/scripts/weather-spells.js` (plain JS zero-dependency weather scheduler). |

---

## 3. Additional Repositories & Skiing Resources Discovered

### Installed Additional Skill
- **[`emalorenzo/three-agent-skills`](https://github.com/emalorenzo/three-agent-skills)** (`2026-01-28`, MIT) — Installed **`three-best-practices`** (120+ performance, memory disposal, draw-call, `InstancedMesh`, GLTF loading, asset compression rules). *Skipped `r3f-best-practices` (no React).* *Caveat:* targets `0.182.0+`; ignore TSL/WebGPU-only rule files while project remains on `0.172.0` WebGL.

### Evaluated / Not Installed
- **[`MengTo/Skills`](https://github.com/MengTo/Skills)** (`optimize-threejs-games`) — Good checklist, redundant with `threejs-debug-profiler` + `three-best-practices`.
- **[`gamedev-skills/awesome-gamedev-agent-skills`](https://github.com/gamedev-skills/awesome-gamedev-agent-skills)** — Broad multi-engine catalog (80+ skills); generic camera/physics guidance overlaps with our existing `skiCamera.js` and `skiPhysics.js`.

### External Codebases & Research Worth Studying (Not Skills)
- **[`sloth-os/3D-Ski`](https://github.com/sloth-os/3D-Ski)** (Fallline) — Open-source browser Three.js ski/snowboard movement study modeled on PSIA-AASI carving, edge angle, and landing compression standards.
- **[`Milllr/axis-visualizer`](https://github.com/Milllr/axis-visualizer)** — Open-source **Yeadon twisting somersault model** for off-axis freestyle tricks (corks, rodeos, bios) and angular momentum conservation.
- **[`achrefelouafi/SnowSystemThreeJS`](https://github.com/achrefelouafi/SnowSystemThreeJS)** — Procedural snow accumulation shader and GPU-instanced drifting snowfall reference.
- **[`agargaro/three.ez`](https://github.com/agargaro/three.ez)** (`InstancedMesh2`) — Fast per-instance frustum culling reference for dense instanced forests.
- **[`mechmotum/skijumpdesign`](https://github.com/mechmotum/skijumpdesign)** — Python jump-trajectory & landing-hill dynamics (useful when sizing Snowpark kickers/transitions).
- **Papers:** LeMaster/Morawetz, *Physics of skiing: the ideal-carving equation and its applications* (Can. J. Phys., 2004); Komissarov, *Modelling of carving turns in alpine skiing* (`arXiv:1812.02539`).

---

## 4. Installed Project-Level Toolkit (`.agents/skills/`)

Total footprint: **9 skills (~428 KB)**, verified discoverable by Antigravity at project scope (`.agents/skills/<name>/SKILL.md`).

| Skill Directory | Source | Files | Size | Primary Use in Crans-Montana |
| --- | --- | ---: | ---: | --- |
| `crans-montana-skiing` | **Custom (this task)** | 1 | ~7 KB | Project-specific physics, carving, freestyle, IK rig, camera, snowpark & CDP test invariants |
| `threejs-terrain-and-landscapes` | `scottstts/...` | 4 | 30.3 KB | Valais rock/cliff strata, height-matched displacement, slope-driven snow, horizon tiers |
| `threejs-shadow-systems` | `scottstts/...` | 4 | 22.4 KB | Directional shadow texel stabilization, bias/peter-panning fixes, static vs. dynamic budgets |
| `threejs-atmosphere-aerial-perspective` | `scottstts/...` | 4 | 16.9 KB | Distance layering & backlit/front-lit alpine mountain value progression |
| `threejs-precipitation-surfaces` | `scottstts/...` | 3 | 9.9 KB | Upward-facing snow accumulation, coupled snow height/normals, wind-driven drift |
| `threejs-procedural-vegetation` | `scottstts/...` | 5 | 32.9 KB | Conifer archetypes, structural LOD, wind sway, clearing around structures |
| `threejs-debug-profiler` | `majidmanzarpour/...` | 3 | 11.3 KB | WebGL/HDR/GLB triage, profiling sequence, SwiftShader checks |
| `three-best-practices` | `emalorenzo/...` | 29 | 124.7 KB | Memory disposal, draw calls, `InstancedMesh`, GLTF & asset compression rules |
| `blender-image-to-3d` | `majidmanzarpour/...` | 15 | 172.9 KB | Reproducible `bpy` hero GLB pipeline (stations, cliffs, snowpark props) |

*(Note: for the 5 `scottstts` skills, only `SKILL.md` and `references/*.md` were installed; large `examples/` and `assets/` folders were excluded to keep the repo lean and avoid Windows `MAX_PATH` errors. Also note: no conflict with existing global UI skills such as `impeccable` or `frontend-design`.)*

---

## 5. Compatibility Notes & Limitations

1. **WebGL vs. WebGPU:** Project runs Three.js `0.172.0` `WebGLRenderer`. Ignore TSL/WebGPU-specific snippets inside `three-best-practices` (`rules/tsl-*.md`, `rules/webgpu-renderer.md`) and `threejs-shadow-systems` (`CSMShadowNode`) until/unless migrating to WebGPU.
2. **Blender not on `PATH`:** `blender-image-to-3d` is installed and ready, but local script execution requires installing Blender 4.2+ (or setting `$BLENDER_BIN`).
3. **No GPL contamination:** The rain-puddle example file noted in `threejs-precipitation-surfaces` was **not** copied into the project.
4. **No duplicate physics:** All skiing mechanics remain owned exclusively by `viewer/src/skiing/skiPhysics.js` (`120 Hz` pure JS).

---

## 6. How Future Agents Should Use These Skills

- **Antigravity loads skills progressively** from `.agents/skills/*/SKILL.md` based on task relevance.
- **Any skiing/freestyle/camera/rig/snowpark task:** Activate **`crans-montana-skiing`** first.
- **Terrain, cliffs, snow placement, horizon:** Activate **`threejs-terrain-and-landscapes`** + **`threejs-atmosphere-aerial-perspective`**.
- **Snow accumulation / falling snow / forest LOD:** Activate **`threejs-precipitation-surfaces`** / **`threejs-procedural-vegetation`**.
- **FPS drops, shadow swimming, memory, GLB compression:** Activate **`threejs-shadow-systems`**, **`threejs-debug-profiler`**, and **`three-best-practices`**.
- **New Blender hero GLBs:** Activate **`blender-image-to-3d`**.
- **Always validate** skiing changes via `node scripts/test_phase5_skiing.mjs` and rendering/perf changes via `window.__CM_PERF__()`.
