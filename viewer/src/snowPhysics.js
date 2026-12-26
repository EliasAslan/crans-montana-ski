/**
 * Physical Snow & Surface Logic Module (O(1) lookup from baked 512x512 terrain_surface_grid.bin).
 *
 * Powers both live cursor telemetry (verifying snowpack & grooming anywhere on the mountain)
 * and the upcoming Phase 4 Ski / Snowboard / Walk physics engine with consistent parameters:
 * - surfaceType, human label
 * - snowDepthM (meters), compaction (0..1), edgeGrip (0..1), glideFriction, carveSinkCm
 */

export async function loadSnowSurfaceModel(manifest, baseUrl = "/data/terrain") {
  const b0 = manifest.chunks[0].boundsLocal;
  const b1 = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const minX = Math.min(b0.minX, b1.minX);
  const maxX = Math.max(b0.maxX, b1.maxX);
  const minZ = Math.min(b0.minZ, b1.minZ);
  const maxZ = Math.max(b0.maxZ, b1.maxZ);
  const width = maxX - minX;
  const depth = maxZ - minZ;

  let grid = null;
  let size = 512;
  try {
    const buf = await fetch(`${baseUrl}/terrain_surface_grid.bin`).then((r) =>
      r.ok ? r.arrayBuffer() : null
    );
    if (buf) {
      grid = new Uint8Array(buf);
      size = Math.round(Math.sqrt(grid.length));
    }
  } catch {
    grid = null;
  }

  function sampleSurface(x, z, terrainSample) {
    if (!terrainSample) return null;
    const { absElev, slopeDeg } = terrainSample;

    let code = 0;
    if (grid && x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      const col = Math.min(Math.max(Math.round(((x - minX) / width) * (size - 1)), 0), size - 1);
      const row = Math.min(Math.max(Math.round(((z - minZ) / depth) * (size - 1)), 0), size - 1);
      code = grid[row * size + col];
    }

    // Physical snowpack depth estimate (meters)
    const elevFactor = Math.min(Math.max((absElev - 880) / 1350, 0.12), 1.0);
    const slopeRetention = Math.min(Math.max((44 - slopeDeg) / 22, 0.0), 1.0);
    const snowDepthM = Number((elevFactor * slopeRetention * 2.1).toFixed(2));

    // Groomed pistes & lift plazas (codes baked by bake_terrain_maps.py)
    if (code >= 240) {
      return {
        surfaceType: "lift_plaza",
        label: "Packed station snow",
        snowDepthM: Math.max(snowDepthM, 0.6),
        compaction: 0.92,
        edgeGrip: 0.85,
        glideFriction: 0.055,
        carveSinkCm: 2,
      };
    }
    if (code >= 160) {
      return {
        surfaceType: "groomed_black",
        label: "Groomed hardpack (Black)",
        snowDepthM: Math.max(snowDepthM, 0.55),
        compaction: 0.94,
        edgeGrip: 0.78,
        glideFriction: 0.028,
        carveSinkCm: 2,
      };
    }
    if (code >= 96) {
      return {
        surfaceType: "groomed_red",
        label: "Groomed corduroy (Red)",
        snowDepthM: Math.max(snowDepthM, 0.65),
        compaction: 0.86,
        edgeGrip: 0.90,
        glideFriction: 0.032,
        carveSinkCm: 4,
      };
    }
    if (code >= 32) {
      return {
        surfaceType: "groomed_blue",
        label: "Groomed corduroy (Blue)",
        snowDepthM: Math.max(snowDepthM, 0.70),
        compaction: 0.84,
        edgeGrip: 0.94,
        glideFriction: 0.036,
        carveSinkCm: 4,
      };
    }

    // Off-piste natural alpine snow physics
    if (slopeDeg > 37.5) {
      return {
        surfaceType: "exposed_rock",
        label: "Alpine granite",
        snowDepthM: 0.05,
        compaction: 1.0,
        edgeGrip: 0.15,
        glideFriction: 0.45,
        carveSinkCm: 0,
      };
    }
    if (absElev >= 2100) {
      return {
        surfaceType: "powder_alpine",
        label: "Deep alpine powder",
        snowDepthM,
        compaction: 0.25,
        edgeGrip: 0.72,
        glideFriction: 0.078,
        carveSinkCm: 22,
      };
    }
    if (absElev >= 1400) {
      return {
        surfaceType: "offpiste_snow",
        label: "Off-piste snow",
        snowDepthM,
        compaction: 0.45,
        edgeGrip: 0.76,
        glideFriction: 0.068,
        carveSinkCm: 14,
      };
    }
    return {
      surfaceType: "valley_snow",
      label: "Valley snow",
      snowDepthM,
      compaction: 0.60,
      edgeGrip: 0.68,
      glideFriction: 0.095,
      carveSinkCm: 8,
    };
  }

  return { sampleSurface };
}
