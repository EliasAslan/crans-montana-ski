# Crans-Montana — Prototype Corridor QA Report

**Date:** 2026-12-27  
**Corridor:** *Cry d'Er – Bella Lui – Nationale* (`12.0 km²`, `E: 2,602,000–2,605,000`, `N: 1,129,000–1,133,000`, `EPSG:2056`)  
**Prototype Module:** [prototypeCorridor.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/prototypeCorridor.js) · **Builder:** [build_prototype_corridor.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_prototype_corridor.py)  
**A/B Toggle:** `window.__CM_PROTO__.setEnabled(true | false)` (default ON; leaves remaining `87` chunks unchanged)

---

## 1. What Changed

1. **Chunked 3-Tier Hybrid Forest (`9,094` trees, `12` spatial `1×1 km` chunks):**
   - Driven by official `swissTLM3D Forest` (`2.0 m/px`) + filtered `CHM = DSM − DTM` (building-masked, cliff-filtered, clamped `0–38 m`).
   - Replaced uniform `19 m` grid placement with **blue-noise dart-throwing** (`7.4–11.5 m` dense interlocking canopy spacing; `10.5–12 m` feathered edges/bush; CHM clearings `< 1.8 m` respected).
   - **3-tier LOD:** Tier 1 Hero (`< 480 m`), Tier 2 Standard (`480–1,350 m`), Tier 3 Cross-billboard Impostors (`> 1,350 m`, `6` tris/tree), with selective chunk shadow casting (`≤ 1,450 m`).
2. **High-Res `2.0 m/px` Forest Underlay & Union-SDF Piste Mask (`2.29 MB` total asset pack):**
   - Eliminated discontinuous per-segment `crossU` swirling moiré inside the prototype box via smooth-union SDF blending (`k = 3.2 m`).
   - Gradient-clamped **`21` pistes** with `> 25 m` raw polygon width swings (`|dw/ds| <= 0.22 m/m`), preserving real wide bowls and narrow chutes without single-vertex spikes.
   - Deepened prototype forest-floor canopy shadow bed (`0.86` blend weight, softer snow dappling).
3. **3D Stylized Valais Gneiss Rock Outcrops (`2,579` anchors, `12` spatial chunks):**
   - 4 modular stepped-strata rock formations with world-space slope-normal snow-on-rock ledge caps, culled beyond `3,400 m`.
4. **Live QA Visual Polish Applied After First Inspection:**
   - Removed toy-like horizontal white zebra stripes on `snow_spruce` via **world-normal top-down snow dusting** (`smoothstep(0.62, 0.90, wn.y)`).
   - Seated rock outcrop geometry deeper with stepped strata shoulders to reduce the "pebbles sitting on snow" look.

---

## 2. Measured vs. Procedurally Approximated

- **Geographically Measured:** `swissALTI3D` 2 m DTM, `swissTLM3D Forest` class boundaries (closed / sparse / bush), building-masked `CHM` canopy heights & clearings (`+0.004 m` median open-ground error), OSM piste centerlines, lift corridors & building footprints (`662` masked).
- **Procedurally Approximated:** Individual tree stem coordinates (blue-noise within canopy pixels), species mix (`spruce: 1,888`, `pine: 3,669`, `larch: 1,417`, `snow_spruce: 2,120`), rock outcrop shapes & placements, gradient-clamped piste widths where polygon rays spiked.

---

## 3. Critical Visual Assessment

**What Improved:**
- Forest boundaries and ski-run clearings around *Cry d'Er*, *Arnouva*, and *2b · Les Planches* align crisply to real Alpine corridors with zero grid artifacts.
- **0 console errors / 0 WebGL errors** during live load and inspection on `http://localhost:5175/`.
- Crisp `2.0 m/px` piste edges eliminate swirling `crossU` corduroy artifacts inside the corridor.

**What Still Looks Wrong (Honest Critique):**
- **Forest floor & tree cohesion:** Prior to the post-inspection deepening (`0.66 → 0.86`), bright snow still showed between trees at close range; needs visual re-check after reload.
- **Rock outcrops:** Even with stepped strata, procedural dodecahedron clusters lack the crisp fractured silhouette of handcrafted Blender gneiss cliffs — **Blender hero rock meshes** are recommended before full rollout.
- **Shadow acne & streaks:** Visible sawtooth shadow acne remains under the *Cry d'Er* summit station eaves and elongated tree shadows on steep slopes; shadow `bias`/`normalBias` tuning is still needed.
- **Narrow-viewport UI overlap:** At `~714 px` width in the browser pane, top-right lighting buttons overlap `Search /` (unrelated to world rendering).
- **QA-mode FPS:** `11–20 fps`, `305 calls`, `3,148k tris` (`L0:7 L1:23 L2:32 L3:37`, `221.7 MB` heap) observed in **`QA / Debug` mode** (inflated by QA tubes/cones/markers). Clean **Showcase-mode** DevTools measurement with `window.__CM_PERF__()` is still needed for a fair apples-to-apples before/after table.

---

## 4. Readiness Verdict

**Partially ready — do NOT roll out resort-wide yet.**  
The **data pipeline (`swissTLM3D` + filtered `CHM` + `2.0 m/px` union-SDF piste mask + blue-noise chunked 3-tier forest)** is validated, compact (`2.29 MB` per `12 km²`), and clearly superior to the old OSM/grid baseline. Before expanding to all `99` chunks:
1. Re-inspect the updated `snow_spruce` top-down snow dusting and deeper forest floor live on `http://localhost:5175/`.
2. Replace procedural rock slab clusters with `3–4` handcrafted Blender `.glb` Valais cliff/outcrop meshes.
3. Tune directional shadow `bias`/`normalBias` and record clean **Showcase-mode** FPS/`shadowUpdates` with `window.__CM_PROTO__.setEnabled(false)` vs. `(true)`.
