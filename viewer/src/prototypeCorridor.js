import * as THREE from "three";
import { FOREST_STYLE, TERRAIN_PALETTE } from "./config.js";
import { mergeColoredParts } from "./assets.js";
import {
  buildBotanicalTreeImpostor,
  buildBotanicalTreeTier1,
  buildBotanicalTreeTier2,
  buildFacetedRockGeo,
  createBotanicalConiferMaterial,
} from "./vegetation.js";
import { getAlpineRockNormalTexture, getAlpineRockTexture } from "./utils.js";

/**
 * Cry d'Er - Bella Lui - Nationale Prototype Corridor (isolated visual & perf prototype):
 * 1. Chunked 3-Tier Hybrid Forest driven by official swissTLM3D Forest + filtered CHM:
 *    - Tier 1 (Hero, < 450 m): smooth-shaded stylized conifers w/ rounded snow pillows
 *    - Tier 2 (Standard, 450-1350 m): simplified organic crowns (same palette & wind sway)
 *    - Tier 3 (Distant, > 1350 m): cross-billboard canopy impostors (6 tris/tree) over 2 m underlay
 *    - Dynamic per-chunk frustum culling & selective shadow casting (<= 1400 m)
 * 2. Modular 3D Stylized Valais Gneiss Rock Outcrops (12 spatial chunks, InstancedMesh)
 *    with world-space slope-normal snow-on-rock ledge caps.
 * 3. Instant A/B toggle (`setEnabled(bool)`) against the original renderer.
 */

const TIER1_DIST = 480;
const TIER2_DIST = 1950; // smooth organic crowns in foreground/midground; fast impostors beyond ~2 km
const TIER_HYST = 80;
const SHADOW_DIST = 1350;
const ROCK_CULL_DIST = 3400;

const SPECIES_KEYS = ["spruce", "pine", "larch", "snow_spruce"];

// --- Rounded Organic Tier 2 Standard Tree Geometry (shared by prototype & 99-chunk resort forest) ---
export function buildStandardTreeGeo(species) {
  const mk = (geo, ty, sx = 1, sy = 1, sz = 1) => {
    if (sx !== 1 || sy !== 1 || sz !== 1) geo.scale(sx, sy, sz);
    geo.translate(0, ty, 0);
    return geo;
  };
  const softTier = (rb, rt, h, y, seed) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 6, 1, false);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), py = pos.getY(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      if (r > 1e-4) {
        const ang = Math.atan2(z, x);
        const v = py / h + 0.5;
        const sc = (1.0 + Math.sin(v * Math.PI) * 0.14) * (1.0 + Math.sin(ang * 3.0 + seed) * 0.10);
        x *= sc; z *= sc;
        py -= Math.max(0, Math.sin(ang * 3.0 + seed)) * h * 0.15 * (1.0 - v);
      }
      pos.setXYZ(i, x, py + y, z);
    }
    g.computeVertexNormals();
    return g;
  };
  if (species === "pine") {
    return mergeColoredParts([
      { geo: mk(new THREE.CylinderGeometry(0.44, 0.84, 4.8, 6), 2.4), bottomHex: 0x3b2619, topHex: 0x5c3c27, gradient: true },
      { geo: mk(new THREE.SphereGeometry(4.4, 7, 5), 7.4, 1.06, 0.72, 1.0), bottomHex: 0x133e2e, topHex: 0x245e43, gradient: true },
      { geo: mk(new THREE.SphereGeometry(3.5, 7, 4), 10.6, 0.98, 0.76, 1.06), bottomHex: 0x184b38, topHex: 0x2e6f4e, gradient: true },
      { geo: mk(new THREE.SphereGeometry(2.1, 6, 3), 13.0, 1.0, 0.65, 1.0), bottomHex: 0xd6e6f5, topHex: 0xf6faff, gradient: true },
    ]);
  }
  if (species === "larch") {
    return mergeColoredParts([
      { geo: mk(new THREE.CylinderGeometry(0.36, 0.72, 4.6, 6), 2.3), bottomHex: 0x422c1d, topHex: 0x66442c, gradient: true },
      { geo: softTier(4.8, 2.2, 5.8, 6.8, 0.9), bottomHex: 0x254226, topHex: 0x446736, gradient: true },
      { geo: softTier(3.6, 1.4, 5.4, 10.8, 2.4), bottomHex: 0x31522e, topHex: 0x60783f, gradient: true },
      { geo: mk(new THREE.SphereGeometry(1.75, 6, 4), 14.0, 1.0, 1.25, 1.0), bottomHex: 0x4a6337, topHex: 0x89844c, gradient: true },
    ]);
  }
  if (species === "snow_spruce") {
    return mergeColoredParts([
      { geo: mk(new THREE.CylinderGeometry(0.38, 0.76, 3.8, 6), 1.9), bottomHex: 0x3a261a, topHex: 0x593b28, gradient: true },
      { geo: softTier(5.3, 2.7, 5.0, 5.3, 1.2), bottomHex: 0x11362c, topHex: 0x1f5042, gradient: true },
      { geo: softTier(4.1, 1.9, 4.6, 8.7, 2.9), bottomHex: 0x164135, topHex: 0x285e4e, gradient: true },
      { geo: mk(new THREE.SphereGeometry(2.4, 6, 4), 12.0, 1.0, 0.95, 1.0), bottomHex: 0x225447, topHex: 0xdcebf7, gradient: true },
    ]);
  }
  // spruce (lush scalloped Valais spruce — light smooth-shaded organic profile!)
  return mergeColoredParts([
    { geo: mk(new THREE.CylinderGeometry(0.40, 0.80, 4.2, 6), 2.1), bottomHex: 0x3b2619, topHex: 0x5c3c27, gradient: true },
    { geo: softTier(5.6, 2.8, 5.2, 5.5, 0.4), bottomHex: 0x123a2c, topHex: 0x225940, gradient: true },
    { geo: softTier(4.3, 1.9, 4.8, 9.1, 1.8), bottomHex: 0x164534, topHex: 0x2a6748, gradient: true },
    { geo: mk(new THREE.SphereGeometry(2.2, 6, 4), 12.8, 1.0, 1.15, 1.0), bottomHex: 0x1f563e, topHex: 0x3d7d57, gradient: true },
    { geo: mk(new THREE.SphereGeometry(1.4, 6, 3), 14.5, 1.0, 0.48, 1.0), bottomHex: 0xd7e7f6, topHex: 0xf6faff, gradient: true },
  ]);
}

// --- Tier 3 Distant Cross-Billboard Impostor (6 tris/tree, deep cohesive winter pine palette) ---
export function buildImpostorTreeGeo(species) {
  const palette = {
    spruce: [0x113628, 0x255b42],
    pine: [0x133c2c, 0x2b6549],
    larch: [0x264028, 0x5f6b3e],
    snow_spruce: [0x13372e, 0xd8e8f5],
  }[species] || [0x113628, 0x255b42];

  const mkFin = (rotY) => {
    const g = new THREE.PlaneGeometry(8.8, 12.6);
    g.rotateY(rotY);
    g.translate(0, 8.2, 0);
    return g;
  };
  const cap = new THREE.CircleGeometry(4.2, 6);
  cap.rotateX(-Math.PI / 2);
  cap.translate(0, 10.6, 0);

  return mergeColoredParts([
    { geo: mkFin(0), bottomHex: palette[0], topHex: palette[1], gradient: true },
    { geo: mkFin(Math.PI / 2), bottomHex: palette[0], topHex: palette[1], gradient: true },
    { geo: cap, bottomHex: palette[1], topHex: species === "snow_spruce" ? 0xf7fbff : palette[1], gradient: false },
  ]);
}

function buildStylizedRockGeo(variant) {
  return buildFacetedRockGeo(variant);
}

function createProtoTreeMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: FOREST_STYLE.windStrength * 0.85 },
  };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
    flatShading: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nuniform float uWindStrength;\nvarying vec3 vProtoTreeWN;\nvarying float vProtoTreeY;`)
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        #ifdef USE_INSTANCING
          vProtoTreeWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vProtoTreeWN = normalize(mat3(modelMatrix) * objectNormal);
        #endif`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vProtoTreeY = transformed.y;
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
      .replace("#include <common>", `#include <common>\nvarying vec3 vProtoTreeWN;\nvarying float vProtoTreeY;`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Rich deep Valais winter pine tone + rooted base AO + crisp upward snow dusting (matches environment.js!)
        float isZebraWhite = smoothstep(0.68, 0.88, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.225, 0.175), isZebraWhite * 0.76);
        vec3 deepPine = diffuseColor.rgb * vec3(0.70, 0.79, 0.83);
        diffuseColor.rgb = mix(diffuseColor.rgb, deepPine, 0.58);
        float baseAO = mix(0.66, 1.0, smoothstep(0.5, 5.2, vProtoTreeY));
        diffuseColor.rgb *= baseAO;
        float topDust = smoothstep(0.46, 0.84, normalize(vProtoTreeWN).y) * smoothstep(2.2, 5.0, vProtoTreeY);
        vec3 snowCapCol = mix(vec3(0.84, 0.90, 0.96), vec3(0.96, 0.98, 1.0), topDust);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowCapCol, topDust * 0.62);`
      );
  };
  mat.customProgramCacheKey = () => "crans-proto-tree-v4-valaiswinter";
  return { mat, uniforms };
}

function createSnowOnRockMaterial() {
  // Shares the EXACT dual-scale 512px Valais limestone/gneiss albedo, mipmapped 3D normal map,
  // cavity AO, and dipping strata snow-ledge shader as terrain.js so 3D buttresses fuse seamlessly into DEM cliffs!
  const rockTex = getAlpineRockTexture();
  const rockNormalTex = getAlpineRockNormalTexture();
  const uniforms = {
    uRockTex: { value: rockTex },
    uRockNormalTex: { value: rockNormalTex },
    uSnowAmount: { value: 1.0 },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
    flatShading: false,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockTex = uniforms.uRockTex;
    shader.uniforms.uRockNormalTex = uniforms.uRockNormalTex;
    shader.uniforms.uSnowAmount = uniforms.uSnowAmount;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vRockWorldNorm;
        varying vec3 vRockWorldPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vRockWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRockWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uRockTex;
        uniform sampler2D uRockNormalTex;
        uniform float uSnowAmount;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockWorldPos;

        vec4 cTriplanarRock(vec3 wp, vec3 wn) {
          vec2 wxz = pow(abs(wn.xz), vec2(2.6));
          float wSum = wxz.x + wxz.y;
          wxz = wSum > 1e-4 ? (wxz / wSum) : vec2(0.5);
          vec4 sx = texture2D(uRockTex, vec2(wp.z * 0.0058, wp.y * 0.0115));
          vec4 sz = texture2D(uRockTex, vec2(wp.x * 0.0058, wp.y * 0.0115));
          vec4 fine = sx * wxz.x + sz * wxz.y;
          float hCoord = wp.z * wxz.x + wp.x * wxz.y;
          mat2 rot = mat2(0.96, -0.28, 0.28, 0.96);
          vec4 macro = texture2D(uRockTex, rot * vec2(hCoord * 0.0022, wp.y * 0.0044) + vec2(0.27, 0.61));
          return mix(fine, macro, 0.44);
        }

        vec4 cTriplanarRockNorm(vec3 wp, vec3 wn, out vec3 outWorldBump) {
          vec2 wxz = pow(abs(wn.xz), vec2(2.6));
          float wSum = wxz.x + wxz.y;
          wxz = wSum > 1e-4 ? (wxz / wSum) : vec2(0.5);
          vec4 fx = texture2D(uRockNormalTex, vec2(wp.z * 0.0058, wp.y * 0.0115));
          vec4 fz = texture2D(uRockNormalTex, vec2(wp.x * 0.0058, wp.y * 0.0115));
          float hCoord = wp.z * wxz.x + wp.x * wxz.y;
          vec4 macro = texture2D(uRockNormalTex, vec2(hCoord * 0.0022, wp.y * 0.0044) + vec2(0.37, 0.53));

          vec2 mN = macro.rg * 2.0 - 1.0;
          vec2 nX = mix(fx.rg * 2.0 - 1.0, mN, 0.42);
          vec2 nZ = mix(fz.rg * 2.0 - 1.0, mN, 0.42);
          outWorldBump = vec3(
            nZ.x * wxz.y,
            nX.y * wxz.x + nZ.y * wxz.y,
            nX.x * wxz.x
          );
          float cav = mix(fx.b * wxz.x + fz.b * wxz.y, macro.b, 0.40);
          float shf = mix(fx.a * wxz.x + fz.a * wxz.y, macro.a, 0.38);
          return vec4(0.0, 0.0, cav, shf);
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 rn = normalize(vRockWorldNorm) * (gl_FrontFacing ? 1.0 : -1.0);
        vec4 gSample = cTriplanarRock(vRockWorldPos, rn);
        vec3 cRockBumpW;
        vec4 rNormInfo = cTriplanarRockNorm(vRockWorldPos, rn, cRockBumpW);
        float rf = gSample.a;

        vec3 rCrev = vec3(${TERRAIN_PALETTE.rockCrevice.join(", ")});
        vec3 rSlate = vec3(${TERRAIN_PALETTE.rockSlate.join(", ")});
        vec3 rFace = vec3(${TERRAIN_PALETTE.rockFace.join(", ")});
        vec3 rHigh = vec3(${TERRAIN_PALETTE.rockHighlight.join(", ")});
        vec3 styledRock = mix(rCrev, rSlate, smoothstep(0.14, 0.44, rf));
        styledRock = mix(styledRock, rFace, smoothstep(0.42, 0.72, rf));
        styledRock = mix(styledRock, rHigh, smoothstep(0.68, 0.94, rf) * 0.78);
        vec3 rockCol = mix(gSample.rgb * 0.92, styledRock, 0.66);
        rockCol *= mix(0.54, 1.14, rNormInfo.b);

        // Flush top crest merges cleanly into uphill snow; steep dihedral faces catch dipping strata snow ledges
        float topCrestSnow = smoothstep(0.66, 0.88, rn.y + (rf - 0.5) * 0.16);
        float strataSnow = smoothstep(0.68, 0.90, rNormInfo.a * 0.66 + rn.y * 0.60) * 0.65;
        float snowCap = clamp(max(topCrestSnow, strataSnow), 0.0, 1.0) * uSnowAmount;
        vec3 snowCol = vec3(${TERRAIN_PALETTE.powderHigh.join(", ")});
        diffuseColor.rgb = mix(rockCol, snowCol, snowCap * 0.88);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float rSnow = smoothstep(0.66, 0.88, normalize(vRockWorldNorm).y) * uSnowAmount;
        roughnessFactor = mix(0.92, 0.84, rSnow);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float cCamDist = length(vRockWorldPos - cameraPosition);
        float cRockDist = (1.0 - smoothstep(3800.0, 8200.0, cCamDist)) * (1.0 - snowCap * 0.75);
        if (cRockDist > 0.01) {
          vec3 cTang = cRockBumpW - rn * dot(cRockBumpW, rn);
          vec3 cPerturbW = normalize(rn + cTang * (1.42 * cRockDist));
          vec3 cPerturbV = normalize((viewMatrix * vec4(cPerturbW, 0.0)).xyz);
          normal = normalize(mix(normal, cPerturbV, 0.88));
        }`
      );
  };
  mat.customProgramCacheKey = () => "crans-proto-exposed-cliff-v5-strata";
  return { mat, uniforms };
}

export async function loadPrototypeCorridor(assetRegistry, baseUrl = "/data/prototype") {
  const metaResp = await fetch(`${baseUrl}/prototype_meta.json`);
  if (!metaResp.ok) return null;
  const meta = await metaResp.json();

  const [treesBuf, cliffsBuf] = await Promise.all([
    fetch(`${baseUrl}/${meta.files.treesBin}`).then((r) => r.arrayBuffer()),
    fetch(`${baseUrl}/prototype_cliffs.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
  ]);

  const loader = new THREE.TextureLoader();
  const loadMask = (file) => {
    const tex = loader.load(`${baseUrl}/${file}`);
    tex.flipY = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  const protoForestTex = loadMask(meta.files.forestMask);
  const protoPisteTex = loadMask(meta.files.pisteMask);

  const root = new THREE.Group();
  root.name = "prototype_corridor_group";

  const { mat: treeMat, depthMat: treeDepthMat, uniforms: treeUniforms } = createBotanicalConiferMaterial("proto");
  const { mat: rockMat, uniforms: rockUniforms } = createSnowOnRockMaterial();

  // Shared botanical species geometries per LOD tier (zero cupcake/cone stand-ins!)
  const tier1Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeTier1(k)]));
  const tier2Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeTier2(k)]));
  const tier3Geos = Object.fromEntries(SPECIES_KEYS.map((k) => [k, buildBotanicalTreeImpostor(k)]));
  const rockGeos = [0, 1, 2, 3].map((v) => buildStylizedRockGeo(v));

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const cDeep = new THREE.Color(0xa6bfb6);
  const cCool = new THREE.Color(0xd2e2dc);
  const cWarm = new THREE.Color(0xf2eedc);

  // Organize 12 spatial chunks (3 x 4 grid of 1 km x 1 km matching LV95 bounds)
  const { minX, minZ } = meta.boundsLocal;
  const numChunks = meta.grid.chunksX * meta.grid.chunksZ;
  const chunkBuckets = Array.from({ length: numChunks }, (_, idx) => {
    const cx = idx % meta.grid.chunksX;
    const cz = Math.floor(idx / meta.grid.chunksX);
    return {
      idx,
      center: new THREE.Vector3(minX + (cx + 0.5) * 1000, 500, minZ + (cz + 0.5) * 1000),
      treesBySpecies: [[], [], [], []],
      rocksByVar: [[], [], [], []],
      t1Meshes: [],
      t2Meshes: [],
      t3Meshes: [],
      rockMeshes: [],
      activeTier: -1,
    };
  });

  // Unpack trees Float32[8]: [x, y, z, scaleXZ, scaleY, yaw, species, chunkIdx]
  // Also build a 10 m spatial hash for O(1) skiing trunk collision & camera clearance.
  const TREE_CELL_M = 10;
  const treeGrid = new Map();
  const treesArr = new Float32Array(treesBuf);
  const totalTrees = treesArr.length / 8;
  for (let i = 0; i < totalTrees; i++) {
    const b = i * 8;
    const tx = treesArr[b];
    const ty = treesArr[b + 1];
    const tz = treesArr[b + 2];
    const scaleXZ = treesArr[b + 3];
    const sp = Math.min(Math.max(Math.round(treesArr[b + 6]), 0), 3);
    const ci = Math.min(Math.max(Math.round(treesArr[b + 7]), 0), numChunks - 1);
    chunkBuckets[ci].treesBySpecies[sp].push([
      tx, ty, tz, scaleXZ, treesArr[b + 4], treesArr[b + 5],
      (i * 0.6180339887) % 1.0, // deterministic tint seed
    ]);
    const cellKey = `${Math.floor(tx / TREE_CELL_M)},${Math.floor(tz / TREE_CELL_M)}`;
    let bucket = treeGrid.get(cellKey);
    if (!bucket) {
      bucket = [];
      treeGrid.set(cellKey, bucket);
    }
    bucket.push(tx, ty, tz, Math.max(0.32, 0.42 * scaleXZ));
  }

  function queryTreeCollision(x, z, skierRadius = 0.52, out = null) {
    if (!enabled || !treesVisible) return null;
    const cx = Math.floor(x / TREE_CELL_M);
    const cz = Math.floor(z / TREE_CELL_M);
    let bestOverlap = 0;
    let bestTx = 0;
    let bestTy = 0;
    let bestTz = 0;
    let bestR = 0;
    let bestDist = 0;
    let found = false;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = treeGrid.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 4) {
          const tx = bucket[i];
          const tz = bucket[i + 2];
          const tr = bucket[i + 3];
          const rx = x - tx;
          const rz = z - tz;
          const dist = Math.hypot(rx, rz);
          const minDist = tr + skierRadius;
          if (dist < minDist) {
            const overlap = minDist - dist;
            if (overlap > bestOverlap) {
              bestOverlap = overlap;
              bestTx = tx;
              bestTy = bucket[i + 1];
              bestTz = tz;
              bestR = tr;
              bestDist = dist;
              found = true;
            }
          }
        }
      }
    }

    if (!found) return null;
    const res = out || {};
    res.hit = true;
    res.x = bestTx;
    res.y = bestTy;
    res.z = bestTz;
    res.radius = bestR;
    res.dx = x - bestTx;
    res.dz = z - bestTz;
    res.dist = bestDist;
    res.overlap = bestOverlap;
    return res;
  }

  // Load single-draw-call contour-aligned terrain-integrated cliff buttress mesh (replaces isolated blobs!)
  let cliffMesh = null;
  let cliffTriCount = 0;
  if (cliffsBuf && cliffsBuf.byteLength >= 8) {
    const hdr = new Uint32Array(cliffsBuf, 0, 2);
    const vCount = hdr[0];
    const iCount = hdr[1];
    const pos = new Float32Array(cliffsBuf, 8, vCount * 3);
    const norm = new Float32Array(cliffsBuf, 8 + vCount * 3 * 4, vCount * 3);
    const idx = new Uint32Array(cliffsBuf, 8 + vCount * 6 * 4, iCount);
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    cGeo.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    cGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    cGeo.computeBoundingSphere();
    cliffMesh = new THREE.Mesh(cGeo, rockMat);
    cliffMesh.name = "proto_terrain_integrated_cliffs";
    // DEM terrain already casts real mountain ridge shadows; keeping supplemental buttresses
    // receiveShadow-only prevents detached rectangular shadow streaks on open snow slopes at low winter sun angles.
    cliffMesh.castShadow = false;
    cliffMesh.receiveShadow = true;
    cliffTriCount = Math.floor(iCount / 3);
    root.add(cliffMesh);
  }
  const totalRocks = cliffTriCount;

  // Build chunked InstancedMeshes
  function populateTreePool(name, geo, list) {
    const mesh = new THREE.InstancedMesh(geo, treeMat, list.length);
    mesh.name = name;
    mesh.customDepthMaterial = treeDepthMat;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    for (let i = 0; i < list.length; i++) {
      const [x, y, z, sxz, sy, yaw, tint] = list[i];
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sxz, sy, sxz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (tint < 0.5) color.lerpColors(cDeep, cCool, tint * 2.0);
      else color.lerpColors(cCool, cWarm, (tint - 0.5) * 2.0);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  for (const ch of chunkBuckets) {
    const g = new THREE.Group();
    g.name = `proto_chunk_${ch.idx}`;
    root.add(g);

    // Update chunk center Y roughly from average tree/rock height for accurate distance LOD
    let ySum = 0, yCnt = 0;
    for (let sp = 0; sp < 4; sp++) {
      const list = ch.treesBySpecies[sp];
      if (list.length === 0) continue;
      for (const item of list) { ySum += item[1]; yCnt++; }
      const sKey = SPECIES_KEYS[sp];
      const m1 = populateTreePool(`proto_c${ch.idx}_t1_${sKey}`, tier1Geos[sKey], list);
      const m2 = populateTreePool(`proto_c${ch.idx}_t2_${sKey}`, tier2Geos[sKey], list);
      const m3 = populateTreePool(`proto_c${ch.idx}_t3_${sKey}`, tier3Geos[sKey], list);
      ch.t1Meshes.push(m1); ch.t2Meshes.push(m2); ch.t3Meshes.push(m3);
      g.add(m1, m2, m3);
    }
    for (let vr = 0; vr < 4; vr++) {
      const list = ch.rocksByVar[vr];
      if (list.length === 0) continue;
      for (const item of list) { ySum += item[1]; yCnt++; }
      const rm = new THREE.InstancedMesh(rockGeos[vr], rockMat, list.length);
      rm.name = `proto_c${ch.idx}_rock_${vr}`;
      rm.receiveShadow = true;
      rm.castShadow = true;
      for (let i = 0; i < list.length; i++) {
        const [x, y, z, sxz, sy, yaw] = list[i];
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(sxz, sy, sxz);
        dummy.updateMatrix();
        rm.setMatrixAt(i, dummy.matrix);
      }
      rm.instanceMatrix.needsUpdate = true;
      rm.computeBoundingSphere();
      ch.rockMeshes.push(rm);
      g.add(rm);
    }
    if (yCnt > 0) ch.center.y = ySum / yCnt;
  }

  let enabled = true;
  let treesVisible = true;
  let rocksVisible = true;
  let windClock = 0;

  function update(dt, cameraPos, targetPos) {
    if (!enabled) return;
    windClock += dt * FOREST_STYLE.windSpeed;
    treeUniforms.uTime.value = windClock;

    for (let i = 0; i < chunkBuckets.length; i++) {
      const ch = chunkBuckets[i];
      const dist = Math.min(ch.center.distanceTo(cameraPos), ch.center.distanceTo(targetPos));
      let tier = ch.activeTier;
      if (tier <= 0) {
        tier = dist < TIER1_DIST ? 1 : dist < TIER2_DIST ? 2 : 3;
      } else if (tier === 1 && dist > TIER1_DIST + TIER_HYST) {
        tier = dist < TIER2_DIST ? 2 : 3;
      } else if (tier === 2) {
        if (dist < TIER1_DIST - TIER_HYST) tier = 1;
        else if (dist > TIER2_DIST + TIER_HYST) tier = 3;
      } else if (tier === 3 && dist < TIER2_DIST - TIER_HYST) {
        tier = dist < TIER1_DIST ? 1 : 2;
      }
      const castSh = treesVisible && dist <= SHADOW_DIST;
      const castT2Sh = castSh && dist < 950;
      if (tier !== ch.activeTier || ch.lastTreesVisible !== treesVisible) {
        ch.activeTier = treesVisible ? tier : -1;
        ch.lastTreesVisible = treesVisible;
        for (const m of ch.t1Meshes) m.visible = treesVisible && tier === 1;
        for (const m of ch.t2Meshes) m.visible = treesVisible && tier === 2;
        for (const m of ch.t3Meshes) m.visible = treesVisible && tier === 3;
      }
      if (ch.lastCastSh !== castSh) {
        ch.lastCastSh = castSh;
        for (const m of ch.t1Meshes) m.castShadow = castSh;
      }
      if (ch.lastCastT2Sh !== castT2Sh) {
        ch.lastCastT2Sh = castT2Sh;
        for (const m of ch.t2Meshes) m.castShadow = castT2Sh;
      }
      const showRocks = rocksVisible && dist <= ROCK_CULL_DIST;
      const rockSh = showRocks && dist <= SHADOW_DIST;
      if (ch.lastShowRocks !== showRocks || ch.lastRockSh !== rockSh) {
        ch.lastShowRocks = showRocks;
        ch.lastRockSh = rockSh;
        for (const m of ch.rockMeshes) {
          m.visible = showRocks;
          m.castShadow = rockSh;
        }
      }
    }
    if (cliffMesh && cliffMesh.visible !== rocksVisible) cliffMesh.visible = rocksVisible;
  }

  return {
    group: root,
    meta,
    protoForestTex,
    protoPisteTex,
    counts: { trees: totalTrees, rocks: totalRocks, chunks: numChunks },
    queryTreeCollision,
    update,
    isEnabled: () => enabled,
    setEnabled(val) {
      enabled = Boolean(val);
      root.visible = enabled;
    },
    setTreesVisible(val) {
      treesVisible = Boolean(val);
      for (const ch of chunkBuckets) ch.activeTier = -1;
    },
    setRocksVisible(val) {
      rocksVisible = Boolean(val);
    },
    setRockDebugMode(mode) {
      rockUniforms.uSnowAmount.value = mode === "exposed" ? 0.0 : 1.0;
    },
  };
}
