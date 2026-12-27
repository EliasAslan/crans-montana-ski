# East Expansion Report — Violettes / Aminona (`20.0 km²` Prototype)

**Date:** 2026-12-27  
**Build:** `npm --prefix viewer run build` — clean (`1.05 s`, `dist/assets/index-CJV6vb91.js`)  
**A/B Toggle:** `window.__CM_PROTO__.setEnabled(true | false)` (cleanly replaces **`19` of `20`** overlapping old forest chunks!)

---

## 1. What Was Built (Unified `20.0 km²` Seamless Band)

- **No patch seam:** Extended `acquire_prototype_swiss_data.py`, `process_prototype_chm_and_forest.py`, `build_prototype_corridor.py`, and `build_prototype_rocks.py` to one continuous **`2500 × 2000 px @ 2.0 m/px`** grid (`E: 2,602–2,607`, `N: 1,129–1,133`).
- **`18,874` CHM-driven blue-noise trees** across `20` spatial chunks (`spruce: 4,568`, `pine: 7,759`, `larch: 2,839`, `snow_spruce: 3,708`).
- **`285` piste-aware irregular fractured cliff ribs** (`74` Tier-A piste-side + `211` Tier-B surrounding, **`7,332` tris**, **`1` draw call**, `232 KB`).
- **Matched `TIER2_DIST = 2,600 m`** in [prototypeCorridor.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/prototypeCorridor.js) so foreground conifers in *Violettes* & *Aminona* stay rounded and organic (matching `environment.js`).

---

## 2. Multi-View Performance Snapshot (`1280×800`, Headless Edge D3D11)

From [east_expansion_perf.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/east_expansion_perf.json):

| View | Draw Calls | Triangles | Forest Chunks (`62` total) | JS Heap |
| --- | ---: | ---: | --- | ---: |
| `01_overview_20km2.png` (`1`) | `333` | `3.76M` | `43` vis / `19` proto (`T2:4, T3:39`) | `142.7 MB` |
| `02_bella_lui.png` (`3`) | `156` | `2.21M` | `43` vis / `19` proto (`T2:7, T3:36`) | `162.3 MB` |
| `03_cry_der.png` (`4`) | `218` | `3.13M` | `43` vis / `19` proto (`T2:11, T3:32`) | `185.7 MB` |
| `04_violettes.png` (`5`) | `157` | `2.58M` | `43` vis / `19` proto (`T2:3, T3:40`) | `202.8 MB` |
| `05_aminona.png` (`6`) | `210` | `3.42M` | `43` vis / `19` proto (`T2:9, T3:34`) | `208.1 MB` |
| `06_village.png` (`7`) | `336` | `4.13M` | `43` vis / `19` proto (`T2:17, T3:26`) | `242.8 MB` |

- **`0` console / WebGL errors** across all 6 views.
- Original `12 km²` views (`02_bella_lui`, `03_cry_der`) preserved visual quality cleanly with **lower** draw calls (`156` / `218`).

---

## 3. Visual QA Captures

- [01_overview_20km2.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/01_overview_20km2.png) — Seamless `20 km²` band across *Cry d'Er*, *Bella Lui*, *Violettes*, and *Aminona*.
- [04_violettes.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/04_violettes.png) — *Les Violettes*, *Marmottes*, *Colorado*, *Cabane de Bois*, *Le Geiger*, *Barmaz*, *Le Plat*, *Toula*.
- [05_aminona.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/east_expansion_qa/05_aminona.png) — *Aminona* forested runs, *L'Arbiche*, *La Tsa*, *Mont Bonvin*.

**Expansion Quality Gate: PASSED.**  
*Minor noted polish target:* A horizontal limestone bench directly behind *Les Violettes* station (`04_violettes.png`) aligns with real terrain relief and could benefit from handcrafted Blender `.glb` cliff overhangs during hero polish.

---

## 4. Recommended Next Expansion Area

**`North — Plaine Morte / Glacier Ridge` (`E: 2,602–2,607`, `N: 1,133–1,136`, `15 km²`)** — completes the entire upper alpine massif (*Plaine Morte*, *Mont Bonvin*, *Toula* top stations) directly north of our verified `20 km²` band, leaving only the lower village skirt (`South`) and minor outer edges.
