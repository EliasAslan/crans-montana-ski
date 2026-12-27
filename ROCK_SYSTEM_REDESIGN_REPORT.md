# Crans-Montana — Rock System Redesign Report

**Date:** 2026-12-27  
**Corridor:** *Cry d'Er – Bella Lui – Nationale* (`12.0 km²`, `EPSG:2056`)  
**Generator:** [build_prototype_rocks.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_prototype_rocks.py) · **Runtime:** [prototypeCorridor.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/prototypeCorridor.js)  
**Classification QA Overlay:** [06_rock_classification_qa.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/06_rock_classification_qa.png)

---

## 1. Root-Cause Diagnosis (Why 575 Instanced Blobs Still Looked Unnatural)

Reducing placement from `2,579` → `575` rocks removed misplaced village/forest boulders, but **the core representation itself was fundamentally flawed**:

1. **Representation Problem (Decorative Objects vs. Mountain Structure):**
   - `buildStylizedRockGeo()` used isolated, randomly Y-rotated `DodecahedronGeometry` blobs dropped onto `38–48°` slopes with **zero alignment to the terrain contour strike or slope normal**.
   - Real Valais gneiss cliffs form **continuous, stepped, contour-aligned buttresses**, not `26 m`-spaced rounded pebbles sitting on top of the snow.
2. **Material & Lighting Mismatch:**
   - The old `createSnowOnRockMaterial()` used a simple `sin()` stripe and flat vertex colors — it did **not** share `terrain.js`'s `512×512` `getAlpineRockTexture()` triplanar gneiss texture or `TERRAIN_PALETTE` mineral/snow values.
3. **Terrain Integration Seam:**
   - Flat/convex bottoms of instanced blobs clipped awkwardly on concave or convex slope transitions instead of tapering flush into the `swissALTI3D` heightfield.
4. **Geographic Nuance Missing:**
   - Ordinary steep snow slopes (`32–42°` vegetated/snow-covered on `SWISSIMAGE`) and talus/scree aprons (`20–36°`) were still not cleanly distinguished from actual exposed cliff faces.

---

## 2. Geological Evidence Classification

Using `SWISSIMAGE 2 m` bare-rock spectral signature + `OSM scree/bare_rock` polygons + `swissTLM3D` dense forest exclusion + `2 m` DTM slope/elevation (`≥ 1,780 m`), the `12 km²` corridor was classified into:

| Class | Share of Corridor | Visual Representation |
| --- | ---: | --- |
| **Exposed Cliff Face** (`bare_rock & slope ≥ 34°`, `OSM rock & slope ≥ 36°`, or `slope ≥ 43°`) | **`6.25%`** | **Contour-aligned, terrain-integrated cliff buttress strips** |
| **Scree Apron** (`OSM rock`, `slope 20–36°`) | **`0.87%`** | **Terrain texture only** (zero protruding boulders) |
| **Steep Snow Slope** (`slope ≥ 32°`, no bare-rock evidence) | **`12.21%`** | **Preserved clean snow** (zero misplaced rock geometry) |

Verified visually in [06_rock_classification_qa.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/06_rock_classification_qa.png): all `160` buttress seeds align tightly along the *Bella Lui* rocky escarpment, western gorge wall, and the rocky chute SE of *Cry d'Er*.

---

## 3. New Representation Implemented (Prototype Corridor Only)

1. **Connected Contour-Aligned Cliff Buttress Strips (`prototype_cliffs.bin`, `229 KB`):**
   - Traces **`160` continuous contour-aligned spines** perpendicular to the exact `2.0 m` DTM gradient (`out = -∇h / |∇h|`), `4–11` steps each (`6.5 m` spacing).
   - 4-row cross-section anchored directly into the mountain:
     - Row 0: tucked `-4.5 m` uphill (`-1.2 m` below surface) → zero uphill seam.
     - Row 1: flat snow-catching Valais gneiss ledge shoulder.
     - Row 2: stepped fractured outer cliff face.
     - Row 3: tucked `-5.2 m` deep downhill → zero floating gap.
   - Smooth sine end-tapers fade every buttress flush back into the snow slope.
2. **Terrain-Matched Triplanar Valais Gneiss + Snow-on-Rock Shader:**
   - Reuses the **exact `getAlpineRockTexture()`** (`512×512` domain-warped gneiss) and **`TERRAIN_PALETTE`** (`rockCrevice`, `rockSlate`, `rockFace`, `rockHighlight`, `powderHigh`) from [terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js).
   - Upward-facing ledges (`rn.y > 0.56`) accumulate soft snow pillows matching the surrounding snowpack brightness and roughness.

---

## 4. Measured Performance Impact (`1280×800`, View `4` Cry d'Er)

From [perf_ab_cliffs.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_cliffs.json) vs. previous [perf_ab_chunked.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/perf_ab_chunked.json):

| Metric (Prototype `4` Cry d'Er) | Old `575` Instanced Blobs | **New `160` Cliff Buttress Strips** | Delta |
| --- | ---: | ---: | ---: |
| **Rock Draw Calls** | `35` (`48` chunks × active) | **`1`** | **`-34` calls** |
| **Rock Triangles** | `~189,216` (`833k` originally!) | **`7,650`** | **`-96.0%` (`-109×` vs. `2,579`!)** |
| **Total `4_proto_moving` Calls** | `449` | **`415`** (identical to `2_orig_moving`!) | **`-34` calls** |
| **Total `4_proto_moving` Tris** | `3,619,060` | **`3,432,214`** | **`-186,846` tris** |
| **Prototype vs. Original Parity** | `3,619k` vs `3,424k` | **`3,432k` vs `3,424k`** | **Virtually zero overhead** |

*(Honest note: headless Edge reported `32.2 fps` for `4_proto_moving` AND `32.9 fps` for unchanged `2_orig_moving` in this run — indicating GPU/driver thermal or power-state throttling vs. the earlier `60.0 fps` run, while exact draw-call and triangle counts confirm the prototype cliffs are strictly cheaper than the old blobs.)*

---

## 5. Remaining Limitations & Next Visual Step

- Procedural contour strips dramatically improve geological alignment, terrain fusion, material cohesion, and cost (`1` draw call, `7.65k` tris), and cleanly eliminate isolated pebbles on snow.
- For **hero close-ups** (`< 120 m` below *Bella Lui* or future Ski Mode), pairing these terrain-integrated cliff walls with **`3–4` handcrafted Blender `.glb` angular granite crag clusters** will add crisp silhouette overhangs that 4-row heightfield extrusions cannot produce alone.
