# Data Sources & Storage Estimates

This document catalogs the geospatial datasets investigated for Crans-Montana, their programmatic access methods, formats, completeness, licensing, and estimated storage requirements.

> **Status (Updated after M1A, 2026-12-26):** Live read-only STAC/Overpass/BAV discovery completed for the **49.11 km² (8.31 × 10.0 km)** draft Tier 1 boundary (~99 unique 1 km² tiles). No raster datasets have been downloaded yet. See [reports/M1A_DISCOVERY_REPORT.md](./reports/M1A_DISCOVERY_REPORT.md) for measured tile counts and sample HTTP `HEAD` sizes.

## 1. Summary Matrix

| Dataset | Access Method | Format | Resolution / Detail | License & Attribution | Completeness / Caveats |
| --- | --- | --- | --- | --- | --- |
| **swissALTI3D** | swisstopo STAC API (`ch.swisstopo.swissalti3d`) | COG GeoTIFF (LZW), XYZ | 2 m or 0.5 m grid (LV95 / LN02) | Swiss OGD (free incl. commercial; attribute `© swisstopo`) | High; national LiDAR/photogrammetry DEM. Bare earth (no trees/buildings). |
| **SWISSIMAGE 10 cm** | swisstopo STAC API (`ch.swisstopo.swissimage-dop10`) | COG GeoTIFF | 10 cm orthophoto (3-band historical / 4-band RGB+NIR current) | Swiss OGD (`© swisstopo`) | High visual detail, **summer/snow-free**. Very large raw size if downloaded un-downsampled. |
| **swissTLM3D** | swisstopo STAC API (`ch.swisstopo.swisstlm3d`) / `data.geo.admin.ch` | GeoPackage (`.gpkg`), FileGDB, Shapefile, DXF, Interlis | 3D vector (0.2–1.5 m buildings; 1–3 m forests) | Swiss OGD (`© swisstopo`) | Very complete for buildings, forests, roads, water, and transport lines. National package is multi-GB. |
| **swissBUILDINGS3D 3.0** | `data.geo.admin.ch` (2.0 STAC ID: `ch.swisstopo.swissbuildings3d_2`) | FileGDB, DXF, CityGML (subset of cantons) | 3D building roofs/walls (~13 km² tiles) | Swiss OGD (`© swisstopo`) | **Verify Valais (VS) CityGML availability** — CityGML 3.0 is restricted to EGID-processed regions. FileGDB/DXF are safer defaults. |
| **swissSURFACE3D Raster** | swisstopo STAC API (`ch.swisstopo.swisssurface3d-raster`) | COG GeoTIFF | DSM (includes trees & buildings) | Swiss OGD (`© swisstopo`) | Useful optionally for tree heights (`DSM - DEM`) and cliff overhang checks. |
| **Federal Cableways (`ch.bav.seilbahnen-bundeskonzession`)** | `data.geo.admin.ch` / `geocat.ch` / WMS/WMTS | Vector (INTERLIS / GPKG / web services) | Federally licensed cableways (>8 pax/vehicle) | Swiss OGD / CC-BY (`BAV / FOT`) | **Does NOT include small surface ski lifts** (T-bars/drag lifts/carpets) under cantonal jurisdiction. |
| **OpenStreetMap (Pistes & Lifts)** | Overpass API / Overpass Turbo | JSON / GeoJSON / GPX | Community-mapped `piste:type=*`, `aerialway=*`, `type=piste` | ODbL (attribution + ShareAlike obligations for derivative databases) | Best free source of **actual piste centerlines**, but completeness of names, numbers, difficulties, and recent changes **must be audited**. |
| **Official Crans-Montana Piste Map** | `crans-montana.ch` / `mycma.ch` (PDF / interactive web) | PDF / Web UI (stylized map) | Authoritative run names, numbers, ratings, sectors | **Proprietary / Copyrighted** (CMA / Crans-Montana Tourisme) | **Reference only!** Do NOT redistribute, trace blindly into 3D without orthometric verification, or bundle official PDFs/images in the repo/game. |

## 2. STAC API Endpoints

Swisstopo exposes a standard STAC v1 API:

```text
https://data.geo.admin.ch/api/stac/v1/collections/{collection_id}
```

Verified collection IDs:
- `ch.swisstopo.swissalti3d` (DEM)
- `ch.swisstopo.swissimage-dop10` (10 cm orthophoto)
- `ch.swisstopo.swisstlm3d` (topographic landscape model)
- `ch.swisstopo.swisssurface3d` (LiDAR point cloud)
- `ch.swisstopo.swisssurface3d-raster` (DSM)
- `ch.swisstopo.swissbuildings3d_2` (3D buildings v2.0)
- `ch.swisstopo.swissbuildings3d_3_0` (3D buildings v3.0 — **confirmed present** in paginated STAC `/collections`; item coverage not yet queried)

*Note: Swisstopo STAC JSON lists `"license": "proprietary"`, which points to swisstopo's custom Open Government Data terms (free including commercial use with `© swisstopo` attribution).*

## 3. Storage Estimates (Preliminary — Tier 1 ≈ 168 Tiles of 1 km²)

| Dataset & Configuration | Per-Tile Size | Estimated Tier 1 Raw Size | Recommended Strategy |
| --- | --- | --- | --- |
| `swissALTI3D` 2 m COG | ~1 MB / km² | **~168 MB** | Download full Tier 1 (+ optional Tier 2 30×30 km = ~900 MB). |
| `swissALTI3D` 0.5 m COG | ~26 MB / km² | **~4.4 GB** | Do **not** bulk download initially. Fetch only hero corridors (e.g. *La Nationale*, Cry d'Er) if 2 m proves insufficient (~1–1.5 GB). |
| `SWISSIMAGE` 10 cm COG (3-band historical) | ~55 MB / km² | **~9.2 GB** | Avoid full local dump unless needed. |
| `SWISSIMAGE` 10 cm COG (4-band current RGB+NIR) | ~380 MB / km² | **~63.8 GB** | **Do not bulk download.** Read downsampled overviews (1–2 m RGB) remotely via GDAL/rasterio COG range requests. |
| `swissBUILDINGS3D 3.0` FileGDB | ~16 MB / ~13 km² tile | **~190–260 MB** (12–16 tiles) | Download only overlapping tiles after locking bbox. |
| `swissBUILDINGS3D 3.0` DXF | ~40 MB / ~13 km² tile | **~480–640 MB** | Alternative if FileGDB parsing is awkward. |
| `swissTLM3D` GeoPackage | Multi-GB national | **Varies (GBs raw; <100 MB clipped)** | Clip immediately to Tier 1/2 bbox; discard/archive national bundle outside repo. |
| OSM Overpass extract | N/A | **< 5 MB** | Save raw JSON snapshot with timestamp & query string. |

### Estimated Processed Runtime Assets (Future Three.js Build)
- Chunked terrain meshes / heightmaps + LODs: ~50–250 MB
- Compressed textures / splat masks (WebP/KTX2): ~50–200 MB
- Vector data (pistes, lifts, POIs, metadata JSON): ~2–10 MB
- **Total estimated client download (before streaming):** ~100–450 MB (must be streamed/LOD-chunked for browser play).

## 4. Processing Estimates (Not Yet Benchmarked)

Because local CPU, RAM, and free disk space could not be queried inside the sandboxed environment, exact runtimes cannot yet be measured. Rule-of-thumb expectations for a modern multi-core Windows workstation:
- STAC query + 2 m `swissALTI3D` download (~168 MB): seconds to ~2 minutes.
- Reprojection/mosaicking/tiling 2 m DEM over 168 km² (~42M pixels): seconds to ~1 minute in NumPy/rasterio.
- Downsampled `SWISSIMAGE` overview fetch: depends heavily on network bandwidth and server throttling.
- Clipping `swissTLM3D`: 1–5 minutes depending on whether read locally or remotely.

## 5. Attribution & Licensing Checklist

When/if assets are published:
- Swisstopo OGD datasets: credit `© swisstopo` (and link/cite source dataset names and vintage).
- BAV cableways: credit `© BAV / FOT` per OGD/CC-BY terms.
- OpenStreetMap: credit `© OpenStreetMap contributors` under **ODbL** (note ShareAlike implications if redistributing the derived piste/lift database).
- Official Crans-Montana map: **never** copy or redistribute proprietary artwork or text descriptions verbatim.
