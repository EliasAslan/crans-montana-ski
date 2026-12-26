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
