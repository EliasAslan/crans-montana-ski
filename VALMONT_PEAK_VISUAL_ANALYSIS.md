# Valmont Peak — Live Visual Reference Analysis

**Reference URL:** `https://valmont-peak.ai.studio/`  
**Analysis Date:** 2026-12-27  
**Reference Scope:** Visual and interactive observation of the deployed website only. No source code is available and none was inspected; no internal implementation techniques are inferred from visual appearance.  
**Constraint Check:** Analysis only — no game code modified, no assets generated, Phase 1 architecture and real Swiss LV95 (`EPSG:2056`) terrain data preserved.

---

## 1. Executive Summary

`Valmont Peak` is a **stylized low-poly floating Alpine diorama** (`2,480 m` peak to `1,420 m` base) with a disciplined, cohesive color palette, crisp architectural silhouettes, snow-laden conifer trees, clean time-of-day transitions, and lively resort-scale storytelling props.

Because it is a small tabletop diorama rather than a real-scale ski mountain, it should **not** be copied literally into Crans-Montana. In particular, its floating square base, flat-shaded triangular terrain, jagged zigzag cone trees, and cliff-face boulder blobs would weaken Crans-Montana's real `99 km²` geography and 1:1 Ski Mode feel.

Where `Valmont Peak` **genuinely outperforms** Crans-Montana's current visuals is:
1. **Color harmony and material cohesion** (deep pine greens instead of bright mint specks; warm honey-ochre timber; crisp saturated sport accents against cool snow shadows).
2. **Snow integration on trees** (generous, clearly readable snow resting on branches ties every tree visually to winter snowpack).
3. **Clean sky gradients and warm/cool lighting moods** (zero sky seams; strong sunset warmth and cozy window glow).
4. **Readable Alpine station/chalet craft and lived-in piste props** (clear signage, numbered multi-color gondola cabins, slalom gates, finish banner, snow cannon, floodlights, campfires, park gates).

**First recommended improvement:** **Forest color harmony, snow-on-bough integration, and silhouette upgrade** — starting with shader/material tuning (`forestFloor`, deeper spruce/pine greens, stronger snow accumulation on existing conifer tiers, and canopy clustering adjustments) before investing in hero `.glb` tree replacements.

---

## 2. Reference Screenshots & Observations (`Valmont Peak`)

Interactive controls observed on the live site: orbit/zoom camera, collapsible `Controls` toggle (`Hide`), continuous `Time of day` slider (`00:00`–`24:00`, default `10:30`), 5 camera presets (`Overview`, `Summit`, `Gondola`, `Village`, `Follow`), 3 snow modes (`Clear`, `Light`, `Flurry`), `Pause`/`Play`, and `Animation speed` (`0.0×`–`2.4×`).

| # | Screenshot | Viewpoint / State | Key Visual Observations |
| --- | --- | --- | --- |
| 1 | [step_4_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_4_shot_1.png) | `Overview`, `10:30`, `Light` snow | Full floating square diorama slab; twin snow-capped peaks framed against a clean cerulean-to-powder-blue sky; central gondola, left `SUNRIDGE` chairlift, base chalets, and `VALMONT PARK` shelf framed by dense evergreen groves. |
| 2 | [step_6_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_6_shot_1.png) | `Summit` close-up, `10:30` | `VALMONT PEAK 2,480m` open-frame station with dark slate trim, warm spherical wall lamps, snow-capped roof, teal `#02` and red `#01` cabins. Behind it, grey faceted cliff walls carry several flat-bottomed snow-topped boulders and a white mountain goat. |
| 3 | [step_13_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_13_shot_1.png) | `Gondola` mid-slope, `10:30` | Steel support pylons carrying twin cables and brightly colored numbered cabins (`#02` teal, `#05` white, `#04` blue, `#09` yellow). Clear piste framing with red/blue slalom poles, skiers, tripod snow cannon, floodlight poles, and `FINISH BASE 1,420m` gate. |
| 4 | [step_16_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_16_shot_1.png) | `Village` close-up, `10:30` | Compact two-story chalets with grey stone plinths, warm timber upper walls, dark rafters, red shutters, wrap-around balconies with snow-topped flower boxes, warm-lit multi-pane windows, thick snow-draped roofs, chimneys with smoke puffs, firewood logs, and an orange campfire. |
| 5 | [step_19_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_19_shot_1.png) | `Follow` cabin close-up, `10:30` | Detailed cabin silhouettes (`#01` red, `#03` yellow, `#04` blue) with external ski racks, curved hanger arms, roof vents, and dark fascia station signage. |
| 6 | [step_22_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_22_shot_1.png) | Rear-orbited angle, `10:30` | Steep shaded granite back cliffs with dark vertical rock fins, summit cross, clean rear conifer shelf, faceted cumulus clouds, and soaring birds. |
| 7 | [step_26_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_26_shot_1.png) | Right 3/4 elevated, `10:30` | Shows overlapping peak silhouettes, vertical rock fins along the valley drop-off, `VALMONT PARK` gate, rails/jumps, snowman, and diorama bedrock skirt. |
| 8 | [step_28_shot_1.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_28_shot_1.png) | Front-left elevated, `10:30` | `SUNRIDGE` open wooden two-seater chairlift, red-and-yellow tracked snowcat grooming the slope edge, four chalets (red and green shutter variation), and crisp conifer framing around open pistes. |
| 9 | [step_35_shot_1_sunset_flurry_clean.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_35_shot_1_sunset_flurry_clean.png) | `Overview` clean, `17:30`, `Flurry` | Peach/apricot sky gradient, warm amber-tinted directional sunlight shifting snow highlights gently toward cream/peach, denser falling snow specks, and early cozy window glow. |
| 10 | [step_39_shot_1_night_overview_clean.png](file:///C:/Users/e3953/.gemini/antigravity/brain/e1331f22-ee46-497f-8cf4-08e1bdf30ea9/browser_sandbox/screenshots/step_39_shot_1_night_overview_clean.png) | `Overview` clean, `22:00`, `Clear` | Deep navy night sky, cool blue moonlight across snow, warm golden interiors in chalets/stations/gondolas, and intense amber slope floodlight bloom (note: the central bloom is noticeably overblown/washed out). |

---

## 3. Strongest Visual Qualities in Valmont Peak

### Color Palette & Relationships
- **Disciplined neutral base:** Cool off-white sunlit snow (`#eef3f8`–`#ffffff`) paired with soft powder-blue/lavender shadows (`#aab8cc`–`#c6d2e3`) and cool-to-charcoal slate rock (`#525864`–`#8b929c`).
- **Rich, restrained natural accents:** Deep alpine pine green (`#1e5a3d`–`#2d6f4e`), dark chocolate-brown trunks (`#5b361e`–`#7a4c2a`), and warm honey-ochre cedar timber (`#b87c44`).
- **Deliberate high-contrast storytelling pops:** Saturated red, cobalt blue, golden yellow, and teal on gondolas, slalom gates, shutters, and snowcat — paired with warm amber emissive glow (`#ffcf75`) in windows and lamps. Because the surrounding snow, rock, and trees are calm and harmonious, these small accents immediately draw the eye.

### Terrain Proportions & Silhouettes
- Very clear **figure-ground separation** between open smooth ski bowls and steeper flanking rock/forest masses.
- Peaks read cleanly because vertical relief is concentrated around a few bold, overlapping ridge silhouettes rather than cluttered micro-noise.

### Tree Shapes, Variation & Distribution
- **Strength:** Every single tree clearly carries **visible winter snow** on its branches, unifying the forest with the terrain palette. Foliage green is **deep, cool pine** rather than washed-out mint, and trees cluster in dense groves around clearings and run edges.
- **Limitation (do not copy):** The zigzag stacked-cone geometry fits a tabletop toy diorama but would look overly artificial up close in Crans-Montana's third-person Ski Mode.

### Snow Material & Surface Appearance
- Crisp, matte, glare-free snow across both ground and **every horizontal surface** (chalet roofs, lift stations, chimney rims, balcony railings, boulders, and tree tiers).
- Warm/cool lighting shift between sunlit faces and cool powder-blue shadows stays soft and readable across morning (`10:30`) and sunset (`17:30`).

### Rock & Cliff Treatment
- **Strength:** Clear value separation between lighter sunlit rock faces and darker slate-grey crevices without noisy speckling.
- **Limitation (do not copy):** Floating/embedded rounded grey boulders sitting directly on steep cliffs (`step_6_shot_1.png`) break geological believability. Crans-Montana's contour-aligned cliff buttress approach is strictly better.

### Lighting Direction, Intensity & Atmospheric Depth
- **Strength:** Crisp directional light at `10:30` creates soft, readable shadows; `17:30` demonstrates how a subtle warm sky + peach key light + early window glow elevates the entire scene immediately. Sky gradients are completely clean with **zero visible seam artifacts**.
- **Limitation:** Because Valmont Peak is a floating island, it lacks true atmospheric perspective / distance haze. And its `22:00` central floodlight bloom is too bright, washing out skier/slope detail.

### Composition & Environmental Details
- Strong visual hierarchy: **sky → bold peaks → dark-trimmed lift stations & colorful cabins → clean open pistes with slalom/banner cues → warm timber base village → deep pine framing**.
- Small props (slalom gates, finish banner, snow cannon, floodlights, `VALMONT PARK` gate, stacked logs, campfire, chimney smoke, birds) deliver disproportionate visual life and sense of scale.

---

## 4. Comparison Against Current Crans-Montana Project

Baseline inspected from existing repository documentation and screenshots:
- [01_overview_35km2.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/01_overview_35km2.png)
- [03_bella_lui.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/03_bella_lui.png)
- [04_cry_der.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/04_cry_der.png)
- [07_village.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/north_expansion_qa/07_village.png)
- [01_spawn_articulated.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_5_1to1/01_spawn_articulated.png)
- [06_offpiste_forest.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/phase_5_1to1/06_offpiste_forest.png)
- [03_forest_skier_height.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/haze_fix_qa/03_forest_skier_height.png)
- [04_evergreens_context_after.png](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/reports/bob_world_integration/04_evergreens_context_after.png)
- Config & architecture reviewed: [config.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/config.js), [horizon.js](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/viewer/src/horizon.js), [VISUAL_STYLE_GUIDE.md](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/VISUAL_STYLE_GUIDE.md), [FOREST_RENDERING_OPTIMIZATION_REPORT.md](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/FOREST_RENDERING_OPTIMIZATION_REPORT.md), [ROCK_SYSTEM_REDESIGN_REPORT.md](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/ROCK_SYSTEM_REDESIGN_REPORT.md), and [PHASE_1_IMPLEMENTATION_REPORT.md](file:///c:/Users/e3953/Documents/GitHub/crans-montana-ski/PHASE_1_IMPLEMENTATION_REPORT.md).

| Visual Category | Weaker in Crans-Montana Now | Better in Valmont Peak | Reproduce | Adapt for Real Crans-Montana | Keep Unchanged |
| --- | --- | --- | --- | --- | --- |
| **Forest & Trees** | From Overview (`01_overview_35km2.png`, `07_village.png`), trees read as bright mint-green specks scattered on white snow. Up close (`06_offpiste_forest.png`, `03_forest_skier_height.png`), crowns look blocky/faceted with flat green tones and awkward rounded snow caps. | Cohesive deep-pine palette (`#1e5a3d`–`#2d6f4e`), unmistakable snow resting on boughs, strong dark-trunk contrast, and lush grouping around clearings. | Deepen foliage greens toward rich cool pine/spruce; add stronger, cleaner snow coverage on upper boughs; unify understory shadow darkening. | Keep real OSM/swisstopo forest placement and ecological treeline zoning; upgrade close-up crowns with organic layered Alpine spruce/arolle silhouettes (not zigzag toy cones). | `99`-chunk spatial forest LOD architecture (`T1`/`T2`/`T3` with hysteresis) from `FOREST_RENDERING_OPTIMIZATION_REPORT.md`. |
| **Snow & Terrain Materials** | Open snow in Ski Mode (`01_spawn_articulated.png`) and close-up (`04_evergreens_context_after.png`) looks slightly overly bright/flat white with subtle shadow contrast. | Clean warm-sun / cool-powder-blue shadow separation across slopes and roofs; crisp matte finish without glare. | Slightly richer cool-blue ambient/AO shadow tint and subtle warm sunlight highlight balance (especially on lower slopes and `Morning`/`Golden` presets). | Preserve groomed corduroy, dynamic ski tracks, carving spray, and elevation-based snow zoning. | Real `swissALTI3D` terrain data, variable-width pistes, Phase 1 LRU cache & upload queue. |
| **Mountains & Cliffs** | Mid/Overview cliff bands (`01_overview_35km2.png`, `03_bella_lui.png`) have high-contrast speckled grey/white noise; in Ski Mode (`01_spawn_articulated.png`), the distant right horizon peak reads like an isolated smooth volcanic cone with a dark smudge. | Clean, calm tonal grouping on rock faces so major ridges and silhouettes read effortlessly. | Reduce high-frequency tonal noise contrast on mid/distant rock; emphasize larger shadow planes and cleaner snow ledges. | Tune `HORIZON_PEAKS` silhouettes and distant rock/snow transition in `horizon.js` to feel like realistic Valais ridges (not an isolated cone). **Do not** add floating cliff boulders. | Real Crans-Montana escarpment geometry and `prototypeCorridor.js` contour-aligned cliff buttress strips (`1` draw call, `7.65k` tris). |
| **Lighting, Sky & Atmospheric Depth** | Visible **sky-dome corner/seam artifact** directly above the skier in Ski Mode (`01_spawn_articulated.png`). Mid-day lighting feels slightly cool-flat across broad snowfields. | Spotless sky gradients across all times of day; strong warm/cool sunset contrast (`17:30`) and crisp shadow readability. | Fix the sky-dome seam immediately; refine `Noon` and `Golden` sky/sun/shadow color separation and gentle warm window emissive glow. | Pair clean sky gradients with real atmospheric distance haze (`scene.fog`) calibrated to Crans-Montana's `9–16 km` Valais basin scale. Avoid Valmont Peak's overblown night bloom. | Existing 3-preset solar system (`morning`/`noon`/`golden`) and `environmentState.js` contract. |
| **Alpine Architecture & Stations** | Village buildings (`07_village.png`) blend slightly into the snow as small muted grey-beige clusters from medium distance. | Crisp stone-base / warm-timber / dark-slate-trim / red-shutter contrast, readable station signage, and bright multi-color numbered gondola cabins. | Enrich contrast between dark slate/timber roofs, warm larch walls, and subtle red/gold Swiss accents; make key lift stations more readable from slope distance. | Apply to real `swissBUILDINGS3D 3.0` (`2,301` buildings) material variation and existing landmark station models — do not reduce building counts or alter real footprints. | Batched `swissBUILDINGS3D` 2-draw-call rendering pipeline and real LV95 building footprints. |
| **Environmental Details** | Ski pistes (`04_cry_der.png`, `01_spawn_articulated.png`) are clean but sparse outside lift lines and poles; less immediate resort storytelling at skier eye level. | High-impact small props (slalom gates, finish gates, snow cannons, park signs, cabin numbers/ski racks, subtle snowcat/village warmth) anchor scale instantly. | Add selective high-contrast piste storytelling details along hero corridors (starting with *Cry d'Er – Nationale* and *Snowpark*). | Place props strictly according to real Crans-Montana ski operations, pistes, and planned Track A snowpark layout. | Existing piste pole system and Phase 1 `worldQuery.js` obstacle hook architecture. |

---

## 5. Prioritized Implementation List

Distinguished by **No New Assets Needed** (shaders, materials, config, procedural systems, rendering settings) vs. **Requires New Assets** (Blender `.glb` meshes or new data).

### Priority 1 — Forest Appearance & Composition *(Highest Visual Impact)*
- **1A. Forest Palette, Canopy Depth & Snow-on-Bough Shader Tuning** — *No new assets*
  - Deepen `spruce`/`pine`/`snow_spruce` foliage greens (replace bright mint hues with rich cool Valais pine `#1e4f3a`–`#2c6449` and deeper winter-blue underside shading).
  - Strengthen snow-cushion blending on upper tree tiers/impostors so trees tie visually into snow at both Overview (`1.5–9 km`) and mid-range (`300 m–1.4 km`).
  - Darken/cool `forestFloor` slightly under dense stands so forest masses unify into cohesive dark-emerald islands rather than isolated dots on pure white.
  - **Effort:** Low · **Perf Cost:** Zero (shader/material constants & vertex colors only).
- **1B. Upgrade Hero Close-Up Tree Meshes (Tier 1 `< 520 m`)** — *New assets (or procedural geometry upgrade)*
  - Replace blocky low-poly stacked cones seen in `06_offpiste_forest.png` / `03_forest_skier_height.png` with 3–4 handcrafted Blender `.glb` (or refined high-segment smooth organic) Alpine spruce/arolle/larch variants carrying sculpted snow boughs and dark textured trunks.
  - Keep Tier 2/Tier 3 billboard impostors aligned to the same darker pine + snow-flecked palette.
  - **Effort:** Medium · **Perf Cost:** Low–Neutral if instanced within existing `99`-chunk LOD budget and triangle-capped (`≤ 400–600` tris/hero tree).

### Priority 2 — Sky Seam Fix, Lighting & Atmospheric Depth *(Very High Impact, Very Low Effort)*
- **2A. Fix Sky-Dome Seam Artifact** — *No new assets*
  - Eliminate the visible square seam seen above the skier in `phase_5_1to1/01_spawn_articulated.png` (likely skybox/dome geometry UV or projection boundary).
  - **Effort:** Low · **Perf Cost:** Zero.
- **2B. Warm-Sun / Cool-Shadow Snow & Atmospheric Haze Tuning** — *No new assets*
  - Tune `LIGHTING_PRESETS` and `TERRAIN_PALETTE` in `config.js`: slightly lower pure-white glare on flat snow, strengthen cool-cobalt AO/shadow tint (`powderLow` / `hemiGround`), add subtle warm lift to `Noon` and `Golden` sun colors, and calibrate `fogDensity` + `horizon.js` fog blend so distant peaks layer smoothly with depth.
  - **Effort:** Low · **Perf Cost:** Zero.

### Priority 3 — Mountain & Cliff Appearance *(High Impact)*
- **3A. Soften High-Frequency Cliff Speckling & Improve Horizon Peak Silhouettes** — *No new assets*
  - Reduce harsh black-vs-white noise contrast in the mid/distant rock shader so cliff bands (`01_overview_35km2.png`, `03_bella_lui.png`) read as sculpted Valais gneiss masses.
  - Refine `HORIZON_PEAKS` shape/falloff in `horizon.js` to eliminate the isolated smooth volcano-cone appearance seen in `01_spawn_articulated.png`.
  - **Effort:** Low–Medium · **Perf Cost:** Zero.
- **3B. Hero Cliff Crag Overhangs (Optional Close-Up Polish)** — *New assets*
  - As noted in `ROCK_SYSTEM_REDESIGN_REPORT.md`, add 3–4 Blender `.glb` angular Valais granite crag clusters strictly along key hero escarpments (`< 120 m` below *Bella Lui*) alongside existing contour-aligned buttress strips.
  - **Effort:** Medium · **Perf Cost:** Low (sparse instancing).

### Priority 4 — Snow & Terrain Material Cohesion *(Medium–High Impact)*
- **4A. Micro-Contrast & Slope-Aware Snow Shading** — *No new assets*
  - Slightly refine wind-crust roughness/normal response so close-up Ski Mode snowfields show gentle readable undulation instead of flat white sheets, while preserving crisp groomed corduroy contrasts on pistes.
  - **Effort:** Low–Medium · **Perf Cost:** Negligible.

### Priority 5 — Alpine Architecture & Environmental Details *(Medium Impact, Progressive)*
- **5A. Roof Snow & Facade Contrast Polish on `swissBUILDINGS3D`** — *No new assets*
  - Slightly reduce snow blanket opacity on steeper/low-pitch roof planes so dark slate, cedar, and terracotta silhouettes pop against snow at village/overview distance (matching the clarity of Valmont Peak's chalets).
  - **Effort:** Low · **Perf Cost:** Zero.
- **5B. Selective Hero Piste Storytelling Props** — *New assets (mostly lightweight)*
  - Add slalom gate sequences, lift-station signage boards, start/finish arches, snow cannons, and subtle colorful cabin/livery variation on priority corridors (*Cry d'Er – Nationale*, *Arnouva*, and upcoming *Snowpark*).
  - Register solid props through the existing Phase 1 `worldQuery.registerObstacleSource()` hook.
  - **Effort:** Medium · **Perf Cost:** Low (instanced/culled per corridor).

---

## 6. Performance & Architecture Considerations

- **Preserve Phase 1 foundations:** Every recommended change slots directly into existing modules (`config.js`, `environment.js`, `terrain.js`, `horizon.js`, `assets.js`) without changing `qualityProfiles.js`, the LRU terrain cache, `worldQuery.js`, `environmentState.js`, or `skierPoseContract.js`.
- **Keep draw calls bounded:** Avoid adding extra per-object meshes for props or trees; use existing chunked `InstancedMesh` pools and batched `swissBUILDINGS3D` materials.
- **Avoid heavy post-processing:** Valmont Peak's heavy night bloom washes out detail and would hurt `integrated` (`Intel UHD 630`) performance. Rely on crisp PBR lighting, vertex/fragment shading, and restrained emissive materials instead.
- **Respect real geography:** Keep all forest masks, rock classifications, building footprints, lift lines, and pistes anchored to real Swiss LV95 data.

---

## 7. Clear Recommendation for the First Improvement

**Start with Priority 1A + Priority 2A together (one focused, zero-asset polish pass):**
1. **Forest color harmony & snow-on-bough integration** in `config.js` / `environment.js` / `prototypeCorridor.js` (deepen spruce/pine greens away from bright mint, unify `forestFloor` shadow tone, and increase clean winter snow resting on tree tiers & impostors).
2. **Fix the visible sky-dome seam** seen in Ski Mode (`phase_5_1to1/01_spawn_articulated.png`).

Why this first? It delivers the **largest immediate visual leap** across **both** Overview/Map Mode (eliminating scattered mint dots on white snow) and Ski Mode (removing the sky seam and grounding trees in winter), requires **zero new assets**, adds **zero runtime performance cost**, and leaves Phase 1 architecture and real Crans-Montana geography completely untouched. After validating that pass, proceed to **Priority 1B** (upgraded hero Tier 1 tree geometry) and **Priority 2B/3A** (snow shadow contrast + horizon peak silhouettes).
