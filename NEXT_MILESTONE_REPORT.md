# Next Milestone Report — Snowpark GIS Verification (Track A) + Freestyle Character Prototype (Track B)

**Date:** 2026-12-27  
**Production Build:** `npm --prefix viewer run build` — **clean (`1.52 s`, `37` modules, `dist/assets/index-Cxi8F7kC.js`)**  
**Console / WebGL Errors:** **`0`**

---

## Track A — Snowpark Geographic Verification (`7b Easy Snowpark` & `7c Snowpark`)

### What Was Completed
- Completed a full local + official-map source-availability audit in [SNOWPARK_SOURCE_AUDIT.md](./SNOWPARK_SOURCE_AUDIT.md).
- Built reproducible LV95 verification script [scripts/verify_snowpark_gis.py](./scripts/verify_snowpark_gis.py) cross-referencing local `swissALTI3D` (`2 m` DTM), `2021` `swissSURFACE3D` (`0.5 m` DSM), **two vintages of `SWISSIMAGE` (`2020` & `2023`, `2 m/px` summer orthophotos)**, official Crans-Montana piste-map naming (`7b` vs `7c`), and supporting OSM vectors.
- Exported [data/processed/tier1/snowpark_verified_gis.json](./data/processed/tier1/snowpark_verified_gis.json) with **separate entries** for `7c Snowpark` and `7b Easy Snowpark`, exact elevation/slope/DSM−DTM stats, provenance tags, and confidence levels.
- Rendered 4 LV95 QA overlays under `reports/snowpark_gis_qa/`.

### Key Findings: Verified vs. Estimated
| Feature | Elevation / Drop | Area / Slope | Verification Status & Confidence |
| --- | --- | --- | --- |
| **`7c Snowpark` corridor (`ref F` Snowpark platter)** | `2,133.03–2,236.26 m` (`103.23 m` drop) | `32,916 m²` · median `15.99°`, p95 `35.3°` · `DSM−DTM` mean `0.00 m` | **Verified permanent halfpipe earthwork (`HIGH`)** — twin parallel excavated walls unmistakably visible in **both** `2020` & `2023` `SWISSIMAGE` and `swissALTI3D` slope map; real south exit extends `~25 m` past OSM `osm_way_96044548`. Overall corridor edges: `medium`. Seasonal kickers/rails/boxes: **`not confirmed` (none fabricated).** |
| **`7b Easy Snowpark` corridor (`ref E` Mérignou platter)** | `2,102.15–2,224.53 m` (`122.39 m` drop) | `35,116 m²` · median `13.24°`, p95 `25.29°` · `DSM−DTM` mean `0.002 m` | **Approximate inferred corridor (`LOW–MEDIUM`)** — gentler graded blue piste corridor corroborated by official naming (`7b Easy Snowpark` / *Easy Fun Zone*) and `swissALTI3D`, **no permanent excavated earthworks** visible in summer orthophotos. No winter features fabricated. |

### Evidence & QA Overlays
- [snowpark_qa_swissimage_2023.png](./reports/snowpark_gis_qa/snowpark_qa_swissimage_2023.png) — Shows excavated halfpipe inside south half of `7c` (`2023`).
- [snowpark_qa_swissimage_2020.png](./reports/snowpark_gis_qa/snowpark_qa_swissimage_2020.png) — Confirms multi-year persistence of the halfpipe earthwork (`2020`).
- [snowpark_qa_dtm_slope.png](./reports/snowpark_gis_qa/snowpark_qa_dtm_slope.png) — `swissALTI3D` slope map cleanly exposing the parallel excavated halfpipe walls & `7b`'s gentler gradient.
- [snowpark_qa_dsm_diff.png](./reports/snowpark_gis_qa/snowpark_qa_dsm_diff.png) — `DSM − DTM` confirms zero trees/buildings inside either corridor.

### Missing Evidence for High-Confidence Sign-Off
- Georeferenced high-resolution official Crans-Montana winter piste map PDF distinguishing `7b` vs `7c` borders.
- Winter-season orthophoto (`0.1–0.25 m`) or dated *Alaïa Parks* layout / ground-level photos.
- Historical `SWISSIMAGE HIST` / `LUBIS` archive imagery.

---

## Track B — Rigged Freestyle Skier Prototype (`freestyle_skier.glb`)

### Tooling Finding & Practical Solution
- **Blender is not installed locally** (`Get-Command blender` returned nothing; no `Blender Foundation` install directory).
- To deliver a real, rigged, deforming `SkinnedMesh` without blocking or spending Meshy credits, built reproducible pure-Python binary glTF 2.0 generator [scripts/build_freestyle_skier_glb.py](./scripts/build_freestyle_skier_glb.py) producing [viewer/public/models/freestyle_skier.glb](./viewer/public/models/freestyle_skier.glb) (**`373.9 KB`, `28` bones, `3` `SkinnedMesh`es, `9` total meshes down from `~42`, `3,544` tris**).
- Validated topology with `bob inspect --json` (all solid meshes watertight `WT=ok`, `0` non-manifold edges).

### Character Identity, Rig & Game Integration
- **Design:** Stylized-realistic `1.78 m` freestyle skier — oversized alpine teal-slate/cream-sand/terracotta shell jacket with draped hood & flared hem, wide baggy charcoal snow pants, matte helmet, curved reflective bronze-amber goggles (`Head_Helmet_Goggles` separate mesh ready for First-Person hiding), insulated gloves, articulated ski boots, bindings, tapered poles with powder baskets, and `1.78 m` **twin-tip freestyle skis** with symmetric nose & tail rockers + embedded PIL PBR textures.
- **Rig (`28` bones):** `Root`, `Hips`, `Spine1/2`, `Chest`, `Neck`, `Head`, `EyeSocket`, `Clavicle/UpperArm/Forearm/Hand/PoleSocket` (`L/R`), `Thigh/Shin/Foot/SkiRoot` (`L/R`), plus secondary cloth bones (`JacketHem`, `Hood`).
- **Integration ([viewer/src/skiing/skierRig.js](./viewer/src/skiing/skierRig.js)):** Driven directly through **`skierPoseContract.js`** with zero changes to `skiPhysics.js`. Supports grounded neutral, crouched/tuck, carving/body lean, airborne posture, landing compression, stumble wobble, and secondary hem/hood sway. Keeps procedural `skierModel.js` intact for contact shadow, GPU spray, fallback safety, and live A/B toggling (`window.__CM_SKI__.setCharacterMode('freestyle' | 'procedural')`).

### Visual Validation & Refinements Made
Inspected live in-game screenshots in `reports/trackb_freestyle_qa/` via [scripts/test_trackb_freestyle.mjs](./scripts/test_trackb_freestyle.mjs) (**`0` console errors**):
- **Issues caught & fixed in round 2–3 (v2.1):** Rebuilt silhouette with athletic sloped shoulders, separate `SleeveShell` raglan texture, closed matte dark neck gaiter (eliminating collar gap), matte graphite helmet + wider bronze-gold mirrored goggles, dropped hood resting on upper back (removing rear collar spike), widened jacket hem (eliminating pelvis bleed-through), extended baggy cargo pants cuffs down over ski boots (`y=0.09 m`), fixed arm/elbow rotation signs in `skierRig.js` so neutral/carve/crouch/airborne arms spread naturally forward & out (fixing the handcuffed airborne pose), and verified `0` double-transform on `07_procedural_compare.png` (`454.1 KB`, `3,864` tris, `10` meshes, `4` `SkinnedMesh`es, `28` bones).
- Captures: [01_front_neutral.png](./reports/trackb_freestyle_qa/01_front_neutral.png) · [02_rear_neutral.png](./reports/trackb_freestyle_qa/02_rear_neutral.png) · [03_side_neutral.png](./reports/trackb_freestyle_qa/03_side_neutral.png) · [04_carving_lean.png](./reports/trackb_freestyle_qa/04_carving_lean.png) · [05_crouch_tuck.png](./reports/trackb_freestyle_qa/05_crouch_tuck.png) · [06_airborne_jump.png](./reports/trackb_freestyle_qa/06_airborne_jump.png) · [07_procedural_compare.png](./reports/trackb_freestyle_qa/07_procedural_compare.png).

### Known Limitations (Prototype Stage)
- Character is a **genuinely usable rigged prototype** (clean silhouette, smooth skinning, huge leap over the racing bib placeholder), not yet a final hero Blender sculpt — minor shoulder/elbow crease polish, hand-IK grabs, switch riding, ski flex bones, and seated lift poses are slated for Phases 3–4 once Blender is optionally installed or generator rings are refined further.
- `Head_Helmet_Goggles_7` curved visor is an open sheet (`B=48` edges, intentional single-shell visor rendered double-sided).
- `7b` boundary stays `low_medium` confidence pending official georeferenced winter piste map PDF.

---

## Recommended Next Steps
1. **Track A follow-up:** Obtain official Crans-Montana winter piste map PDF (plus optional winter orthophoto / *Alaïa Parks* layout) to promote `7b` and `7c` outer boundaries to `high` confidence before Phase 5 Snowpark grading.
2. **Track B / Phase 3–4 continuation:** Wire `EyeSocket` First-Person camera toggle (`V`/`C`, hiding `Head_Helmet_Goggles`), add switch stance/butters/3D air physics in `skiPhysics.js`, and upgrade `skierRig.js` with live hand-IK grabs and independent ski camber flex.
