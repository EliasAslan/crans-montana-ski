# Navigation Regression & Rock Visibility Report

**Date:** 2026-12-27  
**Screenshots Captured (`1280×800`, headless Edge D3D11):**
- [01_overview.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/01_overview.png)
- [02_bella_lui_normal.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/02_bella_lui_normal.png) (calibrated snow ledges `uSnowAmount = 1.0`)
- [03_bella_lui_exposed_debug.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/03_bella_lui_exposed_debug.png) (raw exposed rock debug `uSnowAmount = 0.0`)
- [04_cry_der_normal.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/04_cry_der_normal.png)
- [05_bella_lui_golden.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/05_bella_lui_golden.png)

---

## 1. Navigation Regression — Confirmed Causes & Fixes

Inspecting `git diff viewer/src/navigation.js` showed only the 3-tier `camera.near` change was added during optimization, which did **not** cause drift. Deep auditing of the full `navigation.js` controller revealed **4 real pre-existing interaction bugs** that compounded with earlier lag:

| Confirmed Bug | Root Cause in `navigation.js` | Targeted Fix Applied |
| --- | --- | --- |
| **Trackpad zoom hijacked into pan** | `Math.abs(e.deltaX) > 2` treated slight horizontal finger wobble during vertical zoom scrolling as a 2-finger pan. | Require horizontal dominance: `Math.abs(e.deltaX) > 4 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.1`. |
| **Touch 2-finger gestures fought each other** | `pinch`, `pan`, and `rotate` all mutated camera simultaneously on every `pointermove` with zero deadzone. | Added **`touchIntent` lock** (`pinch` `>10 px`, `rotate` `>0.08 rad`, `pan` `>8 px`) reset on finger lift. |
| **Target drifted during zoom in/out** | `applyCursorZoom` pulled `desiredTarget` toward cursor by `0.62` on zoom-in only, never returning on zoom-out. | Restrained pull (`0.62 → 0.28`) so inspecting a feature keeps the camera anchored on target. |
| **Close-up clipping margin** | Earlier 3-tier near-plane floor (`0.5 m`) was slightly coarse at `10–30 m`. | Restored close-up floor to `0.35 m` while keeping 3-tier hysteresis (no projection churn). |

### Interactive Navigation Validation (Automated Edge CDP on `4` Cry d'Er)
```text
startCam:   [-2050, 1508, 1050]   startTgt:   [-890, 743, -490]
zoomInCam:  [-1403, 1080,  191]   zoomInTgt:  [-890, 741, -490]   (6 ticks + deltaX:+3 wobble -> 0 m XZ drift!)
zoomOutCam: [-2050, 1506, 1049]   zoomOutTgt: [-890, 741, -490]   (6 ticks + deltaX:-3 wobble -> returns within 1 m!)
orbitCam:   [-2720, 1506,  117]   orbitTgt:   [-890, 741, -490]   (right-drag turntable orbit -> 0 m XZ drift!)
```

### Remaining Navigation Note
- **Left-drag = Pan, Right-drag / `Shift+Left` = Orbit.** On laptops without a dedicated right button, users who instinctively try left-drag to orbit still pan instead. Making orbit/pan mode cleanly discoverable (or swapping default only if requested) is a future UX choice — left unchanged here to avoid surprising existing muscle memory.

---

## 2. Rock Visibility Diagnosis (Normal vs. Exposed A/B)

Comparing [02_bella_lui_normal.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/02_bella_lui_normal.png) against [03_bella_lui_exposed_debug.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/prototype_qa/nav_rock/03_bella_lui_exposed_debug.png):

1. **Snow-on-rock shader washout (fixed):** Originally, `smoothstep(0.56, 0.76, rn.y)` coated **75–90%** of our slanted cliff strips in bright white snow because `protrude/cliff_h` gave face normals around `rn.y ~0.50–0.65`. Tightening snow strictly to flat ledges (`smoothstep(0.76, 0.91, rn.y) * 0.78`) and deepening Valais gneiss contrast (`rCrev = [0.09, 0.12, 0.17]`, `rSlate = [0.22, 0.25, 0.32]`) keeps steep cliff walls clearly exposed — so much so that `uSnowAmount = 1.0` and `0.0` now look nearly identical on vertical faces!
2. **Why rocks still blend gently from Overview (`01_overview.png`):**
   - The cliff buttress strips sit **tightly integrated** along *Bella Lui*'s left face and share the exact `512px` `getAlpineRockTexture()` of `terrain.js`. That eliminated the "floating grey pebbles" defect completely, **and** it means the real visual bottleneck for *overall* mountain rock readability is now **`terrain.js`'s own steep rock contrast** (notice the pale grey-blue rock on the upper walls in `01_overview.png` and subtle vertical stretching on the far-left sheer wall in `02_bella_lui_normal.png`).
3. **Recommended Next Visual Step (Do NOT Add More Rocks):**
   - Increase **Valais gneiss contrast** slightly on `terrain.js` exposed slopes (`slopeDeg > 36°` & `realRockPoly`) so natural cliff bands pop cleanly from Overview without adding extra geometry.
   - Author **`3–4` handcrafted Blender `.glb` angular granite crags** strictly for hero `< 120 m` close-ups along *Bella Lui*.
