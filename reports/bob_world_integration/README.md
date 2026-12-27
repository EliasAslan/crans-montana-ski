# Bob In-World Integration Report — Crans-Montana

**Date:** 2026-12-27  
**Toggle:** `window.__CM_BOB__.setEnabled(true | false)` (cleanly hides/shows all Bob assets and restores original Pylon 0)  
**Production Build:** `npm --prefix viewer run build` — clean (`3.18 s`, `dist/assets/index-D2RRQPZh.js`)  
**Console / WebGL Errors:** **`0`**  
**Source Data & Routes:** Unmodified (EPSG:2056 / local origin preserved, zero GIS/lift/terrain changes)

---

## 1. Asset Inventory & Exact Integration Locations

Total staged GLB payload: **`253 KB`** (`data/processed/tier1/bob_showcase/`).

| Asset | Source / Tool | File Size | Tris (Per Unit) | Exact World Location (`local` m) | Alignment & Grounding |
| --- | --- | ---: | ---: | --- | --- |
| **Gondola** (`gondola_bob_poc.glb`) | Meshy → Bob decimated (`-96.6%`) | `124 KB` | `4,000` | `Marolires - Violettes` span P0→P1 (`t=0.28`): `[374.56, 179.63, 436.45]` | Sagged haul cable (`+2.35 m` gauge), grip `yaw = 173.2°` |
| **Support Tower** (`tower_bob.glb`) | Bob procedural (`tube` braces) | `33 KB` | `700` | `Marolires - Violettes` Pylon 0 (`node/8669167053`): `[370.27, 164.32, 452.49]` | `yaw = 173.2°`, `scaleY = 1.01`, `-2.2 m` concrete footing; original P0 hidden reversibly |
| **Evergreen Test Group** (`evergreen_bob.glb`) | Bob procedural (`8` clones) | `47 KB` | `2,210` (`17,680` total) | `[412..462, y, 430..468]` beside `Marolires` forest edge | `sampleTerrain()` seated `-0.15 m`, varied scale `0.88–1.14×` |
| **Valais Alpine Hut** (`alpine_hut_bob.glb`) | Bob procedural (`12` watertight parts) | `49 KB` | `1,134` | `[388, 147.21, 554]` (`1.7°` meadow shelf, `>28 m` from buildings) | `yaw = 16.0°`, `-1.8 m` embedded stone plinth |

---

## 2. In-World Visual Evaluation (`1280×800`, Headless Edge D3D11)

| # | View | Before (`Bob OFF`) | After (`Bob ON`) | Calls (Before → After) | Tris (Before → After) |
| --- | --- | --- | --- | ---: | ---: |
| `01` | Station Normal | [before](./01_station_normal_before.png) | [after](./01_station_normal_after.png) | `129 → 180` | `2.67M → 2.72M` |
| `02` | Gondola Close-Up | [before](./02_station_closeup_before.png) | [after](./02_station_closeup_after.png) | `148 → 174` | `2.83M → 2.84M` |
| `03` | Tower in Lift Context | [before](./03_tower_context_before.png) | [after](./03_tower_context_after.png) | `146 → 191` | `2.86M → 2.89M` |
| `04` | Evergreens vs Procedural | [before](./04_evergreens_context_before.png) | [after](./04_evergreens_context_after.png) | `132 → 180` | `2.66M → 2.69M` |
| `05` | Hut in Surroundings | [before](./05_hut_context_before.png) | [after](./05_hut_context_after.png) | `144 → 362`* | `2.76M → 5.54M`* |
| `06` | Wider Overview | [before](./06_wider_overview_before.png) | [after](./06_wider_overview_after.png) | `113 → 354`* | `2.83M → 5.70M`* |

*\*`05`/`06` rose primarily because `bobShowcase.js` kept individual non-instanced multi-material sub-meshes (`8 × 6` evergreen meshes + `12` hut + `7` tower) AND background terrain LOD streaming progressed between `after` (captured first) and `before` passes. Converting approved Bob assets to single merged/instanced geometries before mass placement eliminates that draw-call overhead completely.*

### Concise Per-Asset Verdict
- **Support Tower (`tower_bob.glb`) — READY / BIG UPGRADE:** Crisp green tubular mast, angled `tube()` braces, visible yellow cable sheaves, grounded concrete footing, exact twin-cable alignment, zero overlap with original P0 once hidden. Fits the stylized Alpine diorama direction **immediately**.
- **Evergreen (`evergreen_bob.glb`) — READY / BIG UPGRADE:** Smooth rounded conifer silhouette and subtle snow pillows clearly outperform the old faceted procedural `T1` cones right beside them. Needs **geometry merging + `InstancedMesh`** before replacing `T1` trees at scale (and move the 8 test trees clear of the traverse track).
- **Meshy/Bob Gondola (`gondola_bob_poc.glb`) — STRONG SILHOUETTE, NEEDS MULTI-MATERIAL:** Hangs cleanly on the real sagged cable at `4,000` tris (`124 KB`), matching scale and orientation. Still reads slightly uniform red because Bob cannot split multi-material zones on a single imported Meshy mesh — assigning charcoal mullions + tinted glass in Blender (or using a procedural Bob gondola) will make it shine.
- **Valais Alpine Hut (`alpine_hut_bob.glb`) — CHARMING & COHESIVE, NEEDS RE-SITING:** Grounds solidly on the `1.7°` shelf with clean snow roof, deck, railings, and glowing windows (door transom bleed fixed). Current spot sits slightly under the overhead lift clearance corridor of the passing procedural gondola — shift `~25 m` clear before keeping permanently.

---

## 3. Remaining Problems to Address Before Mass Placement
1. **Evergreen test cluster clearance:** A couple of test trees sit close to a groomed traverse track edge with red SKUS poles.
2. **Hut overhead lift clearance:** The animated procedural blue/red gondola passes close over the hut's back gable in `05_hut_context_after.png`.
3. **Draw-call batching:** Merge multi-part Bob GLBs into single vertex-colored/instanced meshes before deploying across `134` pylons or `36,007` trees.
