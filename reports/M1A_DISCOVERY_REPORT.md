# M1A — Geographic Data Discovery Report

**Date:** 2026-12-26  
**Status:** Complete (read-only discovery; no terrain or raster datasets downloaded)  
**Machine-readable artifacts:**
- [tier1_boundary.geojson](../config/tier1_boundary.geojson)
- [osm_coverage_report.json](./osm_coverage_report.json)
- [osm_features_summary.geojson](./osm_features_summary.geojson)
- [swisstopo_discovery_report.json](./swisstopo_discovery_report.json)
- [lift_comparison_report.json](./lift_comparison_report.json)

## 1. Defined Tier 1 Boundary & Sectors

- **Method:** Convex hull in `EPSG:2056` of Crans-Montana's core downhill pistes and lifts anchored on OSM `relation/3162703` (`site=piste`, `name="Crans-Montana"`) plus an 800 m connectivity rule and a **1,000 m buffer**, simplified to 25 m.
- **Status:** `draft_evidence_based` (editable in `config/tier1_boundary.geojson`).
- **Area:** **49.11 km²** (significantly tighter than the earlier 140–170 km² napkin estimate).
- **LV95 Bounding Box (`EPSG:2056`):**
  - `minE`: `2600666.4`, `maxE`: `2608974.9` (**8.31 km** E–W)
  - `minN`: `1126630.9`, `maxN`: `1136635.7` (**10.00 km** N–S)
- **WGS84 Bounding Box (`EPSG:4326`):** `7.447296–7.555208°E`, `46.291090–46.381080°N`.
- **Included sectors (verified present in OSM & BAV data):** Crans / Merbé / Cry d'Er, Montana / Arnouva / Bella Lui, Barzettes / Marolires / Violettes, Plaine Morte, Toula / Tsa / Petit Mont Bonvin / Aminona side.
- **Excluded features:** **175** distant ways inside the wide initial search box (`46.27–46.43°N, 7.40–7.60°E`), belonging to neighboring areas (e.g., Anzère, Leukerbad/Gemmi, Lenk/Wildstrubel).

## 2. Available Datasets & Coverage (Live Queries)

| Dataset | STAC / Layer ID | Items in BBox | Vintages | Formats | Measured Sample Size | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **swissALTI3D** | `ch.swisstopo.swissalti3d` | **211** (~99 unique 1 km² tiles) | 2019 (99), 2024 (99), 2025 (13) | COG GeoTIFF, XYZ zip | **11.61 MB** avg COG (sample hit 0.5 m tiles) | 422 COG assets across all years & 0.5 m / 2 m resolutions. Latest single vintage ≈ 99 tiles. |
| **SWISSIMAGE 10 cm** | `ch.swisstopo.swissimage-dop10` | **309** (~99 unique 1 km² tiles) | 2017–2023 (2023: 99) | COG GeoTIFF | **27.03 MB** avg (0.1 m sample) | 618 COG assets across years & resolutions. Much smaller than worst-case 380 MB estimate, but still ~2.7 GB for latest 99 tiles at 0.1 m. |
| **swissTLM3D** | `ch.swisstopo.swisstlm3d` | **7** (national releases) | 2020–2026 | FileGDB, GPKG, SHP, Interlis | **~2.37 GB** FileGDB / **~4.37 GB** GPKG (single national zip) | No per-km² tiling; must download one national bundle or read remotely and clip locally. |
| **swissSURFACE3D Raster** | `ch.swisstopo.swisssurface3d-raster` | **112** (~56 unique tiles) | 2021 (56), 2022 (56) | COG GeoTIFF, XYZ zip | **14.75 MB** avg COG | Partial coverage (~56 of 99 km² in Tier 1 bbox). |
| **swissBUILDINGS3D 2.0** | `ch.swisstopo.swissbuildings3d_2` | **41** | 2018–2024 | DXF zip (tiled), FileGDB (national) | **1.23 MB** avg DXF; **~3.48 GB** national FileGDB | Tiled DXF (~26 MB across 21 assets) is very lightweight. |
| **swissBUILDINGS3D 3.0** | `ch.swisstopo.swissbuildings3d_3_0` | *Confirmed in STAC catalog* | Not yet queried | Not yet queried | Not yet queried | Found via paginated `/collections` search; inspect items in M1B/M2. |
| **BAV Cableways** | `ch.bav.seilbahnen-bundeskonzession` | **148** (13 lines, 135 points) | Current federal register | REST / OGD vector | Tiny (< 1 MB) | Covers all 10 CMA aerial cableways/gondolas/chairlifts + SMC funicular (`61.042`). |

## 3. OSM Piste & Lift Coverage Inspection

- **Pistes inside Tier 1:** **154 ways** (**109.15 km** 2D planar):
  - `downhill`: **137 ways** (**77.91 km** 2D planar)
  - `yes` (ambiguous type): **13 ways**
  - `hike`: **2 ways**, `nordic`: **1 way**, `snow_park`: **1 way**
- **Downhill difficulty tags:** **0 / 137 missing** (`easy`: 26, `intermediate`: 86, `advanced`: 17, `freeride`: 7, `novice`: 1).
- **Downhill missing metadata (major gap):**
  - Missing both `name` and `piste:name`: **66 / 137 ways (48%)**
  - Missing both `ref` and `piste:ref`: **76 / 137 ways (55%)**
  - **Only 4 downhill `type=route` relations** (`La Forêt` 26a, `Colombyre` 27, `Aprili` 23b, `L'Arbiche` 23) — OSM relies mostly on individual way tags.
- **Length gap vs. official marketing:** 77.91 km 2D in OSM is substantially below the officially marketed **~140 km**. Even converting 2D planar length to 3D slope length will not close that gap; M3 must investigate missing runs, variants, `piste:type=yes` ways, and whether official totals count double-width/variant lines.
- **Lifts inside Tier 1:** **25 ways** (**23.35 km** 2D), **35 station nodes** (21 with `ele`), **134 pylon nodes**:
  - 5 gondolas (note `Funitel Violettes-Plaine Morte` is tagged `gondola` in OSM), 6 chairlifts, 9 platters, 1 t-bar, 4 magic carpets.
  - Missing `name`: **6 / 25** (all 4 magic carpets + 2 platters).
  - Missing `capacity` / `occupancy`: **14 / 25**.

## 4. OSM vs. BAV Federal Cableway Comparison

- All **10 major CMA federally licensed aerial installations** (Crans–Cry d'Er, Montana–Arnouva, Arnouva–Cry d'Er, Barzettes–Marolires–Violettes, Violettes–Plaine Morte Funitel, Cry d'Er–Bellalui, Marolires–Houlès–Cry d'Er / Nationale Express, La Tsât–Grand Bonvin, La Toula–Mt. Bonvin, Bovèrèche–Cabane des Violettes / Cabane de bois) matched BAV line geometry within **0.0–0.3 m**!
- **Important false-positive caveat in simple proximity check:** 8 surface lifts (`Mérignou`, `Lac`, `Cry-d'Er`, `Verdets`, `Snowpark`, `Petit Mont Bonvin`, and 1 magic carpet) also fell within 50 m of a BAV line where lines cross or sit near the same station. M3 must match by **name + endpoint/bearing**, not proximity alone.
- **Unmatched BAV lines (3):** All belong to the **Sierre–Montana–Crans funicular (`SMC`, `61.042`)** and its two tunnel segments (likely mapped under `railway=funicular` in OSM, outside our `aerialway` query).

## 5. Licensing & Attribution Notes

- Swisstopo STAC returns `"license": "proprietary"` in JSON metadata (referring to swisstopo's custom Open Government Data terms — free including commercial use with `© swisstopo` attribution, not a standard SPDX identifier).
- BAV cableways: Swiss OGD / CC-BY (`BAV / FOT`).
- OpenStreetMap: ODbL (`© OpenStreetMap contributors`; ShareAlike applies if redistributing the derived piste/lift database).
- Official Crans-Montana / CMA trail maps remain proprietary reference-only material.

## 6. Remaining Uncertainties

1. Why OSM shows **77.91 km** 2D of downhill ways vs. the officially marketed **~140 km** (missing runs, variants, `piste:type=yes` segments, or marketing calculation method).
2. Exact asset sizes separately for `0.5 m` vs. `2.0 m` `swissALTI3D` COG tiles (the first 3 HTTP `HEAD` samples hit `0.5 m` tiles).
3. Contents/availability of `ch.swisstopo.swissbuildings3d_3_0` for Valais (confirmed in STAC catalog, items not yet queried).
4. Local workstation RAM, CPU cores, and free disk space (blocked by sandbox CIM restriction).
5. Note on `relation/3162703`: 26 of its 155 way members returned without tags in the Overpass snapshot (likely non-piste/non-aerialway or deleted/untagged helper ways inside the site relation).

## 7. Readiness for M1B

**Yes — the project is ready for M1B (small-area DEM download and heightmap proof of concept).**  
Recommended M1B scope: download **4–9 latest (2024/2025) `swissALTI3D` 2 m COG tiles** around Cry d'Er / La Nationale (only ~5–15 MB total), generate a verified heightmap + slope preview, and check landmark elevation accuracy before scaling to all ~99 Tier 1 tiles.
