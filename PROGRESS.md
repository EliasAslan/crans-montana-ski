# Progress, Environment Audit & Roadmap

## 1. Repository Assessment (2026-12-26)

- **Workspace path:** `c:\Users\e3953\Documents\GitHub\crans-montana-ski`
- **Git branch:** `main` (unborn — no commits yet)
- **Remote:** `origin` -> `https://github.com/EliasAslan/crans-montana-ski.git`
- **Initial contents:** Empty repository (`.git/` only). No existing source code, configs, or assets were overwritten or removed.
- **Documentation initialized:** `README.md`, `ARCHITECTURE.md`, `GEOGRAPHY.md`, `DATA_SOURCES.md`, `DATA_SCHEMA.md`, `VALIDATION.md`, `PROGRESS.md`.

### What Should Be Added Next (When Milestone 1 Starts)
- A `.gitignore` excluding `data/raw/`, large processed binaries, `.venv/`, `node_modules/`, and build outputs.
- A minimal `pyproject.toml` managed by `uv` for geospatial data scripts.

### What Should Be Avoided
- Committing large GeoTIFFs, national GeoPackages, or raw `.gpkg`/`.gdb` archives to Git.
- Copying proprietary official Crans-Montana PDF maps or images into the repository.
- Prematurely initializing a Three.js game scaffold before data bounds and terrain outputs are verified.

## 2. Development Environment Audit

| Tool | Status | Details |
| --- | --- | --- |
| `git` | **Installed** | `git version 2.45.1.windows.1` |
| `node` / `npm` / `npx` | **Installed** | Node `v26.13.0`, npm `11.20.0` |
| `uv` | **Installed** | `uv 0.13.17` (can manage Python interpreters + geospatial packages cleanly) |
| `winget` | **Installed** | Windows App Installer available for desktop installs if needed |
| `python` / `python3` | **Not usable (Store stub)** | Points to `WindowsApps\python.exe` stub and fails to run. **Fix:** use `uv python install` / `uv run`. |
| `pip`, `py`, `conda`, `mamba` | **Not installed** | Not needed if `uv` is used. |
| `pnpm` | **Not installed** | Not needed; `npm` is installed. |
| `GDAL` CLI (`gdalinfo`, `gdalwarp`, `ogr2ogr`) | **Not installed** | Install via Python wheels (`rasterio`, `pyogrio`) or OSGeo4W/QGIS. |
| `QGIS` / `qgis_process` | **Not installed** | Requires separate manual install (`winget` or OSGeo4W) for visual QA & manual piste edits. |
| `Blender` | **Not installed** | Deferred; only needed later if authoring custom 3D lift stations/landmarks. |
| Hardware (RAM, CPU cores, free disk) | **Not readable** | Blocked by sandbox CIM access restriction; verify manually before downloading multi-GB datasets. |

### Automation Boundaries

| Task | Can Automate via Antigravity? | Requires Manual Intervention? |
| --- | --- | --- |
| Swisstopo STAC API discovery & tile downloads | Yes (Python via `uv`, once network access permitted) | No |
| OSM Overpass API piste/lift extraction | Yes (Python via `uv`) | No |
| DEM mosaicking, clipping, slope checks, LOD tiling | Yes (Python + `rasterio`/`numpy`) | No |
| Automated validation reports | Yes | No |
| Visual piste alignment vs. official resort map | No | **Yes** — QGIS desktop + human review |
| Consulting copyrighted official Crans-Montana map | No | **Yes** — user inspects official map manually |
| Installing QGIS / Blender / checking local disk space | Partially (`winget`) | **Yes** — approval / GUI setup |
| Authoring bespoke hero 3D models | No | **Yes** — Blender (later phase) |

## 3. Milestone Roadmap

| Milestone | Scope | Measurable Acceptance Criteria | Status |
| --- | --- | --- | --- |
| **M0 — Research & Planning** | Repo audit, tool audit, data feasibility, stack review, core docs | All 7 docs written; zero unverified facts presented as complete | **Done** |
| **M1A — Geographic Data Discovery** | `uv` project, read-only Overpass + STAC + BAV discovery scripts, evidence-based Tier 1 boundary, coverage & comparison reports | Editable `config/tier1_boundary.geojson` (49.11 km²); JSON/GeoJSON reports in `reports/`; OSM vs. BAV comparison complete | **Done** |
| **M1B — Small-Area DEM Proof of Concept** | Download 9 latest `swissALTI3D` 2 m COG tiles (3×3 km Cry d'Er / Bella Lui); mosaic, verify CRS/NoData/spot elevations; render heightmap & previews | **9.79 MB** raw total (2024 vintage); **0 NoData** pixels; **11/11** OSM stations within ±5.0 m (range `-3.79` to `+4.96 m`); zero visible seams in hillshade | **Done** |
| **M1 — Full Tier 1 Data Acquisition (DEM)** | Download all **99** latest (2024/2025) `swissALTI3D` 2 m COG tiles covering Tier 1; mosaic & verify all OSM station elevations | **99/99** tiles (**106.43 MB** raw; 86× 2024, 13× 2025); **0 NoData**; **0 bad tiles**; **19/21** OSM stations within ±5.0 m (2 flagged outliers: `Tsât amont` `-6.45 m`, `Plaine-Morte` `-14.11 m`) | **Done** |
| **M2 — Geographic Processing (Vectors + 3D Audit)** | Sample 3D `Z` from Tier 1 DEM onto all OSM pistes/lifts; compute 3D lengths, slopes, direction checks, BAV cross-check, and visual overlay QA | **154** pistes (**80.35 km** 3D downhill) & **25** lifts processed, **0 skipped**; **7/7** directly matched BAV lifts within **0.1–7.2 m** vertical rise; overlay visually aligned to terrain | **Done** |
| **M3 — Piste & Lift Reconstruction (+ Land Cover)** | Reconcile OSM pistes/lifts with BAV & official map references (QGIS overrides for 66 unnamed / 76 unnumbered downhill ways & 77.91→140 km gap); optionally add `swissTLM3D` (forests/buildings/roads) & `swissBUILDINGS3D` DXF | Every major sector covered; overrides committed in `overrides/*.geojson`; land cover decision finalized | Pending |
| **M4A — Terrain Generation Pipeline** | Shared frozen coordinate config (`config/world_coords.json`), 99 exact `1000×1000 m` chunks × 4 nested LODs (`257/129/65/33`), seamless Float32 heights + Int8 normals, automated validation & chunk QA map | **PASSED**: `58.16 MB` total; **712/712** boundary pairs at **0.0 m** height & **0** normal seam delta; **0.0 m** LOD nesting delta; **0.0 m** round-trip error; `6.1e-5 m` max DEM error | **Done** |
| **M4B — Feature Integration & QA Viewer** | Shared JS/Python coord transform; `features_local.json` with M2 anomaly flags; reusable Three.js terrain/piste/lift modules with raycast selection, layer toggles, and feature inspector | **PASSED**: `0.0 m` round-trip error; `0.056 m` mean piste-to-LOD0 delta (`p95 0.197 m`); `0.063 m` mean lift station delta (`max 0.413 m`); **6/6** M2 anomaly pistes preserved; Vite build clean. *Diagnostic sign-off:* `4.431 m` max delta confirmed as steep-slope (`74°`) LOD0 interpolation on `Marmottes` (`way/214359870`), not a transform bug; 18/25 straight-line lifts clipped DEM (worst: `Funitel` `140.43 m`); `way/823271048` `21 (unnumbered)` traced to upstream OSM `name="21"` without `piste:ref`/`ref`. | **Done** |
| **M4C-Visual-Base — Topo Map, Pylons & UI Polish** | Procedural winter snow/rock/contour shader (`50 m` / `200 m`), multi-span OSM pylon cables (`134` verified pylons) + terrain-following surface lifts, slim vs. QA piste width toggle, junction micro-stagger, inspector `(no ref tag)` fix | **PASSED**: **0 / 25** lifts clipping 2 m DEM after pylon & surface-follow upgrades (down from 18/25); Vite build clean (`0` errors); zero invented geometry or source edits | **Done** |
| **M4D — 3D Ski Map Atmosphere** | Procedural alpine conifer forest (`InstancedMesh`, below ~2,100 m, slope <=33°, piste/lift masked), verified lake layer (`0` verified `natural=water` in current snapshot — none fabricated), visual-only groomed snow ribbons (`15–22 m` est.), distance-faded world labels, animated aerial lift carriers (`InstancedMesh`) | **PASSED**: Vite build clean (`0` errors); strict separation of verified GIS geometry (`swissALTI3D`, OSM centerlines/pylons) vs. visual-only layers (procedural trees, ribbon widths, animated carriers) | **Done** |
| **M4D-Polish — Crisp Labels, Snow-Dusted Groves & Ribbon Hierarchy** | Fixed screen-space 12 px HTML/CSS labels with priority overlap culling (`sectors > lifts > pistes`); 3-tier vertex-colored snow-dusted conifers in noise-clustered groves (`1` `InstancedMesh`); difficulty-tinted clickable groomed ribbons (default ON) with QA centerline tubes default OFF (toggleable) | **PASSED**: Vite build clean (`0` errors); crisp non-blurry labels; cohesive alpine groves; zero spaghetti tube clutter in default Map Mode | **Done** |
| **M4E — "Living Resort" Atmosphere + Unslop UI/Navigation** | 3-preset Time-of-Day lighting (`Morning`, `Noon`, `Golden`), falling snow/spindrift (`1,800` particles), stylized lift station huts, `36` ambient skiers, `19,484` snow-dusted conifers, plus **unslopped Swiss-cartographic HUD** (collapsible `Layers` drawer, on-demand Feature Inspector, sector fly-to dock `1–7`, WASD/Q/E/double-click navigation, live North compass, and LV95/elevation cursor telemetry) | **PASSED**: Vite build clean (`0` errors); viewport >90% unobstructed by default; all M4B–M4E QA toggles & Feature Inspector provenance preserved; zero source/DEM edits | **Done** |
| **M4F — Dynamic LOD, Deep Zoom, Solar Sky & Layers Polish** | Dynamic LOD0–LOD3 chunk switching with `220 m` hysteresis (`3.91 m`–`31.25 m`); deep zoom (`minDistance 18 m`, `+6 m` ground floor, dynamic near plane); mid-January Crans-Montana solar lighting (`46.31° N, 7.48° E`) + procedural sky gradient dome; matte Layers drawer with `Showcase`/`QA` mode switch, custom toggle switches, `OSM`/`DEM`/`est.` tags, piste difficulty & label tier filters, `Reset layers`; miter-clamped ribbon switchback fix; non-overlapping LV95 telemetry; Inspector `Focus` fly-to | **PASSED**: Vite build clean (`0` errors); zero source DEM/coordinate edits; M4A/M4B lift/piste alignment preserved across LOD0–LOD3 | **Done** |
| **M4F-Fix — Golden Palette, 5-Pt Ribbons, Rounded Caps & Rock Strata** | Recalibrated Golden Hour to cool twilight-blue zenith/fog (`#2c487a` / `#8ea7c5`) with soft warm cream-gold sun (`#ffdcb2`) and sun-localized horizon glow; upgraded visual-only groomed ribbons to 2-pass Chaikin smoothing + `<= 3.5 m` longitudinal subdivision + 5-column terrain cross-section + 16 m rounded end-caps + `depthWrite: false`; added multi-scale rock strata & micro-grain on `> 33°` cliffs | **PASSED**: Vite build clean (`0` errors); raw OSM QA centerlines & DEM source data untouched | **Done** |
| **M4G + M4H — OSM Buildings, Connection Audit & Diorama Polish** | Ingested **2,529 verified OSM building footprints** (`>= 1,280 m`, `89` OSM heights / `2,440` procedural chalet est.) in 2 `InstancedMesh` draw calls with recessed foundation skirts; upgraded lift stations with recessed `-10 m` concrete foundations, warm amber window bands, and pitched snow roofs; toned down zebra cliff banding to subtle horizontal strata + granite grain; added matte diorama cutaway skirt (`-1,120 m` plinth) + low-altitude Rhône valley clouds; ran verified piste/lift connection audit + QA gap markers toggle | **PASSED**: Vite build clean (`0` errors); `7` piste endpoint gaps (`>25 m`) & `7` surface-lift gaps (`>50 m`) documented without inventing connectors | **Done** |
| **Phase 1 — Terrain Craft, Shadows & Valais Horizon** | Offline `2 m` DEM baker (`scripts/bake_terrain_maps.py`) for Sky-View AO, curvature, village pads, and directional groomed piste corduroy mask; PBR terrain shader with distinct groomed corduroy vs. wind-blown powder & 3D triplanar alpine granite; `-18 m` LOD edge skirts; `2048×2048` zoom-adaptive directional shadows + PMREM sky environment; unified-PBR `42 km` Valais Alps horizon ring + Rhône valley mist (default ON) with optional tabletop cutaway toggle | **PASSED**: Vite build clean (`0` errors); unified PBR lighting/roughness/fog across Tier 1 and Valais horizon with border feathering; zero source DEM/LV95 edits | **Done** |
| **Phase 2 — Modular `.glb` Kit, Catenary Lifts, Architecture & Living Forests** | Centralized `viewer/src/config.js` & `viewer/src/assets.js` (`11` `.glb` slots in `viewer/public/models/`); true symmetric extruded gable roofs + world-space proportional mullioned window shader (zero stretching); de-duplicated OSM buildings vs. modern Crans-Montana concrete/glass hero terminals & compact surface-lift posts; exact cable-tangent pylon alignment; 360° sea of clouds + sun lens flare + compact `16 km` horizon ring; fast `LOD2` (`2.79 MB`) startup with distance-prioritized lazy `LOD1/LOD0` streaming & full-screen loading screen; GPU hardware noise texture, GPU snow, smart on-demand shadows | **PASSED**: Vite build clean (`0` errors); fixed twisted roofs, stretched windows, station/building collisions, and surface-lift huts | **Done** |
| **Phase 3 — Seamless Multi-Device Navigation & First-Person Zoom** | Full multi-device camera rig (`navigation.js`): Mouse (left/middle orbit, right 1:1 ground pan, cursor-anchored wheel zoom to `8 m`, dbl-left/dbl-right zoom), Trackpad (pinch zoom, 2-finger pan, Alt+2-finger orbit), Touch (1-finger orbit, double-tap focus, simultaneous 2-finger pinch/pan/twist), Smart Adaptive Keyboard Fly (`WASD` terrain-following AGL glide + `WASD + Mouse` FPS free-look + gaze re-anchor), auto-horizon tilt below `75 m` (`+2.2 m` eye floor, look UP unlocked), soft world bounds; plus 3-point cool alpine bounce rim lighting, subsurface snow scattering, height-based valley mist, and drifting high-altitude cirrus clouds | **PASSED**: Vite build clean (`0` errors); unslopped Swiss-cartographic HUD & boot overlay | **Done** |
| **Phase 3 — Textures & Living Effects Polish** | Added 5 cached procedural PBR textures (`getSnowDetailTexture`, `getSafetyNetTexture` alpha cutout B-netting, `getGalvanizedMetalTexture`, `getUmbrellaFabricTexture`, `getSignpostBoardTexture`); per-surface architectural roughness/metalness + close-up screen-space relief bump (`assets.js`); dual-scale rotated triplanar granite + view-dependent micro-facet snow crystal glitter (`terrain.js`) + granite texture matching on distant Valais peaks (`horizon.js`); dynamic 3-preset PMREM sky reflections; billowing 2-sheet domed valley clouds with grazing-angle fade & sun rim; secondary chromatic optical sun flare ghost; lighting-synced falling snow + skier carved snow-spray plumes + GPU ridge spindrift plumes + restaurant chimney smoke wisps | **PASSED**: Vite build clean (`0` errors, `1.48 s`); zero DEM/LV95 edits | **Done** |
| **Phase 4 — Playable Ski Mode & Lifts-as-Transport** | Top-right Ski Mode drop-in station picker, Ski / Snowboard / Walk modes on verified LOD0 + surface mask, rideable catenary lifts with fast-forward/skip | Pending |
| **Phase 5 — Snowpark & Tricks** | Dedicated Crans-Montana snowpark (kickers, rails, halfpipe) with air/spin/grab/grind physics | Pending |

## 4. M4G Connection Audit (Verified OSM Facts Only — No Fabricated Connectors)

### Disconnected Downhill Piste Endpoints (`> 25 m` from any other downhill piste or lift station)
| OSM Way | Name | Difficulty | Endpoint | Nearest Feature |
| --- | --- | --- | --- | --- |
| `way/480724019` | `23 Aminona inferieure` | `red` | `end` | `315.4 m` |
| `way/201900442` | `23b Arbiche inferieure` | `yellow_itinerary` | `end` | `253.2 m` |
| `way/151884791` | *(Unnamed)* | `yellow_itinerary` | `end` / `start` | `131.6 m` / `39.8 m` |
| `way/52469382` | `Ploumachit` | `red` | `end` | `118.9 m` |
| `way/1551971452` | *(Unnamed)* | `blue` | `end` | `110.4 m` |
| `way/263072066` | `Dahu` | `blue` | `start` | `31.5 m` |

### Lift-to-Piste Station Gaps (`> 50 m` from any downhill piste)
*(0 mainline aerial lifts are disconnected; all 7 gaps belong to village/beginner surface lifts.)*

| OSM Way | Name / Type | Station | Nearest Downhill Piste |
| --- | --- | --- | --- |
| `way/333360508` | Unnamed platter (Crans plateau) | `base` / `top` | `1,050.9 m` / `795.9 m` |
| `way/893956542` | Unnamed platter (Crans plateau) | `base` / `top` | `759.1 m` / `560.8 m` |
| `way/764453528` | Unnamed magic carpet | `top` | `87.5 m` |
| `way/737003769` | Unnamed magic carpet | `top` | `62.3 m` |
| `way/737003771` | Unnamed magic carpet | `base` | `57.2 m` |

## 5. Recommended Next Concrete Action

Inspect the Phase 1–3 living alpine world locally:
```powershell
npm --prefix viewer run dev
```
Ready for **Phase 4 (Playable Ski Mode & Lifts-as-Transport)** — top-right Ski Mode drop-in station picker, Ski / Snowboard / Walk modes on verified LOD0 + surface mask, and rideable catenary lifts with fast-forward/skip.
