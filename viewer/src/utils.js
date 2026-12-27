import * as THREE from "three";

/**
 * Shared math, noise, polyline LUT, and GPU texture utilities.
 * Eliminates duplicated helpers across terrain, horizon, lifts, and environment modules.
 */

export function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function valueNoise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a * (1 - ux) * (1 - uz) + b * ux * (1 - uz) + c * (1 - ux) * uz + d * ux * uz;
}

export function buildPolylineLut(points) {
  const cum = [0];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dy = points[i + 1][1] - points[i][1];
    const dz = points[i + 1][2] - points[i][2];
    total += Math.sqrt(dx * dx + dy * dy + dz * dz);
    cum.push(total);
  }
  return { points, cum, total };
}

export function samplePolyline(lut, dist, outPos, outDir) {
  const d = Math.min(Math.max(dist, 0), lut.total);
  const { points, cum } = lut;
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] < d) lo = mid + 1;
    else hi = mid;
  }
  const segLen = Math.max(cum[lo + 1] - cum[lo], 1e-6);
  const t = (d - cum[lo]) / segLen;
  const a = points[lo];
  const b = points[lo + 1];
  outPos.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  outDir.set(b[0] - a[0], 0, b[2] - a[2]).normalize();
}

let sharedNoiseTex = null;

/**
 * Tileable 256x256 RGBA hardware-filtered noise texture for ultra-fast GPU shaders:
 * - R: Smooth periodic value noise (replaces expensive procedural valueNoise in GLSL)
 * - G: Sharp periodic ridged noise (1 - |2n - 1|)^2 for alpine granite cracks & facets
 * - B: Higher-frequency periodic micro-grain
 * - A: High-frequency white hash for snow crystal sparkle
 */
export function getSharedNoiseTexture() {
  if (sharedNoiseTex) return sharedNoiseTex;

  const size = 256;
  const data = new Uint8Array(size * size * 4);

  function gradDot(ix, iy, fx, fy, period, seed) {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    const ang = hash2(wx * 1.37 + seed, wy * 2.11 - seed * 0.67) * Math.PI * 2.0;
    return Math.cos(ang) * fx + Math.sin(ang) * fy;
  }

  function periodicGrad(px, py, period, seed) {
    const gx = (px / size) * period;
    const gy = (py / size) * period;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
    const uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
    const n00 = gradDot(ix, iy, fx, fy, period, seed);
    const n10 = gradDot(ix + 1, iy, fx - 1.0, fy, period, seed);
    const n01 = gradDot(ix, iy + 1, fx, fy - 1.0, period, seed);
    const n11 = gradDot(ix + 1, iy + 1, fx - 1.0, fy - 1.0, period, seed);
    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return Math.min(Math.max(0.5 + 0.68 * (nx0 + (nx1 - nx0) * uy), 0.0), 1.0);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = periodicGrad(x, y, 8, 1.3);
      const n2 = periodicGrad(x, y, 16, 7.9);
      const n3 = periodicGrad(x, y, 32, 15.7);
      const nSmooth = Math.min(Math.max(n1 * 0.52 + n2 * 0.32 + n3 * 0.16, 0.0), 1.0);
      const r0 = 1.0 - Math.abs(n2 * 2.0 - 1.0);
      const r1 = 1.0 - Math.abs(n3 * 2.0 - 1.0);
      const ridged = Math.min(Math.max(r0 * r0 * 0.62 + r1 * r1 * 0.38, 0.0), 1.0);
      const fine = periodicGrad(x, y, 48, 29.4);
      const sparkle = hash2(x * 1.37 + 11.1, y * 1.93 + 5.7);

      data[idx] = Math.round(nSmooth * 255);
      data[idx + 1] = Math.round(ridged * 255);
      data[idx + 2] = Math.round(fine * 255);
      data[idx + 3] = Math.round(sparkle * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;

  sharedNoiseTex = tex;
  return tex;
}

let sharedRockTex = null;
let sharedRockNormalTex = null;

function buildAlpineRockMaps() {
  if (sharedRockTex && sharedRockNormalTex) return;

  const size = 512;
  const albedoData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const heightBuf = new Float32Array(size * size);
  const crackBuf = new Float32Array(size * size);

  // C2-continuous periodic 2D gradient noise (zero boxy value-noise crosshatch, 100% seamless wrap!)
  function gradDot(ix, iy, fx, fy, period, seed) {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    const ang = hash2(wx * 1.31 + seed, wy * 1.97 - seed * 0.73) * Math.PI * 2.0;
    return Math.cos(ang) * fx + Math.sin(ang) * fy;
  }

  function periodicGradNoise(u, v, period, seed) {
    const gx = u * period;
    const gy = v * period;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
    const uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
    const n00 = gradDot(ix, iy, fx, fy, period, seed);
    const n10 = gradDot(ix + 1, iy, fx - 1.0, fy, period, seed);
    const n01 = gradDot(ix, iy + 1, fx, fy - 1.0, period, seed);
    const n11 = gradDot(ix + 1, iy + 1, fx - 1.0, fy - 1.0, period, seed);
    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return 0.5 + 0.68 * (nx0 + (nx1 - nx0) * uy);
  }

  function periodicFbm(u, v, basePeriod, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let p = basePeriod;
    for (let i = 0; i < octaves; i++) {
      sum += periodicGradNoise(u, v, p, seed + i * 23.4) * amp;
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return Math.min(Math.max(sum / norm, 0.0), 1.0);
  }

  // Periodic Worley F2-F1 rock fracture plates (chiseled angular blocks & dihedral cracks!)
  function makeCellPoints(period, seed) {
    const pts = new Float32Array(period * period * 2);
    for (let cy = 0; cy < period; cy++) {
      for (let cx = 0; cx < period; cx++) {
        const idx = (cy * period + cx) * 2;
        pts[idx] = cx + 0.14 + hash2(cx + seed, cy * 1.3 + seed) * 0.72;
        pts[idx + 1] = cy + 0.14 + hash2(cx * 1.7 - seed, cy + seed * 2.1) * 0.72;
      }
    }
    return pts;
  }

  const cellsMacro = makeCellPoints(6, 17.3);
  const cellsMed = makeCellPoints(13, 53.9);

  function sampleWorleyPlates(u, v, period, pts) {
    const gx = ((u % 1.0) + 1.0) % 1.0 * period;
    const gy = ((v % 1.0) + 1.0) % 1.0 * period;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let d1 = 99.0;
    let d2 = 99.0;
    let cellId = 0.5;
    for (let dy = -1; dy <= 1; dy++) {
      const cy = ((iy + dy) % period + period) % period;
      const offY = (iy + dy - cy);
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ((ix + dx) % period + period) % period;
        const offX = (ix + dx - cx);
        const pIdx = (cy * period + cx) * 2;
        const px = pts[pIdx] + offX;
        const py = pts[pIdx + 1] + offY;
        // Slightly hexagonal/chiseled metric (blends Euclidean + Manhattan subtly for angular rock joints)
        const adx = Math.abs(gx - px);
        const ady = Math.abs(gy - py);
        const d = Math.hypot(adx, ady) * 0.82 + Math.max(adx, ady) * 0.24;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          cellId = hash2(cx * 3.7 + period, cy * 5.1 - period);
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    const edge = Math.min(Math.max((d2 - d1) * 1.65, 0.0), 1.0);
    return { edge, cellId };
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // 100% periodic domain warp (periodic functions of u, v preserve exact 0..1 wrap!)
      const warpX = (periodicFbm(u, v, 3, 3, 4.7) - 0.5) * 0.14;
      const warpY = (periodicFbm(u, v, 3, 3, 19.3) - 0.5) * 0.12;
      const wu = u + warpX;
      const wv = v + warpY;

      // Exact integer-harmonic dipping Valais limestone/gneiss strata (5*v + 1*u is 100% tile-periodic!)
      // C1-continuous stepped cliff profile: 74% steep chiseled rock riser + 26% broad inward-stepping upward snow shelf
      const strataPhase = (5.0 * v + 1.0 * u) + (periodicFbm(u, v, 5, 3, 37.1) - 0.5) * 0.82;
      const sFrac = strataPhase - Math.floor(strataPhase);
      let strataBench;
      if (sFrac < 0.74) {
        const t = sFrac / 0.74;
        const st = t * t * (3.0 - 2.0 * t);
        strataBench = 0.12 + 0.78 * (0.28 * t + 0.72 * st);
      } else {
        const t = (sFrac - 0.74) / 0.26;
        const st = t * t * (3.0 - 2.0 * t);
        strataBench = 0.90 - 0.78 * st;
      }

      // Secondary finer bedding planes (11*v + 2*u — also exact integer harmonic & C1-continuous!)
      const finePhase = (11.0 * v + 2.0 * u) + (periodicFbm(u, v, 10, 2, 61.9) - 0.5) * 0.52;
      const fFrac = finePhase - Math.floor(finePhase);
      let fineBench;
      if (fFrac < 0.72) {
        const t = fFrac / 0.72;
        fineBench = 0.15 + 0.70 * (t * t * (3.0 - 2.0 * t));
      } else {
        const t = (fFrac - 0.72) / 0.28;
        fineBench = 0.85 - 0.70 * (t * t * (3.0 - 2.0 * t));
      }

      // Chiseled angular rock blocks & directional alpine dihedral clefts (ZERO closed Voronoi honeycomb rings!)
      const wMacro = sampleWorleyPlates(wu, wv, 6, cellsMacro);
      const wMed = sampleWorleyPlates(wu + 0.17, wv + 0.31, 13, cellsMed);

      // Directional steep dihedral clefts & sheared strata joints (open geological fractures, not closed polygons)
      const cleftN1 = periodicFbm(u + warpX * 0.6, v * 0.5, 6, 3, 88.3);
      const cleftN2 = periodicFbm(u * 1.0 - warpY * 0.5, v * 1.0, 11, 2, 104.7);
      const vertCleft = Math.pow(Math.max(0.0, 1.0 - Math.abs(cleftN1 * 2.0 - 1.0)), 3.2);
      const diagJoint = Math.pow(Math.max(0.0, 1.0 - Math.abs(cleftN2 * 2.0 - 1.0)), 3.6);
      // Local bedding-step shadow crease right under each strata shelf
      const beddingCrease = Math.exp(-Math.pow((sFrac - 0.75) / 0.055, 2.0)) * 0.65;
      const crack = Math.min(1.0, vertCleft * 0.62 + diagJoint * 0.34 + beddingCrease * 0.45);

      const micro = periodicFbm(u, v, 28, 2, 131.7);
      // Subtle stepped block elevation offset without dark polygon outlines
      const blockStep = (wMacro.cellId - 0.5) * 0.13 + (wMed.cellId - 0.5) * 0.08;

      let h =
        0.20 +
        strataBench * 0.38 +
        fineBench * 0.18 +
        blockStep +
        (micro - 0.5) * 0.11 -
        crack * 0.34;
      h = Math.min(Math.max(h, 0.0), 1.0);

      const pIdx = y * size + x;
      heightBuf[pIdx] = h;
      crackBuf[pIdx] = crack;

      // Handcrafted Valais mineral albedo: cool blue-slate clefts + warm weathered limestone/gneiss faces
      const mineralWarm = periodicFbm(u, v, 4, 3, 211.4);
      const ironOchre = Math.max(0.0, mineralWarm - 0.45) * 0.28 + (wMacro.cellId - 0.5) * 0.04;
      const ao = (1.0 - crack * 0.56) * (0.70 + 0.30 * strataBench);

      const r = (0.17 + h * 0.38 + ironOchre * 0.92) * ao;
      const g = (0.19 + h * 0.37 + ironOchre * 0.58) * ao;
      const b = (0.24 + h * 0.36 - ironOchre * 0.16) * ao;

      const idx = pIdx * 4;
      albedoData[idx] = Math.round(Math.min(Math.max(r, 0), 1) * 255);
      albedoData[idx + 1] = Math.round(Math.min(Math.max(g, 0), 1) * 255);
      albedoData[idx + 2] = Math.round(Math.min(Math.max(b, 0), 1) * 255);
      albedoData[idx + 3] = Math.round(h * 255);
    }
  }

  // Bake wrapped hardware-mipmappable Normal + Cavity AO + Strata Ledge texture
  const bumpStrength = 3.4;
  for (let y = 0; y < size; y++) {
    const ym1 = ((y - 1 + size) % size) * size;
    const yp1 = ((y + 1) % size) * size;
    const ym3 = ((y - 3 + size) % size) * size;
    const yp3 = ((y + 3) % size) * size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1 + size) % size;
      const xp1 = (x + 1) % size;
      const xm3 = (x - 3 + size) % size;
      const xp3 = (x + 3) % size;

      const hC = heightBuf[row + x];
      const dhduFine = heightBuf[row + xp1] - heightBuf[row + xm1];
      const dhdvFine = heightBuf[yp1 + x] - heightBuf[ym1 + x];
      const dhduBroad = (heightBuf[row + xp3] - heightBuf[row + xm3]) * 0.45;
      const dhdvBroad = (heightBuf[yp3 + x] - heightBuf[ym3 + x]) * 0.45;

      const dx = -(dhduFine * 0.65 + dhduBroad * 0.35) * bumpStrength;
      const dy = -(dhdvFine * 0.65 + dhdvBroad * 0.35) * bumpStrength;
      const invLen = 1.0 / Math.hypot(dx, dy, 1.0);
      const nx = dx * invLen;
      const ny = dy * invLen;

      // Multi-tap ambient cavity occlusion + upward-facing rock shelf snow-catch mask
      const avgNeighbors =
        (heightBuf[row + xm3] + heightBuf[row + xp3] + heightBuf[ym3 + x] + heightBuf[yp3 + x]) * 0.25;
      const cavity = Math.min(Math.max(0.76 + (hC - avgNeighbors) * 1.65 - crackBuf[row + x] * 0.55, 0.12), 1.0);
      // Shelf mask: high where strata bench faces upward (ny > 0 in v-up convention) and outside deep cracks
      const shelf = Math.min(Math.max((0.52 + ny * 0.95) * (1.0 - crackBuf[row + x] * 0.85), 0.0), 1.0);

      const idx = (row + x) * 4;
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round(cavity * 255);
      normalData[idx + 3] = Math.round(shelf * 255);
    }
  }

  function makeDataTex(arr) {
    const tex = new THREE.DataTexture(arr, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  sharedRockTex = makeDataTex(albedoData);
  sharedRockNormalTex = makeDataTex(normalData);
}

/**
 * Tileable 512x512 RGBA Chiseled Valais Limestone & Gneiss Albedo + Height Texture (100% seamless).
 */
export function getAlpineRockTexture() {
  buildAlpineRockMaps();
  return sharedRockTex;
}

/**
 * Tileable 512x512 RGBA Hardware-Mipmapped Rock Normal (RG), Cavity AO (B), & Snow-Ledge Mask (A).
 */
export function getAlpineRockNormalTexture() {
  buildAlpineRockMaps();
  return sharedRockNormalTex;
}

let sharedConiferTex = null;

/**
 * Stylized 256x256 Painted Alpine Pine-Needle & Frosted Frond Texture.
 * Multiplies cleanly with vertexColors on spruce & larch cones (0 extra tris / 0 extra draw calls).
 */
export function getConiferTexture() {
  if (sharedConiferTex) return sharedConiferTex;

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  // Clean neutral-bright base so vertexColors drive emerald pine vs. bright snow caps cleanly
  ctx.fillStyle = "#d8e0dc";
  ctx.fillRect(0, 0, size, size);

  // Layered downward-hanging pine bough & needle strokes
  for (let row = 0; row < 18; row++) {
    const yBase = (row / 18) * size;
    const count = 22;
    for (let i = 0; i < count; i++) {
      const x = ((i + (row % 2) * 0.5) / count) * size;
      const shade = hash2(i * 2.7 + row * 5.1, row * 3.3);
      const lum = Math.round(165 + shade * 78);
      ctx.strokeStyle = `rgb(${lum - 10}, ${lum}, ${lum - 4})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x, yBase);
      ctx.lineTo(x - 6 - shade * 5, yBase + 15 + shade * 6);
      ctx.moveTo(x, yBase);
      ctx.lineTo(x + 6 + shade * 5, yBase + 15 + shade * 6);
      ctx.stroke();

      // Subtle shadowed needle crevice underneath each tuft
      ctx.fillStyle = "rgba(28, 42, 36, 0.22)";
      ctx.fillRect(x - 4, yBase + 12, 8, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  sharedConiferTex = tex;
  return tex;
}

let sharedArchTextures = null;

/**
 * Tileable Architectural PBR Texture Atlas Set (512x512, zero external downloads):
 * - concrete: Swiss board-formed architectural concrete (Cry d'Er / Les Violettes / Chetzeron)
 * - timber: Warm weathered Valais larch horizontal planking with plank grooves & wood grain
 * - metalRoof: Standing-seam anthracite alpine roofing with subtle frost along ribs
 * - glassWall: Gridded alpine panoramic glass curtain wall with aluminum mullions & warm interior depth
 */
export function getArchitecturalTextures() {
  if (sharedArchTextures) return sharedArchTextures;

  function makeCanvasTex(size, drawFn, repeatX = 1, repeatY = 1, isSrgb = true) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    drawFn(ctx, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  // 1. Board-Formed Architectural Alpine Concrete (Cry d'Er / Les Violettes)
  const concrete = makeCanvasTex(512, (ctx, s) => {
    ctx.fillStyle = "#8a9098";
    ctx.fillRect(0, 0, s, s);
    // Horizontal formwork planks
    const rows = 16;
    const rh = s / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const v = Math.round(126 + hash2(r * 3.1, 7.2) * 24);
      ctx.fillStyle = `rgb(${v}, ${v + 3}, ${v + 7})`;
      ctx.fillRect(0, y, s, rh);
      // Subtle dark formwork seam
      ctx.fillStyle = "rgba(38, 43, 50, 0.34)";
      ctx.fillRect(0, y, s, 2);
      // Subtle frost/light edge below seam
      ctx.fillStyle = "rgba(235, 242, 250, 0.14)";
      ctx.fillRect(0, y + 2, s, 1.5);
      // Formwork tie-rod holes
      for (let c = 0; c < 4; c++) {
        const tx = ((c + 0.5) / 4) * s;
        ctx.fillStyle = "rgba(42, 47, 54, 0.45)";
        ctx.beginPath();
        ctx.arc(tx, y + rh * 0.5, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Fine weathered mineral grain
    for (let i = 0; i < 3200; i++) {
      const x = hash2(i * 1.7, 3.1) * s;
      const y = hash2(i * 2.9, 9.7) * s;
      const a = 0.04 + hash2(i * 5.3, 1.9) * 0.08;
      ctx.fillStyle = hash2(i * 7.1, 4.3) > 0.5 ? `rgba(240,246,252,${a})` : `rgba(30,36,44,${a})`;
      ctx.fillRect(x, y, 3, 2);
    }
  });

  // 2. Weathered Valais Larch Timber Planks (Cozy alpine restaurants & chalets)
  const timber = makeCanvasTex(512, (ctx, s) => {
    ctx.fillStyle = "#8a6648";
    ctx.fillRect(0, 0, s, s);
    const planks = 18;
    const ph = s / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      const tone = hash2(p * 4.3, 2.7);
      const r = Math.round(118 + tone * 38);
      const g = Math.round(86 + tone * 30);
      const b = Math.round(58 + tone * 22);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, y, s, ph);
      // Wood grain horizontal fibers
      for (let f = 0; f < 6; f++) {
        const fy = y + 3 + (f / 6) * (ph - 5);
        ctx.fillStyle = f % 2 === 0 ? "rgba(52, 34, 20, 0.14)" : "rgba(215, 178, 138, 0.10)";
        ctx.fillRect(0, fy, s, 1.4);
      }
      // Deep plank bevel groove
      ctx.fillStyle = "rgba(32, 20, 12, 0.52)";
      ctx.fillRect(0, y, s, 2.2);
      // Occasional vertical end-joint
      const jx = hash2(p * 8.9, 5.1) * s;
      ctx.fillStyle = "rgba(32, 20, 12, 0.35)";
      ctx.fillRect(jx, y, 2, ph);
    }
  });

  // 3. Standing-Seam Charcoal Alpine Metal Roof with Frost Dusting
  const metalRoof = makeCanvasTex(512, (ctx, s) => {
    ctx.fillStyle = "#313842";
    ctx.fillRect(0, 0, s, s);
    const seams = 16;
    const sw = s / seams;
    for (let i = 0; i < seams; i++) {
      const x = i * sw;
      const shade = Math.round(45 + hash2(i * 3.7, 1.9) * 14);
      ctx.fillStyle = `rgb(${shade}, ${shade + 6}, ${shade + 13})`;
      ctx.fillRect(x, 0, sw, s);
      // Raised standing seam rib (dark shadow + pale frost highlight)
      ctx.fillStyle = "rgba(15, 19, 24, 0.65)";
      ctx.fillRect(x, 0, 3, s);
      ctx.fillStyle = "rgba(220, 232, 245, 0.28)";
      ctx.fillRect(x + 3, 0, 2, s);
    }
  });

  // 4. Panoramic Alpine Glass Curtain Wall (Cry d'Er & Les Violettes)
  const glassWall = makeCanvasTex(512, (ctx, s) => {
    // Cool alpine sky-reflective glass gradient
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, "#5e7d9b");
    grad.addColorStop(0.55, "#3a546e");
    grad.addColorStop(1, "#2a3e52");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Subtle interior warm room depth behind panes
    const cols = 4;
    const rows = 3;
    const cw = s / cols;
    const rh = s / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = hash2(c * 5.3 + r * 2.1, r * 7.7);
        if (lit > 0.25) {
          const rg = ctx.createRadialGradient(
            c * cw + cw * 0.5,
            r * rh + rh * 0.62,
            8,
            c * cw + cw * 0.5,
            r * rh + rh * 0.62,
            cw * 0.72
          );
          rg.addColorStop(0, `rgba(255, 220, 152, ${0.42 + lit * 0.35})`);
          rg.addColorStop(1, "rgba(255, 196, 110, 0.0)");
          ctx.fillStyle = rg;
          ctx.fillRect(c * cw, r * rh, cw, rh);
        }
        // Subtle diagonal sky reflection glint on glass
        ctx.fillStyle = "rgba(220, 238, 255, 0.10)";
        ctx.beginPath();
        ctx.moveTo(c * cw + 6, r * rh + 6);
        ctx.lineTo(c * cw + cw * 0.55, r * rh + 6);
        ctx.lineTo(c * cw + 6, r * rh + rh * 0.65);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Crisp brushed aluminum curtain-wall mullions
    ctx.fillStyle = "#b4bec8";
    for (let c = 0; c <= cols; c++) ctx.fillRect(c * cw - 4, 0, 8, s);
    for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * rh - 5, s, 10);
    // Thin inner shadow beside mullions
    ctx.fillStyle = "rgba(18, 24, 32, 0.45)";
    for (let c = 0; c < cols; c++) ctx.fillRect(c * cw + 4, 0, 2, s);
    for (let r = 0; r < rows; r++) ctx.fillRect(0, r * rh + 5, s, 2);
  });

  sharedArchTextures = { concrete, timber, metalRoof, glassWall };
  return sharedArchTextures;
}

let sharedSnowDetailTex = null;

/**
 * Tileable 512x512 RGBA Wind-Sculpted Snow Pillows, Soft Drifts & Pre-Baked Normal Gradients:
 * - R: C2-smooth organic wind-sculpted sastrugi & asymmetric snow-pillow heightfield
 * - G: Broad soft snowdrift cushion heightfield (drives medium-scale snow relief out to 3.8 km)
 * - B & A: Pre-baked wrapped X & Y normal gradients (0.5 = flat) so 1 RGBA fetch yields 3D normals!
 */
export function getSnowDetailTexture() {
  if (sharedSnowDetailTex) return sharedSnowDetailTex;

  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const sastrugiBuf = new Float32Array(size * size);
  const cushionBuf = new Float32Array(size * size);

  function gradDot(ix, iy, fx, fy, period, seed) {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    const ang = hash2(wx * 1.73 + seed, wy * 2.19 - seed * 0.61) * Math.PI * 2.0;
    return Math.cos(ang) * fx + Math.sin(ang) * fy;
  }

  function periodicGrad(px, py, periodX, periodY, seed) {
    const gx = (px / size) * periodX;
    const gy = (py / size) * periodY;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
    const uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
    const wrapDot = (cx, cy, ox, oy) => {
      const wx = ((cx % periodX) + periodX) % periodX;
      const wy = ((cy % periodY) + periodY) % periodY;
      const ang = hash2(wx * 1.73 + seed, wy * 2.19 - seed * 0.61) * Math.PI * 2.0;
      return Math.cos(ang) * ox + Math.sin(ang) * oy;
    };
    const n00 = wrapDot(ix, iy, fx, fy);
    const n10 = wrapDot(ix + 1, iy, fx - 1.0, fy);
    const n01 = wrapDot(ix, iy + 1, fx, fy - 1.0);
    const n11 = wrapDot(ix + 1, iy + 1, fx - 1.0, fy - 1.0);
    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return Math.min(Math.max(0.5 + 0.68 * (nx0 + (nx1 - nx0) * uy), 0.0), 1.0);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Anisotropic wind-swept sastrugi dunes (elongated along X, softly warped, zero regular sine stripes)
      const wx = x + (periodicGrad(x, y, 4, 4, 3.1) - 0.5) * 46.0;
      const wy = y + (periodicGrad(x, y, 4, 4, 14.9) - 0.5) * 34.0;
      const s1 = periodicGrad(wx, wy, 6, 14, 21.7);
      const s2 = periodicGrad(wx, wy, 12, 28, 43.3);
      const s3 = periodicGrad(x, y, 32, 48, 67.9);
      // Softly rounded pillow crests (1 - |2s - 1|^1.5) for natural wind-drifted snow dunes
      const dune = 1.0 - Math.pow(Math.abs(s1 * 2.0 - 1.0), 1.45);
      const sastrugi = Math.min(Math.max(dune * 0.48 + s2 * 0.34 + s3 * 0.18, 0.0), 1.0);

      // Broad, pillowy medium-scale snowdrift cushions + fine powder grain
      const c1 = periodicGrad(x, y, 5, 5, 91.3);
      const c2 = periodicGrad(x, y, 10, 10, 113.7);
      const c3 = periodicGrad(x, y, 24, 24, 149.1);
      const cushion = Math.min(Math.max(c1 * 0.52 + c2 * 0.32 + c3 * 0.16, 0.0), 1.0);

      const pIdx = y * size + x;
      sastrugiBuf[pIdx] = sastrugi;
      cushionBuf[pIdx] = cushion;
    }
  }

  for (let y = 0; y < size; y++) {
    const ym2 = ((y - 2 + size) % size) * size;
    const yp2 = ((y + 2) % size) * size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const xm2 = (x - 2 + size) % size;
      const xp2 = (x + 2) % size;
      const hL = cushionBuf[row + xm2] * 0.72 + sastrugiBuf[row + xm2] * 0.28;
      const hR = cushionBuf[row + xp2] * 0.72 + sastrugiBuf[row + xp2] * 0.28;
      const hD = cushionBuf[ym2 + x] * 0.72 + sastrugiBuf[ym2 + x] * 0.28;
      const hU = cushionBuf[yp2 + x] * 0.72 + sastrugiBuf[yp2 + x] * 0.28;
      const nx = Math.min(Math.max(-(hR - hL) * 2.8, -1.0), 1.0);
      const ny = Math.min(Math.max(-(hU - hD) * 2.8, -1.0), 1.0);

      const idx = (row + x) * 4;
      data[idx] = Math.round(sastrugiBuf[row + x] * 255);
      data[idx + 1] = Math.round(cushionBuf[row + x] * 255);
      data[idx + 2] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 3] = Math.round((ny * 0.5 + 0.5) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;

  sharedSnowDetailTex = tex;
  return tex;
}

let sharedSafetyNetTex = null;

/**
 * Tileable 256x256 RGBA Alpine Safety B-Netting Texture (alpha cutout, DoubleSide).
 * Transparent background with bright orange diagonal diamond mesh, dark tension cables,
 * and vertical support posts.
 */
export function getSafetyNetTexture() {
  if (sharedSafetyNetTex) return sharedSafetyNetTex;

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);

  // Diagonal diamond orange safety webbing
  ctx.strokeStyle = "#f05a1a";
  ctx.lineWidth = 5;
  const step = 32;
  for (let i = -size; i <= size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }

  // Secondary orange horizontal stabilizing strands
  ctx.strokeStyle = "#e04c12";
  ctx.lineWidth = 3;
  for (let y = step; y < size; y += step * 2) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Reinforced dark charcoal top & bottom tension cables
  ctx.fillStyle = "#262b33";
  ctx.fillRect(0, 0, size, 12);
  ctx.fillRect(0, size - 14, size, 14);

  // Thin vertical support posts
  ctx.fillStyle = "#1f242b";
  ctx.fillRect(0, 0, 8, size);
  ctx.fillRect(124, 0, 8, size);
  ctx.fillRect(248, 0, 8, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedSafetyNetTex = tex;
  return tex;
}

let sharedGalvanizedMetalTex = null;

/**
 * Tileable 256x256 Neutral-Bright Galvanized Alpine Steel Texture for lift pylons & bullwheels.
 * Multiplies cleanly with vertexColors.
 */
export function getGalvanizedMetalTexture() {
  if (sharedGalvanizedMetalTex) return sharedGalvanizedMetalTex;

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#cbd4de";
  ctx.fillRect(0, 0, size, size);

  // Galvanized zinc crystal spangle mottle
  const patch = 16;
  for (let y = 0; y < size; y += patch) {
    for (let x = 0; x < size; x += patch) {
      const n = hash2(x * 0.31 + 3.7, y * 0.43 - 2.1);
      const lum = Math.round(184 + n * 38); // #b8..#de range
      ctx.fillStyle = `rgb(${lum}, ${lum + 6}, ${lum + 12})`;
      ctx.fillRect(x, y, patch, patch);
    }
  }

  // Subtle vertical brushed rolling grain
  for (let x = 0; x < size; x += 2) {
    const a = 0.04 + hash2(x * 1.7, 9.1) * 0.06;
    ctx.fillStyle = hash2(x * 3.1, 2.3) > 0.5 ? `rgba(255,255,255,${a})` : `rgba(38,48,60,${a})`;
    ctx.fillRect(x, 0, 1, size);
  }

  // Horizontal flange/weld seams + subtle bolt rivets
  for (const sy of [64, 192]) {
    ctx.fillStyle = "rgba(42, 50, 62, 0.38)";
    ctx.fillRect(0, sy, size, 3);
    ctx.fillStyle = "rgba(240, 246, 252, 0.35)";
    ctx.fillRect(0, sy + 3, size, 2);
    for (let bx = 16; bx < size; bx += 32) {
      ctx.fillStyle = "rgba(35, 42, 52, 0.48)";
      ctx.beginPath();
      ctx.arc(bx, sy - 6, 2.5, 0, Math.PI * 2);
      ctx.arc(bx, sy + 9, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedGalvanizedMetalTex = tex;
  return tex;
}

let sharedUmbrellaFabricTex = null;

/**
 * Tileable 256x256 Neutral-White Alpine Ski-Terrace Umbrella Fabric Texture.
 * Features 8 stitched panel seams, subtle radial fold shading, and lower valance hem.
 * Multiplies cleanly with instanceColor red/cream.
 */
export function getUmbrellaFabricTexture() {
  if (sharedUmbrellaFabricTex) return sharedUmbrellaFabricTex;

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#f2f2f2";
  ctx.fillRect(0, 0, size, size);

  // Subtle canvas fabric weave
  for (let i = 0; i < size; i += 4) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.025)";
    ctx.fillRect(i, 0, 1, size);
    ctx.fillRect(0, i, size, 1);
  }

  // 8 vertical panel seam folds & subtle stitching
  const panels = 8;
  const pw = size / panels;
  for (let p = 0; p < panels; p++) {
    const x = p * pw;
    const g = ctx.createLinearGradient(x, 0, x + pw, 0);
    g.addColorStop(0.0, "rgba(0, 0, 0, 0.14)");
    g.addColorStop(0.18, "rgba(255, 255, 255, 0.08)");
    g.addColorStop(0.5, "rgba(0, 0, 0, 0.05)");
    g.addColorStop(0.82, "rgba(255, 255, 255, 0.08)");
    g.addColorStop(1.0, "rgba(0, 0, 0, 0.14)");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, pw, size);

    ctx.strokeStyle = "rgba(40, 40, 40, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // Lower scalloped valance hem stripe
  ctx.fillStyle = "rgba(30, 30, 30, 0.22)";
  ctx.fillRect(0, size - 24, size, 5);
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
  ctx.fillRect(0, size - 14, size, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedUmbrellaFabricTex = tex;
  return tex;
}

let sharedSignpostBoardTex = null;

/**
 * 256x64 Swiss Alpine Yellow Directional Trail Signpost Texture.
 * Features dark trim border, right-side black chevron arrow, and typographic stripes.
 */
export function getSignpostBoardTexture() {
  if (sharedSignpostBoardTex) return sharedSignpostBoardTex;

  const w = 256;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // Authentic Swiss yellow alpine sign face
  ctx.fillStyle = "#f6d238";
  ctx.fillRect(0, 0, w, h);

  // Subtle dark border
  ctx.strokeStyle = "#262b33";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Two clean typographic bar stripes on the left
  ctx.fillStyle = "#1f242c";
  ctx.fillRect(18, 17, 152, 11);
  ctx.fillStyle = "#323842";
  ctx.fillRect(18, 36, 116, 9);

  // Crisp right-side directional chevron arrow
  ctx.fillStyle = "#1a1e24";
  ctx.beginPath();
  ctx.moveTo(202, 12);
  ctx.lineTo(234, 32);
  ctx.lineTo(202, 52);
  ctx.lineTo(190, 52);
  ctx.lineTo(216, 32);
  ctx.lineTo(190, 12);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  sharedSignpostBoardTex = tex;
  return tex;
}
