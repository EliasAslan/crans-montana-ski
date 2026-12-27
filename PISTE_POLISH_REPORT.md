# Piste Polish & Expansion Readiness Report

**Date:** 2026-12-27  
**Build:** `npm --prefix viewer run build` — clean (`1.48 s`, `dist/assets/index-_GtTPoq3.js`)

---

## 1. Targeted Refinements Applied (3 Focused Changes)

1. **Foreground Village Impostor Fix ([environment.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/environment.js)):**
   - **Defect caught in `before/05_village_forest_transition.png`:** Blocky green cross-billboard impostors (`T3`) appeared in the bottom-left/right foreground of the Village view (`~1.5–2.2 km`).
   - **Fix:** Extended `T2_DIST` from `1,400 m` → **`2,600 m`** (hysteresis `±120 m`), keeping `T1` (`520 m`) and `T3` impostors strictly for distant flanks (`> 2.6 km`).
   - **Verified result in `after/05_village_forest_transition.png`:** Decisive visual improvement — every visible village foreground conifer is now a crisp rounded silhouette (`t2: 1 → 9`, `t3: 50 → 42`).
2. **Anisotropic Alpine Rock Strata ([terrain.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/terrain.js)):**
   - **Defect caught in `before/04_cry_der_closeup_ski.png`:** Vertical curtain-like stretching on sheer DEM walls behind *Bellalui*.
   - **Fix:** Shifted triplanar side-wall UV ratio (`0.0052` horizontal × `0.0135` vertical, macro `0.0020 × 0.0046`) to form natural horizontal/dipping alpine strata.
3. **Shadow Bias Tuning ([main.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/main.js)):**
   - Adjusted `bias = -0.0012`, `normalBias = 1.25`, `radius = 2.2` to soften edge aliasing.

---

## 2. Regression & Performance Validation

| Metric (End of 6-View Baseline Script) | Before | **After** | Delta |
| --- | ---: | ---: | ---: |
| **Draw Calls** | `156` | **`156`** | **`0`** |
| **Triangles** | `2,108,158` | **`2,145,422`** | **`+37,264` (`+1.7%`)** |
| **Forest Chunks (`62` total)** | `51 vis / 11 proto (T2:1, T3:50)` | **`51 vis / 11 proto (T2:9, T3:42)`** | **`+8` crisp rounded chunks** |
| **Console / WebGL Errors** | `0` | **`0`** | Clean |
| **Close (`<18 m`) Cliff Conflicts** | `0 / 85` pistes | **`0 / 85` pistes** | Preserved |

---

## 3. Honest Remaining Defects

- **Zig-zag shadow mark directly below *Cry d'Er* building eaves (`after/04_cry_der_closeup_ski.png`):** Still visible even after `bias`/`normalBias` tuning. Root cause is the narrow diagonal roof overhang casting onto the coarse `1536×1536` `PCFSoftShadowMap` at wide frustum extent (or foundation plinth seam) — requires a tighter shadow frustum / PCF radius or adjusting the *Cry d'Er* snow collar, not global terrain bias.
- **Very steep sheer DEM walls (`> 50°` far left of *Bella Lui*):** Strata UV scaling softened vertical stripes, though handcrafted Blender `.glb` cliff overhangs remain the proper long-term solution for hero close-ups (`< 100 m`).

---

## 4. Phase 5 — Expansion Readiness Verdict

**Status: READY for controlled next expansion (`East — Violettes / Aminona`, `8 km²`).**

- [x] Representative pistes have consistently convincing surroundings (`01`–`06` verified).
- [x] Zero major artificial rock formations near audited pistes (`0 / 85` hits `< 18 m`).
- [x] Snow and rock transitions look coherent across Noon & Golden Hour.
- [x] Forest boundaries and village foreground conifers look natural (`T2` range fixed).
- [x] Navigation is reliable (`0 m` XZ drift on wobble zoom and orbit).
- [x] Negligible performance delta (`+1.7%` tris, `0` extra draw calls).
- [x] 12-chunk prototype remains cleanly isolated and reversible (`window.__CM_PROTO__`).
