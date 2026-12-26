/**
 * Shared LV95 (EPSG:2056 / LN02) <-> Three.js local Y-up coordinate helpers.
 * Mirrors scripts/coords.py and consumes config/world_coords.json verbatim.
 */

export function lv95ToLocal(e, n, z, coordsCfg) {
  const { E0, N0, Z0 } = coordsCfg.originLV95;
  const vs = coordsCfg.localWorldSpace.verticalScale;
  return [e - E0, (z - Z0) * vs, -(n - N0)];
}

export function localToLv95(x, y, zLocal, coordsCfg) {
  const { E0, N0, Z0 } = coordsCfg.originLV95;
  const vs = coordsCfg.localWorldSpace.verticalScale;
  return [E0 + x, N0 - zLocal, Z0 + y / vs];
}
