import * as THREE from "three";

/**
 * Terrain-conforming carved snow tracks (ring-buffer ribbon mesh, 1 draw call).
 * Adapted from Crans-Montana Descent: each ski stamps a 3-strip cross-section
 * (shadowed groove, track floor, bright pushed-snow lip) that widens dynamically
 * with lateral skid and breaks cleanly whenever airborne.
 */

const MAX_QUADS = 3600;
const GROOVE = [0.36, 0.50, 0.74]; // #5c80bd
const FLOOR = [0.58, 0.70, 0.89];  // #93b2e2
const LIP = [1.0, 1.0, 1.0];       // #ffffff
const SCRAPE = [0.68, 0.77, 0.91]; // #aec4e8

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createSkiTracks(sampleTerrain) {
  const positions = new Float32Array(MAX_QUADS * 18);
  const colors = new Float32Array(MAX_QUADS * 18);
  positions.fill(-9999);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -2,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "skier_carved_tracks";
  mesh.frustumCulled = false;

  let writeQuad = 0;
  let totalQuads = 0;
  let lastStamp = null;
  let lastX = 0;
  let lastZ = 0;
  const sampleTmp = { y: 0 };

  function pushQuad(a, b, c, d, col) {
    const base = writeQuad * 18;
    positions[base] = a[0]; positions[base + 1] = a[1]; positions[base + 2] = a[2];
    positions[base + 3] = b[0]; positions[base + 4] = b[1]; positions[base + 5] = b[2];
    positions[base + 6] = c[0]; positions[base + 7] = c[1]; positions[base + 8] = c[2];
    positions[base + 9] = b[0]; positions[base + 10] = b[1]; positions[base + 11] = b[2];
    positions[base + 12] = d[0]; positions[base + 13] = d[1]; positions[base + 14] = d[2];
    positions[base + 15] = c[0]; positions[base + 16] = c[1]; positions[base + 17] = c[2];

    for (let i = 0; i < 6; i++) {
      const k = base + i * 3;
      colors[k] = col[0];
      colors[k + 1] = col[1];
      colors[k + 2] = col[2];
    }
    writeQuad = (writeQuad + 1) % MAX_QUADS;
    if (totalQuads < MAX_QUADS) totalQuads++;
  }

  function samplePoint(x, z, lift) {
    const s = sampleTerrain ? sampleTerrain(x, z, sampleTmp) : null;
    const y = s ? s.y : 0;
    return [x, y + lift, z];
  }

  function update(state) {
    if (!state.grounded || state.speedMs < 0.6) {
      lastStamp = null;
      return;
    }

    const rPos = state.renderPos;
    if (lastStamp && Math.hypot(rPos.x - lastX, rPos.z - lastZ) < 0.45) {
      return;
    }

    // World right vector for heading = 0 facing +Z: rightXZ = (-cos(h), 0, sin(h))
    const h = state.renderHeading;
    const rx = -Math.cos(h);
    const rz = Math.sin(h);

    const sliding = clamp(state.skid / 4.0, 0, 1);
    const w = 0.052 + Math.min(state.skid, 8.0) * 0.042;
    const edgeAbs = Math.abs(state.edge || 0);
    // Push snow lip to the outside of the turn (opposite edge direction)
    const lipSide = state.brakeFactor > 0.25 ? -state.brakeSide : (state.edge > 0 ? -1 : 1);
    const skiHalfStance = 0.155;

    const nowRow = [
      [
        samplePoint(rPos.x + rx * (-skiHalfStance - lipSide * w), rPos.z + rz * (-skiHalfStance - lipSide * w), 0.045),
        samplePoint(rPos.x + rx * (-skiHalfStance), rPos.z + rz * (-skiHalfStance), 0.038),
        samplePoint(rPos.x + rx * (-skiHalfStance + lipSide * w), rPos.z + rz * (-skiHalfStance + lipSide * w), 0.05),
        samplePoint(rPos.x + rx * (-skiHalfStance + lipSide * (w + 0.072 + edgeAbs * 0.05)), rPos.z + rz * (-skiHalfStance + lipSide * (w + 0.072 + edgeAbs * 0.05)), 0.075),
      ],
      [
        samplePoint(rPos.x + rx * (skiHalfStance - lipSide * w), rPos.z + rz * (skiHalfStance - lipSide * w), 0.045),
        samplePoint(rPos.x + rx * (skiHalfStance), rPos.z + rz * (skiHalfStance), 0.038),
        samplePoint(rPos.x + rx * (skiHalfStance + lipSide * w), rPos.z + rz * (skiHalfStance + lipSide * w), 0.05),
        samplePoint(rPos.x + rx * (skiHalfStance + lipSide * (w + 0.072 + edgeAbs * 0.05)), rPos.z + rz * (skiHalfStance + lipSide * (w + 0.072 + edgeAbs * 0.05)), 0.075),
      ],
    ];

    if (lastStamp) {
      const startQuad = writeQuad;
      for (let k = 0; k < 2; k++) {
        const A = lastStamp[k];
        const B = nowRow[k];
        pushQuad(A[0], A[1], B[0], B[1], sliding > 0.45 ? SCRAPE : GROOVE);
        pushQuad(A[1], A[2], B[1], B[2], sliding > 0.45 ? LIP : FLOOR);
        pushQuad(A[2], A[3], B[2], B[3], LIP);
      }
      const posAttr = geo.attributes.position;
      const colAttr = geo.attributes.color;
      if (startQuad + 6 <= MAX_QUADS) {
        posAttr.addUpdateRange(startQuad * 18, 6 * 18);
        colAttr.addUpdateRange(startQuad * 18, 6 * 18);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    lastStamp = nowRow;
    lastX = rPos.x;
    lastZ = rPos.z;
  }

  function reset() {
    positions.fill(-9999);
    geo.attributes.position.needsUpdate = true;
    lastStamp = null;
    writeQuad = 0;
    totalQuads = 0;
  }

  function setVisible(val) {
    mesh.visible = Boolean(val);
  }

  return {
    mesh,
    update,
    reset,
    setVisible,
    getQuadCount: () => totalQuads,
  };
}
