import * as THREE from "three";
import { BUILDING_STYLE, FOREST_STYLE, PISTE_POLE_STYLE, SKIER_STYLE } from "./config.js";
import { createWindowGlowMaterial } from "./assets.js";
import { buildPolylineLut, getConiferTexture, hash2, samplePolyline, valueNoise2 } from "./utils.js";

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

function buildCorridorMaskGrid(pistes, lifts, buildings = [], cellSize = 40) {
  const grid = new Map();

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
    const hw = (PISTE_MASK_HALF_WIDTH[p.difficulty] ?? 12) + 8;
    const pts = p.pointsLocal;
    for (let i = 0; i < pts.length - 1; i++) {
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
  const coniferTex = getConiferTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: coniferTex,
    bumpMap: coniferTex,
    bumpScale: 0.35,
    roughness: 0.88,
    metalness: 0.0,
    flatShading: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        // Zero-CPU GPU wind sway: bends upper boughs gently, anchored at base (y <= 0)
        float hNorm = clamp(transformed.y / 18.0, 0.0, 1.2);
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
  };
  mat.customProgramCacheKey = () => "crans-montana-swaying-conifer-v1";
  return { mat, uniforms };
}

export function createAlpineForest(manifest, sampleTerrain, pistes, lifts, buildings, assetRegistry) {
  const isMasked = buildCorridorMaskGrid(pistes, lifts, buildings);

  const bFirst = manifest.chunks[0].boundsLocal;
  const bLast = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const minX = Math.min(bFirst.minX, bLast.minX);
  const maxX = Math.max(bFirst.maxX, bLast.maxX);
  const minZ = Math.min(bFirst.minZ, bLast.minZ);
  const maxZ = Math.max(bFirst.maxZ, bLast.maxZ);

  const spacing = FOREST_STYLE.gridSpacingM;
  const spruceList = [];
  const larchList = [];

  for (let gx = minX + 20; gx < maxX - 20; gx += spacing) {
    for (let gz = minZ + 20; gz < maxZ - 20; gz += spacing) {
      const jx = (hash2(gx, gz) - 0.5) * spacing * 0.86;
      const jz = (hash2(gx + 19.3, gz - 7.1) - 0.5) * spacing * 0.86;
      const x = gx + jx;
      const z = gz + jz;

      const sample = sampleTerrain(x, z);
      if (!sample) continue;

      const treeline = FOREST_STYLE.treelineBaseM + (groveNoise(x + 400, z - 400) - 0.5) * 180;
      if (sample.absElev > treeline || sample.absElev < FOREST_STYLE.minElevationM) continue;
      if (sample.slopeDeg > FOREST_STYLE.maxSlopeDeg) continue;

      const gVal = groveNoise(x, z);
      const elevFade = Math.min(Math.max((treeline - sample.absElev) / 280, 0.2), 1.0);
      const groveProb = Math.min(Math.max((gVal - 0.36) * 2.5, 0), 1) * elevFade;
      if (groveProb <= 0.02 || hash2(gx * 1.7, gz * 2.3) > groveProb * 0.88) continue;

      if (isMasked(x, z)) continue;

      const sRand = hash2(gx + 5.2, gz + 3.1);
      const scale = (0.76 + sRand * 0.68) * (0.78 + elevFade * 0.28);
      const entry = {
        x,
        y: sample.y - 0.65,
        z,
        scale,
        yaw: hash2(gx - 2.9, gz + 8.4) * Math.PI * 2,
        tint: hash2(gx + 11.1, gz - 4.7),
      };

      // Higher subalpine groves mix ~28% alpine larch with ~72% dense spruce
      const speciesRoll = hash2(gx * 3.1 + 7.2, gz * 2.7 - 4.1);
      if (speciesRoll > 0.72) larchList.push(entry);
      else spruceList.push(entry);
    }
  }

  const { mat, uniforms } = createSwayingConiferMaterial();
  const group = new THREE.Group();
  group.name = "environment_forest";

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const cCool = new THREE.Color(0xdce6e4);
  const cWarm = new THREE.Color(0xf4f7f2);
  const cDeep = new THREE.Color(0xc2d1cc);

  function buildTreeInstanced(name, geom, list) {
    if (!geom || list.length === 0) return;
    const mesh = new THREE.InstancedMesh(geom, mat, list.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale * (0.92 + t.tint * 0.26), t.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      if (t.tint < 0.5) color.lerpColors(cDeep, cCool, t.tint * 2.0);
      else color.lerpColors(cCool, cWarm, (t.tint - 0.5) * 2.0);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  buildTreeInstanced("alpine_forest_spruce", assetRegistry?.spruce?.geometry, spruceList);
  buildTreeInstanced("alpine_forest_larch", assetRegistry?.larch?.geometry, larchList);

  let windClock = 0;
  function updateForest(dt) {
    if (!group.visible) return;
    windClock += dt * FOREST_STYLE.windSpeed;
    uniforms.uTime.value = windClock;
  }

  return { group, treeCount: spruceList.length + larchList.length, updateForest };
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
      // Dark snow-base collar planted -0.8 m below terrain so zero poles ever float on slopes
      { geo: new THREE.CylinderGeometry(0.14, 0.16, 1.0, 6), ty: -0.3, hex: 0x262d36 },
      // Main difficulty-colored shaft (white so instanceColor tints blue/red/black!)
      { geo: new THREE.CylinderGeometry(0.09, 0.11, 2.35, 6), ty: 1.25, hex: 0xffffff },
      // High-vis Swiss left-edge neon-orange top band (or crisp white ring on right edge)
      { geo: new THREE.CylinderGeometry(0.105, 0.105, 0.34, 6), ty: 2.28, hex: isLeftEdge ? 0xff5a1f : 0xf4f7fb },
      // White outer rim of round Swiss piste marker disc facing uphill (+Z)
      { geo: new THREE.CylinderGeometry(0.30, 0.30, 0.06, 10), ty: 2.68, rx: Math.PI / 2, hex: 0xf4f7fb },
      // Colored center disc facing oncoming skiers
      { geo: new THREE.CylinderGeometry(0.24, 0.24, 0.08, 10), ty: 2.68, rx: Math.PI / 2, hex: 0xffffff },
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

  // 2. Orange Alpine Safety Net Fences (grounded -0.6 m deep along steep exposed berms)
  if (fences.length > 0) {
    const netGeo = new THREE.BoxGeometry(0.12, 1.75, 5.4);
    netGeo.translate(0, 0.55, 0);
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xe85a17,
      roughness: 0.78,
      metalness: 0.04,
      transparent: true,
      opacity: 0.9,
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
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.88 });
    const postMesh = new THREE.InstancedMesh(postGeo, postMat, signposts.length);
    const boardGeo = new THREE.BoxGeometry(2.3, 0.55, 0.14);
    boardGeo.translate(0.45, 3.05, 0);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xf5d033, roughness: 0.55 });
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
      void main() {
        vec3 p = position + vec3(14.0 * uTime, -aSpeed * uTime, 9.5 * uTime);
        vec3 halfB = uBox * 0.5;
        vec3 rel = mod(p - uCamPos + halfB, uBox) - halfB;
        vec4 mvPosition = modelViewMatrix * vec4(uCamPos + rel, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(2400.0 / max(-mvPosition.z, 10.0), 1.5, 9.0);
      }
    `,
    fragmentShader: `
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float alpha = smoothstep(0.25, 0.02, r2) * 0.58;
        gl_FragColor = vec4(0.95, 0.98, 1.0, alpha);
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

  return { points, updateSnow };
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
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  updateSkiers(0);

  return { group, skierCount: slots.length, updateSkiers };
}

export function createSkyDome() {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.0, 0.38, 0.92).normalize() },
    uZenithColor: { value: new THREE.Color(0x6e9ed2) },
    uHorizonColor: { value: new THREE.Color(0xd2e3f2) },
    uSunGlowColor: { value: new THREE.Color(0xfff4dd) },
  };

  const geom = new THREE.SphereGeometry(54000, 28, 18);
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

      float sHash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x),
          mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float elev = clamp(d.y, 0.0, 1.0);
        float grad = pow(elev, 0.46);
        vec3 sky = mix(uHorizonColor, uZenithColor, grad);
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);

        // Warm atmospheric horizon scatter toward sun
        float horizonBand = pow(1.0 - elev, 2.9);
        float warmHorizon = pow(sunAmt, 2.6) * horizonBand * 0.65;
        float solarDisk = pow(sunAmt, 18.0) * 0.24 + pow(sunAmt, 240.0) * 0.78;
        sky = mix(sky, uSunGlowColor, clamp(warmHorizon, 0.0, 0.72));
        sky += uSunGlowColor * solarDisk;

        // Subtle high-altitude drifting alpine cirrus wisps
        if (d.y > 0.04) {
          vec2 skyUv = (d.xz / (d.y + 0.18)) * 0.75 + vec2(uTime * 0.0045, uTime * 0.0018);
          float c1 = sNoise(skyUv * 1.8);
          float c2 = sNoise(skyUv * 4.2 + vec2(3.7, -2.1));
          float wisp = smoothstep(0.56, 0.88, c1 * 0.68 + c2 * 0.32);
          float elevFade = smoothstep(0.04, 0.22, d.y) * (1.0 - smoothstep(0.65, 0.95, d.y));
          vec3 cloudLit = mix(vec3(0.95, 0.97, 1.0), uSunGlowColor, 0.32 + 0.48 * pow(sunAmt, 2.0));
          sky = mix(sky, cloudLit, wisp * elevFade * 0.38);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "procedural_sky_dome";
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

export function createBuildingLayer(buildingsData, assetRegistry, stationExcludeZones = []) {
  // Enriched verified OSM building footprints rendered via 3 modular InstancedMesh pools:
  // 1. Valais timber chalets & cabins
  // 2. Crans-Montana alpine apartments & hotels
  // 3. Mountain restaurants with cantilevered terraces
  // Filters out OSM footprints that directly overlap an aerial lift terminal so zero models clip.
  const list = buildingsData?.buildings || [];
  const group = new THREE.Group();
  group.name = "environment_osm_buildings";
  if (list.length === 0) return { group, buildingCount: 0, setWindowGlow() {} };

  const chalets = [];
  const apartments = [];
  const restaurants = [];
  for (const b of list) {
    let overlapsStation = false;
    for (let j = 0; j < stationExcludeZones.length; j++) {
      const z = stationExcludeZones[j];
      const dx = b.x - z.x;
      const dz = b.z - z.z;
      if (dx * dx + dz * dz < z.r2) {
        overlapsStation = true;
        break;
      }
    }
    if (overlapsStation) continue;

    if (b.archetype === "restaurant") {
      restaurants.push(b);
    } else if (b.archetype === "apartment" || b.archetype === "hotel") {
      apartments.push(b);
    } else {
      chalets.push(b);
    }
  }

  const { material: bldgMat, uniforms: glowUniforms } = createWindowGlowMaterial({
    roughness: 0.84,
    metalness: 0.04,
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
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.l);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const t = hash2(b.x * 0.13, b.z * 0.17);
      if (kind === "restaurant") {
        col.copy(t < 0.55 ? timberCols[0] : plasterCols[0]);
      } else if (kind === "apartment") {
        col.copy(b.elevM > 1920 ? slateCols[0] : plasterCols[Math.floor(t * 10) % plasterCols.length]);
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

  populatePool("osm_buildings_chalets", assetRegistry?.chalet?.geometry, chalets, "chalet");
  populatePool("osm_buildings_apartments", assetRegistry?.apartment?.geometry, apartments, "apartment");
  populatePool("osm_buildings_restaurants", assetRegistry?.restaurant?.geometry, restaurants, "restaurant");

  return {
    group,
    buildingCount: list.length,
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

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xf2f6fc,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  group.name = "environment_valley_clouds";

  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);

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

  const mesh = new THREE.InstancedMesh(planeGeo, mat, clouds.length);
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

  function updateClouds(dt) {
    if (!group.visible) return;
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x += c.speed * dt;
      if (c.x > c.maxX) c.x = c.minX;
    }
    syncMatrices();
  }

  function setTint(color) {
    mat.color.copy(color);
  }

  return { group, updateClouds, setTint };
}

export function createSunLensFlare() {
  // Lightweight procedural Alpine Sun Bloom + Anamorphic Streak Sprite (zero external assets)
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

  const sprite = new THREE.Sprite(mat);
  sprite.name = "alpine_sun_lens_flare";
  sprite.scale.set(9500, 9500, 1);
  sprite.renderOrder = 2;

  const camFwd = new THREE.Vector3();
  function update(camera, sunDir, sunGlowColor, baseOpacity) {
    // Place flare on the sky sphere along the exact sun vector
    sprite.position.copy(camera.position).addScaledVector(sunDir, 36000);
    camera.getWorldDirection(camFwd);
    // Intensify softly when looking toward the sun; fade smoothly when facing away
    const align = Math.max(camFwd.dot(sunDir), 0);
    mat.color.copy(sunGlowColor);
    mat.opacity = baseOpacity * (0.25 + 0.75 * Math.pow(align, 2.2));
  }

  return { sprite, update };
}
