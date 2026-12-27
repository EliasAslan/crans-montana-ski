# Crans-Montana — Prototype Plan

**Goal:** Validate the next-generation **Miniature Map Mode** architecture and visual direction on **one representative mountain slice** before rolling out across all `99` chunks.

**Constraint:** Do not begin implementation until this research and proposal are approved.

---

## 1. Selected Representative Area: *Cry d'Er – Bella Lui – Nationale Corridor*

Approximate local LV95-relative bounds (`~2.0 km × 2.5 km`, `~5 chunks`):
- **Core features contained in one compact test bed:**
  1. **Dense & Edge Forest:** Continuous spruce/pine/larch stands flanking the lower/mid runs toward Crans / Arnouva.
  2. **Variable-Width Piste & Merge Stress Test:** *Piste Nationale* (`osm_way_208126913` — currently showing the worst audited width jump: `7.6 m → 40.8 m → 74.2 m`) plus adjacent intersections and groomed berms.
  3. **Steep Rock & Snow-on-Rock Transitions:** Upper rocky escarpment and cliff bands rising toward *Bella Lui* and *Cry d'Er* ridge.
  4. **Alpine Snow Bowls & Open Terrain:** Above-treeline wind-scoured crests and sheltered powder gullies.
  5. **Infrastructure & Landmark Anchor:** *Cry d'Er* hub station, *Nationale Express* / gondola corridor, and a small chalet/restaurant edge (*Chetzeron* / *Cry d'Er* edge).

This single slice exercises **every major failure mode** identified in the audit (2D snow feel, flat rock cliffs, sparse forest dots, piste swirls/jumps, shadow redraws, and LOD pop).

---

## 2. Required Datasets for the Prototype Slice

| Dataset | Role in Prototype | Status / Acquisition |
| --- | --- | --- |
| **`swissALTI3D` 2 m** | Base terrain heightfield (existing chunks) | **Already local** |
| **`swissTLM3D Forest`** | Authoritative *Forest / Sparse / Bush* polygon mask | Download & clip to `2.0 × 2.5 km` prototype bbox |
| **`swissSURFACE3D Raster` (0.5 m DSM)** | Compute **CHM = DSM − DEM** for real tree heights, canopy density, clearings & rock outcrop detection | Download only the ~6 overlapping 1 km² tiles via STAC (`ch.swisstopo.swisssurface3d-raster`) |
| **`SWISSIMAGE 10 cm` (downsampled 0.5–1 m RGB)** | **Offline QA reference only** to verify real *Piste Nationale* corridor edges, forest openings, and rock faces | Windowed COG overview read (not bundled in viewer) |
| **OSM Pistes + Lifts** | Topology, names, difficulties, lift line | **Already local** (QA-checked against SWISSIMAGE) |

---

## 3. Systems to Prototype

1. **Per-Chunk High-Res Piste SDF & Smooth Variable Widths**
   - Replace the global `2048×2048` (`4.4–5.4 m/px`) `terrain_piste_mask.png` with a crisp **per-chunk `512×512` (`~1.95 m/px`) SDF mask** on the prototype slice.
   - Replace per-segment discontinuous `cross_u` with a **continuous arc-length + monotonic smoothed polygon width solver** (clamping rate-of-change across *Piste Nationale* and blending merges smoothly via union SDF).
   - Remove the floating `ribbonGroup` double-edge inside the prototype slice; make map difficulty tint an optional subtle shader tint.

2. **3-Tier Hybrid Forest (`swissTLM3D` + CHM)**
   - **Underlay:** Baked canopy-density shadow/undergrowth bed in the per-chunk terrain mask aligned to exact `~1.95 m/px` resolution.
   - **Chunked `InstancedMesh`:** Separate forest pools per terrain chunk with frustum culling & distance-based shadow cutoff (`castShadow` disabled beyond shadow frustum).
   - **Tree Tiers:** Hero stylized trees (`< 250 m`), simplified standard trees (`250–1,000 m`), and cross-billboard impostors (`> 1,000 m`). Target species distribution driven by CHM height + elevation.

3. **3D Stylized Rock Outcrops & Snow-on-Rock Transitions**
   - Create `4–6` modular stylized Valais gneiss outcrop meshes (Blender `.glb` or procedural placeholder for initial blockout).
   - Scatter deterministically via `InstancedMesh` where `slopeDeg > 28°`, high curvature, or CHM/scree mask indicates exposed rock.
   - Apply shared world-space slope-normal snow-cap shading so rock ledges hold thick rounded snow pillows while vertical crevices stay cool blue-slate.

4. **Performance & Shadow Stability Fixes**
   - Decouple shadow redraws from tiny `3 m` target nudges: quantize shadow frustum snapping (`~16–32 m` grid) and skip shadow updates during rapid pinch/wheel zoom until settle (or update at throttled cadence).
   - Avoid `camera.updateProjectionMatrix()` on minor `camera.near` jitter during zoom.
   - Add touch two-finger gesture intent lock (pinch vs. pan vs. rotate deadzone).

---

## 4. Performance Targets & Side-by-Side Comparison

Measure both **Baseline** (current `main @ bdfacc2` Showcase mode) and **Prototype** at `1280×800` across **4 fixed camera views** (Overview, Mid-slope Forest+Piste, Close-up Piste Edge, Steep Cliff Band) plus a **scripted 3-second zoom + orbit pan**.

| Metric | Target (Prototype Slice, Desktop WebGL2) | How Measured |
| --- | --- | --- |
| **Overview FPS / Frame Time** | **`≥ 50–60 fps`** (`≤ 16–20 ms`) | `performance.now()` rolling avg + p95 frame time |
| **Close-Up FPS / Frame Time** | **`≥ 50–60 fps`** (`≤ 16–20 ms`) | Same fixed view capture |
| **Zoom / Orbit p95 Spike** | **`≤ 25 ms`** (no visible hitching) | Timed scripted zoom/orbit sweep |
| **Draw Calls (Showcase)** | **`≤ 65–90`** total | `renderer.info.render.calls` |
| **Triangle Budget (Prototype Slice)** | **`≤ 1.2M–1.6M`** visible | `renderer.info.render.triangles` |
| **Shadow Map Redraws During Idle / Minor Pan** | **`0`** when camera/sun settled; throttled/snapped during pan | Counter in `main.js` diagnostic hook |

### Qualitative Visual Evaluation Criteria (Side-by-Side Screenshots)
- [ ] **Forest continuity:** Does the slope read as a *lush interconnected Alpine forest* rather than scattered dots at both Overview and `150 m` close-up?
- [ ] **Snow & rock depth:** Do cliff bands read as *sculpted 3D rock with snow ledges* rather than a flat painted overlay?
- [ ] **Piste edge clarity:** Are *Piste Nationale* edges crisp, smooth, and swirl-free with **zero double-border artifacts** and **zero sudden `7→74 m` jumps**?
- [ ] **Miniature craft:** Do warm sunlit snow, cool cobalt shadows, forest canopy, and *Cry d'Er* landmark feel like one cohesive handcrafted miniature?
- [ ] **LOD invisibility:** Are transitions between Hero → Standard → Impostor trees and terrain LODs unobtrusive during smooth zoom?

---

## 5. Rollout Decision Gate

Only scale the prototype systems across the remaining `94` chunks after:
1. All 4 fixed views meet or closely approach the FPS/draw-call/triangle targets.
2. Side-by-side captures confirm a decisive visual improvement over `bdfacc2` in forest continuity, snow/rock depth, and piste edge accuracy.
3. No regressions in LV95 coordinate alignment, lift clearances, or `0` console/WebGL errors.
