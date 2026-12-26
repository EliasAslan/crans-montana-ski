# Geography & Reconstruction Strategy

This document defines the known geographical facts for Crans-Montana, the coordinate system convention, the proposed bounding boxes, and the step-by-step reconstruction strategy.

> **Epistemic Discipline:** Where exact bounding coordinates, lift counts, or piste geometries have not yet been verified against live geospatial downloads, they are explicitly marked as *approximate* or *to be verified*.

## 1. Resort Overview (Verified General Facts)

- **Location:** Canton of Valais, Switzerland (south-facing plateau above the Rhône Valley).
- **Approximate Center:** 46°18′43″N, 7°28′57″E (WGS84 ~ `46.312°N, 7.482°E`).
- **Base / Village Elevation:** ~1,500 m (Crans, Montana, Barzettes, Aminona plateau).
- **Summit Elevation (Top Lift / Plaine Morte):** ~2,927 m (glacier plateau often marketed as ~3,000 m).
- **Vertical Drop:** ~1,427 m.
- **Scale (Official Resort Statistics):**
  - ~140 km of marked downhill pistes (~61 named/numbered runs).
  - ~24–29 lifts depending on season configuration and inclusion of carpets/surface lifts (operated primarily by CMA — *Remontées mécaniques de Crans-Montana Aminona SA*).
  - Additional winter infrastructure: ski touring (*Rando Parc*, ~15 routes), cross-country trails (~20 km).

### Major Sectors (Qualitative Geography)
| Sector | Approx. Elevation | Role |
| --- | --- | --- |
| **Cry d'Er** | ~2,256 m | Central hub, snowpark, lift crossroads above Crans and Montana |
| **Bella Lui** | ~2,543 m | Prominent peak; start of iconic *La Nationale* World Cup downhill (~3.8 km, ~1,000 m drop) |
| **Violettes** | ~2,220 m | Staging sector above Barzettes; base of the Funitel to Plaine Morte |
| **Plaine Morte** | ~2,927 m | High-altitude glacier plateau; panoramic summit overlooking Valais Alps |
| **Aminona** | Eastern edge | Lower-to-mid eastern access sector |

*(Exact piste lists, numbers, difficulties, and station elevations are **not** invented here — they must be collected and verified during Milestones 1 and 3.)*

## 2. Coordinate Reference Systems (CRS)

| Stage | CRS | EPSG | Notes |
| --- | --- | --- | --- |
| **Authoritative Source / Processing** | Swiss LV95 / LN02 | `EPSG:2056` (horizontal), `EPSG:5728` (vertical) | Native CRS of swisstopo `swissALTI3D`, `SWISSIMAGE`, `swissTLM3D`, and `swissBUILDINGS3D`. Metric, minimal distortion in Valais. |
| **External Exchange (OSM / Web maps)** | WGS84 | `EPSG:4326` | Used by OpenStreetMap/Overpass API. Convert to `EPSG:2056` immediately upon ingestion. |
| **Three.js Local World Space** | Right-handed metric, **Y-up** | Local offset of `EPSG:2056` | Subtract a fixed resort origin `(E0, N0, Z0)` from LV95 coordinates; map East -> `+X`, Elevation -> `+Y`, North -> `-Z` (standard Three.js right-handed orientation). |

**Frozen local origin** (stored in [world_coords.json](./config/world_coords.json), shared via [coords.py](./scripts/coords.py)):
- `E0 = 2604000.0` (LV95 Easting)
- `N0 = 1131000.0` (LV95 Northing)
- `Z0 = 1500.0` (LN02 elevation, matching village plateau)
- `verticalScale = 1.0` (1:1 metric scale)
- Transform: `x = E - E0`, `y = (Z - Z0) * verticalScale`, `z = -(N - N0)`.

## 3. Geographical Boundary Tiers

To balance accuracy against storage and WebGL performance, divide the terrain into concentric tiers:

| Tier | Description | Extent (Status) | Approx. Size | Target DEM Resolution |
| --- | --- | --- | --- | --- |
| **Tier 1 — Core Playable Resort** | All marked pistes, lifts, base villages (Crans, Montana, Barzettes, Aminona), glacier (Plaine Morte) | **Draft evidence-based** (`config/tier1_boundary.geojson`): `46.29109–46.38108°N`, `7.447296–7.555208°E`; LV95 `E 2600666.4–2608974.9`, `N 1126630.9–1136635.7` | **49.11 km²** polygon (**8.31 × 10.0 km** bbox) | `swissALTI3D` 2 m base; optional 0.5 m for hero race corridors/cliffs |
| **Tier 2 — Mid-ground Context** | Surrounding ridges, upper Rhône slope, Wildstrubel south flank | ~30 km × 30 km centered on resort | ~900 km² | `swissALTI3D` 2 m resampled to 8–16 m |
| **Tier 3 — Distant Horizon** | Iconic distant Alpine silhouettes (matterhorn, Weisshorn, Dent Blanche, Bernese peaks) | To be determined based on sightlines | Large region | Coarser external DEM (25–50 m) or low-poly skybox/horizon ring |

*Note: Tier 1 draft boundary was generated in M1A from OSM `relation/3162703` (`Crans-Montana`, `site=piste`) + 800 m connectivity + 1,000 m buffer in `EPSG:2056`. It remains editable in `config/tier1_boundary.geojson` for refinement in M3.*

## 4. Source Data vs. Reconstructed Data vs. Game Approximations

Every feature in the final world must be categorized clearly:

1. **Actual Source Data**
   - `swissALTI3D` elevation grid (terrain shape).
   - `swissTLM3D` building footprints, forest polygons, roads, rivers, lakes.
   - `swissBUILDINGS3D` roof/wall geometry (if Valais format confirmed).
   - `ch.bav.seilbahnen-bundeskonzession` federally licensed cableway alignments.
   - `SWISSIMAGE` orthophoto visual reference (for verifying rock, forest, scree, and glacier extents).
2. **Reconstructed / Verified Data**
   - Piste centerlines, names, numbers, and difficulties reconciled from OpenStreetMap + official map cross-checks + terrain slope verification.
   - Estimated piste corridors/widths derived from orthophotos, treelines, and slope geometry (because OSM rarely maps exact winter groomed widths).
   - Surface ski lifts (T-bars/platters/carpets) not covered by federal BAV concessions.
3. **Game Approximations**
   - Individual tree placement, species mix, and scale (procedurally scattered inside verified `swissTLM3D` forest polygons).
   - Snow cover depth, grooming textures, trail markers, safety nets, and signage.
   - Simplified lift station architecture and pylon spacing/models (where exact engineering drawings are unavailable).
   - Distant mountain horizon geometry and atmospheric haze.

## 5. Reconstruction Workflow

1. **Lock Boundary:** Query OSM Overpass for all `aerialway=*` and `piste:type=*` features around Crans-Montana, inspect extents, add 1 km buffer, and freeze Tier 1 LV95 bbox.
2. **Acquire Terrain Tiles:** Query swisstopo STAC API (`ch.swisstopo.swissalti3d`) for Tier 1 (2 m COG first). Verify tile count, completeness, CRS, and checksums.
3. **Extract & Reconcile Pistes:**
   - Pull OSM pistes and relations; convert to `EPSG:2056`.
   - Sample `swissALTI3D` elevation along every vertex to verify downhill direction and compute average/max gradient (sanity check against official blue/red/black rating).
   - Flag missing names, numbers, difficulties, disconnected junctions, and duplicate ways for manual review in QGIS against official map references.
4. **Reconstruct Lifts:**
   - Cross-reference OSM `aerialway` lines against `ch.bav.seilbahnen-bundeskonzession` (major gondolas/cableways/chairlifts) and `swissTLM3D` transport layers.
   - Sample base and top station elevations; compute vertical rise, horizontal length, and slope length.
5. **Combine Imagery & Land Cover:**
   - Use `swissTLM3D` polygons (forest, sparse forest, rock/scree, water, roads, built-up areas) to build material/splat masks.
   - Selectively fetch downsampled `SWISSIMAGE` RGB over Tier 1 via COG range reads to verify land cover boundaries and snowless piste clearings.
6. **Validate & Export:**
   - Run automated checks defined in [VALIDATION.md](./VALIDATION.md).
   - Export canonical GeoJSON/binary heightfield assets using the schema in [DATA_SCHEMA.md](./DATA_SCHEMA.md).
