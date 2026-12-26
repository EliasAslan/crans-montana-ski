import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BUILDING_STYLE } from "./config.js";
import { getArchitecturalTextures } from "./utils.js";

/**
 * Modular .glb Asset Registry with Architectural Stylized Fallbacks.
 *
 * Material channel `aKind`:
 *   0 = board-formed concrete / stone / snow-drift caps (world-space triplanar concrete on non-snow vertical faces)
 *   1 = wall facade (world-space weathered larch timber or plaster + proportional 3.4x3.1 m Swiss windows w/ glow)
 *   2 = panoramic alpine glass curtain wall (sky-reflective glass + brushed aluminum mullions + warm interior glow)
 *   3 = standing-seam dark alpine metal roofs & canopies
 */

export const ASSET_SLOTS = [
  "chalet",
  "apartment",
  "restaurant",
  "station",
  "pylon",
  "gondola",
  "chair",
  "funitel",
  "spruce",
  "larch",
  "skier",
];

// Symmetric extruded gable roof prism centered on X and Z, resting at y=0
function createGableRoofGeometry(width, ridgeHeight, length) {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(0, ridgeHeight);
  shape.lineTo(hw, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

// Rounded-bevel horizontal hood for authentic Doppelmayr/Garaventa UNI-G chairlift & gondola canopies
function createUnigHoodGeometry(width, height, length) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(hw * 0.22, hh * 0.55);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r * 1.1);
  shape.quadraticCurveTo(hw, hh, hw - r * 1.4, hh);
  shape.lineTo(-hw + r * 1.4, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r * 1.1);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.45,
    bevelSize: 0.25,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export function mergeColoredParts(parts) {
  let totalVerts = 0;
  let totalIdx = 0;

  const prepared = parts.map((p) => {
    const g = p.geo.index ? p.geo : p.geo.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const vCount = g.attributes.position.count;
    const iCount = g.index ? g.index.count : vCount;
    totalVerts += vCount;
    totalIdx += iCount;
    return { g, vCount, iCount, p };
  });

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const kind = new Float32Array(totalVerts);
  const idx = new Uint32Array(totalIdx);

  const cBot = new THREE.Color();
  const cTop = new THREE.Color();
  const cMix = new THREE.Color();

  let vOff = 0;
  let iOff = 0;
  for (const item of prepared) {
    const { g, vCount, iCount, p } = item;
    const gPos = g.attributes.position.array;
    const gNorm = g.attributes.normal.array;

    pos.set(gPos, vOff * 3);
    norm.set(gNorm, vOff * 3);
    if (g.attributes.uv) {
      uvs.set(g.attributes.uv.array, vOff * 2);
    }

    cBot.setHex(p.bottomHex ?? p.colorHex ?? 0xffffff);
    cTop.setHex(p.topHex ?? p.colorHex ?? 0xffffff);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < vCount; k++) {
      const y = gPos[k * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const span = Math.max(maxY - minY, 1e-4);
    const partKind = p.kind ?? (p.glow ? 2.0 : 0.0);

    for (let k = 0; k < vCount; k++) {
      const y = gPos[k * 3 + 1];
      const ny = gNorm[k * 3 + 1];
      const t = p.gradient
        ? Math.min(Math.max(((y - minY) / span) * 0.72 + Math.max(ny, 0) * 0.35, 0), 1)
        : 0;
      cMix.lerpColors(cBot, cTop, t);
      const b = (vOff + k) * 3;
      col[b] = cMix.r;
      col[b + 1] = cMix.g;
      col[b + 2] = cMix.b;
      kind[vOff + k] = partKind;
    }

    if (g.index) {
      const gIdx = g.index.array;
      for (let k = 0; k < gIdx.length; k++) idx[iOff + k] = gIdx[k] + vOff;
    } else {
      for (let k = 0; k < vCount; k++) idx[iOff + k] = k + vOff;
    }
    vOff += vCount;
    iOff += iCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute("color", new THREE.BufferAttribute(col, 3));
  merged.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

function prim(geo, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  if (sx !== 1 || sy !== 1 || sz !== 1) geo.scale(sx, sy, sz);
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  if (tx || ty || tz) geo.translate(tx, ty, tz);
  return geo;
}

// --- 1. Handcrafted Valais Swiss Chalet (Symmetric Gable Roof + World-Scaled Windows) ---
function buildChaletFallback() {
  const parts = [
    // Board-formed concrete / stone retaining plinth (extends below ground for steep slopes)
    { geo: prim(new THREE.BoxGeometry(1.01, 0.90, 1.01), 0, -0.22, 0), colorHex: 0x7a8088, kind: 0 },
    // Soft snow-drift grounding collar around base
    { geo: prim(new THREE.BoxGeometry(1.12, 0.12, 1.12), 0, 0.02, 0), colorHex: 0xeff5fb, kind: 0 },
    // Main warm timber/plaster body (kind=1 -> world-space timber/plaster + proportional windows)
    { geo: prim(new THREE.BoxGeometry(0.96, 0.78, 0.96), 0, 0.61, 0), colorHex: 0xffffff, kind: 1 },
    // Dark timber cornice trim under eaves
    { geo: prim(new THREE.BoxGeometry(1.08, 0.06, 1.08), 0, 1.01, 0), colorHex: 0x453226, kind: 0 },
    // Standing-seam dark alpine metal gable roof
    { geo: prim(createGableRoofGeometry(1.20, 0.40, 1.18), 0, 1.01, 0), colorHex: 0x3b424c, kind: 3 },
    // Thick symmetric snow blanket sitting cleanly on top of the gable roof
    { geo: prim(createGableRoofGeometry(1.22, 0.42, 1.20), 0, 1.055, 0), bottomHex: 0xe2ecf6, topHex: 0xf8fbff, gradient: true, kind: 0 },
    // Stone chimney + snow cap
    { geo: prim(new THREE.BoxGeometry(0.11, 0.30, 0.11), 0.22, 1.30, -0.16), colorHex: 0x676e78, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.13, 0.045, 0.13), 0.22, 1.46, -0.16), colorHex: 0xf4f8fc, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 2. Crans-Montana Village Apartment / Hotel (Quieter cohesive Valais cream & concrete) ---
function buildApartmentFallback() {
  const parts = [
    { geo: prim(new THREE.BoxGeometry(1.01, 0.85, 1.01), 0, -0.24, 0), colorHex: 0x747b84, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(1.09, 0.10, 1.09), 0, 0.01, 0), colorHex: 0xedf4fb, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.96, 0.84, 0.96), 0, 0.60, 0), colorHex: 0xffffff, kind: 1 },
    { geo: prim(new THREE.BoxGeometry(1.02, 0.10, 1.02), 0, 1.03, 0), colorHex: 0x4a392d, kind: 0 },
    { geo: prim(createGableRoofGeometry(1.14, 0.22, 1.14), 0, 1.06, 0), colorHex: 0x363d47, kind: 3 },
    { geo: prim(createGableRoofGeometry(1.16, 0.24, 1.16), 0, 1.095, 0), bottomHex: 0xe0ebf5, topHex: 0xf8fbff, gradient: true, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 3. Crans-Montana Mountain Restaurant (Les Violettes / La Vache Noire / L'Arnouva / Cry d'Er) ---
function buildRestaurantFallback() {
  const parts = [
    // Board-formed architectural concrete retaining base extending deep into slope
    { geo: prim(new THREE.BoxGeometry(1.04, 0.96, 1.04), 0, -0.26, 0), colorHex: 0x7c828a, kind: 0 },
    // Soft white snow-drift collar hugging base perimeter
    { geo: prim(new THREE.BoxGeometry(1.18, 0.14, 1.18), 0, 0.02, 0), colorHex: 0xf1f6fc, kind: 0 },
    // Warm Valais larch timber dining hall (kind=1 -> plank texture + proportional side windows)
    { geo: prim(new THREE.BoxGeometry(0.96, 0.78, 0.94), 0, 0.62, 0), colorHex: 0xffffff, kind: 1 },
    // Expansive panoramic alpine glass curtain-wall dining facade facing sunny +Z terrace!
    { geo: prim(new THREE.BoxGeometry(0.86, 0.56, 0.045), 0, 0.58, 0.475), colorHex: 0xffffff, kind: 2 },
    // Wide cantilevered sunny timber terrace overlooking the valley
    { geo: prim(new THREE.BoxGeometry(1.22, 0.09, 0.42), 0, 0.22, 0.68), colorHex: 0x8a6446, kind: 0 },
    // Wooden terrace railing posts & top bar
    { geo: prim(new THREE.BoxGeometry(1.22, 0.035, 0.035), 0, 0.34, 0.88), colorHex: 0x4e3726, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.035, 0.12, 0.035), -0.56, 0.28, 0.88), colorHex: 0x4e3726, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.035, 0.12, 0.035), 0.0, 0.28, 0.88), colorHex: 0x4e3726, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.035, 0.12, 0.035), 0.56, 0.28, 0.88), colorHex: 0x4e3726, kind: 0 },
    // Signature Crans-Montana Swiss-red architectural terrace fascia strip
    { geo: prim(new THREE.BoxGeometry(1.22, 0.095, 0.045), 0, 0.21, 0.90), colorHex: 0xc92d27, kind: 0 },
    // Standing-seam dark alpine metal roof eaves + thick symmetric snowdrift blanket
    { geo: prim(createGableRoofGeometry(1.18, 0.28, 1.18), 0, 1.00, 0), colorHex: 0x2f3640, kind: 3 },
    { geo: prim(createGableRoofGeometry(1.20, 0.30, 1.20), 0, 1.045, 0), bottomHex: 0xe3edf7, topHex: 0xf9fcff, gradient: true, kind: 0 },
    // Stone alpine chimney + snow cap
    { geo: prim(new THREE.BoxGeometry(0.11, 0.34, 0.11), -0.26, 1.24, -0.20), colorHex: 0x626872, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.13, 0.05, 0.13), -0.26, 1.42, -0.20), colorHex: 0xf5f9fd, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 4. Low-Slung Valais Alpine Lodge / Buvette (Slope Buildings >= 1820 m) ---
export function buildAlpineLodgeFallback() {
  const parts = [
    // Heavy stone/concrete base skirt
    { geo: prim(new THREE.BoxGeometry(1.03, 0.94, 1.03), 0, -0.24, 0), colorHex: 0x70767e, kind: 0 },
    // Soft snow-drift collar skirt grounding the hut
    { geo: prim(new THREE.BoxGeometry(1.16, 0.14, 1.16), 0, 0.02, 0), colorHex: 0xf0f6fc, kind: 0 },
    // Cozy weathered larch timber walls (kind=1 -> plank texture + warm windows)
    { geo: prim(new THREE.BoxGeometry(0.95, 0.72, 0.95), 0, 0.58, 0), colorHex: 0xffffff, kind: 1 },
    // Timber balcony eaves beam
    { geo: prim(new THREE.BoxGeometry(1.06, 0.07, 1.06), 0, 0.95, 0), colorHex: 0x4b3526, kind: 0 },
    // Standing-seam dark metal gable roof + heavy snow cap
    { geo: prim(createGableRoofGeometry(1.22, 0.38, 1.20), 0, 0.96, 0), colorHex: 0x333a44, kind: 3 },
    { geo: prim(createGableRoofGeometry(1.24, 0.40, 1.22), 0, 1.01, 0), bottomHex: 0xe3edf7, topHex: 0xf9fcff, gradient: true, kind: 0 },
    // Small stone chimney
    { geo: prim(new THREE.BoxGeometry(0.11, 0.28, 0.11), 0.20, 1.24, -0.15), colorHex: 0x5c626c, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.13, 0.04, 0.13), 0.20, 1.39, -0.15), colorHex: 0xf5f9fd, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 5. Modern Crans-Montana Lift Stations (Hero Gondola/Funitel, UNI-G Chairlift, Surface) ---
export function buildStationFallback(variant = "chair") {
  if (variant === "hero") {
    // Gondola / Funitel hubs: Cry d'Er, Les Violettes, Plaine Morte, Arnouva, Barzettes, Crans-Merbé, Montana
    const parts = [
      // Board-formed architectural concrete retaining foundation (-10 m below terrain)
      { geo: prim(new THREE.BoxGeometry(20.6, 10.6, 25.0), 0, -4.4, 0), colorHex: 0x7d838b, kind: 0 },
      // Soft snow-drift collar aprons blending retaining wall into terrain snow
      { geo: prim(new THREE.BoxGeometry(24.0, 0.9, 28.4), 0, 0.05, 0), colorHex: 0xf0f6fc, kind: 0 },
      // Boarding plaza concrete/timber deck
      { geo: prim(new THREE.BoxGeometry(22.8, 0.8, 27.0), 0, 0.9, 0), colorHex: 0x899099, kind: 0 },
      // Main modern concrete & anthracite gondola terminal hall
      { geo: prim(new THREE.BoxGeometry(14.6, 6.4, 22.0), -2.2, 4.5, 0), colorHex: 0x6c737c, kind: 0 },
      // Sleek cantilevered Doppelmayr/Garaventa curved-bevel anthracite gondola bay canopy
      { geo: prim(createUnigHoodGeometry(16.6, 2.2, 24.4), -2.2, 8.2, 0), colorHex: 0x333a44, kind: 3 },
      // Thick snowdrift blanket resting on the curved hood
      { geo: prim(new THREE.BoxGeometry(15.6, 0.9, 23.6), -2.2, 9.55, 0), bottomHex: 0xe3edf7, topHex: 0xf9fcff, gradient: true, kind: 0 },
      // Open recessed dark steel cable portal bay aligned strictly along cable Z
      { geo: prim(new THREE.BoxGeometry(8.8, 5.2, 23.4), -2.2, 4.0, 0), colorHex: 0x161b24, kind: 0 },
      // Warm interior ceiling strip lighting inside the open gondola portal
      { geo: prim(new THREE.BoxGeometry(7.2, 0.25, 20.5), -2.2, 6.4, 0), colorHex: 0xffe0a3, kind: 2 },
      // Twin red steel bullwheel drive drums dimly visible inside portal
      { geo: prim(new THREE.CylinderGeometry(2.6, 2.6, 0.45, 14), -2.2, 5.2, -7.2), colorHex: 0xc92d27, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(2.6, 2.6, 0.45, 14), -2.2, 5.2, 7.2), colorHex: 0xc92d27, kind: 0 },
      // Iconic Cry d'Er / Les Violettes gridded panoramic glass curtain-wall lounge wing
      { geo: prim(new THREE.BoxGeometry(8.2, 7.8, 10.6), 7.8, 5.1, 1.8), colorHex: 0xffffff, kind: 2 },
      // Brushed aluminum horizontal floor fascia & roofline around glass wing
      { geo: prim(new THREE.BoxGeometry(8.6, 0.45, 11.0), 7.8, 1.4, 1.8), colorHex: 0xa5afb9, kind: 0 },
      { geo: prim(new THREE.BoxGeometry(8.6, 0.55, 11.0), 7.8, 9.1, 1.8), colorHex: 0x9aa4b0, kind: 3 },
      { geo: prim(new THREE.BoxGeometry(8.4, 0.75, 10.8), 7.8, 9.7, 1.8), bottomHex: 0xe3edf7, topHex: 0xf9fcff, gradient: true, kind: 0 },
      // Signature Crans-Montana Swiss-red architectural frieze along concrete retaining wall
      { geo: prim(new THREE.BoxGeometry(13.6, 1.6, 0.4), -1.8, 2.1, 13.7), colorHex: 0xc92d27, kind: 0 },
      { geo: prim(new THREE.BoxGeometry(0.4, 1.6, 13.6), -12.6, 2.1, 0.0), colorHex: 0xc92d27, kind: 0 },
      // Rooftop anemometer / radio mast
      { geo: prim(new THREE.CylinderGeometry(0.08, 0.14, 5.8, 5), 7.8, 12.7, 1.8), colorHex: 0x9aa4b0, kind: 0 },
    ];
    return mergeColoredParts(parts);
  }

  if (variant === "chair") {
    // Authentic Garaventa/Doppelmayr UNI-G elevated detachable chairlift station!
    const parts = [
      // Board-formed concrete foundation pad extending into slope
      { geo: prim(new THREE.BoxGeometry(11.4, 9.0, 15.8), 0, -4.1, 0), colorHex: 0x7b828b, kind: 0 },
      // Snow-drift base collar
      { geo: prim(new THREE.BoxGeometry(13.6, 0.65, 18.0), 0, 0.08, 0), colorHex: 0xf0f6fc, kind: 0 },
      // Twin heavy galvanized steel UNI-G support columns
      { geo: prim(new THREE.CylinderGeometry(0.55, 0.72, 5.0, 8), -3.2, 2.6, -4.2), colorHex: 0x5c6674, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(0.55, 0.72, 5.0, 8), 3.2, 2.6, -4.2), colorHex: 0x5c6674, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(0.55, 0.72, 5.0, 8), -3.2, 2.6, 4.2), colorHex: 0x5c6674, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(0.55, 0.72, 5.0, 8), 3.2, 2.6, 4.2), colorHex: 0x5c6674, kind: 0 },
      // Elevated sleek rounded-bevel anthracite UNI-G drive canopy (open underside for chair loop!)
      { geo: prim(createUnigHoodGeometry(9.6, 3.0, 15.2), 0, 6.0, 0), colorHex: 0x2f3640, kind: 3 },
      // Bold Swiss-red UNI-G accent side stripe
      { geo: prim(new THREE.BoxGeometry(10.2, 0.75, 13.6), 0, 5.3, 0), colorHex: 0xc92d27, kind: 0 },
      // Visible open-air red return bullwheel underneath the hood
      { geo: prim(new THREE.CylinderGeometry(2.5, 2.5, 0.42, 16), 0, 4.25, 0), colorHex: 0xc92d27, kind: 0 },
      // Thick snow cap atop UNI-G hood
      { geo: prim(new THREE.BoxGeometry(8.8, 0.65, 14.4), 0, 7.8, 0), bottomHex: 0xe3edf7, topHex: 0xf9fcff, gradient: true, kind: 0 },
      // Compact glass-and-larch operator booth beside the snow boarding lane
      { geo: prim(new THREE.BoxGeometry(3.4, 3.2, 4.2), 6.4, 1.6, 2.0), colorHex: 0x7c5a40, kind: 1 },
      { geo: prim(new THREE.BoxGeometry(3.55, 1.45, 3.4), 6.4, 2.1, 2.0), colorHex: 0xffffff, kind: 2 },
      { geo: prim(new THREE.BoxGeometry(3.8, 0.35, 4.6), 6.4, 3.35, 2.0), colorHex: 0x2f3640, kind: 3 },
      { geo: prim(new THREE.BoxGeometry(3.7, 0.4, 4.5), 6.4, 3.7, 2.0), colorHex: 0xf3f7fc, kind: 0 },
      // Boarding safety queue gate railings (subtle red/steel barriers)
      { geo: prim(new THREE.BoxGeometry(0.14, 1.0, 5.2), -2.5, 0.65, 6.2), colorHex: 0xc92d27, kind: 0 },
      { geo: prim(new THREE.BoxGeometry(0.14, 1.0, 5.2), 2.5, 0.65, 6.2), colorHex: 0xc92d27, kind: 0 },
    ];
    return mergeColoredParts(parts);
  }

  if (variant === "surface_top") {
    // Minimal clean galvanized steel return bullwheel mast only (no hut at top of platter/magic carpet!)
    const parts = [
      { geo: prim(new THREE.BoxGeometry(2.6, 3.6, 2.6), 0, -1.6, 0), colorHex: 0x7a818a, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(0.24, 0.32, 4.0, 8), 0, 2.0, 0), colorHex: 0x525c6a, kind: 0 },
      { geo: prim(new THREE.CylinderGeometry(1.3, 1.3, 0.24, 12), 0, 3.35, 0), colorHex: 0xd9462b, kind: 0 },
      { geo: prim(new THREE.BoxGeometry(2.8, 0.16, 0.5), 0, 3.55, 0), colorHex: 0x3b444f, kind: 0 },
    ];
    return mergeColoredParts(parts);
  }

  // "surface" base: galvanized drive mast + red bullwheel + tiny weathered larch operator booth
  const parts = [
    { geo: prim(new THREE.BoxGeometry(3.2, 4.0, 3.2), 0, -1.6, 0), colorHex: 0x7a818a, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.28, 0.36, 4.2, 8), 0, 2.1, 0), colorHex: 0x4b5563, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(1.4, 1.4, 0.25, 12), 0, 3.4, 0), colorHex: 0xd9462b, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(2.2, 2.4, 2.4), 2.5, 1.2, 0), colorHex: 0x7d5a40, kind: 1 },
    { geo: prim(new THREE.BoxGeometry(2.3, 0.9, 1.4), 2.5, 1.5, 0), colorHex: 0xffffff, kind: 2 },
    { geo: prim(createGableRoofGeometry(2.7, 0.7, 2.9), 2.5, 2.4, 0), colorHex: 0x2f3640, kind: 3 },
    { geo: prim(createGableRoofGeometry(2.8, 0.75, 3.0), 2.5, 2.52, 0), colorHex: 0xf2f7fc, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 6. Galvanized Steel Pylon with Maintenance Ladder, Platform & Multi-Wheel Sheave Trains ---
function buildPylonFallback() {
  const parts = [
    // Concrete snow-pedestal footing
    { geo: prim(new THREE.BoxGeometry(2.6, 0.16, 2.6), 0, 0.04, 0), colorHex: 0x7b838e, kind: 0 },
    // Tapered galvanized steel tubular mast
    { geo: prim(new THREE.CylinderGeometry(0.42, 0.74, 0.96, 8), 0, 0.50, 0), colorHex: 0x626c7a, kind: 0 },
    // Vertical maintenance ladder rail along back of mast
    { geo: prim(new THREE.BoxGeometry(0.46, 0.88, 0.12), 0, 0.50, -0.58), colorHex: 0x3f4854, kind: 0 },
    // Upper service catwalk platform collar
    { geo: prim(new THREE.CylinderGeometry(0.86, 0.68, 0.042, 8), 0, 0.90, 0), colorHex: 0x454e5b, kind: 0 },
    // Heavy T-bar cross-arm beam
    { geo: prim(new THREE.BoxGeometry(5.6, 0.045, 0.72), 0, 0.97, 0), colorHex: 0x56606e, kind: 0 },
    // Diagonal gusset struts supporting cross-arm
    { geo: prim(new THREE.BoxGeometry(2.1, 0.032, 0.34), -1.35, 0.91, 0, 0, 0, 0.32), colorHex: 0x454e5b, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(2.1, 0.032, 0.34), 1.35, 0.91, 0, 0, 0, -0.32), colorHex: 0x454e5b, kind: 0 },
    // Orange-red alpine safety tip caps
    { geo: prim(new THREE.BoxGeometry(0.28, 0.06, 0.82), -2.85, 0.97, 0), colorHex: 0xd9462b, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.28, 0.06, 0.82), 2.85, 0.97, 0), colorHex: 0xd9462b, kind: 0 },
    // Left & right steel sheave battery carrier beams
    { geo: prim(new THREE.BoxGeometry(0.44, 0.045, 3.0), -2.35, 0.98, 0), colorHex: 0x2c333d, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.44, 0.045, 3.0), 2.35, 0.98, 0), colorHex: 0x2c333d, kind: 0 },
  ];

  // Add 4 rubber-lined pulley sheave discs per side (calibrated for ~12 m typical pylon height)
  const wheelZ = [-1.05, -0.35, 0.35, 1.05];
  for (const sideX of [-2.35, 2.35]) {
    for (const wz of wheelZ) {
      parts.push({
        geo: prim(new THREE.CylinderGeometry(0.022, 0.022, 0.24, 8), sideX, 0.995, wz, 0, 0, Math.PI / 2),
        colorHex: 0x1a1f26,
        kind: 0,
      });
    }
  }
  return mergeColoredParts(parts);
}

// --- 7. Omega-Style Swiss Gondola, 6-Seater Bubble Chairlift & Plaine Morte Funitel ---
function buildGondolaFallback() {
  const parts = [
    // Spring grip + curved tubular hanger arm
    { geo: prim(new THREE.BoxGeometry(0.32, 0.22, 0.72), 0, -0.1, 0), colorHex: 0x2a313b, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.075, 0.075, 1.15, 6), 0, -0.68, 0, 0, 0, 0.12), colorHex: 0x485260, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.075, 0.075, 1.2, 6), 0, -1.75, 0, 0, 0, -0.12), colorHex: 0x485260, kind: 0 },
    // Chamfered silver roof fairing
    { geo: prim(new THREE.CylinderGeometry(0.88, 1.18, 0.30, 8), 0, -2.42, 0, 0, Math.PI / 8, 0, 1.0, 1.0, 1.2), colorHex: 0xeaf0f6, kind: 0 },
    // Wrap-around dark sky-reflective panoramic glass band
    { geo: prim(new THREE.BoxGeometry(2.05, 1.02, 2.45), 0, -3.05, 0), colorHex: 0x22364c, kind: 2 },
    // Bold Swiss-red lower cabin shell
    { geo: prim(new THREE.BoxGeometry(2.12, 0.92, 2.52), 0, -3.98, 0), colorHex: 0xc92d27, kind: 0 },
    // White alpine livery band
    { geo: prim(new THREE.BoxGeometry(2.16, 0.14, 2.56), 0, -3.60, 0), colorHex: 0xf4f8fc, kind: 0 },
    // External side ski-rack quivers
    { geo: prim(new THREE.BoxGeometry(0.20, 0.78, 0.85), -1.14, -3.86, 0), colorHex: 0x2a313b, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(0.20, 0.78, 0.85), 1.14, -3.86, 0), colorHex: 0x2a313b, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

function buildChairFallback() {
  const parts = [
    // Grip & curved hanger arm
    { geo: prim(new THREE.BoxGeometry(0.28, 0.20, 0.56), 0, -0.1, 0), colorHex: 0x2a313b, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.07, 0.07, 2.45, 6), 0, -1.32, 0, 0, 0, 0.06), colorHex: 0x485260, kind: 0 },
    // Overhead crossbar
    { geo: prim(new THREE.BoxGeometry(2.65, 0.14, 0.16), 0, -2.55, 0), colorHex: 0x485260, kind: 0 },
    // Sleek tinted upper weather-bubble fairing
    { geo: prim(new THREE.BoxGeometry(2.55, 0.52, 0.56), 0, -2.76, -0.05, 0.35), colorHex: 0x35506b, kind: 0 },
    // Dark contoured 6-seater bench cushion
    { geo: prim(new THREE.BoxGeometry(2.62, 0.18, 0.74), 0, -3.55, 0.14), colorHex: 0x1d2633, kind: 0 },
    // Navy-blue padded backrest
    { geo: prim(new THREE.BoxGeometry(2.62, 0.80, 0.16), 0, -3.10, -0.20), colorHex: 0x264162, kind: 0 },
    // Foot-rest bar underneath
    { geo: prim(new THREE.BoxGeometry(2.45, 0.07, 0.07), 0, -4.12, 0.52), colorHex: 0x38414e, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.035, 0.035, 0.88, 5), -0.85, -3.68, 0.52), colorHex: 0x38414e, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.035, 0.035, 0.88, 5), 0.85, -3.68, 0.52), colorHex: 0x38414e, kind: 0 },
    // High-vis amber safety bar
    { geo: prim(new THREE.BoxGeometry(2.5, 0.08, 0.08), 0, -3.22, 0.54), colorHex: 0xf59e0b, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

function buildFunitelFallback() {
  const parts = [
    // Dual heavy overhead twin-cable grips & dual V-truss hanger arms
    { geo: prim(new THREE.BoxGeometry(2.8, 0.24, 0.85), 0, -0.1, 0), colorHex: 0x262d36, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.095, 0.095, 2.5, 6), -1.0, -1.3, 0.3, -0.22), colorHex: 0x485260, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.095, 0.095, 2.5, 6), -1.0, -1.3, -0.3, 0.22), colorHex: 0x485260, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.095, 0.095, 2.5, 6), 1.0, -1.3, 0.3, -0.22), colorHex: 0x485260, kind: 0 },
    { geo: prim(new THREE.CylinderGeometry(0.095, 0.095, 2.5, 6), 1.0, -1.3, -0.3, 0.22), colorHex: 0x485260, kind: 0 },
    // Wide silver roof fairing
    { geo: prim(new THREE.BoxGeometry(3.25, 0.36, 4.25), 0, -2.55, 0), colorHex: 0xeef3f8, kind: 0 },
    // Panoramic wrap-around glass
    { geo: prim(new THREE.BoxGeometry(3.38, 1.35, 4.38), 0, -3.38, 0), colorHex: 0x1d354d, kind: 2 },
    // Bold Swiss-red lower livery with white alpine stripe
    { geo: prim(new THREE.BoxGeometry(3.42, 1.15, 4.42), 0, -4.62, 0), colorHex: 0xc92d27, kind: 0 },
    { geo: prim(new THREE.BoxGeometry(3.46, 0.16, 4.46), 0, -4.16, 0), colorHex: 0xf4f8fc, kind: 0 },
  ];
  return mergeColoredParts(parts);
}

// --- 8. Lonely Mountains-Style Faceted Frosted Conifers ---
function buildSpruceFallback() {
  const parts = [
    { geo: prim(new THREE.CylinderGeometry(0.42, 0.82, 3.8, 5), 0, 1.9, 0), colorHex: 0x4c3627 },
    { geo: prim(new THREE.ConeGeometry(4.8, 5.4, 5), 0, 5.2, 0, 0, 0.1), colorHex: 0x1d4434 },
    { geo: prim(new THREE.ConeGeometry(4.4, 2.1, 5), 0, 7.1, 0, 0, 0.1), colorHex: 0xebf3fb },
    { geo: prim(new THREE.ConeGeometry(3.7, 5.0, 5), 0, 9.0, 0, 0, 0.72), colorHex: 0x224f3c },
    { geo: prim(new THREE.ConeGeometry(3.3, 2.0, 5), 0, 10.7, 0, 0, 0.72), colorHex: 0xf1f7fd },
    { geo: prim(new THREE.ConeGeometry(2.5, 4.4, 5), 0, 12.6, 0, 0, 1.35), colorHex: 0x295b46 },
    { geo: prim(new THREE.ConeGeometry(2.2, 1.9, 5), 0, 14.1, 0, 0, 1.35), colorHex: 0xf6fafe },
    { geo: prim(new THREE.ConeGeometry(1.35, 3.6, 5), 0, 16.0, 0, 0, 2.0), bottomHex: 0x386b55, topHex: 0xf8fbff, gradient: true },
  ];
  return mergeColoredParts(parts);
}

function buildLarchFallback() {
  const parts = [
    { geo: prim(new THREE.CylinderGeometry(0.36, 0.68, 4.6, 5), 0, 2.3, 0), colorHex: 0x573e2d },
    { geo: prim(new THREE.ConeGeometry(3.9, 5.0, 5), 0, 6.2, 0, 0, 0.3), colorHex: 0x2c5440 },
    { geo: prim(new THREE.ConeGeometry(3.5, 1.8, 5), 0, 7.9, 0, 0, 0.3), colorHex: 0xe9f2fa },
    { geo: prim(new THREE.ConeGeometry(2.9, 4.6, 5), 0, 10.1, 0, 0, 0.95), colorHex: 0x356049 },
    { geo: prim(new THREE.ConeGeometry(2.5, 1.7, 5), 0, 11.6, 0, 0, 0.95), colorHex: 0xf2f8fe },
    { geo: prim(new THREE.ConeGeometry(1.85, 4.2, 5), 0, 13.8, 0, 0, 1.6), bottomHex: 0x417056, topHex: 0xf8fbff, gradient: true },
  ];
  return mergeColoredParts(parts);
}

function buildSkierFallback() {
  const parts = [
    { geo: prim(new THREE.BoxGeometry(0.11, 0.04, 1.78), -0.18, 0.03, 0), colorHex: 0x1e293b },
    { geo: prim(new THREE.BoxGeometry(0.11, 0.04, 1.78), 0.18, 0.03, 0), colorHex: 0x1e293b },
    { geo: prim(new THREE.CylinderGeometry(0.09, 0.10, 0.76, 6), -0.16, 0.42, -0.04, 0.18), colorHex: 0x222933 },
    { geo: prim(new THREE.CylinderGeometry(0.09, 0.10, 0.76, 6), 0.16, 0.42, -0.04, 0.18), colorHex: 0x222933 },
    { geo: prim(new THREE.BoxGeometry(0.46, 0.58, 0.28), 0, 1.04, 0.06, 0.22), colorHex: 0xffffff },
    { geo: prim(new THREE.CylinderGeometry(0.06, 0.06, 0.52, 5), -0.28, 0.96, 0.22, 0.85, 0, 0.18), colorHex: 0xffffff },
    { geo: prim(new THREE.CylinderGeometry(0.06, 0.06, 0.52, 5), 0.28, 0.96, 0.22, 0.85, 0, -0.18), colorHex: 0xffffff },
    { geo: prim(new THREE.CylinderGeometry(0.015, 0.015, 1.12, 4), -0.34, 0.56, 0.18, -0.42), colorHex: 0xd1d5db },
    { geo: prim(new THREE.CylinderGeometry(0.015, 0.015, 1.12, 4), 0.34, 0.56, 0.18, -0.42), colorHex: 0xd1d5db },
    { geo: prim(new THREE.SphereGeometry(0.15, 7, 6), 0, 1.48, 0.14), colorHex: 0x1f2630 },
    { geo: prim(new THREE.BoxGeometry(0.22, 0.08, 0.10), 0, 1.48, 0.25), colorHex: 0xf59e0b },
  ];
  return mergeColoredParts(parts);
}

/**
 * Shared World-Space Architectural PBR Material for Buildings & Lift Stations.
 * Uses real 512px tileable board-formed concrete, Valais larch timber, standing-seam metal
 * roof, and panoramic curtain-wall glass textures with zero UV stretching across any footprint.
 */
export function createWindowGlowMaterial(baseOpts = {}) {
  const archTex = getArchitecturalTextures();
  const uniforms = {
    uWindowGlow: { value: 0.25 },
    uGlowColor: { value: new THREE.Color(BUILDING_STYLE.windowEmissiveHex) },
    uConcreteTex: { value: archTex.concrete },
    uTimberTex: { value: archTex.timber },
    uRoofTex: { value: archTex.metalRoof },
    uGlassTex: { value: archTex.glassWall },
  };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: baseOpts.roughness ?? 0.82,
    metalness: baseOpts.metalness ?? 0.06,
    flatShading: Boolean(baseOpts.flatShading),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindowGlow = uniforms.uWindowGlow;
    shader.uniforms.uGlowColor = uniforms.uGlowColor;
    shader.uniforms.uConcreteTex = uniforms.uConcreteTex;
    shader.uniforms.uTimberTex = uniforms.uTimberTex;
    shader.uniforms.uRoofTex = uniforms.uRoofTex;
    shader.uniforms.uGlassTex = uniforms.uGlassTex;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aKind;
        varying float vKind;
        varying vec3 vBldgWorldPos;
        varying vec3 vBldgWorldNorm;
        varying float vLocalY;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vKind = aKind;
        vLocalY = transformed.y;
        #ifdef USE_INSTANCING
          vec4 bwp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vBldgWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vec4 bwp = modelMatrix * vec4(transformed, 1.0);
          vBldgWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vBldgWorldPos = bwp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uWindowGlow;
        uniform vec3 uGlowColor;
        uniform sampler2D uConcreteTex;
        uniform sampler2D uTimberTex;
        uniform sampler2D uRoofTex;
        uniform sampler2D uGlassTex;
        varying float vKind;
        varying vec3 vBldgWorldPos;
        varying vec3 vBldgWorldNorm;
        varying float vLocalY;

        float wHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float winEmitMask = 0.0;
        float archLum = 0.5;
        float isGlassPane = 0.0;
        vec3 bwn = normalize(vBldgWorldNorm);
        float wallU = abs(bwn.x) > abs(bwn.z) ? vBldgWorldPos.z : vBldgWorldPos.x;
        float wallV = vBldgWorldPos.y;

        if (vKind < 0.5) {
          // Board-formed Swiss architectural concrete on non-snow vertical faces
          float isSnow = step(0.84, diffuseColor.r);
          if (isSnow < 0.5 && abs(bwn.y) < 0.65) {
            vec3 conc = texture2D(uConcreteTex, vec2(wallU, wallV) * 0.14).rgb;
            archLum = dot(conc, vec3(0.333));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * conc * 1.65, 0.52);
          }
        } else if (vKind < 1.5 && abs(bwn.y) < 0.40) {
          // Wall facades: weathered Valais larch timber (on warm hues) or subtle plaster + crisp Swiss windows
          float isWarmTimber = smoothstep(0.03, 0.12, diffuseColor.r - diffuseColor.b);
          vec3 plankTex = texture2D(uTimberTex, vec2(wallU, wallV) * 0.16).rgb;
          archLum = dot(plankTex, vec3(0.333));
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.08 * sin(wallV * 7.5)), plankTex * 1.08, isWarmTimber * 0.72);

          vec2 cellSize = vec2(3.4, 3.1);
          vec2 cellId = floor(vec2(wallU, wallV) / cellSize);
          vec2 cellF = fract(vec2(wallU, wallV) / cellSize);

          float inFrame = step(0.20, cellF.x) * step(cellF.x, 0.80) * step(0.24, cellF.y) * step(cellF.y, 0.80);
          float inGlass = step(0.25, cellF.x) * step(cellF.x, 0.75) * step(cellF.y, 0.75) * step(0.29, cellF.y);
          float mullion = step(0.48, cellF.x) * step(cellF.x, 0.52);

          if (inFrame > 0.5) {
            vec3 frameCol = vec3(0.20, 0.16, 0.13);
            float litSeed = wHash(cellId + floor(vBldgWorldPos.xz * 0.03));
            float isLit = step(0.32, litSeed);
            vec3 darkGlass = vec3(0.15, 0.22, 0.30);
            vec3 warmGlass = vec3(0.92, 0.76, 0.48);
            vec3 glassCol = mix(darkGlass, warmGlass, isLit * clamp(0.35 + uWindowGlow * 0.55, 0.0, 1.0));
            diffuseColor.rgb = mix(frameCol, glassCol, inGlass * (1.0 - mullion));
            isGlassPane = inGlass * (1.0 - mullion);
            winEmitMask = isGlassPane * isLit * (0.45 + 0.55 * litSeed);
          }
        } else if (vKind < 2.5) {
          // Gridded panoramic glass curtain wall (Cry d'Er / Les Violettes / restaurants)
          vec2 gUv = abs(bwn.y) > 0.7 ? vBldgWorldPos.xz * 0.14 : vec2(wallU, wallV) * 0.14;
          vec3 gSample = texture2D(uGlassTex, gUv).rgb;
          archLum = dot(gSample, vec3(0.333));
          float isMullion = step(0.62, gSample.r) * step(0.62, gSample.g) * step(0.66, gSample.b);
          isGlassPane = 1.0 - isMullion;
          diffuseColor.rgb = gSample;
          // Warm interior depth glow brighter in Golden Hour, subtle cool reflection at Noon
          float paneWarm = smoothstep(0.48, 0.88, gSample.r - gSample.b * 0.35);
          winEmitMask = clamp(paneWarm * 1.15 + 0.18, 0.0, 1.0);
        } else {
          // Standing-seam dark alpine metal roofs & UNI-G station canopies
          vec2 rUv = abs(bwn.y) > 0.5 ? vBldgWorldPos.xz * 0.18 : vec2(wallU, wallV) * 0.18;
          vec3 rSample = texture2D(uRoofTex, rUv).rgb;
          archLum = dot(rSample, vec3(0.333));
          diffuseColor.rgb = mix(diffuseColor.rgb, rSample * 1.15, 0.78);
        }

        // Subtle alpine frost/snow dusting on upward-facing architectural ledges
        if (bwn.y > 0.76 && vKind < 1.5) {
          float frost = smoothstep(0.76, 0.94, bwn.y) * 0.32;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), frost);
        }
        // Soften lowest snow contact seam so buildings sit nestled naturally in winter snow
        if (vLocalY > -0.15 && vLocalY < 0.45 && vKind < 0.5) {
          float snowLip = smoothstep(0.45, 0.0, vLocalY) * 0.28;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.89, 0.94, 0.99), snowLip);
        }
        float isSnowSurf = step(0.84, diffuseColor.r) * step(0.5, bwn.y);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        if (isGlassPane > 0.5) {
          roughnessFactor = 0.14;
        } else if (vKind > 2.5) {
          roughnessFactor = 0.42;
        } else if (isSnowSurf > 0.5) {
          roughnessFactor = 0.78;
        } else {
          roughnessFactor = clamp(0.85 + (0.5 - archLum) * 0.14, 0.76, 0.94);
        }`
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        if (vKind > 2.5) {
          metalnessFactor = 0.42;
        } else if (vKind >= 1.5 && vKind < 2.5) {
          metalnessFactor = 0.30;
        }`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec3 dPosX = dFdx(vBldgWorldPos);
        vec3 dPosY = dFdy(vBldgWorldPos);
        float dLumX = dFdx(archLum);
        float dLumY = dFdy(archLum);
        float bClose = 1.0 - smoothstep(90.0, 280.0, length(vBldgWorldPos - cameraPosition));
        if (bClose > 0.01 && isSnowSurf < 0.5) {
          float denom = max(dot(dPosX, dPosX) + dot(dPosY, dPosY), 0.005);
          vec3 aGrad = (dPosX * dLumX + dPosY * dLumY) / denom;
          aGrad -= bwn * dot(aGrad, bwn);
          float bumpAmt = vKind > 2.5 ? 0.55 : (vKind >= 1.5 ? 0.35 : 0.65);
          vec3 bumpedW = normalize(bwn - clamp(aGrad * bumpAmt, vec3(-0.55), vec3(0.55)));
          vec3 bumpedV = normalize((viewMatrix * vec4(bumpedW, 0.0)).xyz);
          normal = normalize(mix(normal, bumpedV, bClose * 0.65));
        }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (winEmitMask > 0.01) {
          totalEmissiveRadiance += uGlowColor * (uWindowGlow * winEmitMask);
        }`
      );
  };
  mat.customProgramCacheKey = () => `crans-montana-arch-pbr-v4-${baseOpts.flatShading ? "flat" : "smooth"}`;
  return { material: mat, uniforms };
}

function extractFirstGeometry(gltfScene) {
  let found = null;
  gltfScene.traverse((obj) => {
    if (!found && obj.isMesh && obj.geometry) {
      found = obj.geometry.clone();
      obj.updateWorldMatrix(true, false);
      found.applyMatrix4(obj.matrixWorld);
      if (!found.attributes.color) {
        const count = found.attributes.position.count;
        found.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(1.0), 3));
      }
      if (!found.attributes.aKind) {
        const count = found.attributes.position.count;
        found.setAttribute("aKind", new THREE.BufferAttribute(new Float32Array(count), 1));
      }
    }
  });
  return found;
}

export async function loadAssetRegistry(modelsBaseUrl = "/models") {
  const loader = new GLTFLoader();
  const fallbacks = {
    chalet: buildChaletFallback,
    apartment: buildApartmentFallback,
    restaurant: buildRestaurantFallback,
    station: null,
    pylon: buildPylonFallback,
    gondola: buildGondolaFallback,
    chair: buildChairFallback,
    funitel: buildFunitelFallback,
    spruce: buildSpruceFallback,
    larch: buildLarchFallback,
    skier: buildSkierFallback,
  };

  const registry = {};
  const loadedGlbs = [];

  await Promise.all(
    ASSET_SLOTS.map(async (slot) => {
      const url = `${modelsBaseUrl}/${slot}.glb`;
      try {
        const resp = await fetch(url, { method: "HEAD" });
        const ct = resp.headers.get("content-type") || "";
        if (resp.ok && !ct.includes("text/html")) {
          const gltf = await loader.loadAsync(url);
          const geom = extractFirstGeometry(gltf.scene);
          registry[slot] = {
            source: "glb",
            scene: gltf.scene,
            geometry: geom || (fallbacks[slot] ? fallbacks[slot]() : null),
          };
          loadedGlbs.push(slot);
          return;
        }
      } catch {
        // Fallback silently when optional .glb is absent
      }
      registry[slot] = {
        source: "procedural",
        scene: null,
        geometry: fallbacks[slot] ? fallbacks[slot]() : null,
      };
    })
  );

  return { registry, loadedGlbs };
}
