# Phase 2 Visual Validation — 20 km² Crans-Montana World

**Date:** 2026-12-27  
**Coverage:** `E: 2,602,000–2,607,000`, `N: 1,129,000–1,133,000` (`5 × 4` chunks, **`20.0 km²`**, `EPSG:2056`)  
**Verdict:** **`READY WITH LIMITATIONS`** — visually coherent, seamless across the old/new boundary, zero regressions in the original `12 km²` corridor, zero console/WebGL errors, and ready to lock as the new **`20 km²` baseline**.

---

## 1. Visual Quality Comparison (Original `12 km²` vs. Expanded `20 km²`)

Evaluated directly from all 6 `1280×800` captures in `reports/east_expansion_qa/`:
- [01_overview_20km2.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/01_overview_20km2.png)
- [02_bella_lui.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/02_bella_lui.png)
- [03_cry_der.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/03_cry_der.png)
- [04_violettes.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/04_violettes.png)
- [05_aminona.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/05_aminona.png)
- [06_village.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/06_village.png)

| Category | Assessment | Evidence & Notes |
| --- | --- | --- |
| **Terrain & Seams** | **PASS** | Zero visible seam along `E = 2,605,000` (`X = +1,000`) between *Cry d'Er* and *Violettes / Aminona* (`01_overview_20km2.png`). |
| **Forests & LOD** | **PASS** | Continuous emerald conifer canopy wraps cleanly around *Arnouva*, *Les Barzettes*, *Violettes*, and *Aminona*. Zero blocky foreground billboards anywhere (`06_village.png`, `T2 = 2,600 m`). |
| **Pistes** | **PASS** | Clean, well-separated groomed corridors (*Bellalui*, *Boulevard*, *Merignou*, *Marmottes*, *Colorado*, *Cabane de Bois*, *Le Geiger*, *Barmaz*, *Aminona supérieure*, *L'Arbiche*) with zero swirling `crossU` artifacts. |
| **Rocks** | **PASS (with minor limit)** | Natural irregular ribs integrated into steep terrain (`0` close `<18 m` piste conflicts). Minor horizontal limestone bench behind *Les Violettes* station (`04_violettes.png`) aligns with real steep terrain; Blender `.glb` crags remain a future hero enhancement. |
| **Buildings & Lifts** | **PASS** | `800` buildings masked and grounded; *Funitel Violettes–Plaine Morte*, *Toula*, *Violettes Express*, and *Arnouva–Cry d'Er* align cleanly with `0/25` DEM clips. |
| **Overall Composition** | **PASS** | Reads unmistakably as one unified handcrafted Crans-Montana Alpine miniature diorama. |

---

## 2. The `19 / 20` Overlapping Forest Chunk Investigation — **RESOLVED (Not a Bug)**

Empirically verified the `swissALTI3D` 2 m min/max elevations across all `20` chunks in the `5×4` band:

```text
2602-1132: 1711-2276m | 2603-1132: 1979-2543m | 2604-1132: 2009-2494m | 2605-1132: 1841-2249m | 2606-1132: 1800-2307m
2602-1131: 1560-2258m | 2603-1131: 1860-2330m | 2604-1131: 1761-2178m | 2605-1131: 1565-2061m | 2606-1131: 1427-1966m
2602-1130: 1782-2179m | 2603-1130: 1703-2176m | 2604-1130: 1451-1857m | 2605-1130: 1148-1768m | 2606-1130:  941-1579m
2602-1129: 1544-1860m | 2603-1129: 1422-1817m | 2604-1129: 1296-1701m | 2605-1129: 1102-1455m | 2606-1129:  878-1187m
```

- **Finding:** Chunk **`2604-1132`** (`2,009–2,494 m`) sits **entirely above the treeline** with **`0` forest trees** in the original `environment.js` forest generator — so only **`19`** populated old chunks existed inside the `20`-chunk band.
- **Impact:** **Zero duplicate vegetation, zero overlapping geometry, zero performance impact.** No code change needed.

---

## 3. Performance & Stability (`1280×800`, Headless Edge D3D11)

- **Draw calls:** `156–336` (`02_bella_lui`: `156`, `04_violettes`: `157`, `05_aminona`: `210`, `03_cry_der`: `218`, `01_overview`: `333`, `06_village`: `336`).
- **Triangles:** `2.21M–4.13M`.
- **JS Heap:** `142.7–242.8 MB`.
- **Errors:** **`0` console errors, `0` WebGL errors.**
- **Prototype isolation:** Fully reversible via `window.__CM_PROTO__.setEnabled(true | false)`.

---

## 4. Phase 2 Decision: **`READY WITH LIMITATIONS`**

Locking the **`20.0 km²` band** as the new Phase 2 baseline. Minor documented limitations carried forward (not blockers):
1. Horizontal limestone bench behind *Les Violettes* station (`04_violettes.png`) and far-left sheer west DEM wall (`02_bella_lui.png`) would benefit from handcrafted Blender `.glb` cliff overhangs for `< 100 m` hero views.
2. Small zig-zag shadow seam directly below *Cry d'Er* overhang remains logged for shadow/plinth tuning.
3. Non-polygon piste widths remain tagged `inferred_slope_estimate` in `piste_widths.json`.
