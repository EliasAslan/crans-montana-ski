import * as THREE from "three";
import { TERRAIN_PALETTE } from "./config.js";
import {
  getAlpineRockNormalTexture,
  getAlpineRockTexture,
  getSharedNoiseTexture,
  getSnowDetailTexture,
} from "./utils.js";

/**
 * Phase 1 — Dynamic-LOD Chunked Terrain Loader with:
 * - Seamless LOD0-LOD3 switching (3.91 m - 31.25 m) + downward edge skirts (zero T-junction cracks).
 * - Baked 2 m DEM macro maps: Sky-View AO, Curvature, Village Pads, and Groomed Piste + Corduroy Flow.
 * - Triplanar alpine granite shading, directional corduroy grooves, snow micro-sparkle, and real shadows.
 * - Optional tabletop cutaway skirt (default OFF; Valais Alps horizon ring is default ON).
 */

function buildChunkGeometry(chunk, lodInfo, heights, normalsPacked) {
  const n = lodInfo.vertsPerSide;
  const gridCount = n * n;
  // Add downward skirt vertices along all 4 chunk borders (4 * n vertices) to hide LOD T-junctions.
  const skirtCount = 4 * n;
  const totalVerts = gridCount + skirtCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  const { minX, maxX, minZ, maxZ } = chunk.boundsLocal;
  const dx = (maxX - minX) / (n - 1);
  const dz = (maxZ - minZ) / (n - 1);

  for (let r = 0; r < n; r++) {
    const z = minZ + r * dz; // north -> south (+Z)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      positions[i * 3] = minX + c * dx;
      positions[i * 3 + 1] = heights[i];
      positions[i * 3 + 2] = z;

      normals[i * 3] = normalsPacked[i * 3] / 127.0;
      normals[i * 3 + 1] = normalsPacked[i * 3 + 1] / 127.0;
      normals[i * 3 + 2] = normalsPacked[i * 3 + 2] / 127.0;
    }
  }

  const gridQuads = (n - 1) * (n - 1);
  const skirtQuads = 4 * (n - 1);
  const indices = new Uint32Array((gridQuads + skirtQuads) * 6);
  let p = 0;

  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c;
      const b = a + 1;
      const d = (r + 1) * n + c;
      const e = d + 1;
      indices[p++] = a;
      indices[p++] = d;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = d;
      indices[p++] = e;
    }
  }

  // Build 4 downward skirts (-18 m) along North, South, West, East borders
  const skirtDrop = 18.0;
  let sv = gridCount;

  function addSkirtStrip(borderIndices, flipWinding) {
    const startSv = sv;
    for (let k = 0; k < n; k++) {
      const src = borderIndices[k];
      positions[sv * 3] = positions[src * 3];
      positions[sv * 3 + 1] = positions[src * 3 + 1] - skirtDrop;
      positions[sv * 3 + 2] = positions[src * 3 + 2];
      normals[sv * 3] = normals[src * 3];
      normals[sv * 3 + 1] = normals[src * 3 + 1];
      normals[sv * 3 + 2] = normals[src * 3 + 2];
      sv++;
    }
    for (let k = 0; k < n - 1; k++) {
      const t0 = borderIndices[k];
      const t1 = borderIndices[k + 1];
      const b0 = startSv + k;
      const b1 = startSv + k + 1;
      if (!flipWinding) {
        indices[p++] = t0; indices[p++] = b0; indices[p++] = t1;
        indices[p++] = t1; indices[p++] = b0; indices[p++] = b1;
      } else {
        indices[p++] = t0; indices[p++] = t1; indices[p++] = b0;
        indices[p++] = t1; indices[p++] = b1; indices[p++] = b0;
      }
    }
  }

  const northEdge = new Int32Array(n);
  const southEdge = new Int32Array(n);
  const westEdge = new Int32Array(n);
  const eastEdge = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    northEdge[k] = k;
    southEdge[k] = (n - 1) * n + k;
    westEdge[k] = k * n;
    eastEdge[k] = k * n + (n - 1);
  }
  addSkirtStrip(northEdge, true);
  addSkirtStrip(southEdge, false);
  addSkirtStrip(westEdge, false);
  addSkirtStrip(eastEdge, true);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function makeFallbackTexture(r, g, b) {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function loadLinearTexture(url, fallbackRgb) {
  const tex = new THREE.TextureLoader().load(url);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex || makeFallbackTexture(...fallbackRgb);
}

function createWinterTerrainMaterial(z0, vs, worldBounds, baseUrl) {
  const macroTex = loadLinearTexture(`${baseUrl}/terrain_macro.png`, [230, 128, 0]);
  const pisteMaskTex = loadLinearTexture(`${baseUrl}/terrain_piste_mask.png`, [0, 128, 128]);
  const forestMaskTex = loadLinearTexture(`${baseUrl}/terrain_forest_mask.png`, [0, 0, 0]);
  const noiseTex = getSharedNoiseTexture();
  const rockTex = getAlpineRockTexture();
  const rockNormalTex = getAlpineRockNormalTexture();
  const snowTex = getSnowDetailTexture();

  const uniforms = {
    uZ0: { value: z0 },
    uVerticalScale: { value: vs },
    uShowContours: { value: 0.0 },
    uMacroMap: { value: macroTex },
    uPisteMask: { value: pisteMaskTex },
    uForestMask: { value: forestMaskTex },
    uProtoEnabled: { value: 0.0 },
    uProtoBounds: { value: new THREE.Vector4(-2000, -2000, 3000, 4000) },
    uProtoForestMask: { value: forestMaskTex },
    uProtoPisteMask: { value: pisteMaskTex },
    uNoiseTex: { value: noiseTex },
    uRockTex: { value: rockTex },
    uRockNormalTex: { value: rockNormalTex },
    uSnowTex: { value: snowTex },
    uSunDir: { value: new THREE.Vector3(0.0, 0.38, 0.92).normalize() },
    uSunGlow: { value: new THREE.Color(0xfff3d4) },
    uHorizonColor: { value: new THREE.Color(0xd4e5f5) },
    uWorldBounds: {
      value: new THREE.Vector4(
        worldBounds.minX,
        worldBounds.minZ,
        worldBounds.maxX - worldBounds.minX,
        worldBounds.maxZ - worldBounds.minZ
      ),
    },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.35,
    side: THREE.FrontSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uZ0 = uniforms.uZ0;
    shader.uniforms.uVerticalScale = uniforms.uVerticalScale;
    shader.uniforms.uShowContours = uniforms.uShowContours;
    shader.uniforms.uMacroMap = uniforms.uMacroMap;
    shader.uniforms.uPisteMask = uniforms.uPisteMask;
    shader.uniforms.uForestMask = uniforms.uForestMask;
    shader.uniforms.uProtoEnabled = uniforms.uProtoEnabled;
    shader.uniforms.uProtoBounds = uniforms.uProtoBounds;
    shader.uniforms.uProtoForestMask = uniforms.uProtoForestMask;
    shader.uniforms.uProtoPisteMask = uniforms.uProtoPisteMask;
    shader.uniforms.uNoiseTex = uniforms.uNoiseTex;
    shader.uniforms.uRockTex = uniforms.uRockTex;
    shader.uniforms.uRockNormalTex = uniforms.uRockNormalTex;
    shader.uniforms.uSnowTex = uniforms.uSnowTex;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunGlow = uniforms.uSunGlow;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uWorldBounds = uniforms.uWorldBounds;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uZ0;
        uniform float uVerticalScale;
        uniform float uShowContours;
        uniform sampler2D uMacroMap;
        uniform sampler2D uPisteMask;
        uniform sampler2D uForestMask;
        uniform float uProtoEnabled;
        uniform vec4 uProtoBounds;
        uniform sampler2D uProtoForestMask;
        uniform sampler2D uProtoPisteMask;
        uniform sampler2D uNoiseTex;
        uniform sampler2D uRockTex;
        uniform sampler2D uRockNormalTex;
        uniform sampler2D uSnowTex;
        uniform vec3 uSunDir;
        uniform vec3 uSunGlow;
        uniform vec3 uHorizonColor;
        uniform vec4 uWorldBounds;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        float tNoiseSmooth(vec2 uv) {
          return texture2D(uNoiseTex, uv).r;
        }

        // Fast 3-tap Lateral Strata Albedo+Height (projects geological elevation beds wp.y cleanly across 26-85 deg slopes,
        // eliminating top-down wp.xz flagstone distortion AND halving texture fetches!)
        vec4 tTriplanarGranite(vec3 wp, vec3 wn) {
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

        // Fast 3-tap Hardware-Mipmapped Lateral Rock Normal, Cavity AO & Dipping Strata Shelf Mask (0 - 8,200 m)
        struct RockNormalInfo {
          vec3 worldBump;
          float cavityAO;
          float shelfMask;
        };

        RockNormalInfo tTriplanarRockNormal(vec3 wp, vec3 wn) {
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

          RockNormalInfo info;
          info.worldBump = vec3(
            nZ.x * wxz.y,
            nX.y * wxz.x + nZ.y * wxz.y,
            nX.x * wxz.x
          );
          info.cavityAO = mix(fx.b * wxz.x + fz.b * wxz.y, macro.b, 0.40);
          info.shelfMask = mix(fx.a * wxz.x + fz.a * wxz.y, macro.a, 0.38);
          return info;
        }

        // Single-pass 2-tap Dual-Scale Snow Sample: returns vec4(sastrugi, cushion, worldBumpX, worldBumpZ)!
        // Cuts snow texture taps from 11-15 down to 2 while keeping 3D sculpted snow pillows out to 3,800 m!
        vec4 tSampleSnowPack(vec2 xz, float closeW) {
          vec4 sBroad = texture2D(uSnowTex, xz * 0.0022);
          vec4 sFine = texture2D(uSnowTex, xz * 0.0135 + vec2(0.31, 0.57));
          vec2 gBroad = sBroad.ba * 2.0 - 1.0;
          vec2 gFine = sFine.ba * 2.0 - 1.0;
          vec2 gradXZ = gBroad * 0.62 + gFine * (0.28 + 0.52 * closeW);
          return vec4(
            mix(sBroad.r, sFine.r, 0.55),
            sBroad.g * 0.62 + sFine.g * 0.38,
            gradXZ.x,
            gradXZ.y
          );
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 wn = normalize(vTerrainWorldNormal);
        float slopeRad = acos(clamp(wn.y, 0.0, 1.0));
        float slopeDeg = degrees(slopeRad);
        float absElev = uZ0 + vTerrainWorldPos.y / uVerticalScale;
        float camDist = length(vTerrainWorldPos - cameraPosition);

        vec2 macroUv = clamp(
          (vTerrainWorldPos.xz - uWorldBounds.xy) / uWorldBounds.zw,
          vec2(0.0005),
          vec2(0.9995)
        );
        vec3 macroSample = texture2D(uMacroMap, macroUv).rgb;
        float skyAO = macroSample.r;
        float curvature = macroSample.g;
        float snowDepth = macroSample.b;

        vec3 pisteSample = texture2D(uPisteMask, macroUv).rgb;
        float pisteMask = pisteSample.r;
        float crossU = pisteSample.g; // True signed cross-track 0..1 across piste width
        float surfCode = pisteSample.b;

        vec3 forestSample = texture2D(uForestMask, macroUv).rgb;
        float realForestMask = forestSample.r;
        float realScrubMask = forestSample.g;
        float realRockPoly = forestSample.b;

        // Isolated Prototype Corridor Override (2.0 m/px swissTLM3D+CHM forest & union-SDF piste mask)
        float protoBlend = 0.0;
        if (uProtoEnabled > 0.5) {
          vec2 pRel = (vTerrainWorldPos.xz - uProtoBounds.xy) / uProtoBounds.zw;
          if (pRel.x > 0.0 && pRel.x < 1.0 && pRel.y > 0.0 && pRel.y < 1.0) {
            float dEdgeX = min(pRel.x, 1.0 - pRel.x) * uProtoBounds.z;
            float dEdgeZ = min(pRel.y, 1.0 - pRel.y) * uProtoBounds.w;
            protoBlend = smoothstep(0.0, 75.0, min(dEdgeX, dEdgeZ));
            vec3 pFor = texture2D(uProtoForestMask, pRel).rgb;
            vec3 pPst = texture2D(uProtoPisteMask, pRel).rgb;
            realForestMask = mix(realForestMask, max(pFor.r, pFor.b * 0.45 * pFor.r), protoBlend);
            realScrubMask = mix(realScrubMask, pFor.g, protoBlend);
            pisteMask = mix(pisteMask, pPst.r, protoBlend);
            surfCode = mix(surfCode, pPst.b, protoBlend);
            // Zero out swirling crossU discontinuities inside the smooth-union SDF prototype corridor!
            crossU = mix(crossU, pPst.g, protoBlend);
          }
        }

        // 1. Physical Off-Piste Snowpack: pure luminous winter powder, sculpted wind cushions & high-alpine firn
        float closeWeight = 1.0 - smoothstep(150.0, 760.0, camDist);
        vec4 snowPack = tSampleSnowPack(vTerrainWorldPos.xz, closeWeight);
        float powderVal = snowPack.x;
        float cushionVal = snowPack.y;
        vec2 snowBumpXZ = snowPack.zw;
        float snowBroad = tNoiseSmooth(vTerrainWorldPos.xz * 0.00075);
        float snowRelief = (cushionVal * 0.54 + powderVal * 0.28 + snowBroad * 0.18) - 0.5;

        float valleyBlend = smoothstep(1660.0, 960.0, absElev);
        vec3 powderHigh = vec3(${TERRAIN_PALETTE.powderHigh.join(", ")});
        vec3 powderLow = vec3(${TERRAIN_PALETTE.powderLow.join(", ")});
        vec3 glacierFirn = vec3(${TERRAIN_PALETTE.glacierFirn.join(", ")});
        vec3 powderColor = mix(powderHigh, powderLow, valleyBlend * 0.54);

        // High-altitude Plaine Morte glacier firn tint in wind-scoured hollows (> 2,560 m)
        float glacierZone = smoothstep(2540.0, 2740.0, absElev) * (1.0 - smoothstep(12.0, 24.0, slopeDeg));
        float firnHollow = smoothstep(0.56, 0.36, curvature + snowRelief * 0.25);
        powderColor = mix(powderColor, glacierFirn, glacierZone * (0.22 + 0.36 * firnHollow));

        // Wind-scoured convex crests (warm luminous ivory) vs. sheltered snow bowls (cool cerulean tint)
        float windCrust = clamp(smoothstep(0.54, 0.76, curvature) * (1.0 - pisteMask) + glacierZone * 0.45, 0.0, 1.0);
        float ridgeBoost = (curvature - 0.5) * 0.15;
        powderColor += vec3(ridgeBoost * 0.92, ridgeBoost * 0.95, ridgeBoost * 1.04);
        powderColor += vec3(snowRelief * 0.052, snowRelief * 0.054, snowRelief * 0.062);

        // 1b. Winter Alpine Forest Floor (cool blue canopy-shaded snow + deep spruce tree-well cores; zero green grass!)
        float fMottle = tNoiseSmooth(vTerrainWorldPos.xz * 0.0085) * 0.58 + cushionVal * 0.42;
        float elevTreeFade = smoothstep(2240.0, 1960.0, absElev);
        float pisteClear = 1.0 - smoothstep(0.08, 0.42, pisteMask);
        float forestShadeCov = smoothstep(0.10, 0.68, realForestMask) * elevTreeFade * pisteClear;
        float forestWellCore = smoothstep(0.50, 0.92, realForestMask) * smoothstep(0.28, 0.72, 1.0 - fMottle);
        vec3 forestCore = vec3(${TERRAIN_PALETTE.forestFloor.join(", ")});
        vec3 forestEdge = vec3(${TERRAIN_PALETTE.forestFloorEdge.join(", ")});
        vec3 forestCol = mix(forestEdge, forestCore, forestWellCore * 0.78);
        // Bright sunlit snow pillows peeking between tree crowns
        forestCol = mix(forestCol, powderLow * 0.97, smoothstep(0.54, 0.88, fMottle) * 0.46);
        powderColor = mix(powderColor, forestCol, forestShadeCov * mix(0.52, 0.72, protoBlend));

        // Restrained winter twig/scrub shadow near treeline (cool slate-pine, never muddy olive)
        float scrubCov = smoothstep(0.22, 0.82, realScrubMask) * elevTreeFade * pisteClear * 0.18;
        vec3 scrubCol = mix(forestEdge, vec3(${TERRAIN_PALETTE.scrubFloor.join(", ")}), 0.45);
        powderColor = mix(powderColor, scrubCol, scrubCov * (0.45 + 0.55 * (1.0 - fMottle)));

        // 2. True Parallel PistenBully Groomed Pistes (driven by exact crossU — ZERO fingerprint swirling!)
        float groomedCore = smoothstep(0.06, 0.72, pisteMask);
        float isPlaza = smoothstep(0.88, 0.96, surfCode);
        float laneFade = 1.0 - smoothstep(460.0, 3200.0, camDist);
        float ribFade = 1.0 - smoothstep(85.0, 380.0, camDist);

        // 4.5 parallel snowcat groomer passes outside prototype; calm subtle satin interior inside SDF prototype!
        float laneWave = sin(crossU * 28.2743) * 0.5 + 0.5;
        float ribWave = sin(crossU * 169.646) * 0.5 + 0.5;
        float corduWeight = 1.0 - protoBlend * 0.78;
        float corduShade = (1.0 - isPlaza) * corduWeight * (
          (laneWave - 0.5) * 0.044 * laneFade +
          (ribWave - 0.5) * 0.056 * ribFade
        );

        vec3 groomedSnow = vec3(${TERRAIN_PALETTE.groomedSnow.join(", ")}) + vec3(corduShade);
        // Crisp snowcat blade berm with organic breakup inside prototype corridor
        float bermNoise = (tNoiseSmooth(vTerrainWorldPos.xz * 0.042) - 0.5) * 0.14 * protoBlend;
        float bermEdge = smoothstep(0.02, 0.28, pisteMask + bermNoise) * (1.0 - smoothstep(0.46, 0.84, pisteMask + bermNoise));
        float outerTrough = smoothstep(0.0, 0.09, pisteMask + bermNoise * 0.6) * (1.0 - smoothstep(0.10, 0.24, pisteMask)) * protoBlend;
        vec3 bermShadow = vec3(${TERRAIN_PALETTE.bermShadow.join(", ")});
        vec3 snowColor = mix(powderColor, groomedSnow, groomedCore * 0.98);
        snowColor = mix(snowColor, snowColor * bermShadow, bermEdge * (0.58 - protoBlend * 0.12) + outerTrough * 0.18);

        // 3. Chiseled Valais Alpine Limestone/Gneiss Cliffs with Curvature Snow Couloirs & Dipping Strata Ledges
        float rockField = 0.5;
        float rockMask = 0.0;
        vec3 rockBumpW = vec3(0.0);
        vec3 baseCol = snowColor;
        if (slopeDeg > 25.0 || realRockPoly > 0.10) {
          vec4 graniteSample = tTriplanarGranite(vTerrainWorldPos, wn);
          rockField = graniteSample.a;

          // Geomorphological cliff breakup:
          // - Convex spurs & ridges (curvature > 0.52) shed snow early onto sharp chiseled rock ribs
          // - Concave gullies (curvature < 0.48) trap deep bright white snow couloirs up to ~45 deg!
          float ridgeVsCouloir = (curvature - 0.50) * 26.0;
          float strataBreakup = (rockField - 0.48) * 11.5 + (snowBroad - 0.5) * 4.0;
          float polyBoost = realRockPoly * 13.0;
          float forestSuppress = realForestMask * elevTreeFade * 6.5;
          rockMask = smoothstep(
            31.0,
            38.0,
            slopeDeg + ridgeVsCouloir + strataBreakup + polyBoost - groomedCore * 12.0 - forestSuppress
          );

          if (rockMask > 0.008) {
            RockNormalInfo rNorm = tTriplanarRockNormal(vTerrainWorldPos, wn);
            rockBumpW = rNorm.worldBump;

            vec3 rCrev = vec3(${TERRAIN_PALETTE.rockCrevice.join(", ")});
            vec3 rSlate = vec3(${TERRAIN_PALETTE.rockSlate.join(", ")});
            vec3 rFace = vec3(${TERRAIN_PALETTE.rockFace.join(", ")});
            vec3 rHigh = vec3(${TERRAIN_PALETTE.rockHighlight.join(", ")});
            vec3 styledRock = mix(rCrev, rSlate, smoothstep(0.14, 0.44, rockField));
            styledRock = mix(styledRock, rFace, smoothstep(0.42, 0.72, rockField));
            styledRock = mix(styledRock, rHigh, smoothstep(0.68, 0.94, rockField) * 0.78);
            vec3 rockColor = mix(graniteSample.rgb * 0.92, styledRock, 0.66);

            // Deepen dihedral cracks & brighten chiseled block ridges via baked multi-tap cavity AO
            rockColor *= mix(0.56, 1.14, rNorm.cavityAO);

            // Crisp snow accumulation along upward-facing dipping strata benches & concave micro-ledges
            float strataLedge = rNorm.shelfMask * 0.68 + wn.y * 0.58 + (0.5 - curvature) * 0.35;
            float ledgeSnow = smoothstep(0.62, 0.86, strataLedge) * (1.0 - smoothstep(46.0, 62.0, slopeDeg));
            rockColor = mix(rockColor, powderHigh * 1.01, ledgeSnow * 0.72);

            baseCol = mix(snowColor, rockColor, rockMask);
          }
        }

        // Apply 2 m DEM Sky-View Ambient Occlusion with 180 m perimeter feather into Valais horizon
        // View-angle-dependent micro-facet snow crystal glitter (1 fast fetch only within closeWeight)
        vec3 tViewDir = normalize(cameraPosition - vTerrainWorldPos);
        vec3 tSunDir = normalize(uSunDir);
        float snowGlint = 0.0;
        if (closeWeight > 0.01 && rockMask < 0.95) {
          vec2 crystalSeed = texture2D(uNoiseTex, vTerrainWorldPos.xz * 0.19).ba * 2.0 - 1.0;
          vec3 facetN = normalize(wn + vec3(crystalSeed.x, 0.35, crystalSeed.y) * 0.55);
          vec3 halfV = normalize(tViewDir + tSunDir);
          float glintGate = smoothstep(0.45, 0.92, crystalSeed.y * 0.5 + 0.5);
          snowGlint = pow(max(dot(facetN, halfV), 0.0), 96.0) * glintGate * max(dot(wn, tSunDir), 0.0) * closeWeight * (1.0 - rockMask);
        }

        float edgeDist = min(
          min(vTerrainWorldPos.x - uWorldBounds.x, (uWorldBounds.x + uWorldBounds.z) - vTerrainWorldPos.x),
          min(vTerrainWorldPos.z - uWorldBounds.y, (uWorldBounds.y + uWorldBounds.w) - vTerrainWorldPos.z)
        );
        float borderAoFade = smoothstep(0.0, 180.0, edgeDist);
        float aoStrength = mix(0.78, 1.12, rockMask);
        float effAO = mix(0.95, pow(skyAO, aoStrength), borderAoFade);
        vec3 aoTint = mix(vec3(0.57, 0.72, 0.91), vec3(1.0), smoothstep(0.12, 0.96, effAO));
        baseCol *= aoTint;

        if (uShowContours > 0.5) {
          float elevDeriv = max(fwidth(absElev), 0.15);
          float minorFrac = abs(fract(absElev / 50.0 + 0.5) - 0.5) * 50.0;
          float minorLine = 1.0 - smoothstep(0.5 * elevDeriv, 1.35 * elevDeriv, minorFrac);
          float majorFrac = abs(fract(absElev / 200.0 + 0.5) - 0.5) * 200.0;
          float majorLine = 1.0 - smoothstep(0.75 * elevDeriv, 1.85 * elevDeriv, majorFrac);
          vec3 contourCol = mix(vec3(0.45, 0.54, 0.66), vec3(0.20, 0.27, 0.36), majorLine);
          float contourAlpha = clamp(minorLine * 0.22 + majorLine * 0.46, 0.0, 0.55);
          baseCol = mix(baseCol, contourCol, contourAlpha);
        }

        diffuseColor.rgb = baseCol;`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Physical snow roughness: matte deep powder (0.92), firmer wind-crust (0.72), sleek groomed corduroy (0.50)
        float powderRough = mix(0.92, 0.72, windCrust) - snowGlint * 0.38;
        float groomedRough = 0.50 + (1.0 - laneWave) * 0.08 - snowGlint * 0.20;
        float snowRough = mix(powderRough, groomedRough, groomedCore);
        roughnessFactor = clamp(mix(snowRough, 0.94 - rockField * 0.08, rockMask), 0.22, 0.98);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        // Multi-distance 3D surface normals:
        // - All-distance (0 - 8,200 m) hardware-mipmapped chiseled Valais rock normals on cliffs
        // - Mid-distance (0 - 3,800 m) sculpted wind-drift snow pillows across bowls & glacier
        // - Close-up (0 - 720 m) crisp sastrugi & snowcat corduroy
        float nRockDist = 1.0 - smoothstep(3800.0, 8200.0, camDist);
        float nSnowMid = 1.0 - smoothstep(1400.0, 3800.0, camDist);
        float nClose = 1.0 - smoothstep(150.0, 720.0, camDist);

        vec3 worldBump = vec3(0.0);
        float hasPerturb = 0.0;

        // 1. Sculpted medium-scale off-piste snow pillows & wind drifts (0 - 3,800 m, ZERO extra texture taps!)
        float powderW = (1.0 - groomedCore * 0.88) * (1.0 - rockMask);
        if (powderW > 0.04 && nSnowMid > 0.01) {
          worldBump += vec3(snowBumpXZ.x, 0.0, snowBumpXZ.y) * (0.48 * powderW * nSnowMid);
          hasPerturb = 1.0;
        }

        // 2. Close-up groomed corduroy & snowcat blade berm relief
        if (nClose > 0.01 && (groomedCore > 0.05 || bermEdge > 0.05) && isPlaza < 0.5) {
          vec3 dPosX = dFdx(vTerrainWorldPos);
          vec3 dPosY = dFdy(vTerrainWorldPos);
          float denom = max(dot(dPosX, dPosX) + dot(dPosY, dPosY), 0.02);
          float corduH = laneWave * 0.20 * laneFade + ribWave * 0.14 * ribFade;
          vec3 cGrad = (dPosX * dFdx(corduH) + dPosY * dFdy(corduH)) / denom;
          cGrad -= wn * dot(cGrad, wn);
          worldBump -= clamp(cGrad * 2.2, vec3(-0.60), vec3(0.60)) * groomedCore * (1.0 - rockMask) * nClose;
          hasPerturb = 1.0;
        }

        // 3. All-distance chiseled 3D cliff normal mapping (hardware-mipmapped, zero aliasing!)
        if (rockMask > 0.01 && nRockDist > 0.01) {
          vec3 rTangentBump = rockBumpW - wn * dot(rockBumpW, wn);
          worldBump += rTangentBump * (1.38 * rockMask * nRockDist);
          hasPerturb = 1.0;
        }

        if (hasPerturb > 0.5) {
          vec3 perturbedWorld = normalize(wn + worldBump);
          vec3 perturbedView = normalize((viewMatrix * vec4(perturbedWorld, 0.0)).xyz);
          normal = normalize(mix(normal, perturbedView, 0.86));
        }`
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        // Subsurface snow forward-scattering glow + grazing Fresnel alpine sheen
        vec3 viewDirW = normalize(cameraPosition - vTerrainWorldPos);
        float fresnelSnow = pow(1.0 - max(dot(wn, viewDirW), 0.0), 3.2) * (1.0 - rockMask);
        float sunRim = pow(max(dot(-viewDirW, normalize(uSunDir)), 0.0), 2.5);
        float sunFacing = max(dot(wn, normalize(uSunDir)), 0.0);
        vec3 sssTint = mix(uHorizonColor * 0.14, uSunGlow * 0.24, sunRim * 0.7 + sunFacing * 0.3);
        gl_FragColor.rgb += sssTint * (fresnelSnow * 0.55 + sunRim * 0.14 * (1.0 - rockMask));
        gl_FragColor.rgb += uSunGlow * (snowGlint * 0.75);

        // Height-based Rhône Valley mist below 1,280 m so lower slopes melt into the cloud sea
        float valleyHaze = smoothstep(1300.0, 740.0, absElev) * smoothstep(900.0, 4600.0, camDist);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonColor, clamp(valleyHaze * 0.58, 0.0, 0.65));`
      );
  };

  material.customProgramCacheKey = () => "crans-montana-winter-pbr-v8-faststrata";

  return {
    material,
    setContours(enabled) {
      uniforms.uShowContours.value = enabled ? 1.0 : 0.0;
    },
    setPrototypeOverlay(enabled, boundsLocal, forestTex, pisteTex) {
      uniforms.uProtoEnabled.value = enabled ? 1.0 : 0.0;
      if (boundsLocal) {
        uniforms.uProtoBounds.value.set(
          boundsLocal.minX,
          boundsLocal.minZ,
          boundsLocal.maxX - boundsLocal.minX,
          boundsLocal.maxZ - boundsLocal.minZ
        );
      }
      if (forestTex) uniforms.uProtoForestMask.value = forestTex;
      if (pisteTex) uniforms.uProtoPisteMask.value = pisteTex;
    },
    syncAtmosphere(sunDir, sunGlow, horizonColor) {
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uSunGlow.value.copy(sunGlow);
      uniforms.uHorizonColor.value.copy(horizonColor);
    },
  };
}

// Distance-based LOD thresholds (meters) with hysteresis to prevent rapid popping.
// Tuned after Phase 5 profiling (cuts distant LOD0/LOD1 over-tessellation while keeping
// full 3.91 m LOD0 detail within 1.35 km of the camera and target).
export const LOD_THRESHOLDS = {
  lod0Max: 1350,
  lod1Max: 2900,
  lod2Max: 5200,
  hysteresis: 220,
};

function chooseTargetLod(dist, currentLod) {
  const h = LOD_THRESHOLDS.hysteresis;
  if (currentLod === 0) {
    if (dist > LOD_THRESHOLDS.lod0Max + h) return dist > LOD_THRESHOLDS.lod1Max + h ? 2 : 1;
    return 0;
  }
  if (currentLod === 1) {
    if (dist < LOD_THRESHOLDS.lod0Max - h) return 0;
    if (dist > LOD_THRESHOLDS.lod1Max + h) return dist > LOD_THRESHOLDS.lod2Max + h ? 3 : 2;
    return 1;
  }
  if (currentLod === 2) {
    if (dist < LOD_THRESHOLDS.lod1Max - h) return dist < LOD_THRESHOLDS.lod0Max - h ? 0 : 1;
    if (dist > LOD_THRESHOLDS.lod2Max + h) return 3;
    return 2;
  }
  if (dist < LOD_THRESHOLDS.lod2Max - h) return dist < LOD_THRESHOLDS.lod1Max - h ? 1 : 2;
  return 3;
}

export async function loadTerrainGroup(manifest, baseUrl = "/data/terrain", onProgress) {
  const group = new THREE.Group();
  group.name = "crans_montana_terrain";

  const b0 = manifest.chunks[0].boundsLocal;
  const b1 = manifest.chunks[manifest.chunks.length - 1].boundsLocal;
  const worldMinX = Math.min(b0.minX, b1.minX);
  const worldMaxX = Math.max(b0.maxX, b1.maxX);
  const worldMinZ = Math.min(b0.minZ, b1.minZ);
  const worldMaxZ = Math.max(b0.maxZ, b1.maxZ);

  const z0 = manifest.coordinates.originLV95.Z0;
  const vs = manifest.coordinates.localWorldSpace.verticalScale;
  const { material, setContours, setPrototypeOverlay, syncAtmosphere } = createWinterTerrainMaterial(
    z0,
    vs,
    { minX: worldMinX, maxX: worldMaxX, minZ: worldMinZ, maxZ: worldMaxZ },
    baseUrl
  );

  // Fast LOD2 startup (2.79 MB total — 4x faster load!), then lazy distance-prioritized LOD1/LOD0 streaming
  const baselineLod = 2;
  let loaded = 0;
  const total = manifest.chunks.length;
  const batchSize = 18;
  const chunkLookup = new Map();
  const chunkRecords = [];

  async function fetchChunkLod(chunk, lod) {
    const lodInfo = chunk.lods.find((l) => l.lod === lod);
    const [hBuf, nBuf] = await Promise.all([
      fetch(`${baseUrl}/${lodInfo.heightFile}`).then((r) => r.arrayBuffer()),
      fetch(`${baseUrl}/${lodInfo.normalFile}`).then((r) => r.arrayBuffer()),
    ]);
    const heights = new Float32Array(hBuf);
    const normalsPacked = new Int8Array(nBuf);
    const geom = buildChunkGeometry(chunk, lodInfo, heights, normalsPacked);
    return { lodInfo, heights, normalsPacked, geom };
  }

  for (let i = 0; i < total; i += batchSize) {
    const slice = manifest.chunks.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (chunk) => {
        const res = await fetchChunkLod(chunk, baselineLod);
        const key = `${chunk.cx},${chunk.cy}`;
        chunkLookup.set(key, {
          chunk,
          verts: res.lodInfo.vertsPerSide,
          heights: res.heights,
          normalsPacked: res.normalsPacked,
        });

        const mesh = new THREE.Mesh(res.geom, material);
        mesh.name = chunk.id;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.userData = { chunkId: chunk.id, lod: baselineLod };
        group.add(mesh);

        const b = chunk.boundsLocal;
        const center = new THREE.Vector3(
          (b.minX + b.maxX) * 0.5,
          (b.minY + b.maxY) * 0.5,
          (b.minZ + b.maxZ) * 0.5
        );
        const geomCache = new Map([[baselineLod, res.geom]]);
        chunkRecords.push({
          key,
          chunk,
          mesh,
          center,
          currentLod: baselineLod,
          geomCache,
          loadingLod: null,
        });

        loaded++;
        if (onProgress) onProgress(loaded, total);
      })
    );
  }

  const grid = manifest.chunkGrid;
  const minXWorld = manifest.chunks[0].boundsLocal.minX;
  const maxZWorld = manifest.chunks[0].boundsLocal.maxZ;
  const chunkSize = grid.chunkSizeM;

  function sampleTerrain(x, z) {
    const cx = Math.floor((x - minXWorld) / chunkSize);
    const cy = Math.floor((maxZWorld - z) / chunkSize);
    if (cx < 0 || cx >= grid.countX || cy < 0 || cy >= grid.countY) return null;
    const entry = chunkLookup.get(`${cx},${cy}`);
    if (!entry) return null;

    const { chunk, verts, heights, normalsPacked } = entry;
    const { minX, maxX, minZ, maxZ } = chunk.boundsLocal;
    const u = Math.min(Math.max(((x - minX) / (maxX - minX)) * (verts - 1), 0), verts - 1);
    const v = Math.min(Math.max(((z - minZ) / (maxZ - minZ)) * (verts - 1), 0), verts - 1);
    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(c0 + 1, verts - 1);
    const r1 = Math.min(r0 + 1, verts - 1);
    const fc = u - c0;
    const fr = v - r0;

    const i00 = r0 * verts + c0;
    const i10 = r0 * verts + c1;
    const i01 = r1 * verts + c0;
    const i11 = r1 * verts + c1;

    const y0 = heights[i00] * (1 - fc) + heights[i10] * fc;
    const y1 = heights[i01] * (1 - fc) + heights[i11] * fc;
    const y = y0 * (1 - fr) + y1 * fr;

    const ny = Math.min(Math.max(normalsPacked[i00 * 3 + 1] / 127.0, 0), 1);
    const slopeDeg = (Math.acos(ny) * 180) / Math.PI;
    const absElev = z0 + y / vs;
    return { y, absElev, slopeDeg };
  }

  // Distance-prioritized lazy background LOD streaming (closest chunks upgrade first, zero frame stutter)
  let inFlight = 0;
  const maxConcurrent = 3;
  let lastCheckTs = 0;

  function updateDynamicLod(cameraPos, targetPos) {
    const now = performance.now();
    if (now - lastCheckTs < 180) return;
    lastCheckTs = now;

    const pendingUpgrades = [];

    for (let i = 0; i < chunkRecords.length; i++) {
      const rec = chunkRecords[i];
      const dCam = rec.center.distanceTo(cameraPos);
      const dTgt = rec.center.distanceTo(targetPos);
      const dist = Math.min(dCam, dTgt);
      const desired = chooseTargetLod(dist, rec.currentLod);
      if (desired === rec.currentLod) continue;

      if (rec.geomCache.has(desired)) {
        rec.mesh.geometry = rec.geomCache.get(desired);
        rec.currentLod = desired;
        rec.mesh.userData.lod = desired;
      } else if (rec.loadingLod === null) {
        pendingUpgrades.push({ rec, desired, dist });
      }
    }

    if (pendingUpgrades.length === 0 || inFlight >= maxConcurrent) return;
    // Stream closest chunks first so the area under the camera sharpens immediately
    pendingUpgrades.sort((a, b) => a.dist - b.dist);

    for (let i = 0; i < pendingUpgrades.length && inFlight < maxConcurrent; i++) {
      const { rec, desired } = pendingUpgrades[i];
      rec.loadingLod = desired;
      inFlight++;
      fetchChunkLod(rec.chunk, desired)
        .then((res) => {
          rec.geomCache.set(desired, res.geom);
          const curEntry = chunkLookup.get(rec.key);
          if (!curEntry || res.lodInfo.vertsPerSide > curEntry.verts) {
            chunkLookup.set(rec.key, {
              chunk: rec.chunk,
              verts: res.lodInfo.vertsPerSide,
              heights: res.heights,
              normalsPacked: res.normalsPacked,
            });
          }
          rec.mesh.geometry = res.geom;
          rec.currentLod = desired;
          rec.mesh.userData.lod = desired;
        })
        .catch(() => {})
        .finally(() => {
          rec.loadingLod = null;
          inFlight--;
        });
    }
  }

  // Optional tabletop diorama matte cutaway skirt (default OFF; toggleable in Layers drawer).
  const plinthY = -1120.0;
  function buildSkirtEdge(x0, z0, x1, z1, steps = 160) {
    const pos = new Float32Array((steps + 1) * 2 * 3);
    const idx = new Uint32Array(steps * 6);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      const s = sampleTerrain(
        Math.min(Math.max(x, worldMinX + 1), worldMaxX - 1),
        Math.min(Math.max(z, worldMinZ + 1), worldMaxZ - 1)
      );
      const topY = s ? s.y : 0;
      const base = i * 6;
      pos[base] = x; pos[base + 1] = topY; pos[base + 2] = z;
      pos[base + 3] = x; pos[base + 4] = plinthY; pos[base + 5] = z;
    }
    let p = 0;
    for (let i = 0; i < steps; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx[p++] = a; idx[p++] = b; idx[p++] = c;
      idx[p++] = c; idx[p++] = b; idx[p++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    return g;
  }

  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const skirtGroup = new THREE.Group();
  skirtGroup.name = "diorama_cutaway_skirt";
  skirtGroup.add(new THREE.Mesh(buildSkirtEdge(worldMinX, worldMinZ, worldMaxX, worldMinZ), skirtMat));
  skirtGroup.add(new THREE.Mesh(buildSkirtEdge(worldMaxX, worldMinZ, worldMaxX, worldMaxZ), skirtMat));
  skirtGroup.add(new THREE.Mesh(buildSkirtEdge(worldMaxX, worldMaxZ, worldMinX, worldMaxZ), skirtMat));
  skirtGroup.add(new THREE.Mesh(buildSkirtEdge(worldMinX, worldMaxZ, worldMinX, worldMinZ), skirtMat));
  skirtGroup.visible = false;

  const terrainChunkMeshes = [...group.children];
  group.add(skirtGroup);

  return {
    group,
    terrainChunkMeshes,
    skirtGroup,
    material,
    setContours,
    setPrototypeOverlay,
    syncAtmosphere,
    sampleTerrain,
    updateDynamicLod,
  };
}
