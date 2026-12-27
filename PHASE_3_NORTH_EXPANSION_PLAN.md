# Phase 3 Implementation Plan — North: Plaine Morte / Glacier Ridge (`15 km²`)

**Date:** 2026-12-27  
**Status:** Planning only (expansion NOT started yet)  
**Proposed Addition:** `E: 2,602,000–2,607,000`, `N: 1,133,000–1,136,000` (`5 × 3` chunks = **`15.0 km²`**)  
**Combined Target Coverage:** `E: 2,602,000–2,607,000`, `N: 1,129,000–1,136,000` (`5 × 7` chunks = **`35.0 km²`**, `2500 × 3500 px @ 2.0 m/px`)

---

## 1. Geographic Audit (Verified from Local `tier1/` Data)

- **Elevation Range:** **`1,909.6 – 2,994.4 m`** (`median: 2,527.2 m` — almost entirely high-alpine rock & glacier!)
- **Downhill Pistes (`19` total, `3` poly/hybrid width evidence):**
  - Iconic black/high-alpine runs: ***Kandahar*** (`29920240`), ***Dérupe*** (`198176942`), ***La Noire*** (`206829483`), ***Col du Pochet*** (`263070225`)
  - Off-piste / itinerary: ***Les Bosses*** (`29920235`, `yellow_itinerary`)
  - Blue glacier/bowl runs: ***Petit Mont Bonvin*** (`52469393`, `263982626`, `263982627`), ***Dahu*** (`263072066`)
- **Lifts (`6` total):** *Funitel Violettes–Plaine Morte*, *Zabona*, *Lac*, *Tsa*, *Petit Mont Bonvin*, *Toula*.
- **Buildings (`7` total):** High-alpine summit stations & refuges.

---

## 2. Why This Is the Right Phase 3 Expansion

- Directly shares the full **`5 km` northern edge** (`N = 1,133,000`) with our validated `20 km²` Phase 2 band.
- Completes **100% of the upper Crans-Montana alpine ski domain** (connecting top stations of *Bella Lui*, *Plaine Morte*, *Mont Bonvin*, *Toula*, and *Lac*!).
- Leaves only the lower village skirt (`South`) and outer flank edges for a clean final pass.

---

## 3. Data Acquisition Requirements (`15` New `1 km²` Tiles)

| Dataset | Count | Estimated Size | Status |
| --- | --- | --- | --- |
| **`swissALTI3D` 2 m DTM** | Local Tier 1 | `0 MB` | **Already local** |
| **`ch.swisstopo.swisssurface3d-raster` (0.5 m DSM)** | `15` tiles (`2602..2606 × 1133..1135`) | `~220 MB` raw | Ready via STAC |
| **`ch.swisstopo.swissimage-dop10` (2.0 m RGB COG)** | `15` tiles | `~2.5 MB` raw | Ready via STAC |
| **`ch.swisstopo.swisstlm3d-wald` WMS** | 1 seamless `2500×3500` PNG | `~480 KB` | Ready via WMS |

---

## 4. Special High-Alpine & Glacier Considerations

1. **Minimal Forest, High Rock/Glacier Focus:** Almost the entire `15 km²` box sits above treeline (`median 2,527 m`). Only minimal subalpine forest exists near `1,910–2,100 m`.
2. **Smooth Glacier vs. Fractured Cliff Differentiation:** On the flat *Plaine Morte* plateau (`slope < 12°`, `elev > 2,600 m`), preserve **clean, wind-scoured matte glacier snow** with subtle sastrugi/firn shading — do **NOT** clutter it with rock ribs! Reserve `Tier-B` irregular cliff ribs strictly for the steep *Mont Bonvin* / *Wildstrubel* / *Col du Pochet* bare-rock walls.
3. **High-Resolution Piste SDF:** Upgrade combined raster dimensions to **`2500 × 3500 px @ 2.0 m/px`** (fits comfortably under WebGL `4096×4096` max texture size across all devices!).
4. **Yellow Itinerary (*Les Bosses*):** Preserve un-groomed appearance distinct from groomed blue/red/black corridors.

---

## 5. Step-by-Step Execution Sequence

1. Extend `acquire_prototype_swiss_data.py` to `N: 1,129–1,136` (`35` tiles total, `20` cached + `15` new).
2. Re-run `process_prototype_chm_and_forest.py` (`2500×3500`), verify `< 0.05 m` open-ground residual.
3. Run `build_prototype_corridor.py` & `build_prototype_rocks.py` with glacier-plateau preservation (`slope ≥ 35°` rock rule).
4. Validate visually across **`2` Plaine Morte**, **`3` Bella Lui**, **`4` Cry d'Er**, **`5` Violettes**, **`6` Aminona**, and **`1` Overview** + `window.__CM_PERF__()` check.
