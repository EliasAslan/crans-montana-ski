# Track A — Snowpark Geographic Source-Availability Audit (`7b` & `7c`)

**Date:** 2026-12-27  
**Target Features:** Official Crans-Montana **`7b Easy Snowpark`** (*Easy Fun Zone* / *Junior Snow Park*) and **`7c Snowpark`** (*Main Snowpark* / *Alaïa Park*)  
**Authoritative CRS:** Swiss LV95 (`EPSG:2056`) / LN02 (`EPSG:5728`), frozen local origin `E0 = 2,604,000`, `N0 = 1,131,000`, `Z0 = 1,500`, `verticalScale = 1.0` ([config/world_coords.json](./config/world_coords.json)).

---

## 1. Source-Availability Matrix

| # | Source | Availability | Geographic Coverage | Resolution / Scale | Date / Vintage | Access Method | Suitability (Boundaries / Terrain / Features) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **1** | **Official Crans-Montana Piste Map** (`crans-montana.ch`) | **Partially available (web metadata verified; high-res PDF/vector NOT downloaded locally)** | Entire resort incl. *Cry d'Er* | Schematic trail map (non-metric) | Current / seasonal | Web search / resort site (`crans-montana.ch`) | **Corroboration of trail numbering & lift pairing ONLY** (`7b Easy Snowpark`, `7c Snowpark`). Schematic distortion prevents direct metric boundary extraction without orthophoto cross-check. |
| **2** | **`SWISSIMAGE` Orthophotos (swisstopo)** | **AVAILABLE LOCALLY (2 vintages)** | Tiles `2602-1130..1132`, `2603-1130..1132` (`2×3 km` covering full *Cry d'Er–Mérignou–Snowpark* zone) | `2.0 m/px` RGB GeoTIFF (local); `0.1–0.25 m/px` via swisstopo STAC API (`ch.swisstopo.swissimage-dop10`) | **2020 & 2023** (summer snow-free campaigns) | Local `data/raw/prototype_corridor/swissimage_2m/` (OGD © swisstopo) | **HIGH for permanent graded runs, lift lines, access tracks & summer earthworks.** Summer imagery cannot show seasonal winter snow kickers, rails, or boxes. |
| **3** | **Historical Aerial Imagery (`SWISSIMAGE HIST` / `LUBIS`)** | **NOT AVAILABLE LOCALLY** *(public swisstopo portal exists, not downloaded)* | *Cry d'Er* sector | Variable (`0.25–1.0 m` scanned historical frames) | Multi-decade archive | swisstopo `api3.geo.admin.ch` / `map.geo.admin.ch` | Could verify long-term recurring earthworks/cuts. Currently **not obtained**; flagged as missing evidence for multi-decade confirmation. |
| **4** | **`swissALTI3D` DTM** | **AVAILABLE LOCALLY** | Full `9×11 km` Tier 1 domain | **`2.0 m/px`** Float32 GeoTIFF (LN02) | Immutable Tier 1 baseline | Local `data/processed/tier1/crans_montana_tier1_dem_2m.tif` (OGD © swisstopo) | **HIGH for bare-earth elevation, slope, aspect, cross-fall & entrance/exit profiles.** |
| **5** | **`swissSURFACE3D` DSM** | **AVAILABLE LOCALLY** | `2602-1130..1132`, `2603-1130..1132` (`35 km²` band) | **`0.5 m/px`** Float32 GeoTIFF (LN02) | **2021** | Local `data/raw/prototype_corridor/swisssurface3d_raster/` (OGD © swisstopo) | **HIGH for subtle micro-relief (`DSM − DTM`), permanent berms, lift pylons & buildings.** Summer capture excludes seasonal winter snow features. |
| **6** | **OpenStreetMap (`crans_montana_overpass.json` / `features_local.json`)** | **AVAILABLE LOCALLY** *(supporting evidence ONLY)* | Full resort | Crowd-sourced vector polylines/polygons | 2026 Overpass snapshot | Local `data/raw/osm/` & `data/processed/tier1/features_local.json` | **LOW–MEDIUM (supporting only).** Contains unnamed `osm_way_96044548` (`snow_park`), `osm_way_462136142` (`Snowpark` platter `ref F`), `osm_way_29906609` (`7 · Merignou`), and `osm_way_29901685` (`Mérignou` platter `ref E`). **Does NOT explicitly label `7b` or `7c`.** |
| **7** | **Recent Ground-Level Photos / Video / Park Maps** | **NOT AVAILABLE LOCALLY** *(web mentions confirm *Alaïa Parks* management & line tiers S–XL)* | *Cry d'Er* Snowpark | Qualitative only | Seasonal (changes yearly) | External web / `crans-montana-parks.ch` | Needed to confirm exact **seasonal** kicker/rail/box order and `7b` vs `7c` signage. Not available locally; **no exact winter feature coordinates fabricated.** |

---

## 2. Independent Verification Assessment (`7b` vs. `7c`)

- **Lift Pairing Confirmed:** Official Crans-Montana / resort references pair the freestyle sector directly with *Cry d'Er*'s south-facing basin served by the **`Snowpark` platter (`ref F`, `osm_way_462136142`)** and **`Mérignou` platter (`ref E`, `osm_way_29901685`)**, both located inside our local `0.5 m` DSM and `2020/2023` `SWISSIMAGE` coverage.
- **`7c Snowpark` (Main Snowpark / *Fun Zone*):**
  - **Best Supported Zone:** East of `Snowpark` platter (`ref F`), matching the OSM polygon `osm_way_96044548` (`2,133–2,236 m`, `avgSlope ~13.4°`) **as supporting evidence**, cross-checked against `2020/2023` `SWISSIMAGE` summer cleared-meadow corridors and `2.0 m` `swissALTI3D` / `0.5 m` `swissSURFACE3D` slope/relief profiles.
  - **Confidence:** **`medium`** for the **overall corridor boundary & elevation/slope envelope**; **`low / not confirmed`** for exact **seasonal kicker/rail/box coordinates** (no winter orthophoto or ground-survey GPS points available locally).
- **`7b Easy Snowpark` (*Easy Fun Zone* / *Junior Snow Park*):**
  - **Best Supported Zone:** Official references describe `7b` as the beginner/progression freestyle area beside/along the gentler **`7 · Merignou`** corridor served by the **`Mérignou` platter (`ref E`)** (`2,111–2,224 m`, `avgSlope ~9.5°`).
  - **Confidence:** **`low–medium`** for the **corridor placement** (official piste-map schematic + local `swissALTI3D` gentle-slope validation, **NOT** independently traced from a verified winter `7b` boundary polygon or georeferenced high-res resort PDF map).
- **Explicit Distinction:**
  - *Verified real-world geography:* LV95 lift stations/routes (`F` Snowpark, `E` Mérignou), `swissALTI3D` DTM & `swissSURFACE3D` DSM elevation/slope profiles, `2020/2023` `SWISSIMAGE` summer terrain.
  - *Approximate inferred geography:* `7c` outer corridor boundary (OSM polygon corroborated by summer meadow/slope), `7b` approximate corridor envelope alongside `7 · Merignou`.
  - *Missing for high-confidence sign-off:* Georeferenced high-res official Crans-Montana winter piste map PDF, winter-season `0.1–0.25 m` orthophoto (or drone survey), historical `SWISSIMAGE HIST` / `LUBIS` archive frames, and dated ground-level park layout map (`Alaïa Parks`).

---

## 3. Reproducible Pipeline Outputs

- Script: [scripts/verify_snowpark_gis.py](./scripts/verify_snowpark_gis.py)
- Machine-readable output: [data/processed/tier1/snowpark_verified_gis.json](./data/processed/tier1/snowpark_verified_gis.json)
- QA Overlays (generated inside `reports/snowpark_gis_qa/`):
  - `snowpark_qa_swissimage_2023.png` — LV95 orthophoto (`2023`, `2 m/px`) with `7c` candidate, `7b` candidate, lifts `E`/`F`, and entrance/exit markers.
  - `snowpark_qa_swissimage_2020.png` — Earlier `2020` vintage comparison for multi-year persistence check.
  - `snowpark_qa_dtm_slope.png` — `swissALTI3D` `2 m` slope heatmap + elevation contours verifying skiable gradients.
  - `snowpark_qa_dsm_diff.png` — `swissSURFACE3D − swissALTI3D` micro-relief (`0.5 m` resampled) highlighting permanent terrain bumps/berms/buildings.
