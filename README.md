# Crans-Montana Ski

Geographically accurate, explorable 3D reconstruction of the **Crans-Montana** ski resort in Valais, Switzerland — built on Swiss federal elevation data (`swissALTI3D` 2 m), verified OpenStreetMap pistes, lifts, pylons, and buildings, and an interactive Three.js / WebGL viewer.

> **Current Status:** **Phase 3 complete** (verified Tier 1 terrain pipeline, seamless LOD0–LOD3 chunks, 154 pistes, 25 lifts with 134 pylons, 2,529 buildings, PBR alpine terrain & atmosphere, and multi-device navigation with first-person zoom). **Next:** Phase 4 (Playable Ski Mode & Lifts-as-Transport).

## Highlights

- **Verified Swiss Topography (`swissALTI3D` 2 m)**
  - `99` official 2024/2025 COG tiles covering a `9 × 11 km` Tier 1 domain (plateau villages around `1,500 m` up to Plaine Morte Glacier at `2,927 m`).
  - `99` seamless `1000 × 1000 m` chunks × `4` nested LODs (`LOD0`–`LOD3`, `58.16 MB` total), with **0.0 m** height/nesting seam error and **0** normal seam delta across **712** boundary pairs.
  - Surrounded by a unified-PBR `16 km` Valais Alps horizon ring, Rhône valley mist, and drifting cirrus clouds.
- **Pistes, Lifts & Architecture**
  - **154** OSM pistes (`137` downhill, `80.35 km` 3D downhill length) with groomed corduroy ribbons, rounded caps, and QA centerlines (`0.056 m` mean terrain delta).
  - **25** lifts (`4` gondolas, `6` chairlifts, `1` funitel, `9` platters, `1` t-bar, `4` magic carpets) routed across **134** verified OSM pylons with **0 / 25** lifts clipping the DEM.
  - **2,529** verified OSM building footprints rendered as instanced Valais chalets, apartments, and mountain restaurants, plus de-duplicated modern concrete/glass lift terminals.
  - Optional drop-in `.glb` asset slots in [viewer/public/models/](viewer/public/models/README.md).
- **Atmosphere & Navigation**
  - Mid-January solar lighting (`46.31° N, 7.48° E`) with `Morning`, `Noon`, and `Golden` presets, dynamic 3-preset PMREM sky reflections, `1536×1536` zoom-adaptive on-demand shadows, billowing domed valley clouds, optical sun flare ghost, GPU falling snow, summit ridge spindrift, restaurant chimney smoke wisps, `19,484` swaying snow-dusted conifers, and ambient skiers with carved snow-spray plumes.
  - Procedural PBR textures across terrain and props: view-dependent snow crystal glitter, dual-scale fractured Valais granite on cliffs and distant peaks, board-formed concrete/timber/standing-seam roof/glass shaders with per-surface roughness/metalness, galvanized steel pylons, textured umbrellas and Swiss trail signposts, and see-through alpine safety B-netting.
  - Multi-device camera rig supporting mouse, trackpad, touch, and smart adaptive `WASD` terrain-following flight down to eye-level (`+2.2 m` ground floor, auto-horizon tilt below `75 m`).
  - Swiss-cartographic HUD with collapsible `Layers` drawer (`Showcase` / `QA` modes), sector fly-to dock (`1–7`), Feature Inspector with provenance, North compass, and live LV95/elevation cursor telemetry.

## Quick Start

> **Note:** Raw and processed geospatial datasets (`data/raw/`, `data/processed/`) are excluded from Git (see `.gitignore`). Run the data pipeline locally once before launching the viewer.

### Prerequisites
- [uv](https://docs.astral.sh/uv/) (manages Python ≥ 3.11 and geospatial dependencies)
- [Node.js](https://nodejs.org/) (with `npm`)

### 1. Generate Geospatial Data (`data/processed/tier1/`)

```powershell
uv sync
uv run python scripts/acquire_tier1_dem.py
uv run python scripts/process_m2_vectors.py
uv run python scripts/build_terrain_m4a.py
uv run python scripts/export_m4b_features.py
uv run python scripts/build_m4g_buildings_and_audit.py
uv run python scripts/grade_game_terrain.py
uv run python scripts/bake_terrain_maps.py
```

*(Discovery scripts `scripts/run_discovery.py`, `scripts/discover_osm.py`, `scripts/discover_swisstopo.py`, `scripts/compare_lifts.py`, and `scripts/poc_dem_m1b.py` were used to produce the reports in `reports/`.)*

### 2. Run the 3D Viewer

```powershell
npm --prefix viewer install
npm --prefix viewer run dev
```

Open the local Vite URL printed in the terminal (default `http://localhost:5173`).

To verify a production build:

```powershell
npm --prefix viewer run build
```

## Controls Overview

| Input | Action |
| --- | --- |
| Left / Middle Drag | Orbit camera |
| Right Drag | 1:1 ground pan |
| Scroll / Pinch | Cursor-anchored zoom (down to `8 m`) |
| `1`–`7` | Fly to resort sector |
| `WASD` / `Q` / `E` | Terrain-following glide & vertical lift |
| Double-click / Double-tap | Focus / zoom to point |

## Repository Layout

| Path | Description |
| --- | --- |
| `config/` | Frozen coordinate system (`world_coords.json`) and Tier 1 boundary (`tier1_boundary.geojson`) |
| `scripts/` | Python (`uv`) data acquisition, DEM mosaicking, vector processing, chunking, baking, and audit scripts |
| `viewer/` | Three.js + Vite interactive 3D viewer (`src/`, `public/models/`, `vite.config.js`) |
| `reports/` | Generated JSON, Markdown, and GeoJSON verification reports for milestones M1A–M4G |
| `data/` | *(Git-ignored)* Raw downloads (`data/raw/`) and processed terrain/feature outputs (`data/processed/`) |

## Documentation Map

| File | Purpose |
| --- | --- |
| [PROGRESS.md](./PROGRESS.md) | Environment audit, completed milestones (M0–Phase 3), connection audit, and roadmap |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Tech stack evaluation, alternatives, risks, and pipeline design |
| [GEOGRAPHY.md](./GEOGRAPHY.md) | Resort bounds, sectors, elevation profile, and LV95 coordinate strategy |
| [DATA_SOURCES.md](./DATA_SOURCES.md) | Source data availability, formats, STAC IDs, licensing, and storage |
| [DATA_SCHEMA.md](./DATA_SCHEMA.md) | Canonical data structures for terrain, pistes, lifts, landmarks, and provenance |
| [VALIDATION.md](./VALIDATION.md) | QA methodology and measurable verification criteria |

## Roadmap

- **Phase 4 — Playable Ski Mode & Lifts-as-Transport** (Pending): Drop-in station picker, Ski / Snowboard / Walk physics on verified `LOD0` terrain, and rideable catenary lifts.
- **Phase 5 — Snowpark & Tricks** (Pending): Crans-Montana snowpark with kickers, rails, halfpipe, and trick physics.

## Data Attribution

- Elevation data: © swisstopo (`swissALTI3D` 2 m).
- Pistes, lifts, pylons, and building footprints: © OpenStreetMap contributors (ODbL).
- Cableway cross-check metadata: Swiss Federal Office of Transport (BAV).
