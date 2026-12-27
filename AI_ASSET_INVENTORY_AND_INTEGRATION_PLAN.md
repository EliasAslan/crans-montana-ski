# AI-Generated 3D Asset Inventory & Integration Plan — Phase 1

**Date:** 2026-12-27  
**Originals (preserved untouched):** `data/raw/ai_assets/` (4 Meshy `.fbx` + 4 Gemini `.jpeg` references)  
**Processed Preview GLBs:** `data/processed/ai_assets/glb/`  
**Measured Telemetry:** [asset_inventory.json](./data/processed/ai_assets/asset_inventory.json)  
**Visual Captures:** `reports/ai_asset_inspection/` (`13` screenshots, `1280×800`, headless Edge D3D11, **`0` console/WebGL errors**)  
**Dev Preview Gallery:** `viewer/gallery.html` (`npm --prefix viewer run dev` → `/gallery.html`)

---

## 1. Asset Inventory & Quality Assessment

All 4 supplied 3D models are **Meshy `*_generate.fbx`** raw geometry exports — **not** textured/UV-unwrapped final `.glb`s. Every model is a **single non-indexed `mesh_node`**, uses Meshy's `~190`-unit scale centered near `(0, 0, 0)`, has **`0` embedded textures**, and has **`missingUvs: 1`** (no UV coordinates).

| Asset | Raw FBX / Ref Image | Normalized GLB | Raw Size (X×Y×Z) | Target Height & Pivot | Tris / Verts | Degenerate | Mats / Tex / UV | Status |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- |
| **Red Summit Gondola** | `Meshy_AI_Red_Summit_Gondola_20261227_generate.fbx` (`3.5 MB`) · `Gemini_Generated_Image_04435e1797e91234.jpeg` | `gondola_red_summit.glb` (`8.03 MB`) | `103.2 × 190.0 × 111.2` | `3.1 m`, `top_center` (`y ∈ [-3.1, 0]`) | `116,966` / `350,898` | `21` | `1` / `0` / **No UV** | **NEEDS CORRECTIONS** *(Best #1 candidate)* |
| **Skyline Cable Support** | `Meshy_AI_Skyline_Cable_Support_20261227_generate.fbx` (`2.2 MB`) · `Gemini_Generated_Image_ab901cf3d6c29841.jpeg` | `pylon_skyline_support.glb` (`5.13 MB`) | `100.3 × 190.0 × 63.1` | `12.0 m`, `bottom_center` (`y ∈ [0, 12]`) | `74,710` / `224,130` | `11` | `1` / `0` / **No UV** | **NEEDS CORRECTIONS** *(Best #2 candidate)* |
| **Alpine Gondola Station** | `Meshy_AI_Alpine_Gondola_Station_20261227_generate.fbx` (`10.6 MB`) · `Gemini_Generated_Image_285511944cd42d5d.jpeg` | `station_alpine_gondola.glb` (`23.38 MB`) | `170.3 × 86.3 × 189.8` | `10.5 m`, `bottom_center` (`y ∈ [0, 10.5]`) | `340,412` / `1,021,236` | `45` | `1` / `0` / **No UV** | **UNSUITABLE AS-IS** *(Fused cabins/pylon/cables)* |
| **Snow-Crowned Evergreen** | `Meshy_AI_Snow_Crowned_Evergreen_20261227_generate.fbx` (`4.9 MB`) · `Gemini_Generated_Image_fd36bb80b656ba07.jpeg` | `evergreen_snow_crowned.glb` (`10.75 MB`) | `131.6 × 189.8 × 123.4` | `15.0 m`, `bottom_center` (`y ∈ [0, 15]`) | `156,462` / `469,386` | `12` | `1` / `0` / **No UV** | **NEEDS CORRECTIONS** *(Hero close-range only, NOT mass forest)* |

### Detailed Per-Asset Findings (from Actual 3D Renders)
1. **Red Summit Gondola** ([iso](./reports/ai_asset_inspection/gondola_glb_iso.png), [back](./reports/ai_asset_inspection/gondola_glb_back.png)):
   - **Strengths:** Crisp, symmetric Alpine diorama silhouette matching the Gemini reference — curved hanger arm, cable grip, recessed windows, corner bumpers. Fits `VISUAL_STYLE_GUIDE.md` well.
   - **Issues:** Untextured clay, no UVs, `116,966` tris (`40×` over budget for `InstancedMesh` carriers), solid window panels (no transparency), and grip axis needs a **`90°` Y rotation check** against `lifts.js` (`cable along Z`).
2. **Skyline Cable Support** ([iso](./reports/ai_asset_inspection/pylon_glb_iso.png), [side](./reports/ai_asset_inspection/pylon_glb_side.png)):
   - **Strengths:** Clean single-component tower with concrete footing, gusset plates, ladder, catwalk railings, and 4× dual sheave batteries. **Correct axis orientation** (cross-arm along `X`, sheaves along `Z`, matching `viewer/public/models/README.md`).
   - **Issues:** Untextured clay, no UVs, `74,710` tris (`15×` over budget), thin ladder rungs risk collapsing during aggressive decimation.
3. **Alpine Gondola Station** ([iso](./reports/ai_asset_inspection/station_glb_iso.png), [back](./reports/ai_asset_inspection/station_glb_back.png)):
   - **Strengths:** Attractive curved standing-seam roof & timber station silhouette on the main structure.
   - **Critical Defect:** The Gemini reference included **two red gondola cabins, a steel cable pylon, and tension cables**, and Meshy **fused all of them into the single `340,412`-tri mesh**. Also untextured, no UVs, `23.38 MB`.
4. **Snow-Crowned Evergreen** ([iso](./reports/ai_asset_inspection/evergreen_glb_iso.png)):
   - **Strengths:** Chunky, sculpted snow-crowned spruce boughs — far nicer close-up silhouette than our current faceted `T1` trees (`5–20 m` distance flagged in Phase 4.5A).
   - **Issues:** Untextured clay, no UVs, `156,462` tris (**5.6 billion tris** if naively instanced across `36,007` trees!), and a **fused flat snow skirt at the base** that will float/clip on `15–35°` alpine slopes.

---

## 2. Classification Summary

- **Approved as-is for production:** **`0`** (all 4 lack UVs/textures and exceed runtime triangle budgets by `15–150×`).
- **Needs corrections (viable after texture/UV + decimation):**
  1. **Red Summit Gondola** (`gondola.glb` slot) — re-export textured from Meshy (or paint materials in Blender), decimate `116,966 → ~2,500–4,000` tris, verify `90°` Y rotation.
  2. **Skyline Cable Support** (`pylon.glb` slot) — re-export textured, decimate `74,710 → ~3,500–5,000` tris (preserve ladder/sheaves), normalize height to `1.0` in Y.
  3. **Snow-Crowned Evergreen** (optional `T0`/`T1` hero spruce slot `< 200 m` **only**) — remove base snow skirt, texture, decimate `156,462 → ~800–1,400` tris. Keep procedural `T2`/`T3` tiers for all distant/mid-range forest.
- **Unsuitable as-is:**
  1. **Alpine Gondola Station** — fused cabins, pylon, and cables cannot be placed cleanly alongside our real animated lifts. Regenerate the Gemini reference **without** cabins, pylon, or cables and re-run Meshy textured, OR manually separate in Blender and decimate to `< 6,000` tris.

---

## 3. Reproducible Conversion & Preview Pipeline

- **Zero extra npm dependencies** — reuses Three.js `r172` (`FBXLoader`, `MeshStandardMaterial`, `GLTFExporter`, `GLTFLoader`, `OrbitControls`).
- **Originals untouched:** `data/raw/ai_assets/` is read-only.
- **Script:** [convert_and_inspect_ai_assets.mjs](./scripts/convert_and_inspect_ai_assets.mjs) converts `.fbx` → normalized PBR `.glb` (`data/processed/ai_assets/glb/`), measures exact geometry/UV/texture/degenerate stats (`asset_inventory.json`), and captures consistent `iso`/`back`/`side` + `Alpine Noon` screenshots (`reports/ai_asset_inspection/`).
- **Dev-only gallery:** [viewer/gallery.html](./viewer/gallery.html) + [viewer/src/gallery.js](./viewer/src/gallery.js), served via dev-only middleware in [viewer/vite.config.js](./viewer/vite.config.js) (`/ai-raw`, `/ai-processed`). Features model switcher (keys `1–4`), `Processed GLB` vs `Raw FBX` toggle, `Studio`/`Alpine Noon`/`Golden Hour` lighting, wireframe/axes/bounds overlays, reference image thumbnail, and live geometry/material stats.
- **Production viewer unaffected:** `npm --prefix viewer run build` succeeds in `2.64 s` (`dist/assets/index-BfqiiGRW.js`).

---

## 4. Proposed Asset Preparation Operations

For each viable asset in **Phase 2 (Blender / Meshy Refine)**:
1. **Texture & UV unwrap:** Export the **textured** Meshy `refine` output (1024–2048 px PBR albedo/roughness/normal), or assign clean vertex colors / PBR materials matching `VISUAL_STYLE_GUIDE.md`.
2. **Cleanup & decimation:** Remove degenerate tris, remove fused ground snow skirt (`evergreen`), separate unwanted cabins/pylon/cables (`station`), and weld/index vertices + decimate to target budgets (`gondola`: `2.5–4k`, `pylon`: `3.5–5k`, `station`: `4–6k`, `evergreen T0`: `0.8–1.4k`).
3. **Orientation & pivot:** Match `viewer/public/models/README.md` exactly (`gondola`: grip at `y=0`, cabin `y<0`, cable along `Z`; `pylon`: height `1.0`, base `y=0`, cross-arm along `X`; `station`: real-world meters, base `y=0`, portal along `Z`; `evergreen`: base `y=0`, no skirt).
4. **LODs & collision:** Generate 1 lightweight LOD or reuse existing procedural fallbacks past `450 m`; use simple cylinder/box primitives for future skiing collision (`0.42 × scaleXZ` trunk radius, station footprint box) — **never** the high-poly visual mesh.

---

## 5. Geographic Integration Plan (Phase 2 — No Mass Placement Yet)

All placement MUST use existing verified EPSG:2056 / LV95 datasets (`features_local.json`, `world_coords.json` frozen origin) — **never** guessed coordinates:
- **`gondola.glb` (Priority #1):** Drop into `viewer/public/models/gondola.glb` — `assets.js` + `lifts.js` automatically instance it along existing animated cable paths (`Arnouva`, `Violettes Express`, `Aminona`, `Crans-Merbé-Cry d'Er`), keeping cables, pylons, and stations fully independent.
- **`pylon.glb` (Priority #2):** Drop into `viewer/public/models/pylon.glb` — automatically replaces procedural pylon instances along existing DEM-grounded pylon positions (scaled per pylon height).
- **`station.glb` (Priority #3, after clean re-generation):** Use **only** as an optional hero station shell aligned precisely to OSM station centers (`features_local.json` `cableEndpointsLocal`) and portal axis (`cableDir`). Keep real `swissBUILDINGS3D` footprints & animated cables independent.
- **`evergreen` (Optional close-range `T0`/`T1` only):** Do **not** replace the verified `36,007`-tree 3-tier procedural forest. Optionally assign the cleaned, skirt-free, decimated `evergreen` solely to `T1` (`< 200 m`) inside `prototypeCorridor.js` to fix the close-range faceted crowns noted in Phase 4.5A.
