import * as THREE from "three";
import { TERRAIN_PALETTE } from "./config.js";
import {
  getAlpineRockNormalTexture,
  getAlpineRockTexture,
  getSharedNoiseTexture,
  valueNoise2,
} from "./utils.js";

/**
 * Distant Valais & Bernese Alps Horizon Ring + Rhône Valley Mist.
 *
 * Uses the exact same MeshStandardMaterial PBR lighting, hemisphere fill, ACES Filmic
 * tone mapping, matte roughness, and scene.fog pipeline as Tier 1 terrain (`terrain.js`),
 * with smooth border feathering along the 9x11 km perimeter so Crans-Montana melts
 * seamlessly into the surrounding Alps with zero square cutout seam.
 */

const HORIZON_PEAKS = [
  // Immediate Bernese Alps (North / -Z)
  { name: "Wildstrubel", x: 2700, z: -8200, y: 1744, rx: 5200, rz: 3800 },
  { name: "Wildhorn", x: -9700, z: -3200, y: 1748, rx: 5400, rz: 4200 },
  { name: "Torrenthorn", x: 12400, z: -3400, y: 1498, rx: 4600, rz: 3800 },
  { name: "Balmhorn", x: 19200, z: -12500, y: 2198, rx: 7000, rz: 5600 },
  { name: "Bietschhorn", x: 26500, z: -5200, y: 2434, rx: 6800, rz: 5600 },
  { name: "Les Diablerets", x: -21500, z: -2200, y: 1710, rx: 7200, rz: 5400 },
  { name: "Pas de Maimbre", x: -6400, z: -600, y: 862, rx: 3200, rz: 2800 },

  // Val d'Anniviers & Front Valais Range (South / +Z across Rhône Valley)
  { name: "Illhorn", x: 10800, z: 7400, y: 1216, rx: 3600, rz: 2900 },
  { name: "Bella Tola", x: 11800, z: 11800, y: 1525, rx: 4800, rz: 3800 },
  { name: "Becs de Bosson", x: 4200, z: 14800, y: 1649, rx: 4800, rz: 3900 },
  { name: "Sasseneire", x: 2600, z: 18600, y: 1754, rx: 4800, rz: 3900 },
  { name: "Mont Noble", x: -1800, z: 13600, y: 1173, rx: 4000, rz: 3300 },
  { name: "Mont Gele", x: -12200, z: 19500, y: 1523, rx: 5400, rz: 4400 },

  // Valais Imperial Crown (Deep South skyline)
  { name: "Weisshorn", x: 17390, z: 25325, y: 3006, rx: 7600, rz: 6400 },
  { name: "Zinalrothorn", x: 16600, z: 29800, y: 2721, rx: 6400, rz: 5600 },
  { name: "Dent Blanche", x: 8800, z: 33200, y: 2857, rx: 7000, rz: 6200 },
  { name: "Matterhorn", x: 13200, z: 37500, y: 2978, rx: 5600, rz: 5200 },
  { name: "Grand Cornier", x: 7600, z: 27500, y: 2462, rx: 5800, rz: 5000 },
  { name: "Pigne d'Arolla", x: 800, z: 31800, y: 2290, rx: 6600, rz: 5800 },
  { name: "Mont Blanc de Cheilon", x: -3400, z: 30600, y: 2370, rx: 6400, rz: 5600 },
  { name: "Grand Combin", x: -15500, z: 36500, y: 2814, rx: 8600, rz: 7200 },
  { name: "Dent du Midi", x: -31000, z: 15000, y: 1757, rx: 8000, rz: 6400 },
];

function ridgedMultifractal(x, z) {
  const wx = x + (valueNoise2(x * 0.00009 + 3.1, z * 0.00009 - 7.4) - 0.5) * 2800;
  const wz = z + (valueNoise2(x * 0.00009 - 9.2, z * 0.00009 + 4.8) - 0.5) * 2800;

  let sum = 0;
  let amp = 0.52;
  let freq = 0.00013;
  let weight = 1.0;

  for (let i = 0; i < 5; i++) {
    const n = valueNoise2(wx * freq + i * 23.7, wz * freq - i * 17.3);
    // Sharper Alpine arête creasing (eliminates soft sand-dune crests on distant horizon ranges!)
    let signal = 1.0 - Math.abs(n * 2.0 - 1.0);
    signal = Math.pow(Math.max(signal, 0.0), 1.65) * weight;
    weight = Math.min(Math.max(signal * 1.95, 0.14), 1.0);
    sum += signal * amp;
    freq *= 2.12;
    amp *= 0.49;
  }
  return sum;
}

function sampleProceduralAlpsY(x, z) {
  const valleyCenterZ = 7600 - x * 0.16;
  const distToValley = Math.abs(z - valleyCenterZ);
  const valleyTrough = Math.exp(-Math.pow(distToValley / 4100, 2));

  let elevY = -960 + (1.0 - valleyTrough) * 1020;

  const ridge = ridgedMultifractal(x, z);
  const areteMod = 0.68 + ridge * 0.62;

  let peakBoost = 0;
  for (let i = 0; i < HORIZON_PEAKS.length; i++) {
    const pk = HORIZON_PEAKS[i];
    // Elongate peaks slightly along E-W alpine ridge strike so distant silhouettes form massifs instead of smooth cones
    const dx = (x - pk.x) / (pk.rx * 1.18);
    const dz = (z - pk.z) / (pk.rz * 0.96);
    const d2 = dx * dx + dz * dz;
    if (d2 > 5.5) continue;
    const d = Math.sqrt(d2);
    const warpedD = Math.max(0, d - (ridge - 0.35) * 0.44);
    const shape = Math.pow(Math.max(0, 1.0 - warpedD * 0.45), 1.85) * Math.exp(-warpedD * 0.62);
    const targetH = pk.y - elevY;
    if (targetH > 0) {
      peakBoost = Math.max(peakBoost, targetH * shape * Math.min(areteMod, 1.12));
    }
  }

  const mountainWeight = Math.min(Math.max((1.0 - valleyTrough) * 1.18, 0.04), 1.0);
  elevY += peakBoost + (ridge - 0.24) * 1280 * mountainWeight;

  if (valleyTrough > 0.62) {
    const flatBlend = (valleyTrough - 0.62) / 0.38;
    elevY = elevY * (1.0 - flatBlend * 0.88) + (-975) * (flatBlend * 0.88);
  }

  return elevY;
}

function vec3Literal(arr) {
  return `vec3(${arr[0].toFixed(3)}, ${arr[1].toFixed(3)}, ${arr[2].toFixed(3)})`;
}

export function createValaisHorizonRing(manifest, sampleTerrain) {
  const b0 = manifest.chunks[0].boundsLocal;
  const b1 = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const minX = Math.min(b0.minX, b1.minX);
  const maxX = Math.max(b0.maxX, b1.maxX);
  const minZ = Math.min(b0.minZ, b1.minZ);
  const maxZ = Math.max(b0.maxZ, b1.maxZ);

  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  // Compact 16 km alpine ring (12 rings x 224 cols = ~5.3k tris — 4.7x lighter!)
  // Outer edge melts smoothly into the sea of clouds & atmospheric horizon smog.
  const ringDists = [
    0, 180, 480, 950, 1650, 2600, 3800, 5400, 7400, 9800, 12800, 16000,
  ];
  const perSide = 56;
  const ringCols = perSide * 4;
  const numRings = ringDists.length;

  const borderPts = [];
  for (let s = 0; s < perSide; s++) {
    const t = s / perSide;
    borderPts.push([minX + (maxX - minX) * t, minZ]);
  }
  for (let s = 0; s < perSide; s++) {
    const t = s / perSide;
    borderPts.push([maxX, minZ + (maxZ - minZ) * t]);
  }
  for (let s = 0; s < perSide; s++) {
    const t = s / perSide;
    borderPts.push([maxX - (maxX - minX) * t, maxZ]);
  }
  for (let s = 0; s < perSide; s++) {
    const t = s / perSide;
    borderPts.push([minX, maxZ - (maxZ - minZ) * t]);
  }

  const borderHeights = borderPts.map(([bx, bz]) => {
    const cx = Math.min(Math.max(bx, minX + 1.5), maxX - 1.5);
    const cz = Math.min(Math.max(bz, minZ + 1.5), maxZ - 1.5);
    const s = sampleTerrain(cx, cz);
    return s ? s.y : 0;
  });

  const vertCount = numRings * (ringCols + 1);
  const positions = new Float32Array(vertCount * 3);
  const distAttr = new Float32Array(vertCount);

  for (let r = 0; r < numRings; r++) {
    const dOut = ringDists[r];
    const blendT = Math.min(dOut / 2400, 1.0);
    const smoothBlend = blendT * blendT * (3.0 - 2.0 * blendT);

    for (let c = 0; c <= ringCols; c++) {
      const idxCol = c % ringCols;
      const [bx, bz] = borderPts[idxCol];
      const dx = bx - centerX;
      const dz = bz - centerZ;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;
      const wx = bx + dirX * dOut;
      const wz = bz + dirZ * dOut;

      let wy;
      if (r === 0) {
        wy = borderHeights[idxCol] - 0.35;
      } else {
        const procY = sampleProceduralAlpsY(wx, wz);
        const outerFade = Math.max(0, (dOut - 10500) / 5500);
        const targetY = procY - outerFade * outerFade * 950;
        wy = borderHeights[idxCol] * (1.0 - smoothBlend) + targetY * smoothBlend;
      }

      const vi = r * (ringCols + 1) + c;
      positions[vi * 3] = wx;
      positions[vi * 3 + 1] = wy;
      positions[vi * 3 + 2] = wz;
      distAttr[vi] = dOut;
    }
  }

  const indices = new Uint32Array((numRings - 1) * ringCols * 6);
  let p = 0;
  for (let r = 0; r < numRings - 1; r++) {
    for (let c = 0; c < ringCols; c++) {
      const a = r * (ringCols + 1) + c;
      const b = a + 1;
      const d = (r + 1) * (ringCols + 1) + c;
      const e = d + 1;
      indices[p++] = a;
      indices[p++] = b;
      indices[p++] = d;
      indices[p++] = b;
      indices[p++] = e;
      indices[p++] = d;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("aOutDist", new THREE.BufferAttribute(distAttr, 1));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();

  const z0 = manifest.coordinates.originLV95.Z0;
  const uniforms = {
    uZ0: { value: z0 },
    uHorizonColor: { value: new THREE.Color(0xcfe0f0) },
    uFogColor: { value: new THREE.Color(0xcadced) },
    uNoiseTex: { value: getSharedNoiseTexture() },
    uRockTex: { value: getAlpineRockTexture() },
    uRockNormalTex: { value: getAlpineRockNormalTexture() },
  };

  // Unified MeshStandardMaterial: identical sunLight, hemiLight, PMREM, ACESFilmic & scene.fog as terrain.js!
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.35,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uZ0 = uniforms.uZ0;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uFogColor = uniforms.uFogColor;
    shader.uniforms.uNoiseTex = uniforms.uNoiseTex;
    shader.uniforms.uRockTex = uniforms.uRockTex;
    shader.uniforms.uRockNormalTex = uniforms.uRockNormalTex;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aOutDist;
        varying vec3 vHorizWorldPos;
        varying vec3 vHorizWorldNormal;
        varying float vOutDist;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vHorizWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vHorizWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vOutDist = aOutDist;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uZ0;
        uniform vec3 uHorizonColor;
        uniform vec3 uFogColor;
        uniform sampler2D uNoiseTex;
        uniform sampler2D uRockTex;
        uniform sampler2D uRockNormalTex;
        varying vec3 vHorizWorldPos;
        varying vec3 vHorizWorldNormal;
        varying float vOutDist;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 wn = normalize(vHorizWorldNormal);
        float elevM = uZ0 + vHorizWorldPos.y;
        float slopeDeg = degrees(acos(clamp(wn.y, 0.0, 1.0)));

        vec3 nSample = texture2D(uNoiseTex, vHorizWorldPos.xz * 0.000085).rgb;
        float hDetail = nSample.g * 0.72 + nSample.b * 0.28;
        float nBroad = nSample.r;
        float borderBlend = smoothstep(0.0, 1400.0, vOutDist);

        // Exact same snow & rock palette as Tier 1 terrain (config.js TERRAIN_PALETTE)
        vec3 snowHigh = ${vec3Literal(TERRAIN_PALETTE.powderHigh)};
        vec3 snowLow = ${vec3Literal(TERRAIN_PALETTE.powderLow)};
        vec3 rockSlate = ${vec3Literal(TERRAIN_PALETTE.rockSlate)};
        vec3 rockFace = ${vec3Literal(TERRAIN_PALETTE.rockFace)};
        vec3 rockHighlight = ${vec3Literal(TERRAIN_PALETTE.rockHighlight)};
        vec3 rockCrevice = ${vec3Literal(TERRAIN_PALETTE.rockCrevice)};
        vec3 forestCol = ${vec3Literal(TERRAIN_PALETTE.forestFloorEdge)} * 0.62;

        float valleyBlend = smoothstep(1550.0, 920.0, elevM);
        vec3 snowCol = mix(snowHigh, snowLow, valleyBlend * 0.56);
        snowCol += vec3((nBroad - 0.5) * 0.055);

        // Subtle winter canopy-shaded pine band only well outside the Tier 1 border
        float forestBand = smoothstep(780.0, 1150.0, elevM) * (1.0 - smoothstep(1720.0, 2060.0, elevM));
        vec3 albedo = mix(
          snowCol,
          forestCol,
          forestBand * borderBlend * (0.24 + 0.28 * hDetail) * (1.0 - smoothstep(25.0, 36.0, slopeDeg))
        );

        // Calmer, cohesive aerial rock ribs & snow couloirs on distant peaks (avoids dark smudges on far cones)
        float couloirWave = texture2D(uNoiseTex, vHorizWorldPos.xz * 0.00028 + vec2(0.17, 0.43)).g;
        float rockMask = smoothstep(32.5, 43.0, slopeDeg + (couloirWave - 0.48) * 12.0 + (hDetail - 0.48) * 6.0);
        vec3 hRockBump = vec3(0.0);
        vec3 rockCol = mix(rockSlate, rockFace, smoothstep(0.18, 0.72, hDetail));
        rockCol = mix(rockCol, rockHighlight, smoothstep(0.66, 0.94, couloirWave) * 0.48);
        rockCol = mix(rockCol, rockCrevice, (1.0 - smoothstep(0.08, 0.28, hDetail)) * 0.38);
        if (rockMask > 0.02) {
          float hLateral = vHorizWorldPos.x * 0.78 + vHorizWorldPos.z * 0.62;
          vec2 hStrataUv = vec2(hLateral * 0.0038, vHorizWorldPos.y * 0.0078);
          vec4 rockA = texture2D(uRockTex, hStrataUv);
          vec4 rockB = texture2D(uRockTex, hStrataUv * 0.42 + vec2(0.31, 0.57));
          vec4 rNormS = texture2D(uRockNormalTex, hStrataUv);
          rockCol = mix(rockCol, mix(rockA.rgb, rockB.rgb, 0.48), 0.36);
          rockCol *= mix(0.80, 1.10, rNormS.b);
          float distantLedge = smoothstep(0.60, 0.85, rNormS.a * 0.62 + wn.y * 0.58) * (1.0 - smoothstep(48.0, 62.0, slopeDeg));
          rockCol = mix(rockCol, snowHigh, distantLedge * 0.58);
          vec2 rn2 = rNormS.rg * 2.0 - 1.0;
          hRockBump = vec3(rn2.x * wn.z, rn2.y, -rn2.x * wn.x) * 0.72;
        }
        albedo = mix(albedo, rockCol, rockMask * 0.86);

        diffuseColor.rgb = albedo;`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Strictly matte distant snow & rock (zero glossy/blobby specular sheen)
        roughnessFactor = mix(0.93, 0.97, rockMask);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        // Feather in sculpted ridge + chiseled cliff micro-normals outside the Tier 1 border
        if (borderBlend > 0.02) {
          float eps = 70.0;
          float hx = texture2D(uNoiseTex, (vHorizWorldPos.xz + vec2(eps, 0.0)) * 0.000085).g;
          float hz = texture2D(uNoiseTex, (vHorizWorldPos.xz + vec2(0.0, eps)) * 0.000085).g;
          vec3 ridgeBump = vec3((nSample.g - hx) * 1.15, 0.0, (nSample.g - hz) * 1.15);
          vec3 wPerturb = normalize(wn + (ridgeBump + hRockBump * rockMask) * borderBlend);
          vec3 vPerturb = normalize((viewMatrix * vec4(wPerturb, 0.0)).xyz);
          normal = normalize(mix(normal, vPerturb, 0.76 * borderBlend));
        }`
      )
      .replace(
        "#include <fog_fragment>",
        `#include <fog_fragment>
        // Subtle cool slate-blue aerial perspective separation so distant massifs step cleanly behind Crans-Montana
        float aerialT = smoothstep(1400.0, 9200.0, vOutDist);
        vec3 aerialBlue = mix(uFogColor, vec3(0.56, 0.69, 0.85), 0.36);
        float valleyMist = smoothstep(1420.0, 680.0, elevM) * smoothstep(260.0, 2800.0, vOutDist);
        vec3 mistTarget = mix(uFogColor, uHorizonColor, 0.62);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialBlue, aerialT * 0.42);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mistTarget, clamp(valleyMist * 0.85, 0.0, 0.90));
        float farEdge = smoothstep(6600.0, 15500.0, vOutDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonColor, clamp(farEdge * 0.98, 0.0, 1.0));`
      );
  };

  mat.customProgramCacheKey = () => "crans-montana-valais-horizon-pbr-v5-softsky";

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "valais_alps_horizon_ring";
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  function syncLighting(_sunDir, _sunColor, _sunGlowColor, _zenithColor, horizonColor, fogColor) {
    uniforms.uHorizonColor.value.copy(horizonColor);
    uniforms.uFogColor.value.copy(fogColor);
  }

  return { mesh, syncLighting };
}
