# Crans-Montana 3D Ski World — Visual Style Guide

**Direction:** *A richly coloured, painterly-inspired 3D Alpine diorama combining clean stylized architecture with organic vegetation and expressive terrain — geographically faithful to real Crans-Montana, artistically handcrafted.*

This is **not** photorealism, generic low-poly, mobile-game cartooning, or a flat GIS relief map with mismatched assets. Every layer shares one coherent warm-sun / cool-shadow palette, smooth organic proportions, and real Swiss LV95 (`EPSG:2056`) geography.

---

## 1. Core Pillars

1. **Alive, Not Monochrome:** Replace sterile white-and-grey winter relief with warm ivory-gold sunlit snow, powdery cobalt-cerulean shadows, lush emerald alpine forests, and warm Valais timber/stone architecture.
2. **Real Geography First:** Forest stands, scree/rock exposures, variable-width pistes, lifts, and 2,301 `swissBUILDINGS3D 3.0` footprints are driven by real swisstopo and OpenStreetMap data — never fabricated solely for decoration.
3. **Readable at Three Scales:**
   - **Overview (1.5–10 km):** Cohesive forest masses, sculpted mountain ridges, recognizable village clusters, clear piste corridors.
   - **Map Exploration (300 m–2 km):** Distinct village silhouettes, readable lift stations, clean variable-width runs, interactive labels.
   - **Close-Up / Future Ski Mode (< 300 m):** Rounded organic tree crowns, dappled forest floors, textured larch/concrete/glass facades, crisp snowcat corduroy and berms.

---

## 2. Color Palette & Lighting

Defined in [`viewer/src/config.js`](./viewer/src/config.js).

### Solar Lighting Presets (`Noon` default)
Lower, warmer key sunlight paired with richer cool-blue sky bounce separates sunlit ridges from shadowed gullies without harsh glare or artificial glow.

| Preset | Azimuth / Altitude | Key Sun | Sky Hemisphere | Exposure | Window Glow |
| --- | --- | --- | --- | --- | --- |
| **Noon (Default)** | `148° / 18.8°` | `#fff0d2` (`2.32`) | `#8ec1f4` / `#3b5882` (`0.46`) | `1.06` | `0.34` |
| **Morning** | `126° / 12.0°` | `#ffd49e` (`2.38`) | `#88b9f0` / `#3a5480` (`0.48`) | `1.06` | `0.85` |
| **Golden Hour** | `234° / 8.4°` | `#ffae60` (`2.65`) | `#5e86c2` / `#283a62` (`0.42`) | `1.10` | `1.95` |

### Terrain Material Zones (`TERRAIN_PALETTE`)
- **High-Alpine Powder (`> 2,050 m`):** Warm ivory-white `[0.95, 0.955, 0.98]`, subtle wind-crust highlights.
- **Lower Open Snow (`< 1,680 m`):** Cooler soft alpine snow `[0.80, 0.85, 0.89]`.
- **Groomed Piste Core:** Crisp bright snow `[0.995, 0.995, 1.00]` with parallel cross-track corduroy grooves (zero swirling/moiré) and cool-blue sculpted snowcat berms `[0.62, 0.74, 0.88]`.
- **Alpine Forest Floor (under real OSM forest polygons):** Deep pine-emerald core `[0.18, 0.34, 0.27]` feathering into muted sage edge `[0.36, 0.50, 0.42]` with mottled snow dappling so individual canopies unify into living stands.
- **Treeline Scrub:** Muted olive-moss `[0.31, 0.40, 0.28]`.
- **Valais Gneiss & Slate (steep slopes + real `scree`/`bare_rock` polygons):** Deep cool blue-slate crevices `[0.14, 0.17, 0.23]`, mid slate `[0.30, 0.33, 0.40]`, warm taupe faces `[0.47, 0.45, 0.43]`, and sunlit mineral highlights `[0.63, 0.59, 0.54]` with snow ledges on upward-facing facets.
- **Sky-View AO Shadow Tint:** Soft periwinkle-cobalt `[0.52, 0.65, 0.84]` instead of flat neutral grey.

---

## 3. Vegetation & Real-Data Forest Composition

### Stylized Organic Tree Models (`viewer/src/assets.js`)
Sharp 6-sided stacked cones are replaced by **4 smooth-shaded (`flatShading: false`), rounded organic silhouettes** with subtle GPU vertex-shader wind sway:

1. **`spruce` — Lush Valais Alpine Spruce:** 3 scalloped, drooping pillowy bough tiers + rounded crown tip + delicate top snow cushion (`#1b5e42` → `#33865b` → `#72c284`).
2. **`pine` — Rounded Swiss Stone Pine (Arolle):** Clustered organic displaced foliage lobes (`IcosahedronGeometry`) breaking up conical repetition (`#1f6448` → `#469f68` → `#6ec180`).
3. **`larch` — Graceful Subalpine Larch:** Taller, airier feathered tiers in warm sage-olive with subtle russet-gold winter needles (`#3f653c` → `#829f54` → `#b5ab64`).
4. **`snow_spruce` — Snow-Laden High-Slope Conifer:** Compact spruce carrying generous rounded snow pillows on upper tiers, naturally favored near treeline (`#1e564a` → `#3b866d` + `#d6e6f5–#f9fcff`).

### Geographic Placement Pipeline (`scripts/acquire_forest_osm.py`, `scripts/bake_forest_mask.py`, `viewer/src/environment.js`)
- **Source:** Real OpenStreetMap polygons (`747` `landuse=forest`/`natural=wood`, `31` `natural=scrub`, `192` `natural=scree`/`bare_rock`), © OpenStreetMap contributors (ODbL).
- **Baked Mask:** `terrain_forest_mask.png` (`1024×1024` RGB, `335 KB`) + `forest_mask_grid.bin` (`256×256` Uint8, `64 KB`) aligned to exact `manifest.json` world bounds (`32.4%` forest, `16.9%` scree/rock).
- **Clearing Rules:** Strictly masks out variable-width piste corridors (`piste_widths.json`), lift corridors, and building footprints so pistes remain wide, readable, and naturally framed.
- **Ecological Zoning:** Denser/taller trees in polygon interiors (`19 m` base grid), feathered smaller trees at edges, rare isolated sentinel pines in open clearings, elevation treeline fade (~`2,135 m ± 90 m`), and slope limit (`<= 36.5°`).

---

## 4. Stylized Alpine Architecture

Defined across [`viewer/src/config.js`](./viewer/src/config.js), [`viewer/src/assets.js`](./viewer/src/assets.js), and [`viewer/src/environment.js`](./viewer/src/environment.js).

- **Palette (`BUILDING_STYLE`):**
  - Warm Valais Larch Timber: `#a66f44`, `#8a5634`, `#b88154`, `#99623b`
  - Warm Cream / Sandstone Plaster: `#eadbc5`, `#decbb2`, `#f2e6d5`, `#d8c3a8`
  - Deep Slate / Cedar / Muted Terracotta Roofs: `#384252`, `#61402e`, `#7d4233` (with sculpted winter snow blankets favoring flatter upper planes)
  - Signature Lift-Station & Hospitality Accent: Swiss Red `#c92d27`
- **`swissBUILDINGS3D 3.0` Integration (2,301 real buildings):** Batched into 2 draw calls (walls + slope-aware roofs) with deterministic world-space wall variation (larch, cream, ochre, chestnut) and varied slate/timber/terracotta roof planes so neighboring houses read as distinct handcrafted structures rather than uniform beige blocks.
- **Procedural Archetypes (remaining 25% of OSM footprints & landmarks):** Distinct pools for `chalet`, `chalet_b` (rotated gable + wrap balcony), `apartment`, `hotel` (balcony tiers + panoramic lobby), `restaurant` (sunny timber terrace + red/cream umbrellas), `mountain_hut`, `civic_commercial`, and `station_landmark` (UNI-G / Cry d'Er style canopies).

---

## 5. Known Polish Targets (Post-Prototype)

- Reduce snow blanket opacity/coverage slightly on low-pitch `swissBUILDINGS3D` roofs so dark slate/timber/terracotta roof silhouettes pop even more strongly at village close-up.
- Add subtle winter road/plaza ground toning from OSM road vectors beneath Crans, Montana, and Aminona clusters.
- Refine outer horizon peak silhouette and left/right edge feathering at the widest Overview framing.
