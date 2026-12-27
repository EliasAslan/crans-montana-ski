import * as THREE from "three";
import { FOREST_STYLE } from "./config.js";

/**
 * Botanical Alpine Conifers & Faceted Valais Gneiss Rock Generator.
 *
 * Replaces solid toy-cone/snowball trees and rounded dodecahedron rocks with:
 * 1. Shared 1024x1024 procedural botanical needle-spray atlas (2x2 cells):
 *    - Cell (0,0): Tier 1/2 drooping Norway spruce bough spray (needles + twigs + subtle snow)
 *    - Cell (1,0): Snow-laden alpine spruce bough spray (heavy sculpted snow cushions on needles)
 *    - Cell (0,1): Subalpine larch / Swiss pine tuft spray (feathery warm olive/emerald needles)
 *    - Cell (1,1): Full-tree alpha-cutout Alpine spruce silhouette (Tier 3 distant impostor — ZERO rectangles!)
 * 2. Area-conserving structural LOD tiers with spherical crown normals so light wraps
 *    volumetrically across every bough without harsh flat card seams.
 * 3. Matching alpha-tested MeshDepthMaterial so sunlight casts feathery pine-bough shadows on snow.
 * 4. 6 planar-cleaved faceted Valais gneiss rock outcrop archetypes (flat bedding planes,
 *    sharp dihedral shoulders, deep terrain seating).
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawNeedleSprayCell(ctx, ox, oy, size, opts) {
  const { seed, baseDark, midGreen, tipGreen, snowAmt, droop, widthRatio } = opts;
  const rng = mulberry32(seed);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();

  const cx = ox + size * 0.5;
  const rootY = oy + size * 0.14;
  const tipY = oy + size * 0.90;
  const halfMaxW = size * 0.44 * widthRatio;

  // 1. Subtle central woody shoot spine
  ctx.strokeStyle = "#3f2b1e";
  ctx.lineWidth = size * 0.022;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, rootY);
  ctx.quadraticCurveTo(cx + (rng() - 0.5) * size * 0.03, (rootY + tipY) * 0.5, cx, tipY - size * 0.06);
  ctx.stroke();

  // 2. Layered side branchlets radiating symmetrically-irregularly outward & drooping downward
  const pairs = 13;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1); // 0 = top near trunk attachment, 1 = outer tip
    const by = rootY + t * (tipY - rootY - size * 0.05);
    const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.92 + 0.15) * (1.0 - t * 0.22);
    const reach = halfMaxW * Math.max(0.24, envelope);

    for (const side of [-1, 1]) {
      const jit = (rng() - 0.5) * 0.14;
      const bxEnd = cx + side * reach * (0.86 + rng() * 0.26);
      const byEnd = by + reach * (0.28 + droop * 0.42 + jit);

      // Branchlet twig
      ctx.strokeStyle = "#3a281c";
      ctx.lineWidth = Math.max(1.5, size * 0.011 * (1.0 - t * 0.45));
      ctx.beginPath();
      ctx.moveTo(cx, by);
      ctx.quadraticCurveTo((cx + bxEnd) * 0.5, by + reach * 0.06, bxEnd, byEnd);
      ctx.stroke();

      // Dense fan of crisp individual drooping pine needles along each branchlet
      const needleCount = Math.round(18 + envelope * 18);
      for (let n = 0; n < needleCount; n++) {
        const u = n / Math.max(1, needleCount - 1);
        const nx = cx + (bxEnd - cx) * u;
        const ny = by + (byEnd - by) * u + Math.sin(u * Math.PI) * reach * 0.03;
        const nLen = size * (0.042 + rng() * 0.048) * (0.72 + 0.45 * envelope) * (1.0 - u * 0.28);
        const sideSign = n % 2 === 0 ? 1 : -1;
        const baseAng = Math.atan2(byEnd - by, bxEnd - cx);
        const ang = baseAng + sideSign * (0.48 + rng() * 0.62) + side * 0.08;
        const ex = nx + Math.cos(ang) * nLen;
        const ey = ny + Math.sin(ang) * nLen + nLen * droop * 0.18;

        // Depth-layered color: darker deep pine near stem, brighter cool-emerald outer needle tips
        const cPick = u * 0.65 + t * 0.35 + (rng() - 0.5) * 0.25;
        ctx.strokeStyle = cPick < 0.38 ? baseDark : cPick < 0.72 ? midGreen : tipGreen;
        ctx.lineWidth = Math.max(1.6, size * (0.008 + rng() * 0.007));
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }

      // Natural tufted snow cushions resting on upper needle surfaces (not solid flat white sheets!)
      if (snowAmt > 0.02 && rng() < 0.42 + snowAmt * 0.55) {
        const su = 0.22 + rng() * 0.52;
        const sx = cx + (bxEnd - cx) * su;
        const sy = by + (byEnd - by) * su - size * 0.012;
        const srX = size * (0.036 + rng() * 0.052) * (0.55 + snowAmt * 0.65);
        const srY = srX * (0.38 + rng() * 0.22);
        const grad = ctx.createRadialGradient(sx, sy - srY * 0.25, srY * 0.1, sx, sy, srX);
        grad.addColorStop(0.0, `rgba(244, 249, 255, ${0.72 + snowAmt * 0.24})`);
        grad.addColorStop(0.65, `rgba(210, 226, 242, ${0.58 + snowAmt * 0.26})`);
        grad.addColorStop(1.0, "rgba(195, 215, 236, 0.0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(sx, sy, srX, srY, (rng() - 0.5) * 0.35 + side * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 3. Feathery terminal tip tuft
  for (let k = 0; k < 22; k++) {
    const ang = Math.PI * 0.5 + (rng() - 0.5) * 1.35;
    const len = size * (0.05 + rng() * 0.075);
    ctx.strokeStyle = k % 3 === 0 ? tipGreen : midGreen;
    ctx.lineWidth = Math.max(1.5, size * 0.008);
    ctx.beginPath();
    ctx.moveTo(cx, tipY - size * 0.09);
    ctx.lineTo(cx + Math.cos(ang) * len, tipY - size * 0.09 + Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFullSpruceSilhouetteCell(ctx, ox, oy, size) {
  const rng = mulberry32(4207);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, size, size);
  ctx.clip();

  const cx = ox + size * 0.5;
  const baseY = oy + size * 0.96;
  const topY = oy + size * 0.06;
  const treeH = baseY - topY;

  // Tapered warm bark trunk (lower 72%, opaque solid anchor for Tier 1 trunk UVs)
  ctx.fillStyle = "#5a3d2b";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.048, baseY);
  ctx.lineTo(cx + size * 0.048, baseY);
  ctx.lineTo(cx + size * 0.014, baseY - treeH * 0.76);
  ctx.lineTo(cx - size * 0.014, baseY - treeH * 0.76);
  ctx.closePath();
  ctx.fill();

  // Solid lush inner crown silhouette core so distant mipmaps NEVER turn hollow or salt-and-pepper!
  const coreGrad = ctx.createLinearGradient(cx, topY, cx, baseY - treeH * 0.08);
  coreGrad.addColorStop(0.0, "#2f6e52");
  coreGrad.addColorStop(0.55, "#235740");
  coreGrad.addColorStop(1.0, "#19402f");
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  const coreSteps = 14;
  for (let i = 1; i <= coreSteps; i++) {
    const t = i / coreSteps;
    const hw = size * (0.37 * Math.pow(t, 0.74) + 0.03) * (i % 2 === 0 ? 1.05 : 0.78);
    ctx.lineTo(cx + hw, topY + t * treeH * 0.86);
  }
  ctx.lineTo(cx + size * 0.06, baseY - treeH * 0.10);
  ctx.lineTo(cx - size * 0.06, baseY - treeH * 0.10);
  for (let i = coreSteps; i >= 1; i--) {
    const t = i / coreSteps;
    const hw = size * (0.37 * Math.pow(t, 0.74) + 0.03) * (i % 2 === 0 ? 1.05 : 0.78);
    ctx.lineTo(cx - hw, topY + t * treeH * 0.86);
  }
  ctx.closePath();
  ctx.fill();

  // 16 organic jagged drooping needle tiers layered over the lush core for unmistakable spruce silhouette!
  const tiers = 16;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const ty = baseY - treeH * (0.14 + t * 0.84);
    const halfW = size * (0.42 * Math.pow(1.0 - t, 0.80) + 0.05) * (0.88 + rng() * 0.24);
    const droopH = size * (0.092 * (1.0 - t * 0.48));

    const sprays = Math.round(16 + (1.0 - t) * 20);
    for (let s = 0; s < sprays; s++) {
      const f = (s / Math.max(1, sprays - 1)) * 2 - 1;
      const sx = cx + f * halfW * (0.84 + rng() * 0.24);
      const sy = ty + Math.abs(f) * droopH * (0.72 + rng() * 0.42) + (rng() - 0.5) * size * 0.02;
      const needleLen = size * (0.044 + (1.0 - t) * 0.028) * (0.8 + rng() * 0.45);
      const ang = Math.PI * 0.5 + f * 0.82 + (rng() - 0.5) * 0.50;

      const darkBias = (1.0 - Math.abs(f)) * 0.42 + (1.0 - t) * 0.22;
      ctx.strokeStyle = darkBias > 0.46 ? "#1b4634" : darkBias > 0.22 ? "#255d45" : "#367859";
      ctx.lineWidth = Math.max(2.4, size * (0.017 + rng() * 0.010));
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx + f * halfW * 0.14, ty - size * 0.015);
      ctx.lineTo(sx + Math.cos(ang) * needleLen * 0.4, sy + Math.sin(ang) * needleLen * 0.5);
      ctx.stroke();
    }

    // Soft natural snow tufts resting on outer bough shoulders
    if (i > 1 && i % 2 === 0) {
      const puffs = 3 + Math.floor((1.0 - t) * 4);
      for (let p = 0; p < puffs; p++) {
        const pf = (rng() - 0.5) * 1.5;
        const px = cx + pf * halfW * 0.72;
        const py = ty + Math.abs(pf) * droopH * 0.42 - size * 0.008;
        const pr = size * (0.022 + (1.0 - t) * 0.016);
        ctx.fillStyle = "rgba(230, 241, 252, 0.68)";
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.5, pr * 0.62, pf * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

let cachedAtlas = null;

export function getAlpineConiferAtlas() {
  if (cachedAtlas) return cachedAtlas;
  const S = 1024;
  const half = S / 2;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, S, S);

  // (0,0) top-left canvas -> UV y in [0.5, 1.0] (rich lush Valais evergreen spruce)
  drawNeedleSprayCell(ctx, 0, 0, half, {
    seed: 1011,
    baseDark: "#1a4233",
    midGreen: "#265e46",
    tipGreen: "#397a5c",
    snowAmt: 0.24,
    droop: 0.46,
    widthRatio: 1.06,
  });

  // (1,0) top-right canvas -> snow-laden high-altitude spruce
  drawNeedleSprayCell(ctx, half, 0, half, {
    seed: 2029,
    baseDark: "#1b4537",
    midGreen: "#286451",
    tipGreen: "#3c8068",
    snowAmt: 0.85,
    droop: 0.54,
    widthRatio: 1.04,
  });

  // (0,1) bottom-left canvas -> warm olive-bronze alpine larch
  drawNeedleSprayCell(ctx, 0, half, half, {
    seed: 3037,
    baseDark: "#2d4c2c",
    midGreen: "#4a6f3f",
    tipGreen: "#718a4c",
    snowAmt: 0.14,
    droop: 0.34,
    widthRatio: 1.02,
  });

  // (1,1) bottom-right canvas -> UV x in [0.5, 1.0], y in [0.0, 0.5]
  drawFullSpruceSilhouetteCell(ctx, half, half, half);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedAtlas = tex;
  return tex;
}

/**
 * Shared botanical conifer material with alpha-cutout needles, crown-centered lighting wrap,
 * rooted wind sway, and matching alpha-tested MeshDepthMaterial for feathery shadows.
 */
export function createBotanicalConiferMaterial(keySuffix = "main") {
  const atlas = getAlpineConiferAtlas();
  const uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: FOREST_STYLE.windStrength * 0.72 },
  };

  const mat = new THREE.MeshStandardMaterial({
    map: atlas,
    vertexColors: true,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
    flatShading: false,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nuniform float uWindStrength;\nvarying float vConiferH;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vConiferH = transformed.y;
        float hNorm = clamp(transformed.y / 16.0, 0.0, 1.25);
        float bend = hNorm * hNorm * uWindStrength;
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3][0] * 0.045 + instanceMatrix[3][2] * 0.038;
        #else
          float phase = 0.0;
        #endif
        float gust = sin(uTime + phase) * 0.68 + sin(uTime * 1.9 + phase * 1.7) * 0.32;
        transformed.x += gust * bend;
        transformed.z += cos(uTime * 0.85 + phase) * bend * 0.48;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vConiferH;`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Rooted crown ambient occlusion: soft rich evergreen shadow inside, sunlit upper crown
        float crownAO = mix(0.74, 1.08, smoothstep(0.6, 12.0, vConiferH));
        diffuseColor.rgb *= crownAO;`
      );
  };
  mat.customProgramCacheKey = () => `crans-botanical-conifer-v1-${keySuffix}`;

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: atlas,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
  });

  return { mat, depthMat, uniforms, atlas };
}

// Helper: append a gently arched & drooping botanical needle-bough card
function pushBoughCard(pos, norm, uvs, col, idx, cfg) {
  const {
    cx, cy, cz,
    yaw, pitch,
    width, length,
    droopArch,
    uvRect, // [u0, v0, u1, v1]
    tintInner, tintOuter,
    crownCenterY,
  } = cfg;

  const [u0, v0, u1, v1] = uvRect;
  const hw = width * 0.5;
  const segsL = 2; // 2 segments along length gives graceful gravity droop curve!
  const vBase = pos.length / 3;

  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

  const cIn = new THREE.Color(tintInner);
  const cOut = new THREE.Color(tintOuter);
  const cTmp = new THREE.Color();

  for (let il = 0; il <= segsL; il++) {
    const fl = il / segsL; // 0 = trunk attachment, 1 = outer tip
    const localZ = fl * length;
    const archY = -droopArch * fl * fl * length;

    // Cross-arch lifts the midrib slightly relative to card edges so boughs feel 3D from every angle
    for (let iw = 0; iw < 3; iw++) {
      const fw = iw === 0 ? -1 : iw === 1 ? 0 : 1;
      const localX = fw * hw;
      const localY = archY - Math.abs(fw) * width * 0.14;

      // Pitch around X (tilt downward), then yaw around Y
      const py = localY * cosP - localZ * sinP;
      const pz = localY * sinP + localZ * cosP;
      const wx = cx + localX * cosY + pz * sinY;
      const wy = cy + py;
      const wz = cz - localX * sinY + pz * cosY;

      pos.push(wx, wy, wz);

      // Crown-centered spherical normal for smooth volumetric lighting wrap (no harsh crossing seam!)
      let nx = wx * 0.72;
      let ny = (wy - crownCenterY) * 0.58 + 0.52;
      let nz = wz * 0.72;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nLen, ny / nLen, nz / nLen);

      const u = u0 + (u1 - u0) * (iw * 0.5);
      // Cell tip is at bottom of canvas -> lower UV v (flipY=true)
      const v = v1 - (v1 - v0) * fl;
      uvs.push(u, v);

      cTmp.lerpColors(cIn, cOut, fl);
      col.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }

  for (let il = 0; il < segsL; il++) {
    const r0 = vBase + il * 3;
    const r1 = r0 + 3;
    idx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
    idx.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
  }
}

// Tapered bark trunk (mapped onto a warm brown pixel region inside cell 3? Better: vertex color + tiny solid alpha region)
function pushBarkTrunk(pos, norm, uvs, col, idx, rBot, rTop, height) {
  const segs = 5;
  const vBase = pos.length / 3;
  // Center of cell (1,1) base trunk is guaranteed opaque brown (u=0.75, v=0.05)
  const uSolid = 0.75;
  const vSolid = 0.05;
  const cBot = new THREE.Color(0x7a5c47);
  const cTop = new THREE.Color(0xa68368);

  for (let iy = 0; iy <= 1; iy++) {
    const r = iy === 0 ? rBot : rTop;
    const y = iy === 0 ? -0.4 : height;
    const c = iy === 0 ? cBot : cTop;
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      pos.push(nx * r, y, nz * r);
      norm.push(nx, 0.12, nz);
      uvs.push(uSolid, vSolid);
      col.push(c.r, c.g, c.b);
    }
  }
  const stride = segs + 1;
  for (let i = 0; i < segs; i++) {
    const a = vBase + i;
    const b = a + 1;
    const c = a + stride;
    const d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
}

const UV_SPRUCE = [0.01, 0.51, 0.49, 0.99];
const UV_SNOW_SPRUCE = [0.51, 0.51, 0.99, 0.99];
const UV_LARCH = [0.01, 0.01, 0.49, 0.49];
const UV_IMPOSTOR = [0.51, 0.01, 0.99, 0.49];

function finalizeGeo(pos, norm, uvs, col, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function buildBotanicalTreeTier1(species) {
  const pos = [], norm = [], uvs = [], col = [], idx = [];
  const rng = mulberry32(species === "pine" ? 313 : species === "larch" ? 517 : species === "snow_spruce" ? 719 : 109);

  const isPine = species === "pine";
  const isLarch = species === "larch";
  const isSnow = species === "snow_spruce";
  const uvRect = isSnow ? UV_SNOW_SPRUCE : isLarch ? UV_LARCH : UV_SPRUCE;

  const treeH = isPine ? 14.8 : isLarch ? 16.5 : isSnow ? 15.2 : 17.2;
  const baseWhorlY = isPine ? 4.2 : isSnow ? 2.4 : 2.5;
  const whorls = isPine ? 7 : 9;
  const maxReach = isPine ? 5.8 : isSnow ? 5.4 : isLarch ? 5.0 : 5.7;

  pushBarkTrunk(pos, norm, uvs, col, idx, 0.42, 0.10, treeH * 0.80);

  const crownCenterY = treeH * 0.48;
  const tInner = isSnow ? 0x9fb4c2 : isLarch ? 0xaab098 : 0x9eb4a8;
  const tOuter = isSnow ? 0xf2f7fc : isLarch ? 0xe0dac2 : 0xd6e8dc;

  for (let w = 0; w < whorls; w++) {
    const f = w / (whorls - 1);
    const wy = baseWhorlY + f * (treeH - baseWhorlY - 2.1);
    // Natural dense overlapping Alpine spruce silhouette (zero bare-stick vertical gaps!)
    const env = isPine
      ? Math.sin(Math.pow(f, 0.65) * Math.PI * 0.86 + 0.35) * (1.0 - f * 0.36)
      : Math.pow(1.0 - f * 0.86, 0.78);
    const reach = maxReach * Math.max(0.28, env);
    const branches = w >= whorls - 2 ? 5 : 6;
    const baseYaw = w * 1.18 + rng() * 0.5;

    for (let b = 0; b < branches; b++) {
      const yaw = baseYaw + (b / branches) * Math.PI * 2 + (rng() - 0.5) * 0.34;
      const pitch = isPine
        ? 0.08 + (1.0 - f) * 0.24 + (rng() - 0.5) * 0.08
        : 0.24 + (1.0 - f) * 0.34 + (rng() - 0.5) * 0.08;
      const len = reach * (0.88 + rng() * 0.24);
      const wid = len * (isPine ? 1.08 : 1.02);
      pushBoughCard(pos, norm, uvs, col, idx, {
        cx: 0,
        cy: wy + (rng() - 0.5) * 0.38,
        cz: 0,
        yaw,
        pitch,
        width: wid,
        length: len,
        droopArch: isPine ? 0.14 : 0.26,
        uvRect,
        tintInner: tInner,
        tintOuter: tOuter,
        crownCenterY,
      });
    }
  }

  // Authentic pointed Alpine spruce apex (uses upper tapered spire of silhouette cell — zero flat/mushroom tip!)
  const tipBaseY = treeH - 3.6;
  const tipTopY = treeH + 0.25;
  const tipHalfW = isPine ? 1.55 : 1.35;
  const cTip = new THREE.Color(isSnow ? 0xedf4fa : isLarch ? 0xd0d0ad : 0xcadfd2);
  for (const ry of [0.25, Math.PI * 0.5 + 0.25]) {
    const vBase = pos.length / 3;
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    const pts = [
      [-tipHalfW, tipBaseY, 0.60, 0.30],
      [tipHalfW, tipBaseY, 0.90, 0.30],
      [-tipHalfW, tipTopY, 0.60, 0.49],
      [tipHalfW, tipTopY, 0.90, 0.49],
    ];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, u, v] = pts[i];
      const wx = lx * cosY, wz = -lx * sinY;
      pos.push(wx, ly, wz);
      let nx = wx * 0.55, ny = 0.78, nz = wz * 0.55;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uvs.push(u, v);
      col.push(cTip.r, cTip.g, cTip.b);
    }
    idx.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2);
  }

  return finalizeGeo(pos, norm, uvs, col, idx);
}

export function buildBotanicalTreeTier2(species) {
  const pos = [], norm = [], uvs = [], col = [], idx = [];
  const isPine = species === "pine";
  const isLarch = species === "larch";
  const isSnow = species === "snow_spruce";
  const uvRect = isSnow ? UV_SNOW_SPRUCE : isLarch ? UV_LARCH : UV_SPRUCE;
  const treeH = isPine ? 14.5 : isLarch ? 16.0 : isSnow ? 15.0 : 16.8;
  const crownCenterY = treeH * 0.48;
  const tInner = isSnow ? 0x9ab0be : isLarch ? 0xa3a490 : 0x96a89f;
  const tOuter = isSnow ? 0xf2f7fc : isLarch ? 0xdcd5bd : 0xcde0d4;

  // Crossed full-silhouette cards + 2 angled mid-crown bough fans for convincing 3D volume at 500-2400 m!
  const mkVerticalFin = (rotY, w, h, yCenter) => {
    const vBase = pos.length / 3;
    const hw = w * 0.5;
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const corners = [
      [-hw, yCenter - h * 0.5, UV_IMPOSTOR[0], UV_IMPOSTOR[1]],
      [hw, yCenter - h * 0.5, UV_IMPOSTOR[2], UV_IMPOSTOR[1]],
      [-hw, yCenter + h * 0.5, UV_IMPOSTOR[0], UV_IMPOSTOR[3]],
      [hw, yCenter + h * 0.5, UV_IMPOSTOR[2], UV_IMPOSTOR[3]],
    ];
    const cTint = new THREE.Color(isSnow ? 0xeaf2f8 : isLarch ? 0xcfd0a8 : 0xd0e2d6);
    for (let i = 0; i < 4; i++) {
      const [lx, ly, u, v] = corners[i];
      const wx = lx * cosY;
      const wz = -lx * sinY;
      pos.push(wx, ly, wz);
      let nx = wx * 0.65, ny = (ly - crownCenterY) * 0.5 + 0.55, nz = wz * 0.65;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uvs.push(u, v);
      col.push(cTint.r, cTint.g, cTint.b);
    }
    idx.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2);
  };

  const wFull = isPine ? 11.4 : isLarch ? 9.6 : 10.6;
  mkVerticalFin(0.0, wFull, treeH, treeH * 0.5);
  mkVerticalFin(Math.PI * 0.33, wFull * 0.96, treeH * 0.98, treeH * 0.49);
  mkVerticalFin(Math.PI * 0.66, wFull * 0.98, treeH * 0.97, treeH * 0.48);

  // Add 1 angled lower snow-catching whorl cap so overhead Orbit/Aerial views read full lush canopies!
  for (let b = 0; b < 3; b++) {
    pushBoughCard(pos, norm, uvs, col, idx, {
      cx: 0, cy: treeH * 0.44, cz: 0,
      yaw: b * (Math.PI * 2 / 3) + 0.4,
      pitch: 0.24,
      width: 5.2,
      length: 5.4,
      droopArch: 0.16,
      uvRect,
      tintInner: tInner,
      tintOuter: tOuter,
      crownCenterY,
    });
  }

  return finalizeGeo(pos, norm, uvs, col, idx);
}

export function buildBotanicalTreeImpostor(species) {
  const pos = [], norm = [], uvs = [], col = [], idx = [];
  const isPine = species === "pine";
  const isLarch = species === "larch";
  const isSnow = species === "snow_spruce";
  const treeH = isPine ? 14.2 : isLarch ? 15.8 : isSnow ? 14.8 : 16.5;
  const wFull = isPine ? 11.6 : isLarch ? 9.6 : 10.8;
  const cTint = new THREE.Color(isSnow ? 0xeef5fc : isLarch ? 0xc8c8a2 : 0xc6dbd0);

  const mkFin = (rotY) => {
    const vBase = pos.length / 3;
    const hw = wFull * 0.5;
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const pts = [
      [-hw, 0, UV_IMPOSTOR[0], UV_IMPOSTOR[1]],
      [hw, 0, UV_IMPOSTOR[2], UV_IMPOSTOR[1]],
      [-hw, treeH, UV_IMPOSTOR[0], UV_IMPOSTOR[3]],
      [hw, treeH, UV_IMPOSTOR[2], UV_IMPOSTOR[3]],
    ];
    for (let i = 0; i < 4; i++) {
      const [lx, ly, u, v] = pts[i];
      const wx = lx * cosY, wz = -lx * sinY;
      pos.push(wx, ly, wz);
      let nx = wx * 0.5, ny = 0.72, nz = wz * 0.5;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uvs.push(u, v);
      col.push(cTint.r, cTint.g, cTint.b);
    }
    idx.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2);
  };

  // 2 crossed alpha-cutout full-tree silhouettes (4 tris total — matches Tier 1/2 color & shape!)
  mkFin(0.0);
  mkFin(Math.PI * 0.5);
  return finalizeGeo(pos, norm, uvs, col, idx);
}

/**
 * Faceted Jointed Valais Gneiss Rock Outcrop Builder (6 distinct geological archetypes).
 * Slices geometry along inclined fracture planes & bedding ledges to create crisp
 * architectural rock planes that catch raking Noon & Golden Hour sunlight cleanly.
 */
export function buildFacetedRockGeo(variant = 0) {
  const idx = ((variant % 6) + 6) % 6;
  const rng = mulberry32(9001 + idx * 773);

  // Build 11 random inclined fracture planes mimicking alpine gneiss cleavage + horizontal bedding
  const planes = [];
  // Top bedding shelf (slightly tilted)
  planes.push({ nx: (rng() - 0.5) * 0.25, ny: 1.0, nz: (rng() - 0.5) * 0.25, d: idx === 3 ? 0.52 : idx === 2 ? 0.85 : 0.68 });
  // Deep buried flat bottom so zero floating on steep slopes
  planes.push({ nx: 0, ny: -1.0, nz: 0, d: 0.72 });
  // Steep dihedral side fractures
  const sides = idx === 4 ? 7 : 6;
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const tilt = 0.18 + rng() * 0.38;
    const ny = tilt * (rng() < 0.65 ? 1 : -0.35);
    const len = Math.hypot(Math.cos(ang), ny, Math.sin(ang));
    planes.push({
      nx: Math.cos(ang) / len,
      ny: ny / len,
      nz: Math.sin(ang) / len,
      d: 0.64 + rng() * 0.36,
    });
  }

  // Scale profile per archetype: slab, angular buttress, tall pinnacle, low ridge shelf, scree block, boulder
  const profiles = [
    [7.4, 4.4, 5.4],
    [8.8, 3.9, 4.5],
    [5.8, 6.2, 4.8],
    [9.4, 2.8, 6.0],
    [5.2, 3.6, 4.2],
    [4.4, 3.8, 4.0],
  ];
  const [sx, sy, sz] = profiles[idx];

  const base = new THREE.IcosahedronGeometry(1.45, 2);
  const p = base.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Project outward-facing vertices cleanly onto the inner envelope of cleavage half-spaces
    for (let k = 0; k < planes.length; k++) {
      const pl = planes[k];
      const dot = x * pl.nx + y * pl.ny + z * pl.nz;
      if (dot > pl.d) {
        const push = dot - pl.d;
        x -= pl.nx * push;
        y -= pl.ny * push;
        z -= pl.nz * push;
      }
    }
    // Subtle stepped bedding notch for Valais strata feel
    const strata = Math.sin(y * 7.5 + idx) * 0.045;
    p.setXYZ(i, (x + strata) * sx, (y + 0.35) * sy, (z - strata * 0.6) * sz);
  }

  // Convert to non-indexed so every cleaved dihedral face computes crisp flat-facet rock normals!
  const nonIdx = base.index ? base.toNonIndexed() : base;
  if (nonIdx !== base) base.dispose();
  nonIdx.computeVertexNormals();
  nonIdx.computeBoundingSphere();
  return nonIdx;
}
