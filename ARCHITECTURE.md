# Architecture & Stack Evaluation

This document evaluates the originally proposed stack (**QGIS, GDAL, Python, Blender, Three.js**) for building a geographically accurate 3D reconstruction of Crans-Montana, identifies unnecessary complexity and bottlenecks, and recommends a leaner architecture.

> **Status:** Planning document only. None of the pipeline scripts, Blender files, or Three.js runtime code described below have been implemented.

## 1. Proposed Stack Evaluation

| Tool | Role in Proposed Stack | Verdict | Rationale |
| --- | --- | --- | --- |
| **Python (`uv`-managed)** | STAC discovery, downloads, raster/vector processing, validation, metadata export | **Keep (Core)** | `uv` (0.13.17) is already installed. Fast, reproducible virtualenvs. Can run `rasterio`, `pyproj`, `shapely`, `geopandas`, `numpy`, `requests`/`pystac-client` with minimal setup. |
| **GDAL / OGR** | Raster mosaicking, reprojection, clipping,COG windowed reads, GeoPackage slicing | **Keep (via wheels or OSGeo4W)** | Industry standard for large GeoTIFF/COG and GeoPackage operations. Not currently installed globally, but Python wheels (`rasterio` / `pyogrio` / `gdal`) or QGIS's bundled GDAL cover most needs without manual compilation. |
| **QGIS** | Interactive GIS inspection, manual piste alignment/digitizing, visual QA | **Optional / Manual QA Only** | Valuable desktop GUI for visually comparing OSM geometries, orthophotos, and official piste maps, and fixing missing/misaligned runs. **Do not make QGIS a headless build dependency** — keep automated processing in Python/GDAL. |
| **Blender** | Manual 3D modeling of lift stations, pylons, iconic landmarks, mesh optimization | **Defer / Narrow Scope** | Powerful for hero assets (e.g., Cry d'Er or Plaine Morte stations, gondolas, chalets). **Avoid routing the entire 140+ km² terrain mesh through Blender** — high-res terrain tiling, LOD generation, and vertex-splitting are faster, deterministic, and scriptable in Python/Node. |
| **Three.js** | Web-based 3D runtime, terrain rendering, skiing gameplay | **Keep (or verify target)** | Node.js (v26.13.0) and npm (11.20.0) are installed. Excellent for fast iteration, browser accessibility, and cross-platform exploration. Requires careful LOD, chunking, and instancing to handle a full alpine resort smoothly. |

## 2. Alternatives Considered

### Game Engine Alternative: Godot / Unity / Unreal
- **Pros:** Built-in terrain systems, physics engines, shadow cascades, foliage instancing, better peak desktop GPU budgets.
- **Cons:** Heavier repo/editor setup, less direct integration with modern web tooling, slower automated verification from CLI/browser.
- **Recommendation:** Stay with **Three.js** for now because Node.js is already present and the project prioritizes open, inspectable data pipelines and rapid web-based exploration. Keep all exported geospatial data engine-agnostic (heightmaps, GeoJSON, glTF/GLB) so switching engines later remains cheap.

### Terrain Pipeline Alternative: Custom Python Tiler vs. Blender/World Machine
- **Recommendation:** Build a deterministic **Python + NumPy/rasterio** terrain tiler that converts `swissALTI3D` directly into chunked quantized heightmaps/meshes (e.g., 16-bit PNG/raw binary or glTF/Meshopt tiles) plus precomputed slope/aspect/curvature maps for runtime shading. Avoid manual GUI terrain sculpting.

### Web Geospatial Runtime Alternative: CesiumJS / MapLibre / Three.js
- **CesiumJS / MapLibre:** Good for pure map viewing, weak for responsive arcade/sim skiing physics, custom snow shaders, and offline deterministic collision queries.
- **Three.js:** Best fit for a **skiing game** that consumes pre-processed geospatial assets.

## 3. Recommended Lean Pipeline

```text
[swisstopo STAC API / OGD]      [OSM Overpass API]      [Official Resort Maps (ref)]
            │                            │                           │
            ▼                            ▼                           ▼
   data/raw/ (immutable, gitignored, with SHA-256 + metadata sidecars)
            │
            ▼
   Python + GDAL/rasterio/geopandas (automated, reproducible scripts via uv)
     - Clip & reproject to local metric CRS (LV95 EPSG:2056 -> local origin)
     - Extract pistes, lifts, forests, buildings, water
     - Sample elevation (Z) along vectors
     - Generate validation reports (VALIDATION.md criteria)
            │
            ▼
   QGIS (manual human step, only where source data is missing/ambiguous)
     - Cross-check & adjust piste centerlines, names, numbers, difficulties
     - Export verified corrections back to version-controlled GeoJSON overrides
            │
            ▼
   Asset Build Stage (Python + Node CLI)
     - Chunked terrain tiles (multiple LODs) + collision heightfield
     - Downsampled aerial reference / splat masks (snow, rock, forest, scree)
     - Procedural lift pylons/cables + optional Blender hero GLBs
            │
            ▼
   Three.js Web Client (future phase)
```

## 4. Key Technical Risks & Bottlenecks

1. **SWISSIMAGE 10 cm Storage & Bandwidth Explosion**
   - Current 4-band (RGB+NIR) `SWISSIMAGE` tiles are ~380 MB per 1 km². Full resort coverage (~168 km²) would exceed **63 GB raw**.
   - *Mitigation:* Use windowed/downsampled reads (GDAL `/vsicurl/` COG range requests) to fetch 1–2 m RGB overlays rather than full 10 cm tiles, or rely primarily on procedural PBR snow/rock/forest shaders driven by DEM slope/aspect + `swissTLM3D` land cover.
2. **Coordinate Precision & Floating-Point Jitter**
   - Swiss LV95 coordinates are in the millions (`E ~2,604,000`, `N ~1,132,000`). Passing raw LV95 coordinates into WebGL/Three.js (`Float32`) causes severe vertex jitter.
   - *Mitigation:* Define a single documented local origin near the resort center and subtract it during asset export (see [GEOGRAPHY.md](./GEOGRAPHY.md)).
3. **Terrain LOD Seams & Physics-Visual Mismatch**
   - Cracks between adjacent LOD chunks or a mismatch between rendered triangles and skiing collision heightfields.
   - *Mitigation:* Sample skiing physics directly from a canonical high-res heightfield (or skirted/stitched uniform grid chunks) derived from the exact same `swissALTI3D` grid.
4. **Incomplete or Copyrighted Piste Geometries**
   - Official Crans-Montana piste maps are copyrighted cartography and stylized (not orthometrically exact). OSM coverage may miss numbers, recent reroutes, or piste widths.
   - *Mitigation:* Track provenance per piste (`osm`, `manual_verified`, `inferred`), and maintain manual overrides separately from raw OSM dumps.
5. **Large National Vector Packages (`swissTLM3D`)**
   - Downloading the entire multi-GB Swiss dataset is wasteful if only ~150–200 km² is needed.
   - *Mitigation:* Clip to the resort bounding box early using GDAL/OGR remote reading or one-time local extraction outside the repo.
6. **Memory & Draw-Call Limits in WebGL**
   - Dense forests (tens of thousands of alpine conifers) and village buildings can easily overwhelm draw calls.
   - *Mitigation:* Use `THREE.InstancedMesh` for trees/pylons/props, merged low-LOD building chunks, and distance-based culling/fog.
