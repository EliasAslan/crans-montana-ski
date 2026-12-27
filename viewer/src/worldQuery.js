/**
 * Small, Practical World Query Facade (Phase 1 Foundation).
 *
 * Delegates directly to existing terrain, snow surface, zone, and tree collision
 * functions without duplicating them. Leaves a minimal hook for future park
 * features, outer-forest trees, lift structures, and buildings.
 */

export function createWorldQuery({
  sampleTerrain,
  sampleSurface = null,
  queryTreeCollision = null,
  getChunkZone = null,
  isCollisionEnabled = null,
}) {
  const extraObstacleSources = [];

  function registerObstacleSource(fn) {
    if (typeof fn === "function" && !extraObstacleSources.includes(fn)) {
      extraObstacleSources.push(fn);
    }
    return () => {
      const idx = extraObstacleSources.indexOf(fn);
      if (idx >= 0) extraObstacleSources.splice(idx, 1);
    };
  }

  function queryObstacleCollision(x, z, radius, out = null) {
    if (queryTreeCollision) {
      const hit = queryTreeCollision(x, z, radius, out);
      if (hit) return hit;
    }
    for (let i = 0; i < extraObstacleSources.length; i++) {
      const hit = extraObstacleSources[i](x, z, radius, out);
      if (hit) return hit;
    }
    return null;
  }

  function sampleWorld(x, z, out = null) {
    const t = sampleTerrain ? sampleTerrain(x, z, out) : null;
    if (!t) return null;
    const surf = sampleSurface ? sampleSurface(x, z, t) : null;
    return { terrain: t, surface: surf };
  }

  return {
    sampleTerrain,
    sampleSurface: sampleSurface || (() => null),
    queryTreeCollision: queryTreeCollision || (() => null),
    queryObstacleCollision,
    registerObstacleSource,
    getChunkZone: getChunkZone || (() => null),
    isCollisionEnabled: isCollisionEnabled || ((x, z) => Boolean(sampleTerrain?.(x, z)?.collisionEnabled)),
    sampleWorld,
  };
}
