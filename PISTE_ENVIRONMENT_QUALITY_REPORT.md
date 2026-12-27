# Piste Environment Quality Report

**Date:** 2026-12-27  
**Corridor:** *Cry d'Er – Bella Lui – Nationale* (`12` chunks, **`85`** audited downhill piste segments)  
**Audit Script:** [audit_corridor_piste_env.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/audit_corridor_piste_env.py) · **Audit JSON:** [piste_environment_audit.json](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/piste_environment_audit.json)  
**Rock Generator:** [build_prototype_rocks.py](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/scripts/build_prototype_rocks.py) (`schemaVersion: 2.0.0`)

---

## 1. Worst Identified Piste Sections (Before Fix)

Auditing all `85` downhill piste segments inside the `12`-chunk corridor flagged **`20` close (`< 18 m`) cliff-wall hits** across `5` pistes:

| Piste | Difficulty | Before Min Cliff Dist | Before `<18 m` Hits | **After Min Cliff Dist** | **After `<18 m` Hits** | Adjacent Rock |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `osm_way_29909982` *(unnamed)* | Red | **`2.6 m`** | `6` | **Cleared** | **`0`** | `100.0%` |
| *Pas du Loup* (`471962121`) | Red | **`8.1 m`** | `8` | **`32.9 m`** | **`0`** | `19.3%` |
| *Marmottes* (`214359870`) | Red | **`11.2 m`** | `2` | **`48.0 m`** | **`0`** | `47.1%` |
| *Col du Pochet* (`263070225`) | Black | **`14.3 m`** | `2` | **`54.5 m`** | **`0`** | `48.8%` |
| `osm_way_970183090` *(unnamed)* | Red (`11.9°` max!) | **`17.4 m`** | `2` | **`47.4 m`** | **`0`** | `91.7%` |

---

## 2. Changes Implemented

1. **Piste-Focused 3-Tier Rock Formation System (`build_prototype_rocks.py` v2.0.0):**
   - **`< 24 m` from any groomed piste:** **No vertical cliff walls** unless the real 2 m DTM is sheer (`slope ≥ 46°`) and `SWISSIMAGE` confirms bare rock.
   - **Tier A (`24–160 m`, `44` formations):** Shorter (`2–5` steps), lower (`2.6–5.2 m`), craggy organic rock ribs flanking pistes without forming concrete-like walls.
   - **Tier B (`> 160 m`, `131` formations):** Irregular fractured alpine buttresses (`3–7` steps, `4.2–8.8 m` tall) along *Bella Lui* and surrounding cliff bands.
   - **Irregularity improvements:** Independent per-vertex height/protrusion jitter (`0.62–1.32×`), randomized shoulder ratio (`0.46–0.78`), and slight angle wander (`±0.22 rad`) break uniform horizontal ridge crests.
   - **Lighter cost:** **`4,560` triangles**, **`1` draw call**, **`144 KB`** (down from `7,650` tris / `229 KB`).
2. **Organic Piste-Edge Berm & Powder Transitions (`viewer/src/terrain.js`):**
   - Inside `protoBlend`, added subtle organic snowcat berm breakup (`tNoiseSmooth(wp.xz * 0.042)`) and a soft cool powder trough just outside the groomed edge so transitions feel sculpted rather than razor-uniform.

---

## 3. Visual QA Screenshots (`1280×800`, Headless Edge D3D11)

- [02_bella_lui_normal.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/02_bella_lui_normal.png) — *Bellalui* black run ridge & left escarpment (Noon).
- [04_cry_der_normal.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/04_cry_der_normal.png) — *Cry d'Er* wide landscape with *Boulevard*, *Merignou*, *T2*, *Skivideo* (Noon).
- [05_bella_lui_golden.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/05_bella_lui_golden.png) — *Bella Lui* ridge in Golden Hour lighting.

**Confirmed improvements:**
- Zero artificial wall-like strips sit against ski pistes across all `85` corridor segments.
- *Bellalui* and *Cry d'Er* ridges show clean groomed snow transitioning smoothly into cool powder and integrated dark Valais gneiss outcrops.
- Golden Hour (`05_bella_lui_golden.png`) produces crisp warm-sun / cool-shadow sculptural depth across the rock faces and ski corridors.
- **Navigation re-verified:** `0 m` XZ drift during wobble zoom-in/out and turntable orbit.

---

## 4. Remaining Honest Visual Defects

- **Far-left sheer valley wall (outside immediate pistes):** Visible vertical texture stretching remains on the steepest bare DEM wall west of *Bella Lui* in `02_bella_lui_normal.png` / `05_bella_lui_golden.png` (`terrain.js` smooth heightfield limitation on near-vertical drops).
- **Hero close-up `< 100 m` rock silhouettes:** Procedural 4-row ribs work well from medium/overview/skiing distance, while `3–4` handcrafted Blender `.glb` crag clusters would further elevate true close-up angularity.
- **Production build:** Verified clean (`1.07 s`).
