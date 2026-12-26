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

  function periodicNoise(px, py, period, seed) {
    const gx = (px / size) * period;
    const gy = (py / size) * period;
    const x0 = Math.floor(gx) % period;
    const y0 = Math.floor(gy) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(x0 + seed, y0 + seed * 1.7);
    const b = hash2(x1 + seed, y0 + seed * 1.7);
    const c = hash2(x0 + seed, y1 + seed * 1.7);
    const d = hash2(x1 + seed, y1 + seed * 1.7);
    return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nSmooth = periodicNoise(x, y, 16, 1.3);
      const nMed = periodicNoise(x, y, 32, 7.9);
      const r0 = 1.0 - Math.abs(nSmooth * 2.0 - 1.0);
      const r1 = 1.0 - Math.abs(nMed * 2.0 - 1.0);
      const ridged = Math.min(Math.max(r0 * r0 * 0.65 + r1 * r1 * 0.35, 0), 1);
      const fine = periodicNoise(x, y, 64, 19.4);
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

/**
 * Tileable 512x512 RGBA Fractured Valais Alpine Granite Texture:
 * - RGB: Layered gneiss/granite stone blocks, angular Voronoi fracture cracks, quartz & mineral grain
 * - A: Sharp rock relief heightfield for zero-extra-fetch dFdx/dFdy 3D cliff normals
 */
export function getAlpineRockTexture() {
  if (sharedRockTex) return sharedRockTex;

  const size = 512;
  const data = new Uint8Array(size * size * 4);

  // Tileable cellular Voronoi grid (12x12 rock blocks) for angular fractured granite cracks
  const cells = 12;
  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);
  const cellTone = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const i = cy * cells + cx;
      ptsX[i] = cx + 0.15 + hash2(cx * 3.1 + 1.7, cy * 5.3 - 2.1) * 0.7;
      ptsY[i] = cy + 0.15 + hash2(cx * 7.7 - 4.3, cy * 2.9 + 6.1) * 0.7;
      cellTone[i] = hash2(cx * 11.3, cy * 13.7);
    }
  }

  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const cy0 = Math.floor(gy);
    // Horizontal geological gneiss strata modulation
    const strata =
      0.5 +
      0.32 * Math.sin((y / size) * Math.PI * 14.0 + Math.sin((y / size) * Math.PI * 4.0) * 1.6) +
      0.18 * Math.sin((y / size) * Math.PI * 34.0);

    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const cx0 = Math.floor(gx);

      let d1 = 1e9;
      let d2 = 1e9;
      let bestTone = 0.5;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ncx = (cx0 + ox + cells) % cells;
          const ncy = (cy0 + oy + cells) % cells;
          const idxC = ncy * cells + ncx;
          let dx = ptsX[idxC] - gx;
          let dy = ptsY[idxC] - gy;
          if (dx > cells * 0.5) dx -= cells;
          if (dx < -cells * 0.5) dx += cells;
          if (dy > cells * 0.5) dy -= cells;
          if (dy < -cells * 0.5) dy += cells;
          // Slightly stretch horizontally so granite blocks read as alpine strata slabs
          const dist = Math.hypot(dx * 0.82, dy * 1.25);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            bestTone = cellTone[idxC];
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Sharp fracture crevice mask (0 inside cracks, 1 on flat rock faces)
      const edge = Math.min(Math.max((d2 - d1) * 3.8, 0.0), 1.0);
      const crack = Math.pow(edge, 0.55);

      // Fine crystalline granite speckle
      const grain = hash2(x * 0.73 + 3.1, y * 0.91 - 5.4);
      const med = valueNoise2((x / size) * 24.0, (y / size) * 24.0);

      const height = Math.min(
        Math.max(crack * (0.52 + bestTone * 0.24 + strata * 0.14 + med * 0.10) - (1.0 - grain) * 0.06, 0.0),
        1.0
      );

      // Valais granite palette: dark slate crevices -> cool grey slabs -> subtle weathered quartz highlights
      const warmTint = bestTone > 0.72 ? 0.04 : 0.0;
      const r = (0.14 + height * 0.44 + warmTint + (grain - 0.5) * 0.05) * (0.45 + 0.55 * crack);
      const g = (0.16 + height * 0.45 + warmTint * 0.6 + (grain - 0.5) * 0.05) * (0.45 + 0.55 * crack);
      const b = (0.20 + height * 0.46 + (grain - 0.5) * 0.04) * (0.48 + 0.52 * crack);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.min(Math.max(r, 0), 1) * 255);
      data[idx + 1] = Math.round(Math.min(Math.max(g, 0), 1) * 255);
      data[idx + 2] = Math.round(Math.min(Math.max(b, 0), 1) * 255);
      data[idx + 3] = Math.round(height * 255);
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

  sharedRockTex = tex;
  return tex;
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
 * Tileable 512x512 RGBA Snow Detail & Ice-Crystal Micro-Facet Texture:
 * - R: Periodic multi-octave wind-sculpted sastrugi ripple heightfield
 * - G: Periodic fine snow-grain micro-relief
 * - B & A: Independent per-texel ice-crystal facet orientation seeds (view-dependent glitter)
 */
export function getSnowDetailTexture() {
  if (sharedSnowDetailTex) return sharedSnowDetailTex;

  const size = 512;
  const data = new Uint8Array(size * size * 4);

  function periodicNoise(px, py, period, seed) {
    const gx = (px / size) * period;
    const gy = (py / size) * period;
    const x0 = Math.floor(gx) % period;
    const y0 = Math.floor(gy) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(x0 + seed, y0 + seed * 1.7);
    const b = hash2(x1 + seed, y0 + seed * 1.7);
    const c = hash2(x0 + seed, y1 + seed * 1.7);
    const d = hash2(x1 + seed, y1 + seed * 1.7);
    return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Directional wind-carved sastrugi ripples + gentle cross-drift modulation
      const crossMod = periodicNoise(x, y, 8, 2.3) * 1.35;
      const w1 = 0.5 + 0.5 * Math.sin((u * 6.0 + v * 12.0) * Math.PI * 2.0 + crossMod * 2.6);
      const w2 = periodicNoise(x, y, 16, 11.7);
      const w3 = periodicNoise(x, y, 32, 23.1);
      const sastrugi = Math.min(Math.max(w1 * 0.42 + w2 * 0.36 + w3 * 0.22, 0), 1);

      // Fine crisp snow-grain micro-relief
      const g1 = periodicNoise(x, y, 64, 37.9);
      const g2 = periodicNoise(x, y, 128, 53.4);
      const grain = Math.min(Math.max(g1 * 0.55 + g2 * 0.45, 0), 1);

      // Independent per-texel crystal facet orientation seeds for view-dependent shimmer
      const seedB = hash2(x * 1.73 + 17.1, y * 2.19 + 3.7);
      const seedA = hash2(x * 2.61 + 41.3, y * 1.47 + 29.9);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(sastrugi * 255);
      data[idx + 1] = Math.round(grain * 255);
      data[idx + 2] = Math.round(seedB * 255);
      data[idx + 3] = Math.round(seedA * 255);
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
