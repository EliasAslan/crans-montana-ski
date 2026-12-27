# Next Terrain Expansion Plan — Violettes / Aminona Corridor

**Date:** 2026-12-27  
**Selected Next Area:** **`East — Violettes / Aminona`** (`E: 2,605,000–2,607,000`, `N: 1,129,000–1,133,000`, **`8` chunks / `8.0 km²`**)  
**Local Bounds:** `X: +1,000 .. +3,000`, `Z: -2,000 .. +2,000` (shares exact `4 km` N–S seam with current *Cry d'Er – Bella Lui* prototype!)

---

## 1. Adjacent-Chunk Data Audit (Verified from `tier1/` Data)

| Candidate Corridor | Size | Downhill Pistes (`poly/hybrid` widths) | Lifts | Buildings | Strategic Verdict |
| --- | --- | ---: | ---: | ---: | --- |
| **`East — Violettes / Aminona`** | **`8 km²`** | **`34` (`10` poly/hybrid!)** | **`3`** | **`138`** | **RECOMMENDED NEXT** — richest ski/forest/alpine continuity |
| `North — Plaine Morte` | `9 km²` | `9` (`0` poly) | `3` | `5` | Phase 3 (high-glacier rock/snow sector) |
| `South — Village / Arnouva` | `6 km²` | `1` (`0` poly) | `2` | `885` | Separate Village Architecture pass |
| `West — Merbé / Chetzeron` | `8 km²` | `3` (`1` poly) | `0` | `61` | Low priority (mostly edge forest/slopes) |

---

## 2. Why Violettes / Aminona First

1. **Seamless Geographic Continuity:** Extends the existing `N: 1,129–1,133` prototype band directly east across *Les Violettes*, *La Tsa*, *Cabane de Bois*, and upper *Aminona* — zero floating patch or isolated seam!
2. **Highest Ski-Piste & Width-Evidence Value:** `34` downhill pistes (`10` backed by real OSM polygon/hybrid width evidence), exercising forest-lined runs, mid-mountain restaurants, and open alpine bowls.
3. **Proven Low-Cost Data Footprint:** Only **`8` additional `1 km²` tiles** of:
   - `ch.swisstopo.swisssurface3d-raster` (`0.5 m` DSM, `~115–120 MB` raw)
   - `ch.swisstopo.swissimage-dop10` (`2.0 m` RGB COG, `~1.4 MB` raw)
   - `ch.swisstopo.swisstlm3d-wald` WMS (`2.0 m/px`, `~180 KB` PNG)
   - `swissALTI3D` 2 m DTM (**already local!**)

---

## 3. Controlled Expansion Strategy (Reusing Proven Architecture)

1. **Acquire & verify** the `8` overlapping `swisstopo` tiles (`100%` overlap + `< 0.05 m` median open-ground `DSM − DTM` check).
2. **Bake combined `5×4 km` (`20 km²`) prototype assets** using the exact existing scripts (`build_prototype_corridor.py` + `build_prototype_rocks.py` v2.0.0) — preserving:
   - `2.0 m/px` `swissTLM3D + CHM` forest mask + blue-noise trees
   - `2.0 m/px` smooth-union SDF piste mask (gradient-clamped widths)
   - Piste-aware `24 m` clearance Tier-A/B rock ribs (`SWISSIMAGE` + scree + steep cliff evidence)
3. **Validate with the exact same 6-view baseline script** (extending to `5` *Violettes* & `6` *Aminona* views) + confirm `< 0.05` performance delta on `1280×800`.
4. **Keep `window.__CM_PROTO__` reversible** so A/B comparison stays instant throughout rollout.

**Also fix during expansion:** Investigate and eliminate the narrow zig-zag shadow artifact directly beneath the *Cry d'Er* building overhang caught in `after/04_cry_der_closeup_ski.png`.
