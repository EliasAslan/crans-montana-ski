import * as THREE from "three";
import { BUILDING_STYLE, FOREST_STYLE, PISTE_POLE_STYLE, SKIER_STYLE } from "./config.js";
import {
  buildAlpineLodgeFallback,
  buildAlpineTowerFallback,
  buildChaletVariantBFallback,
  buildCivicFallback,
  buildHotelFallback,
  buildStationLandmarkFallback,
  createWindowGlowMaterial,
  mergeColoredParts,
} from "./assets.js";
import {
  buildBotanicalTreeImpostor,
  buildBotanicalTreeTier1,
  buildBotanicalTreeTier2,
  createBotanicalConiferMaterial,
} from "./vegetation.js";
import {
  buildPolylineLut,
  getArchitecturalTextures,
  getConiferTexture,
  getSafetyNetTexture,
  getSignpostBoardTexture,
  getUmbrellaFabricTexture,
  hash2,
  samplePolyline,
  valueNoise2,
} from "./utils.js";

/**
 * Phase 2 Environment Module:
 * 1. Living alpine forest: layered snow-dusted spruce & larch InstancedMeshes with
 *    zero-CPU GPU vertex-shader wind sway, masked from pistes, lifts, and OSM buildings.
 * 2. Crafted Valais chalets & mountain restaurants (InstancedMesh via assets.js .glb slots)
 *    with stone bases, balconies, snow roofs, and Golden Hour warm window glow.
 * 3. Subtle colored alpine piste edge marker poles along groomed downhill runs (1 InstancedMesh).
 * 4. True-scale (~1.75 m) stylized ambient skiers carving S-turns along downhill pistes.
 * 5. Falling snow / wind spindrift, verified lakes, procedural sky dome, valley clouds, & QA gaps.
 */

const PISTE_MASK_HALF_WIDTH = {
  blue: 15,
  red: 14,
  black: 12,
  yellow_itinerary: 6,
  unknown: 10,
};

function groveNoise(x, z) {
  const n1 = valueNoise2(x * 0.0022, z * 0.0022);
  const n2 = valueNoise2(x * 0.0068 + 13.7, z * 0.0068 - 9.4);
  return n1 * 0.68 + n2 * 0.32;
}

function buildCorridorMaskGrid(pistes, lifts, buildings = [], pisteWidthsData = null, cellSize = 40) {
  const grid = new Map();
  const perPiste = pisteWidthsData?.perPiste || {};

  function addEntry(minX, minZ, maxX, maxZ, entry) {
    const minCx = Math.floor(minX / cellSize);
    const maxCx = Math.floor(maxX / cellSize);
    const minCz = Math.floor(minZ / cellSize);
    const maxCz = Math.floor(maxZ / cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(entry);
      }
    }
  }

  function addSegment(x0, z0, x1, z1, radius) {
    addEntry(
      Math.min(x0, x1) - radius,
      Math.min(z0, z1) - radius,
      Math.max(x0, x1) + radius,
      Math.max(z0, z1) + radius,
      { type: "seg", x0, z0, x1, z1, r2: radius * radius }
    );
  }

  for (const p of pistes) {
    if (p.pisteType !== "downhill" || !p.pointsLocal || p.pointsLocal.length < 2) continue;
    const pts = p.pointsLocal;
    const wInfo = perPiste[p.id];
    const vWidths = wInfo?.vertexWidthsM;
    const hasVw = Array.isArray(vWidths) && vWidths.length === pts.length;
    const fallbackHw = (PISTE_MASK_HALF_WIDTH[p.difficulty] ?? 12) + 8;
    for (let i = 0; i < pts.length - 1; i++) {
      const hw = hasVw ? 0.5 * (vWidths[i] + vWidths[i + 1]) * 0.5 + 7.5 : fallbackHw;
      addSegment(pts[i][0], pts[i][2], pts[i + 1][0], pts[i + 1][2], hw);
    }
  }

  for (const l of lifts) {
    const pts = l.groundPointsLocal;
    if (!pts || pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      addSegment(pts[i][0], pts[i][2], pts[i + 1][0], pts[i + 1][2], 12);
    }
  }

  // Mask out OSM building footprints so trees never poke through chalets or restaurants
  for (const b of buildings) {
    const rad = Math.max(b.w, b.l) * 0.58 + 5.0;
    addEntry(b.x - rad, b.z - rad, b.x + rad, b.z + rad, {
      type: "pt",
      x: b.x,
      z: b.z,
      r2: rad * rad,
    });
  }

  return function isMasked(x, z) {
    const key = `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
    const list = grid.get(key);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.type === "pt") {
        const d2 = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
        if (d2 <= s.r2) return true;
        continue;
      }
      const dx = s.x1 - s.x0;
      const dz = s.z1 - s.z0;
      const len2 = dx * dx + dz * dz;
      let t = 0;
      if (len2 > 1e-6) {
        t = Math.min(Math.max(((x - s.x0) * dx + (z - s.z0) * dz) / len2, 0), 1);
      }
      const px = s.x0 + t * dx;
      const pz = s.z0 + t * dz;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 <= s.r2) return true;
    }
    return false;
  };
}

function createSwayingConiferMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: FOREST_STYLE.windStrength },
  };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    flatShading: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        varying vec3 vEnvTreeWN;
        varying float vEnvTreeY;`
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        #ifdef USE_INSTANCING
          vEnvTreeWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vEnvTreeWN = normalize(mat3(modelMatrix) * objectNormal);
        #endif`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vEnvTreeY = transformed.y;
        // Zero-CPU GPU wind sway: bends upper boughs gently, anchored at base (y <= 0)
        float hNorm = clamp(transformed.y / 17.0, 0.0, 1.2);
        float bend = hNorm * hNorm * uWindStrength;
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3][0] * 0.045 + instanceMatrix[3][2] * 0.038;
        #else
          float phase = 0.0;
        #endif
        float gust = sin(uTime + phase) * 0.72 + sin(uTime * 1.9 + phase * 1.7) * 0.28;
        transformed.x += gust * bend;
        transformed.z += cos(uTime * 0.85 + phase) * bend * 0.55;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vEnvTreeWN;\nvarying float vEnvTreeY;`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Rich deep Valais winter conifer palette + rooted ground AO + crisp upward snow dusting
        float isZebraWhite = smoothstep(0.68, 0.88, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.225, 0.175), isZebraWhite * 0.76);
        vec3 deepPine = diffuseColor.rgb * vec3(0.70, 0.79, 0.83);
        diffuseColor.rgb = mix(diffuseColor.rgb, deepPine, 0.58);
        // Subtle dark base AO where tree trunks & lower boughs meet winter snow
        float baseAO = mix(0.66, 1.0, smoothstep(0.5, 5.2, vEnvTreeY));
        diffuseColor.rgb *= baseAO;
        // Crisp winter snow resting on upward-facing boughs (never muddy or neon)
        float topDust = smoothstep(0.46, 0.84, normalize(vEnvTreeWN).y) * smoothstep(2.2, 5.0, vEnvTreeY);
        vec3 snowCapCol = mix(vec3(0.84, 0.90, 0.96), vec3(0.96, 0.98, 1.0), topDust);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowCapCol, topDust * 0.62);`
      );
  };
  mat.customProgramCacheKey = () => "crans-montana-swaying-conifer-v6-valaiswinter";
  return { mat, uniforms };
}

export function createAlpineForest(
  manifest,
  sampleTerrain,
  pistes,
  lifts,
  buildings,
  assetRegistry,
  pisteWidthsData = null,
  forestMaskGrid = null
) {
  const isMasked = buildCorridorMaskGrid(pistes, lifts, buildings, pisteWidthsData);

  const bFirst = manifest.chunks[0].boundsLocal;
  const bLast = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const minX = Math.min(bFirst.minX, bLast.minX);
  const maxX = Math.max(bFirst.maxX, bLast.maxX);
  const minZ = Math.min(bFirst.minZ, bLast.minZ);
  const maxZ = Math.max(bFirst.maxZ, bLast.maxZ);
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // O(1) lookup into real OSM forest mask grid (256x256 Uint8)
  function sampleRealForestMask(x, z) {
    if (!forestMaskGrid || forestMaskGrid.length !== 256 * 256) return null;
    const gx = Math.min(Math.max(Math.floor(((x - minX) / spanX) * 256), 0), 255);
    const gz = Math.min(Math.max(Math.floor(((z - minZ) / spanZ) * 256), 0), 255);
    return forestMaskGrid[gz * 256 + gx] / 255.0;
  }

  const spacing = FOREST_STYLE.gridSpacingM;
  const spruceList = [];
  const pineList = [];
  const larchList = [];
  const snowSpruceList = [];

  for (let gx = minX + 18; gx < maxX - 18; gx += spacing) {
    for (let gz = minZ + 18; gz < maxZ - 18; gz += spacing) {
      const jx = (hash2(gx, gz) - 0.5) * spacing * 0.90;
      const jz = (hash2(gx + 19.3, gz - 7.1) - 0.5) * spacing * 0.90;
      const x = gx + jx;
      const z = gz + jz;

      const sample = sampleTerrain(x, z);
      if (!sample) continue;

      const treeline = FOREST_STYLE.treelineBaseM + (groveNoise(x + 400, z - 400) - 0.5) * 180;
      if (sample.absElev > treeline || sample.absElev < FOREST_STYLE.minElevationM) continue;
      if (sample.slopeDeg > FOREST_STYLE.maxSlopeDeg) continue;

      const gVal = groveNoise(x, z);
      const realMask = sampleRealForestMask(x, z);
      const elevFade = Math.min(Math.max((treeline - sample.absElev) / 260, 0.22), 1.0);

      let keepProb = 0.0;
      if (realMask !== null) {
        // Real geographic forest polygon drives dense interior, feathered edge, and clearings!
        if (realMask < 0.06) {
          // Rare isolated sentinel pine near open subalpine clearings below treeline
          if (sample.absElev < treeline - 90 && gVal > 0.72 && hash2(gx * 2.1, gz * 1.9) < 0.05) {
            keepProb = 1.0;
          } else {
            continue;
          }
        } else {
          // Irregular internal clustering & natural small clearings inside real forest stands
          const clusterMod = 0.62 + 0.52 * gVal;
          keepProb = Math.min(1.0, Math.pow(realMask, 0.72) * clusterMod * (0.48 + elevFade * 0.58));
        }
      } else {
        keepProb = Math.min(Math.max((gVal - 0.36) * 2.5, 0), 1) * elevFade * 0.88;
      }

      if (keepProb <= 0.03 || hash2(gx * 1.7, gz * 2.3) > keepProb) continue;
      if (isMasked(x, z)) continue;

      const sRand = hash2(gx + 5.2, gz + 3.1);
      // Trees in dense interiors grow taller; edge & high-elevation trees are naturally smaller
      const edgeScale = realMask !== null ? 0.76 + Math.min(realMask, 1.0) * 0.34 : 0.9;
      const scale = (0.72 + sRand * 0.66) * (0.72 + elevFade * 0.34) * edgeScale;
      const entry = {
        x,
        y: sample.y - 0.75,
        z,
        scale,
        yaw: hash2(gx - 2.9, gz + 8.4) * Math.PI * 2,
        tint: hash2(gx + 11.1, gz - 4.7),
      };

      // Ecological species zoning by elevation & noise:
      // - High treeline (> 1,860 m): more snow-laden spruce & alpine larch
      // - Mid/lower forest: lush spruce + rounded Swiss stone pine (arolle) + larch pockets
      const highFactor = Math.min(Math.max((sample.absElev - 1700) / 360, 0), 1);
      const spRoll = hash2(gx * 3.1 + 7.2, gz * 2.7 - 4.1);
      const larchPocket = valueNoise2(x * 0.0045 - 5.1, z * 0.0045 + 3.3);
      if (spRoll < 0.14 + highFactor * 0.36) {
        snowSpruceList.push(entry);
      } else if (larchPocket > 0.62 && spRoll < 0.64) {
        larchList.push(entry);
      } else if (spRoll > 0.72 - (1.0 - highFactor) * 0.10) {
        pineList.push(entry);
      } else {
        spruceList.push(entry);
      }
    }
  }

  const { mat, depthMat, uniforms } = createBotanicalConiferMaterial("forest");
  const group = new THREE.Group();
  group.name = "environment_forest";

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  // Cohesive cool-emerald Valais winter modulation (rich, natural, zero neon mint specks!)
  const cCool = new THREE.Color(0xd2e2dc);
  const cWarm = new THREE.Color(0xf2eedc);
  const cDeep = new THREE.Color(0xa6bfb6);

  // Spatial 1 km x 1 km chunking matching terrain manifest.chunkGrid (9 x 11 = 99 chunks)
  // Enables per-chunk frustum culling, 3-tier botanical LOD w/ hysteresis, and zero-cost prototype hide-box!
  const chunkSizeM = manifest.chunkGrid?.chunkSizeM || 1000;
  const SPECIES_KEYS = ["spruce", "pine", "larch", "snow_spruce"];
  const tier1Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeTier1(k)]));
  const tier2Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeTier2(k)]));
  const tier3Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeImpostor(k)]));

  const chunkMap = new Map();
  function bucketTree(speciesKey, entry) {
    const cx = Math.floor((entry.x - minX) / chunkSizeM);
    const cz = Math.floor((entry.z - minZ) / chunkSizeM);
    const key = `${cx},${cz}`;
    let ch = chunkMap.get(key);
    if (!ch) {
      ch = {
        key,
        cx,
        cz,
        minX: minX + cx * chunkSizeM,
        maxX: minX + (cx + 1) * chunkSizeM,
        minZ: minZ + cz * chunkSizeM,
        maxZ: minZ + (cz + 1) * chunkSizeM,
        center: new THREE.Vector3(minX + (cx + 0.5) * chunkSizeM, 0, minZ + (cz + 0.5) * chunkSizeM),
        ySum: 0,
        yCnt: 0,
        lists: { spruce: [], pine: [], larch: [], snow_spruce: [] },
        group: new THREE.Group(),
        t1Meshes: [],
        t2Meshes: [],
        t3Meshes: [],
        activeTier: -1,
        inHideBox: false,
      };
      ch.group.name = `forest_chunk_${cx}_${cz}`;
      chunkMap.set(key, ch);
    }
    ch.lists[speciesKey].push(entry);
    ch.ySum += entry.y;
    ch.yCnt++;
  }

  for (const t of spruceList) bucketTree("spruce", t);
  for (const t of pineList) bucketTree("pine", t);
  for (const t of larchList) bucketTree("larch", t);
  for (const t of snowSpruceList) bucketTree("snow_spruce", t);

  function buildPool(name, geom, list) {
    const mesh = new THREE.InstancedMesh(geom, mat, list.length);
    mesh.name = name;
    mesh.customDepthMaterial = depthMat;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale * (0.90 + t.tint * 0.28), t.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (t.tint < 0.5) color.lerpColors(cDeep, cCool, t.tint * 2.0);
      else color.lerpColors(cCool, cWarm, (t.tint - 0.5) * 2.0);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  const chunks = Array.from(chunkMap.values());
  for (const ch of chunks) {
    if (ch.yCnt > 0) ch.center.y = ch.ySum / ch.yCnt;
    for (const spKey of SPECIES_KEYS) {
      const list = ch.lists[spKey];
      if (list.length === 0) continue;
      if (tier1Geos[spKey]) {
        const m1 = buildPool(`f_${ch.key}_t1_${spKey}`, tier1Geos[spKey], list);
        ch.t1Meshes.push(m1);
        ch.group.add(m1);
      }
      const m2 = buildPool(`f_${ch.key}_t2_${spKey}`, tier2Geos[spKey], list);
      const m3 = buildPool(`f_${ch.key}_t3_${spKey}`, tier3Geos[spKey], list);
      ch.t2Meshes.push(m2);
      ch.t3Meshes.push(m3);
      ch.group.add(m2, m3);
    }
    delete ch.lists;
    group.add(ch.group);
  }

  // Distance LOD thresholds with hysteresis (prevents rapid popping near boundaries)
  let T1_DIST = 520;
  let T2_DIST = 2600; // keeps rounded conifer silhouettes clean across village & mid-mountain foreground!
  const HYST = 120;
  let SHADOW_DIST = 1100;
  let MAX_VISIBLE_DIST = 9500;
  let hideEnabled = false;
  let hideBox = null;
  let lastTierStats = { totalChunks: chunks.length, visibleChunks: chunks.length, hiddenByProto: 0, t1: 0, t2: 0, t3: 0 };

  let windClock = 0;
  function updateForest(dt, cameraPos, targetPos) {
    if (!group.visible) return;
    windClock += dt * FOREST_STYLE.windSpeed;
    uniforms.uTime.value = windClock;
    if (!cameraPos) return;

    let vis = 0, hiddenProto = 0, t1 = 0, t2 = 0, t3 = 0;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (hideEnabled && ch.inHideBox) {
        ch.group.visible = false;
        hiddenProto++;
        continue;
      }
      const dCam = ch.center.distanceTo(cameraPos);
      const dTgt = targetPos ? ch.center.distanceTo(targetPos) : dCam;
      const dist = Math.min(dCam, dTgt);
      if (dist > MAX_VISIBLE_DIST) {
        ch.group.visible = false;
        continue;
      }
      ch.group.visible = true;
      vis++;

      let tier = ch.activeTier;
      if (tier < 1) {
        tier = dist < T1_DIST ? 1 : dist < T2_DIST ? 2 : 3;
      } else if (tier === 1) {
        if (dist > T1_DIST + HYST) tier = dist > T2_DIST + HYST ? 3 : 2;
      } else if (tier === 2) {
        if (dist < T1_DIST - HYST) tier = 1;
        else if (dist > T2_DIST + HYST) tier = 3;
      } else {
        if (dist < T2_DIST - HYST) tier = dist < T1_DIST - HYST ? 1 : 2;
      }

      if (tier !== ch.activeTier) {
        ch.activeTier = tier;
        for (const m of ch.t1Meshes) m.visible = tier === 1;
        for (const m of ch.t2Meshes) m.visible = tier === 2;
        for (const m of ch.t3Meshes) m.visible = tier === 3;
        const sh = tier === 1 && dist <= SHADOW_DIST;
        for (const m of ch.t1Meshes) m.castShadow = sh;
      }
      if (tier === 1) t1++;
      else if (tier === 2) t2++;
      else t3++;
    }
    lastTierStats = { totalChunks: chunks.length, visibleChunks: vis, hiddenByProto: hiddenProto, t1, t2, t3 };
  }

  return {
    group,
    treeCount: spruceList.length + pineList.length + larchList.length + snowSpruceList.length,
    updateForest,
    getStats: () => lastTierStats,
    setWindStrength(strength) {
      if (typeof strength === "number" && Number.isFinite(strength)) {
        uniforms.uWindStrength.value = strength;
      }
    },
    setQualitySettings({ t1Dist, t2Dist, maxVisibleDist, shadowDist } = {}) {
      if (typeof t1Dist === "number") T1_DIST = t1Dist;
      if (typeof t2Dist === "number") T2_DIST = t2Dist;
      if (typeof maxVisibleDist === "number") MAX_VISIBLE_DIST = maxVisibleDist;
      if (typeof shadowDist === "number") SHADOW_DIST = shadowDist;
      for (const ch of chunks) ch.activeTier = -1;
    },
    setHideBox(enabled, boundsLocal) {
      hideEnabled = Boolean(enabled);
      if (boundsLocal) hideBox = boundsLocal;
      for (const ch of chunks) {
        ch.inHideBox = Boolean(
          hideBox &&
          ch.minX >= hideBox.minX - 1 &&
          ch.maxX <= hideBox.maxX + 1 &&
          ch.minZ >= hideBox.minZ - 1 &&
          ch.maxZ <= hideBox.maxZ + 1
        );
      }
    },
  };
}

export function createPisteMarkerPoles(pistePropsData) {
  // Exact 2 m DEM-grounded, junction-cleared Swiss SKUS piste poles, steep-edge orange safety
  // fences, and top-station wooden trail signposts (pre-baked in piste_props.json -> 0 ms startup!).
  const group = new THREE.Group();
  group.name = "pistes_edge_marker_poles";
  if (!pistePropsData) return { group, poleCount: 0, fenceCount: 0, signpostCount: 0 };

  const poles = pistePropsData.poles || [];
  const fences = pistePropsData.fences || [];
  const signposts = pistePropsData.signposts || [];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Build authentic Swiss SKUS piste pole geometry (deep -0.8 m base collar + shaft + uphill-facing round disc)
  function buildSwissPoleGeo(isLeftEdge) {
    const parts = [
      // Dark snow-base collar planted below terrain so zero poles ever float on slopes
      { geo: new THREE.CylinderGeometry(0.062, 0.072, 0.9, 6), ty: -0.3, hex: 0x262d36 },
      // Main difficulty-colored shaft (authentic 1:1 Swiss SKUS proportions)
      { geo: new THREE.CylinderGeometry(0.036, 0.046, 1.95, 6), ty: 1.0, hex: 0xffffff },
      // High-vis Swiss left-edge neon-orange top band (or crisp white ring on right edge)
      { geo: new THREE.CylinderGeometry(0.045, 0.045, 0.28, 6), ty: 1.84, hex: isLeftEdge ? 0xff5a1f : 0xf4f7fb },
      // White outer rim of round Swiss piste marker disc facing uphill (+Z)
      { geo: new THREE.CylinderGeometry(0.17, 0.17, 0.045, 10), ty: 2.14, rx: Math.PI / 2, hex: 0xf4f7fb },
      // Colored center disc facing oncoming skiers
      { geo: new THREE.CylinderGeometry(0.135, 0.135, 0.055, 10), ty: 2.14, rx: Math.PI / 2, hex: 0xffffff },
    ];
    let vTot = 0, iTot = 0;
    for (const p of parts) {
      if (p.rx) p.geo.rotateX(p.rx);
      p.geo.translate(0, p.ty, 0);
      vTot += p.geo.attributes.position.count;
      iTot += p.geo.index.count;
    }
    const pos = new Float32Array(vTot * 3);
    const norm = new Float32Array(vTot * 3);
    const colors = new Float32Array(vTot * 3);
    const idx = new Uint32Array(iTot);
    const cTmp = new THREE.Color();
    let vOff = 0, iOff = 0;
    for (const p of parts) {
      const g = p.geo;
      const vc = g.attributes.position.count;
      pos.set(g.attributes.position.array, vOff * 3);
      norm.set(g.attributes.normal.array, vOff * 3);
      cTmp.setHex(p.hex);
      for (let k = 0; k < vc; k++) {
        const b = (vOff + k) * 3;
        colors[b] = cTmp.r; colors[b + 1] = cTmp.g; colors[b + 2] = cTmp.b;
      }
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) idx[iOff + k] = gi[k] + vOff;
      vOff += vc;
      iOff += gi.length;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    merged.setIndex(new THREE.BufferAttribute(idx, 1));
    return merged;
  }

  const leftPoles = poles.filter((p) => p.side === "L");
  const rightPoles = poles.filter((p) => p.side !== "L");
  const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 });

  function addPolePool(name, subset, isLeft) {
    if (subset.length === 0) return;
    const mesh = new THREE.InstancedMesh(buildSwissPoleGeo(isLeft), poleMat, subset.length);
    mesh.name = name;
    for (let i = 0; i < subset.length; i++) {
      const p = subset[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.setHex(PISTE_POLE_STYLE.colors[p.diff] ?? 0x1e88e5);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  addPolePool("piste_poles_left_skus", leftPoles, true);
  addPolePool("piste_poles_right_skus", rightPoles, false);

  // 2. Orange Alpine Safety Net Fences (see-through B-netting cutout, grounded -0.6 m deep along steep exposed berms)
  if (fences.length > 0) {
    const netGeo = new THREE.PlaneGeometry(5.4, 1.75);
    netGeo.rotateY(Math.PI / 2);
    netGeo.translate(0, 0.55, 0);
    const netMat = new THREE.MeshStandardMaterial({
      map: getSafetyNetTexture(),
      alphaTest: 0.35,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.05,
    });
    const fenceMesh = new THREE.InstancedMesh(netGeo, netMat, fences.length);
    fenceMesh.name = "piste_safety_fences_instanced";
    for (let i = 0; i < fences.length; i++) {
      const f = fences[i];
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fenceMesh.setMatrixAt(i, dummy.matrix);
    }
    fenceMesh.instanceMatrix.needsUpdate = true;
    group.add(fenceMesh);
  }

  // 3. Wooden Directional Trail Signposts at aerial lift unloading plazas
  if (signposts.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.24, 4.0, 0.24);
    postGeo.translate(0, 1.5, 0);
    const postMat = new THREE.MeshStandardMaterial({
      map: getArchitecturalTextures().timber,
      color: 0xb89c82,
      roughness: 0.88,
    });
    const postMesh = new THREE.InstancedMesh(postGeo, postMat, signposts.length);
    const boardGeo = new THREE.BoxGeometry(2.3, 0.55, 0.14);
    boardGeo.translate(0.45, 3.05, 0);
    const boardMat = new THREE.MeshStandardMaterial({
      map: getSignpostBoardTexture(),
      color: 0xffffff,
      roughness: 0.52,
    });
    const boardMesh = new THREE.InstancedMesh(boardGeo, boardMat, signposts.length);
    for (let i = 0; i < signposts.length; i++) {
      const sp = signposts[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, sp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMesh.setMatrixAt(i, dummy.matrix);
      boardMesh.setMatrixAt(i, dummy.matrix);
    }
    postMesh.instanceMatrix.needsUpdate = true;
    boardMesh.instanceMatrix.needsUpdate = true;
    group.add(postMesh, boardMesh);
  }

  return { group, poleCount: poles.length, fenceCount: fences.length, signpostCount: signposts.length };
}

export function createLakeLayer(verifiedLakesLocal = []) {
  const group = new THREE.Group();
  group.name = "environment_lakes";

  const iceMat = new THREE.MeshStandardMaterial({
    color: 0xa7c9df,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  let lakeCount = 0;
  for (const lake of verifiedLakesLocal) {
    if (!lake.ringLocal || lake.ringLocal.length < 3) continue;
    const shape = new THREE.Shape(lake.ringLocal.map(([x, , z]) => new THREE.Vector2(x, -z)));
    const geom = new THREE.ShapeGeometry(shape);
    geom.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geom, iceMat);
    mesh.position.y = (lake.elevationLocalY ?? 0) + 0.35;
    mesh.name = lake.id || `lake_${lakeCount}`;
    group.add(mesh);
    lakeCount++;
  }

  return { group, lakeCount };
}

export function createSnowSpindrift(particleCount = 1800) {
  // 100% GPU vertex-shader snow & wind spindrift wrapped around camera volume (0 CPU / 0 uploads per frame)
  const boxX = 2400;
  const boxY = 1000;
  const boxZ = 2400;

  const positions = new Float32Array(particleCount * 3);
  const speeds = new Float32Array(particleCount);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (hash2(i * 1.13, 7.3) - 0.5) * boxX;
    positions[i * 3 + 1] = (hash2(i * 2.71, 13.1) - 0.5) * boxY;
    positions[i * 3 + 2] = (hash2(i * 3.97, 29.4) - 0.5) * boxZ;
    speeds[i] = 16 + hash2(i * 5.1, 2.2) * 18;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));

  const uniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(boxX, boxY, boxZ) },
    uTint: { value: new THREE.Color(0xf4f8ff) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aSpeed;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec3 uBox;
      varying float vNearFade;
      void main() {
        vec3 p = position + vec3(14.0 * uTime, -aSpeed * uTime, 9.5 * uTime);
        vec3 halfB = uBox * 0.5;
        vec3 rel = mod(p - uCamPos + halfB, uBox) - halfB;
        vec4 mvPosition = modelViewMatrix * vec4(uCamPos + rel, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float distZ = max(-mvPosition.z, 1.0);
        vNearFade = smoothstep(5.0, 26.0, distZ);
        gl_PointSize = clamp(2400.0 / max(distZ, 10.0), 1.5, 9.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vNearFade;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float alpha = smoothstep(0.25, 0.02, r2) * 0.58 * vNearFade;
        gl_FragColor = vec4(uTint, alpha);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.name = "environment_snow_spindrift";
  points.frustumCulled = false;

  function updateSnow(dt, camera) {
    if (!points.visible) return;
    uniforms.uTime.value += dt;
    uniforms.uCamPos.value.copy(camera.position);
  }

  function setTint(color) {
    uniforms.uTint.value.copy(color);
  }

  function setDrawFraction(fraction) {
    const f = Math.min(Math.max(Number(fraction) || 0, 0), 1);
    geom.setDrawRange(0, Math.round(particleCount * f));
  }

  return { points, updateSnow, setTint, setDrawFraction };
}

export function createAmbientSkiers(pistes, sampleTerrain, assetRegistry) {
  // True-scale (~1.75 m) stylized skiers carving S-turns along verified downhill pistes
  const targetCount = SKIER_STYLE.targetCount;
  const eligible = pistes
    .filter(
      (p) =>
        p.pisteType === "downhill" &&
        !p.isNetUphill &&
        (p.difficulty === "blue" || p.difficulty === "red" || p.difficulty === "black") &&
        p.pointsLocal &&
        p.pointsLocal.length >= 6 &&
        (p.length3dM || 0) >= 350
    )
    .sort((a, b) => (b.length3dM || 0) - (a.length3dM || 0));

  const tracks = eligible.slice(0, Math.min(eligible.length, targetCount)).map((p) => {
    const pts = p.pointsLocal;
    const ordered = pts[0][1] >= pts[pts.length - 1][1] ? pts : [...pts].reverse();
    return { lut: buildPolylineLut(ordered), difficulty: p.difficulty };
  });

  const slots = [];
  const jacketPalette = [0xd62828, 0x1e88e5, 0xfb8c00, 0x00897b, 0xfbc02d, 0x7b1fa2, 0x2e7d32, 0xf8fafc];
  for (let i = 0; i < targetCount && tracks.length > 0; i++) {
    const tr = tracks[i % tracks.length];
    const baseSpeed = tr.difficulty === "black" ? 17 : tr.difficulty === "red" ? 14 : 11;
    slots.push({
      lut: tr.lut,
      phase: hash2(i * 3.1, 11.7) * tr.lut.total,
      speed: baseSpeed + hash2(i * 7.3, 4.1) * 4.5,
      carveAmp: 2.8 + hash2(i * 2.9, 9.2) * 2.8,
      carveFreq: 0.065 + hash2(i * 5.7, 1.3) * 0.03,
      colorHex: jacketPalette[i % jacketPalette.length],
    });
  }

  const geo = assetRegistry?.skier?.geometry || new THREE.CapsuleGeometry(0.28, 1.15, 4, 6);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
    metalness: 0.05,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, slots.length);
  mesh.name = "ambient_skiers_visual_only";
  mesh.castShadow = false;

  const col = new THREE.Color();
  for (let i = 0; i < slots.length; i++) {
    col.setHex(slots[i].colorHex);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const group = new THREE.Group();
  group.name = "environment_ambient_skiers";
  group.add(mesh);

  // Carved snow-spray plumes trailing behind each ambient skier (1 lightweight Points draw call)
  const puffsPerSkier = 4;
  const sprayCount = slots.length * puffsPerSkier;
  const sprayPositions = new Float32Array(sprayCount * 3);
  const sprayAlphas = new Float32Array(sprayCount);
  const spraySizes = new Float32Array(sprayCount);
  const sprayGeo = new THREE.BufferGeometry();
  const sprayPosAttr = new THREE.BufferAttribute(sprayPositions, 3);
  const sprayAlphaAttr = new THREE.BufferAttribute(sprayAlphas, 1);
  const spraySizeAttr = new THREE.BufferAttribute(spraySizes, 1);
  sprayGeo.setAttribute("position", sprayPosAttr);
  sprayGeo.setAttribute("aAlpha", sprayAlphaAttr);
  sprayGeo.setAttribute("aSize", spraySizeAttr);

  const sprayUniforms = {
    uTint: { value: new THREE.Color(0xf4f8ff) },
  };
  const sprayMat = new THREE.ShaderMaterial({
    uniforms: sprayUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((aSize * 620.0) / max(-mv.z, 8.0), 1.0, 28.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float puff = smoothstep(0.25, 0.01, r2);
        gl_FragColor = vec4(uTint, puff * vAlpha * 0.52);
      }
    `,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.name = "ambient_skier_snow_spray";
  sprayPoints.frustumCulled = false;
  if (sprayCount > 0) group.add(sprayPoints);

  const dummy = new THREE.Object3D();
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let elapsed = 0;

  function updateSkiers(dt) {
    if (!group.visible || slots.length === 0) return;
    elapsed += dt;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const d = (s.phase + s.speed * elapsed) % Math.max(s.lut.total, 1);
      samplePolyline(s.lut, d, pos, dir);

      const lateral = Math.sin(d * s.carveFreq + i) * s.carveAmp;
      const carveSlope = Math.cos(d * s.carveFreq + i) * s.carveAmp * s.carveFreq;
      const rx = -dir.z;
      const rz = dir.x;
      const wx = pos.x + rx * lateral;
      const wz = pos.z + rz * lateral;
      const tSample = sampleTerrain ? sampleTerrain(wx, wz) : null;
      const wy = (tSample ? tSample.y : pos.y) + 0.04;

      const heading = Math.atan2(dir.x + rx * carveSlope, dir.z + rz * carveSlope);
      const lean = Math.atan(carveSlope) * 0.55;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, heading, lean);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Update 4 trailing snow-spray puffs behind the skier, biased toward outside of carve turn
      const outSign = carveSlope >= 0 ? -1 : 1;
      const carveIntensity = Math.min(Math.max(Math.abs(carveSlope) * 1.4 + 0.15, 0.0), 1.0);
      for (let p = 0; p < puffsPerSkier; p++) {
        const idx = i * puffsPerSkier + p;
        const frac = p / (puffsPerSkier - 1);
        const trailDist = 0.4 + frac * 2.4;
        const sideOff = outSign * (0.18 + frac * 0.85);
        sprayPositions[idx * 3] = wx - dir.x * trailDist + rx * sideOff;
        sprayPositions[idx * 3 + 1] = wy + 0.15 + frac * 0.6;
        sprayPositions[idx * 3 + 2] = wz - dir.z * trailDist + rz * sideOff;
        sprayAlphas[idx] = carveIntensity * (1.0 - frac * 0.72);
        spraySizes[idx] = 0.75 + frac * 1.45;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    sprayPosAttr.needsUpdate = true;
    sprayAlphaAttr.needsUpdate = true;
    spraySizeAttr.needsUpdate = true;
  }

  updateSkiers(0);

  function setTint(color) {
    sprayUniforms.uTint.value.copy(color);
  }

  return { group, skierCount: slots.length, updateSkiers, setTint };
}

export function createSkyDome() {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.0, 0.38, 0.92).normalize() },
    uZenithColor: { value: new THREE.Color(0x2561b2) },
    uHorizonColor: { value: new THREE.Color(0xd6e7f7) },
    uSunGlowColor: { value: new THREE.Color(0xffe8b8) },
  };

  const geom = new THREE.SphereGeometry(54000, 40, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      varying vec3 vWorldDir;

      // Seamless trigonometric sky cloud field (zero grid/hash discontinuities or square seams!)
      float cirrusWave(vec2 p) {
        float v = 0.0;
        v += sin(p.x * 1.15 + sin(p.y * 0.85) * 1.4) * 0.50;
        v += sin(p.y * 1.65 - cos(p.x * 1.05 + 1.3) * 1.2) * 0.30;
        v += sin((p.x + p.y) * 2.45 + 0.7) * 0.14;
        v += cos((p.x * 1.8 - p.y * 2.1) * 1.9 + 2.1) * 0.06;
        return v * 0.5 + 0.5;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        vec3 sunD = normalize(uSunDir);

        // Smooth symmetric horizon wrap (eliminates infinite-slope seam at d.y = 0 from high altitudes!)
        float gradT = smoothstep(-0.08, 0.62, d.y);
        float grad = pow(gradT, 0.85);
        vec3 sky = mix(uHorizonColor, uZenithColor, grad);
        // Below horizon smoothly melts into soft valley mist color
        float subH = smoothstep(0.02, -0.22, d.y);
        sky = mix(sky, mix(uHorizonColor, uZenithColor, 0.08), subH * 0.55);

        float sunAmt = max(dot(d, sunD), 0.0);
        // Mie forward-scattering horizon glow & clean solar limb aureole
        float elevPos = clamp(d.y * 0.85 + 0.15, 0.0, 1.0);
        float horizonBand = pow(1.0 - elevPos, 2.8);
        float warmHorizon = pow(sunAmt, 2.0) * horizonBand * 0.58;
        float aureole = pow(sunAmt, 14.0) * 0.18 + pow(sunAmt, 140.0) * 0.42;
        float sunDisc = smoothstep(0.9982, 0.9994, sunAmt) * 0.85;
        sky = mix(sky, uSunGlowColor, clamp(warmHorizon, 0.0, 0.65));
        sky += uSunGlowColor * (aureole + sunDisc);

        // Silky, completely seamless high-altitude alpine cirrus wisps
        if (d.y > -0.02) {
          float safeY = max(d.y, 0.02) + 0.28;
          vec2 skyUv = (d.xz / safeY) * 0.95 + vec2(uTime * 0.0040, uTime * 0.0014);
          vec2 warp = vec2(
            sin(skyUv.y * 1.1 + uTime * 0.002),
            cos(skyUv.x * 0.9 - uTime * 0.0015)
          ) * 0.35;
          float c1 = cirrusWave(skyUv * 1.35 + warp);
          float c2 = cirrusWave(skyUv * 2.75 - warp * 0.7 + vec2(2.4, -1.7));
          float wisp = smoothstep(0.58, 0.92, c1 * 0.65 + c2 * 0.35);
          float elevFade = smoothstep(0.0, 0.22, d.y) * (1.0 - smoothstep(0.62, 0.94, d.y));
          vec3 cloudLit = mix(vec3(0.96, 0.98, 1.0), uSunGlowColor, 0.28 + 0.52 * pow(sunAmt, 2.2));
          sky = mix(sky, cloudLit, wisp * elevFade * 0.30);
        }

        // Subtle screen-space dither to eliminate 8-bit sky banding
        float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.004;
        sky = max(sky + vec3(dither), vec3(0.0));

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "procedural_sky_dome";
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

function buildTerraceUmbrellaGeometry() {
  // True-scale ~2.8 m alpine ski-terrace umbrella (pole + canopy; white canopy tinted red/cream per instance)
  const pole = new THREE.CylinderGeometry(0.06, 0.075, 2.35, 6);
  pole.translate(0, 1.175, 0);
  const canopy = new THREE.ConeGeometry(1.45, 0.55, 8);
  canopy.translate(0, 2.48, 0);
  return mergeColoredParts([
    { geo: pole, colorHex: 0x3b424c, kind: 0 },
    { geo: canopy, colorHex: 0xffffff, kind: 0 },
  ]);
}

export function createSwissBuildings3DPilot(pilotMeta, binBuffer) {
  // Real swisstopo swissBUILDINGS3D 3.0 layer (2 batched draw calls: Walls + Snow-Dusted Roofs).
  // Walls reuse createWindowGlowMaterial() for exact PBR lighting, shadows & Golden Hour glow.
  // Roofs add slope-aware winter snow coverage on upward-facing planes while keeping dark slate
  // eaves, steep gables, and standing-seam texture intact across Noon / Morning / Golden Hour.
  const group = new THREE.Group();
  group.name = "swissbuildings3d_expanded";
  if (!pilotMeta || !binBuffer) return { group, buildingCount: 0, setWindowGlow() {} };

  const wallFloats = new Float32Array(binBuffer, 0, pilotMeta.wallFloatCount);
  const roofFloats = new Float32Array(binBuffer, pilotMeta.wallFloatCount * 4, pilotMeta.roofFloatCount);

  function buildPartMesh(posArr, kindVal, ranges, isRoof) {
    const vCount = posArr.length / 3;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    geom.computeVertexNormals();

    const cols = new Float32Array(vCount * 3);
    const kinds = new Float32Array(vCount);
    // Exact per-building deterministic UUID colors (eliminates 22-24 m checkerboard patches!)
    const wallPalette = [
      [0.60, 0.38, 0.23], // rich weathered Valais larch
      [0.78, 0.70, 0.59], // warm alpine cream stucco
      [0.68, 0.54, 0.38], // warm sunlit ochre
      [0.44, 0.29, 0.20], // deep aged chestnut chalet timber
      [0.68, 0.66, 0.62], // crisp Swiss alpine limestone
    ];
    const roofPalette = [
      [0.10, 0.13, 0.19], // deep anthracite slate
      [0.14, 0.18, 0.25], // alpine blue-slate
      [0.24, 0.14, 0.09], // warm cedar shingle
      [0.34, 0.15, 0.11], // muted Valais terracotta
    ];

    if (Array.isArray(ranges) && ranges.length > 0) {
      let vCursor = 0;
      for (let bi = 0; bi < ranges.length; bi++) {
        const [triCnt, wSeed, rSeed, hM] = ranges[bi];
        const bVerts = Math.min(triCnt * 3, vCount - vCursor);
        let rgb;
        if (isRoof) {
          // Taller residences / civic blocks favor dark slate; chalets mix slate, cedar & muted terracotta
          if (hM >= 15.0) {
            rgb = rSeed < 0.72 ? roofPalette[0] : roofPalette[1];
          } else {
            rgb = rSeed < 0.42 ? roofPalette[0] : rSeed < 0.64 ? roofPalette[1] : rSeed < 0.85 ? roofPalette[2] : roofPalette[3];
          }
        } else {
          if (hM >= 16.0) {
            rgb = wSeed < 0.48 ? wallPalette[1] : wSeed < 0.76 ? wallPalette[4] : wallPalette[2];
          } else {
            rgb = wSeed < 0.38 ? wallPalette[0] : wSeed < 0.64 ? wallPalette[1] : wSeed < 0.82 ? wallPalette[3] : wallPalette[2];
          }
        }
        for (let k = 0; k < bVerts; k++) {
          const i = vCursor + k;
          cols[i * 3] = rgb[0];
          cols[i * 3 + 1] = rgb[1];
          cols[i * 3 + 2] = rgb[2];
          kinds[i] = kindVal;
        }
        vCursor += bVerts;
      }
      for (let i = vCursor; i < vCount; i++) {
        const fb = isRoof ? roofPalette[0] : wallPalette[1];
        cols[i * 3] = fb[0]; cols[i * 3 + 1] = fb[1]; cols[i * 3 + 2] = fb[2];
        kinds[i] = kindVal;
      }
    } else {
      const fb = isRoof ? roofPalette[0] : wallPalette[0];
      for (let i = 0; i < vCount; i++) {
        cols[i * 3] = fb[0]; cols[i * 3 + 1] = fb[1]; cols[i * 3 + 2] = fb[2];
        kinds[i] = kindVal;
      }
    }
    geom.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    geom.setAttribute("aKind", new THREE.BufferAttribute(kinds, 1));
    return geom;
  }

  const { material: wallMat, uniforms: glowUniforms } = createWindowGlowMaterial({
    roughness: 0.84,
    metalness: 0.04,
    flatShading: true,
  });
  wallMat.side = THREE.DoubleSide; // swisstopo TIN faces can have mixed winding

  // Dedicated slope-aware winter roof material (per-building vertex color + standing-seam slate + restrained snow!)
  const archTex = getArchitecturalTextures();
  const roofMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.60,
    metalness: 0.20,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  roofMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoofTex = { value: archTex.metalRoof };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSbRoofPos;
        varying vec3 vSbRoofNorm;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSbRoofPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSbRoofNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uRoofTex;
        varying vec3 vSbRoofPos;
        varying vec3 vSbRoofNorm;
        float sbHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }
        float sbNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(sbHash(i), sbHash(i + vec2(1.0, 0.0)), f.x),
            mix(sbHash(i + vec2(0.0, 1.0)), sbHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Exact per-building roof color (slate / blue-slate / cedar / terracotta) with standing-seam ribs
        // and patchy wind-drifted snow so flat & pitched village roofs pop crisply against winter snow!
        float roofSlopeY = abs(normalize(vSbRoofNorm).y);
        vec3 slateSample = texture2D(uRoofTex, vSbRoofPos.xz * 0.16).rgb;
        vec3 roofBase = diffuseColor.rgb;
        vec3 slateCol = mix(roofBase, roofBase * slateSample * 1.85, 0.42);
        float drift = sbNoise(vSbRoofPos.xz * 0.095) * 0.62 + sbNoise(vSbRoofPos.xz * 0.28 + vec2(3.7, -2.1)) * 0.38;
        float driftPatch = smoothstep(0.50, 0.86, drift);
        float snowCov = smoothstep(0.78, 0.97, roofSlopeY) * driftPatch * 0.34;
        vec3 snowCol = mix(vec3(0.84, 0.89, 0.96), vec3(0.96, 0.98, 1.0), clamp(roofSlopeY * 0.72 + drift * 0.28, 0.0, 1.0));
        diffuseColor.rgb = mix(slateCol, snowCol, snowCov);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.52, 0.88, snowCov);`
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.28, 0.0, snowCov);`
      );
  };
  roofMat.customProgramCacheKey = () => "crans-montana-sb3d-roof-snow-v3-crisp";

  const wallGeo = buildPartMesh(wallFloats, 1.0, pilotMeta.wallRanges, false);
  const roofGeo = buildPartMesh(roofFloats, 3.0, pilotMeta.roofRanges, true);

  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.name = "swissbuildings3d_walls";
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  const roofMesh = new THREE.Mesh(roofGeo, roofMat);
  roofMesh.name = "swissbuildings3d_roofs";
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;

  group.add(wallMesh, roofMesh);

  return {
    group,
    buildingCount: pilotMeta.buildingCount || pilotMeta.pilotBuildingCount || 0,
    setWindowGlow(intensity) {
      glowUniforms.uWindowGlow.value = intensity;
    },
  };
}

export function createBuildingLayer(buildingsData, assetRegistry, stationExcludeZones = [], excludeOsmIds = null) {
  // Enriched verified OSM building footprints rendered via 4 cohesive InstancedMesh pools:
  // 1. Mountain restaurants & iconic slope hotel Chetzeron (plus true-scale terrace umbrellas!)
  // 2. Low-slung Valais alpine lodges / buvettes (>= 1,820 m) — no tall urban blocks on ski slopes
  // 3. Village apartments & hotels (< 1,820 m, quieter Valais cream/stone)
  // 4. Village chalets & cabins (< 1,820 m, warm weathered Valais larch & cream)
  const list = buildingsData?.buildings || [];
  const group = new THREE.Group();
  group.name = "environment_osm_buildings";
  if (list.length === 0) return { group, buildingCount: 0, setWindowGlow() {} };

  const restaurants = [];
  const stationLandmarks = [];
  const hotels = [];
  const alpineTowers = [];
  const civicBuildings = [];
  const slopeLodges = [];
  const apartments = [];
  const chaletsA = [];
  const chaletsB = [];

  const excludedSet = excludeOsmIds instanceof Set ? excludeOsmIds : new Set(excludeOsmIds || []);

  for (const b of list) {
    if (excludedSet.has(b.osmId)) continue;
    let arch = b.archetype || "chalet";
    // Promote major unmatched alpine station landmarks (Les Violettes & Plaine Morte summit)
    if (b.osmId === "way/214359863" || b.osmId === "way/243101279") {
      arch = "station_landmark";
    }
    const isHospitality = arch === "restaurant" || arch === "hotel" || b.tourism === "hotel";
    const isStationLm = arch === "station_landmark";
    const isChetzeron = b.osmId === "way/891557723" || (b.name || "").toLowerCase().includes("chetzeron");

    let overlapsStation = false;
    for (let j = 0; j < stationExcludeZones.length; j++) {
      const z = stationExcludeZones[j];
      const dx = b.x - z.x;
      const dz = b.z - z.z;
      const d2 = dx * dx + dz * dz;
      // Suppress duplicate station shells; preserve verified restaurants/hotels/distinct landmarks >= 16 m away
      if (d2 < z.r2) {
        const keepMin = isStationLm ? 18 * 18 : (z.keepMinR2 ?? 16 * 16);
        if ((!isHospitality && !isStationLm) || d2 < keepMin) {
          overlapsStation = true;
          break;
        }
      }
    }
    if (overlapsStation) continue;

    if (arch === "restaurant" || isChetzeron) {
      restaurants.push(b);
    } else if (isStationLm) {
      stationLandmarks.push(b);
    } else if (arch === "hotel") {
      hotels.push(b);
    } else if (arch === "apartment" && (b.h || 0) >= 20.0) {
      // Iconic Aminona stepped-balcony towers (Diadème, Églantine, Gentianes) & tall residences
      alpineTowers.push(b);
    } else if (arch === "civic_commercial") {
      civicBuildings.push(b);
    } else if (arch === "mountain_hut" || b.elevM >= 1820) {
      slopeLodges.push(b);
    } else if (arch === "apartment") {
      apartments.push(b);
    } else {
      // Deterministic 50/50 split across two gable-axis chalet variants to break village repetition
      if (hash2(b.x * 0.31, b.z * 0.29) > 0.5) chaletsB.push(b);
      else chaletsA.push(b);
    }
  }

  const { material: bldgMat, uniforms: glowUniforms } = createWindowGlowMaterial({
    roughness: 0.82,
    metalness: 0.05,
    flatShading: true,
  });

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const timberCols = BUILDING_STYLE.timberPalette.map((h) => new THREE.Color(h));
  const plasterCols = BUILDING_STYLE.plasterPalette.map((h) => new THREE.Color(h));
  const slateCols = BUILDING_STYLE.slatePalette.map((h) => new THREE.Color(h));

  function populatePool(name, geom, subset, kind) {
    if (!geom || subset.length === 0) return;
    const mesh = new THREE.InstancedMesh(geom, bldgMat, subset.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    for (let i = 0; i < subset.length; i++) {
      const b = subset[i];
      let hScale = b.h;
      if (kind === "restaurant") {
        hScale = Math.min(Math.max(b.h, 7.5), 11.5);
      } else if (kind === "lodge") {
        hScale = Math.min(b.h, 8.8);
      } else if (kind === "station_lm") {
        hScale = Math.min(Math.max(b.h, 7.0), 12.5);
      } else if (kind === "hotel") {
        hScale = Math.min(Math.max(b.h, 11.0), 22.0);
      }

      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, hScale, b.l);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const t = hash2(b.x * 0.13, b.z * 0.17);
      if (kind === "restaurant") {
        col.copy(t < 0.65 ? timberCols[0] : timberCols[1]);
      } else if (kind === "station_lm") {
        col.setHex(0xffffff);
      } else if (kind === "hotel") {
        col.copy(t < 0.5 ? plasterCols[0] : timberCols[2]);
      } else if (kind === "civic") {
        col.copy(t < 0.5 ? plasterCols[1] : slateCols[1]);
      } else if (kind === "lodge") {
        col.copy(t < 0.72 ? timberCols[Math.floor(t * 10) % timberCols.length] : slateCols[0]);
      } else if (kind === "apartment") {
        col.copy(plasterCols[Math.floor(t * 10) % plasterCols.length]);
      } else if (b.elevM > 1920) {
        col.copy(slateCols[Math.floor(t * slateCols.length) % slateCols.length]);
      } else if (t < 0.65) {
        col.copy(timberCols[Math.floor(t * 10) % timberCols.length]);
      } else {
        col.copy(plasterCols[Math.floor(t * 10) % plasterCols.length]);
      }
      mesh.setColorAt(i, col);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  populatePool("osm_buildings_restaurants", assetRegistry?.restaurant?.geometry, restaurants, "restaurant");
  populatePool("osm_buildings_station_landmarks", buildStationLandmarkFallback(), stationLandmarks, "station_lm");
  populatePool("osm_buildings_hotels", buildHotelFallback(), hotels, "hotel");
  populatePool("osm_buildings_alpine_towers", buildAlpineTowerFallback(), alpineTowers, "apartment");
  populatePool("osm_buildings_civic", buildCivicFallback(), civicBuildings, "civic");
  populatePool("osm_buildings_slope_lodges", buildAlpineLodgeFallback(), slopeLodges, "lodge");
  populatePool("osm_buildings_apartments", assetRegistry?.apartment?.geometry, apartments, "apartment");
  populatePool("osm_buildings_chalets_a", assetRegistry?.chalet?.geometry, chaletsA, "chalet");
  populatePool("osm_buildings_chalets_b", buildChaletVariantBFallback(), chaletsB, "chalet");

  // Un-stretched world-scale ski-terrace umbrellas on sunny +Z decks of mountain restaurants (>= 1,650 m)
  const umbrellaSlots = [];
  const chimneyPositions = [];
  for (const b of restaurants) {
    if (b.elevM < 1650) continue;
    const hScale = Math.min(Math.max(b.h, 7.5), 11.5);
    const cosY = Math.cos(b.yaw);
    const sinY = Math.sin(b.yaw);
    // Exact local chimney apex (-0.26 * w, 1.44 * h, -0.20 * l) transformed to world space
    const cLocalX = -0.26 * b.w;
    const cLocalZ = -0.20 * b.l;
    chimneyPositions.push([
      b.x + cLocalX * cosY + cLocalZ * sinY,
      b.y + 1.44 * hScale,
      b.z - cLocalX * sinY + cLocalZ * cosY,
    ]);
    // Terrace deck sits around local z = +0.68 * b.l, deck top y = b.y + 0.265 * hScale
    const deckLocalZ = 0.68 * b.l;
    const deckY = b.y + 0.265 * hScale;
    const count = b.w >= 18 ? 4 : 3;
    const spanX = Math.max(b.w * 0.72, 6.0);
    for (let k = 0; k < count; k++) {
      const lx = count === 1 ? 0 : -spanX * 0.5 + (spanX * k) / (count - 1);
      const wx = b.x + lx * cosY + deckLocalZ * sinY;
      const wz = b.z - lx * sinY + deckLocalZ * cosY;
      umbrellaSlots.push({
        x: wx,
        y: deckY,
        z: wz,
        yaw: hash2(wx * 0.3, wz * 0.3) * Math.PI,
        colorHex: k % 2 === 0 ? 0xc92d27 : 0xf2e9dc,
      });
    }
  }

  if (umbrellaSlots.length > 0) {
    const umbFabricTex = getUmbrellaFabricTexture();
    const umbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: umbFabricTex,
      bumpMap: umbFabricTex,
      bumpScale: 0.06,
      roughness: 0.72,
      metalness: 0.04,
    });
    const umbMesh = new THREE.InstancedMesh(buildTerraceUmbrellaGeometry(), umbMat, umbrellaSlots.length);
    umbMesh.name = "restaurant_terrace_umbrellas";
    umbMesh.castShadow = true;
    umbMesh.receiveShadow = true;
    for (let i = 0; i < umbrellaSlots.length; i++) {
      const u = umbrellaSlots[i];
      dummy.position.set(u.x, u.y, u.z);
      dummy.rotation.set(0, u.yaw, 0);
      dummy.scale.setScalar(1.0); // True world scale — zero stretching!
      dummy.updateMatrix();
      umbMesh.setMatrixAt(i, dummy.matrix);
      col.setHex(u.colorHex);
      umbMesh.setColorAt(i, col);
    }
    umbMesh.instanceMatrix.needsUpdate = true;
    if (umbMesh.instanceColor) umbMesh.instanceColor.needsUpdate = true;
    group.add(umbMesh);
  }

  return {
    group,
    buildingCount: list.length,
    umbrellaCount: umbrellaSlots.length,
    chimneyPositions,
    setWindowGlow(intensity) {
      glowUniforms.uWindowGlow.value = intensity;
    },
  };
}

export function createConnectionGapLayer(auditData) {
  const group = new THREE.Group();
  group.name = "qa_connection_gaps";
  if (!auditData) return { group, gapCount: 0 };

  const octGeo = new THREE.OctahedronGeometry(11, 0);
  const pisteMat = new THREE.MeshStandardMaterial({
    color: 0xffa726,
    emissive: 0xe65100,
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });
  const liftMat = new THREE.MeshStandardMaterial({
    color: 0xff5252,
    emissive: 0xb71c1c,
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });

  let count = 0;
  for (const g of auditData.pisteEndpointGaps || []) {
    const m = new THREE.Mesh(octGeo, pisteMat);
    m.position.set(g.posLocal[0], g.posLocal[1] + 22, g.posLocal[2]);
    group.add(m);
    count++;
  }
  for (const g of auditData.liftToPisteGaps || []) {
    const m = new THREE.Mesh(octGeo, liftMat);
    m.position.set(g.posLocal[0], g.posLocal[1] + 28, g.posLocal[2]);
    group.add(m);
    count++;
  }
  group.visible = false;
  return { group, gapCount: count };
}

function buildCloudClusterGeometry() {
  // Two gently domed horizontal cloud sheets with world-meter Y offsets (0..110 m).
  // Scaling X/Z by 2400..7000 m keeps vertical cloud thickness natural with zero distortion!
  const s0 = new THREE.PlaneGeometry(1, 1, 2, 2);
  s0.rotateX(-Math.PI / 2);
  const p0 = s0.attributes.position;
  for (let i = 0; i < p0.count; i++) {
    const x = p0.getX(i);
    const z = p0.getZ(i);
    const dome = (1.0 - Math.min(x * x * 4.0 + z * z * 4.0, 1.0)) * 75.0;
    p0.setY(i, dome);
  }

  const s1 = new THREE.PlaneGeometry(0.76, 0.76, 2, 2);
  s1.rotateX(-Math.PI / 2);
  s1.rotateY(0.78);
  const p1 = s1.attributes.position;
  for (let i = 0; i < p1.count; i++) {
    const x = p1.getX(i);
    const z = p1.getZ(i);
    const dome = 45.0 + (1.0 - Math.min(x * x * 6.8 + z * z * 6.8, 1.0)) * 65.0;
    p1.setY(i, dome);
  }

  const vTot = p0.count + p1.count;
  const iTot = s0.index.count + s1.index.count;
  const pos = new Float32Array(vTot * 3);
  const norm = new Float32Array(vTot * 3);
  const uv = new Float32Array(vTot * 2);
  const idx = new Uint16Array(iTot);

  pos.set(p0.array, 0);
  pos.set(p1.array, p0.count * 3);
  for (let i = 0; i < vTot; i++) {
    norm[i * 3] = 0;
    norm[i * 3 + 1] = 1;
    norm[i * 3 + 2] = 0;
  }
  uv.set(s0.attributes.uv.array, 0);
  uv.set(s1.attributes.uv.array, p0.count * 2);
  idx.set(s0.index.array, 0);
  const i1 = s1.index.array;
  for (let i = 0; i < i1.length; i++) idx[s0.index.count + i] = i1[i] + p0.count;

  s0.dispose();
  s1.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

export function createValleyClouds() {
  // 360-degree dreamy Alpine Sea of Clouds + Rhône Valley Inversion Smog (single InstancedMesh!)
  // Wraps the outer flanks & valley floor to hide distant world edges cleanly like a game diorama.
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  // Multi-lobe soft cumulus puff texture
  const lobes = [
    [128, 128, 96, 0.50],
    [92, 118, 68, 0.36],
    [164, 124, 72, 0.34],
    [124, 96, 62, 0.32],
    [136, 156, 64, 0.28],
  ];
  for (const [cx, cy, r, a] of lobes) {
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${a})`);
    grad.addColorStop(0.55, `rgba(244, 248, 255, ${a * 0.45})`);
    grad.addColorStop(1, "rgba(244, 248, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);

  const cloudUniforms = {
    uSunDir: { value: new THREE.Vector3(0, 0.4, 0.9).normalize() },
    uSunGlow: { value: new THREE.Color(0xfff3d4) },
  };
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xf2f6fc,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = cloudUniforms.uSunDir;
    shader.uniforms.uSunGlow = cloudUniforms.uSunGlow;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vCloudWorldPos;
        varying float vCloudLocalY;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vCloudLocalY = transformed.y;
        #ifdef USE_INSTANCING
          vec4 cwp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 cwp = modelMatrix * vec4(transformed, 1.0);
        #endif
        vCloudWorldPos = cwp.xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunGlow;
        varying vec3 vCloudWorldPos;
        varying float vCloudLocalY;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 cView = normalize(cameraPosition - vCloudWorldPos);
        float edgeFade = smoothstep(0.025, 0.16, abs(cView.y));
        float sunAlign = pow(max(dot(-cView, normalize(uSunDir)), 0.0), 3.0);
        float heightGlow = smoothstep(-20.0, 95.0, vCloudLocalY);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSunGlow, sunAlign * 0.28 + heightGlow * 0.18);
        diffuseColor.a *= edgeFade;`
      );
  };
  mat.customProgramCacheKey = () => "crans-montana-valley-clouds-v2";

  const group = new THREE.Group();
  group.name = "environment_valley_clouds";

  const clusterGeo = buildCloudClusterGeometry();

  const clouds = [];
  // 1. Dense Rhône Valley inversion cloud sea to the south (+Z: 2,800..13,500)
  for (let i = 0; i < 42; i++) {
    clouds.push({
      x: -11000 + hash2(i * 2.3, 1.9) * 23000,
      y: -520 + hash2(i * 6.7, 3.4) * 260,
      z: 2900 + hash2(i * 4.1, 8.3) * 10500,
      sx: 2400 + hash2(i * 1.5, 5.2) * 3800,
      sz: 1600 + hash2(i * 3.8, 9.1) * 2600,
      yaw: hash2(i * 5.3, 2.1) * Math.PI,
      speed: 6 + hash2(i * 7.2, 2.8) * 9,
      minX: -12000,
      maxX: 13000,
    });
  }
  // 2. Soft encircling outer-perimeter cloud banks (East, West, and far North) hiding the 16 km horizon rim
  for (let i = 0; i < 42; i++) {
    const ang = (i / 42) * Math.PI * 2 + (hash2(i * 3.7, 9.1) - 0.5) * 0.12;
    const rad = 7600 + hash2(i * 2.9, 4.7) * 6800;
    const x = 500 + Math.cos(ang) * rad;
    const z = -500 + Math.sin(ang) * rad;
    clouds.push({
      x,
      y: -320 + hash2(i * 8.1, 1.7) * 520,
      z,
      sx: 3200 + hash2(i * 1.9, 6.4) * 4200,
      sz: 2400 + hash2(i * 4.5, 3.3) * 3200,
      yaw: ang + 0.5,
      speed: 4 + hash2(i * 6.1, 5.8) * 6,
      minX: -15500,
      maxX: 16500,
    });
  }

  const mesh = new THREE.InstancedMesh(clusterGeo, mat, clouds.length);
  mesh.name = "valley_cloud_sea_instanced";
  mesh.frustumCulled = false;
  group.add(mesh);

  const dummy = new THREE.Object3D();
  function syncMatrices() {
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.set(c.sx, 1, c.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  syncMatrices();

  let cloudAccum = 0;
  function updateClouds(dt) {
    if (!group.visible) return;
    cloudAccum += dt;
    if (cloudAccum < 0.1) return;
    const step = cloudAccum;
    cloudAccum = 0;
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x += c.speed * step;
      if (c.x > c.maxX) c.x = c.minX;
    }
    syncMatrices();
  }

  function setTint(color) {
    mat.color.copy(color);
  }

  function syncLighting(sunDir, sunGlow, cloudTint) {
    cloudUniforms.uSunDir.value.copy(sunDir);
    cloudUniforms.uSunGlow.value.copy(sunGlow);
    if (cloudTint) mat.color.copy(cloudTint);
  }

  return { group, updateClouds, setTint, syncLighting };
}

export function createSunLensFlare() {
  // Lightweight procedural Alpine Sun Bloom + Anamorphic Streak + Secondary Optical Ghost Ring
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  // Warm radial solar bloom halo
  const halo = ctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  halo.addColorStop(0.0, "rgba(255, 252, 240, 0.95)");
  halo.addColorStop(0.16, "rgba(255, 232, 185, 0.58)");
  halo.addColorStop(0.45, "rgba(255, 198, 130, 0.18)");
  halo.addColorStop(1.0, "rgba(255, 180, 110, 0.0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal alpine anamorphic flare streak
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(1.0, 0.08);
  const streak = ctx.createRadialGradient(0, 0, 2, 0, 0, 126);
  streak.addColorStop(0.0, "rgba(255, 245, 220, 0.65)");
  streak.addColorStop(0.4, "rgba(255, 210, 150, 0.25)");
  streak.addColorStop(1.0, "rgba(255, 190, 120, 0.0)");
  ctx.fillStyle = streak;
  ctx.beginPath();
  ctx.arc(0, 0, 126, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color: 0xffe4b5,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });

  const mainSprite = new THREE.Sprite(mat);
  mainSprite.name = "alpine_sun_lens_flare_main";
  mainSprite.scale.set(9500, 9500, 1);
  mainSprite.renderOrder = 2;

  // Secondary subtle chromatic optical ghost ring positioned opposite the sun across screen center
  const gCanvas = document.createElement("canvas");
  gCanvas.width = 256;
  gCanvas.height = 256;
  const gCtx = gCanvas.getContext("2d");
  const gGrad = gCtx.createRadialGradient(128, 128, 42, 128, 128, 118);
  gGrad.addColorStop(0.0, "rgba(180, 225, 255, 0.0)");
  gGrad.addColorStop(0.45, "rgba(165, 220, 255, 0.14)");
  gGrad.addColorStop(0.68, "rgba(255, 216, 165, 0.26)");
  gGrad.addColorStop(0.84, "rgba(255, 190, 140, 0.08)");
  gGrad.addColorStop(1.0, "rgba(255, 180, 120, 0.0)");
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 256, 256);

  const ghostTex = new THREE.CanvasTexture(gCanvas);
  const ghostMat = new THREE.SpriteMaterial({
    map: ghostTex,
    color: 0xffeed6,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const ghostSprite = new THREE.Sprite(ghostMat);
  ghostSprite.name = "alpine_sun_lens_flare_ghost";
  ghostSprite.scale.set(3200, 3200, 1);
  ghostSprite.renderOrder = 3;

  const group = new THREE.Group();
  group.name = "alpine_sun_lens_flare";
  group.add(mainSprite, ghostSprite);

  const camFwd = new THREE.Vector3();
  const ghostDir = new THREE.Vector3();
  function update(camera, sunDir, sunGlowColor, baseOpacity) {
    mainSprite.position.copy(camera.position).addScaledVector(sunDir, 36000);
    camera.getWorldDirection(camFwd);
    const align = Math.max(camFwd.dot(sunDir), 0);
    mat.color.copy(sunGlowColor);
    mat.opacity = baseOpacity * Math.pow(align, 3.5);

    // Mirror ghost across center ray when looking within ~50 deg of sun
    ghostDir.copy(camFwd).multiplyScalar(1.45).addScaledVector(sunDir, -0.45).normalize();
    ghostSprite.position.copy(camera.position).addScaledVector(ghostDir, 36000);
    ghostMat.color.copy(sunGlowColor);
    ghostMat.opacity = baseOpacity * 0.34 * Math.pow(align, 4.0);
  }

  return { group, sprite: group, update };
}

export function createRidgeSpindrift(manifest, sampleTerrain) {
  // High-altitude summit ridge spindrift plumes (100% GPU animated, 1 draw call, 0 CPU uploads)
  const b0 = manifest.chunks[0].boundsLocal;
  const b1 = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const minX = Math.min(b0.minX, b1.minX);
  const maxX = Math.max(b0.maxX, b1.maxX);
  const minZ = Math.min(b0.minZ, b1.minZ);
  const maxZ = Math.max(b0.maxZ, b1.maxZ);

  const candidates = [];
  const step = 140;
  for (let x = minX + 100; x <= maxX - 100; x += step) {
    for (let z = minZ + 100; z <= maxZ - 100; z += step) {
      const s = sampleTerrain(x, z);
      if (!s || s.absElev < 2320 || s.slopeDeg < 10 || s.slopeDeg > 48) continue;
      const sxp = sampleTerrain(x + 50, z);
      const sxm = sampleTerrain(x - 50, z);
      const szp = sampleTerrain(x, z + 50);
      const szm = sampleTerrain(x, z - 50);
      if (!sxp || !sxm || !szp || !szm) continue;
      const avgY = (sxp.y + sxm.y + szp.y + szm.y) * 0.25;
      if (s.y > avgY + 2.2) {
        candidates.push({ x, y: s.y + 1.2, z, elev: s.absElev });
      }
    }
  }
  candidates.sort((a, b) => b.elev - a.elev);
  const emitters = candidates.slice(0, 36);

  const perEmitter = 12;
  const count = emitters.length * perEmitter;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const rates = new Float32Array(count);
  const seeds = new Float32Array(count);

  for (let i = 0; i < emitters.length; i++) {
    const e = emitters[i];
    for (let p = 0; p < perEmitter; p++) {
      const idx = i * perEmitter + p;
      positions[idx * 3] = e.x + (hash2(idx * 1.9, 3.1) - 0.5) * 20;
      positions[idx * 3 + 1] = e.y + hash2(idx * 2.7, 8.3) * 2.0;
      positions[idx * 3 + 2] = e.z + (hash2(idx * 4.3, 1.7) - 0.5) * 20;
      phases[idx] = p / perEmitter + hash2(idx * 3.3, 5.7) * 0.08;
      rates[idx] = 0.24 + hash2(idx * 5.9, 2.3) * 0.14;
      seeds[idx] = hash2(idx * 7.1, 6.2) * Math.PI * 2;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geom.setAttribute("aRate", new THREE.BufferAttribute(rates, 1));
  geom.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

  const uniforms = {
    uTime: { value: 0 },
    uTint: { value: new THREE.Color(0xf4f8ff) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aPhase;
      attribute float aRate;
      attribute float aSeed;
      uniform float uTime;
      varying float vLife;
      void main() {
        float life = fract(uTime * aRate + aPhase);
        vLife = life;
        vec3 drift = vec3(52.0, 6.0, -28.0) * life + vec3(0.0, -10.0 * life * life, 0.0);
        drift.z += sin(life * 5.5 + aSeed) * 4.5 * life;
        vec4 mv = modelViewMatrix * vec4(position + drift, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = (6.0 + life * 18.0);
        gl_PointSize = clamp((sz * 650.0) / max(-mv.z, 20.0), 1.5, 42.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vLife;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float puff = smoothstep(0.25, 0.01, r2);
        float env = sin(vLife * 3.14159265);
        gl_FragColor = vec4(uTint, puff * env * 0.26);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.name = "environment_ridge_spindrift";
  points.frustumCulled = false;

  function update(dt) {
    if (!points.visible || count === 0) return;
    uniforms.uTime.value += dt;
  }

  function setTint(color) {
    uniforms.uTint.value.copy(color);
  }

  return { points, emitterCount: emitters.length, update, setTint };
}

export function createChimneySmoke(chimneyPositions = []) {
  // Cozy curling fireplace smoke wisps drifting from mountain restaurants (1 draw call, 0 CPU uploads)
  const perChimney = 16;
  const count = chimneyPositions.length * perChimney;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const seeds = new Float32Array(count);

  for (let i = 0; i < chimneyPositions.length; i++) {
    const [cx, cy, cz] = chimneyPositions[i];
    for (let p = 0; p < perChimney; p++) {
      const idx = i * perChimney + p;
      positions[idx * 3] = cx;
      positions[idx * 3 + 1] = cy;
      positions[idx * 3 + 2] = cz;
      phases[idx] = p / perChimney + hash2(idx * 2.1, 4.7) * 0.05;
      seeds[idx] = hash2(idx * 6.3, 1.9) * Math.PI * 2;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geom.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

  const uniforms = {
    uTime: { value: 0 },
    uTint: { value: new THREE.Color(0xf4f2ee) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float aPhase;
      attribute float aSeed;
      uniform float uTime;
      varying float vLife;
      void main() {
        float life = fract(uTime * 0.14 + aPhase);
        vLife = life;
        vec3 off = vec3(
          sin(life * 5.0 + aSeed) * 1.6 * life + 9.5 * life * life,
          life * 16.0,
          cos(life * 4.2 + aSeed) * 1.2 * life - 4.5 * life * life
        );
        vec4 mv = modelViewMatrix * vec4(position + off, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = 1.4 + life * 4.8;
        gl_PointSize = clamp((sz * 620.0) / max(-mv.z, 10.0), 1.5, 36.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vLife;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float puff = smoothstep(0.25, 0.02, r2);
        float alpha = smoothstep(0.0, 0.15, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
        gl_FragColor = vec4(uTint, puff * alpha * 0.34);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.name = "environment_chimney_smoke";
  points.frustumCulled = false;

  function update(dt) {
    if (!points.visible || count === 0) return;
    uniforms.uTime.value += dt;
  }

  function setTint(color) {
    uniforms.uTint.value.copy(color);
  }

  return { points, chimneyCount: chimneyPositions.length, update, setTint };
}
