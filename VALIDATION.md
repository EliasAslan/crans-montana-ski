# Validation Strategy & Acceptance Criteria

Geographical accuracy is a primary goal of this project. This document defines how source data, reconstructed pistes/lifts, and exported terrain tiles will be verified before building gameplay on top of them.

> **Status:** Validation framework defined. No validation scripts have been written or executed yet.

## 1. Automated Checks (Planned Python Suite)

### Terrain Integrity (`swissALTI3D`)
- [ ] **Coverage:** Zero missing tiles inside the frozen Tier 1 LV95 bounding box.
- [ ] **NoData check:** Flag any unexpected `NoData` or sentinel elevation spikes (e.g., < 400 m or > 3,500 m in Tier 1).
- [ ] **CRS consistency:** All input rasters verified to `EPSG:2056` / `EPSG:5728` before mosaicking.
- [ ] **Landmark spot-checks:** Sample known elevation points (e.g., Plaine Morte summit station ~2,927 m, Cry d'Er ~2,256 m, Bella Lui ~2,543 m, village plateau ~1,500 m) and assert agreement within ±5 m.
- [ ] **LOD & Seam check:** Adjacent terrain tiles share identical edge height values (max delta = 0.0 m at matching LOD when comparing shared/interpolated edge coordinates; note raw adjacent pixel centers 2 m apart on steep cliffs can legitimately differ by >30 m, as observed in M1B).

### Piste Network Integrity
- [ ] **Downhill direction:** No `downhill` piste has an overall net uphill vector (except short flat/link sections flagged explicitly).
- [ ] **Slope sanity:** Cross-check computed gradient distribution against classified difficulty (`blue` generally gentle, `red` intermediate, `black` steep) and flag outliers for human review.
- [ ] **Connectivity:** Build a directed graph of pistes + lifts; verify all major sectors connect without unexpected orphan segments.
- [ ] **Metadata completeness:** Report counts and percentages of pistes missing `name`, `official_number`, `difficulty`, or `verification_status`.
- [ ] **Length comparison:** Compare sum of reconstructed downhill 3D piste lengths against the official benchmark (~140 km) and document any discrepancy.

### Lift Infrastructure Integrity
- [ ] **Count & type check:** Compare extracted lifts against the official CMA inventory (~24–29 installations depending on configuration).
- [ ] **Vertical rise:** Verify every lift has `vertical_rise_m > 0` and realistic slope angles.
- [ ] **Cross-source alignment:** Measure horizontal offset between OSM `aerialway` lines and `ch.bav.seilbahnen-bundeskonzession` / `swissTLM3D` lines; flag offsets > 5 m.

### Build / Runtime Integrity (Future Three.js Stage)
- [ ] **Physics-visual parity:** Height queried by the skiing collision function matches rendered terrain mesh vertices within < 0.05 m.
- [ ] **Coordinate drift:** Confirm round-trip conversion `LV95 -> Three.js local -> LV95` has error < 0.01 m.

## 2. Manual Visual QA (QGIS)

Automated scripts cannot replace human verification where source maps are stylized or outdated. Manual inspection in QGIS is required for:
1. Overlaying OSM pistes on `SWISSIMAGE` orthophotos to confirm clearings, ski tracks, and ridges match terrain.
2. Comparing reconstructed run names, numbers, and difficulty colors against the current official Crans-Montana piste map (as reference only).
3. Verifying forest boundaries (`swissTLM3D`) against orthophotos, especially near treeline and ski run corridors.
4. Checking glacier extent around Plaine Morte (seasonal/year-to-year retreat causes mismatches between older maps and recent imagery).

## 3. Reporting Format

Each validation run should emit a dated summary (e.g., `validation_report.json` + console table) listing:
- Dataset versions & checksums validated
- Pass / Warning / Fail counts per rule
- Explicit list of unresolved geographical gaps or unverified features
