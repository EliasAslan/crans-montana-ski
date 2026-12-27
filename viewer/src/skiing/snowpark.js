import * as THREE from "three";

/**
 * Phase 5 — Crans-Montana `7c Snowpark` (Fun Zone / Alaia Park Corridor).
 *
 * Placement is anchored directly to verified LV95/local corridor coordinates from
 * `data/processed/tier1/snowpark_verified_gis.json` (served by Snowpark platter `ref F`,
 * `osm_way_462136142`, top [-973, 756, -457] -> base [-1033, 635, 46]).
 *
 * Provenance note:
 * - Corridor bounds, elevation drop & lift pairing: verified (swissALTI3D 2m, DSM 0.5m,
 *   SWISSIMAGE 2020/2023).
 * - Individual kickers, boxes & rails below: stylized seasonal park layout placed strictly
 *   inside the verified 7c corridor (seasonalFeaturesConfirmed: false).
 *
 * Collision & height queries are 100% pure JS (zero Three.js allocations or raycasts)
 * so the 120 Hz fixed-timestep loop stays deterministic and fast.
 */

export const SNOWPARK_7C_CORRIDOR = {
  id: "7c_snowpark",
  label: "7c Snowpark",
  spawnX: -951.0,
  spawnZ: -414.0,
  spawnHeading: -0.02, // South (+Z) down the progression line
  bounds: { minX: -1015, maxX: -908, minZ: -420, maxZ: -26 },
  provenance: "verified_corridor_procedural_seasonal_features",
};

// Progression line feature definitions (local metric coords, +Z = South downhill)
const KICKER_DEFS = [
  {
    id: "kicker_m",
    label: "Medium Kicker",
    cx: -951.0,
    zStart: -316.0,   // takeoff lip start
    zLip: -302.0,     // peak lip edge (14 m ramp)
    zDropEnd: -294.0, // 8 m gap table
    zLandEnd: -274.0, // 20 m sloped landing transition
    halfWidth: 4.6,
    lipHeight: 2.35,
  },
  {
    id: "kicker_l",
    label: "Pro Kicker",
    cx: -955.0,
    zStart: -214.0,   // takeoff lip start
    zLip: -196.0,     // peak lip edge (18 m ramp)
    zDropEnd: -186.0, // 10 m gap table
    zLandEnd: -162.0, // 24 m sloped landing transition
    halfWidth: 5.4,
    lipHeight: 3.15,
  },
];

const RAIL_DEFS = [
  {
    id: "wide_box",
    label: "Wide Box",
    kind: "box",
    x0: -950.0, z0: -362.0,
    x1: -950.0, z1: -348.0,
    heightOffset: 0.42,
    width: 1.28,
    snapRadius: 0.92,
  },
  {
    id: "flat_rail",
    label: "Flat Rail",
    kind: "rail",
    x0: -954.0, z0: -252.0,
    x1: -954.0, z1: -239.0,
    heightOffset: 0.56,
    width: 0.14,
    snapRadius: 0.62,
  },
  {
    id: "bonus_box",
    label: "Side Box",
    kind: "box",
    x0: -938.0, z0: -251.0,
    x1: -938.0, z1: -239.0,
    heightOffset: 0.46,
    width: 1.15,
    snapRadius: 0.88,
  },
  {
    id: "down_rail",
    label: "Down Rail",
    kind: "rail",
    x0: -958.0, z0: -148.0,
    x1: -959.0, z1: -130.0,
    heightOffset: 0.60,
    width: 0.14,
    snapRadius: 0.65,
  },
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Pure analytical kicker offset & local Z slope relative to base terrain.
 * Returns { h, dhdz } or null outside footprint.
 */
function evalKickerOffset(def, x, z) {
  if (z < def.zStart || z > def.zLandEnd) return null;
  const dx = Math.abs(x - def.cx);
  const fullW = def.halfWidth + 2.2;
  if (dx > fullW) return null;

  // Smooth lateral taper for sculpted snow deck & sloped side shoulders
  const sideFrac = dx <= def.halfWidth ? 1.0 : 1.0 - smoothstep((dx - def.halfWidth) / 2.2);
  let profile = 0;
  let dProfileDz = 0;

  if (z <= def.zLip) {
    // Concave-to-straight freestyle transition ramp up to sharp lip
    const len = def.zLip - def.zStart;
    const t = (z - def.zStart) / len;
    profile = t * t * (0.35 + 0.65 * t);
    dProfileDz = (2 * t * (0.35 + 0.65 * t) + t * t * 0.65) / len;
  } else if (z <= def.zDropEnd) {
    // Elevated deck / table behind the lip (safe forgiving table top)
    const len = def.zDropEnd - def.zLip;
    const t = (z - def.zLip) / len;
    profile = 1.0 - 0.14 * t;
    dProfileDz = -0.14 / len;
  } else {
    // Smooth downhill landing roll-out
    const len = def.zLandEnd - def.zDropEnd;
    const t = (z - def.zDropEnd) / len;
    profile = 0.86 * (1.0 - smoothstep(t));
    dProfileDz = -0.86 * (6 * t * (1 - t)) / len;
  }

  return {
    h: def.lipHeight * profile * sideFrac,
    dhdz: def.lipHeight * dProfileDz * sideFrac,
    isLipZone: z >= def.zStart && z <= def.zLip && sideFrac > 0.7,
    isDeck: sideFrac > 0.7,
  };
}

export function createSnowpark({ sampleTerrain }) {
  const group = new THREE.Group();
  group.name = "snowpark_7c_group";

  // Precomputed grounded rail splines for O(1) pure-JS queries
  const rails = [];
  const tmpSample = { y: 0, nx: 0, ny: 1, nz: 0 };

  function terrainY(x, z) {
    const s = sampleTerrain(x, z, tmpSample);
    return s ? s.y : 0;
  }

  // Materials matching the Crans-Montana resort palette (pine-teal, terracotta, warm-sand, steel)
  const snowDeckMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    roughness: 0.72,
    metalness: 0.02,
  });
  const lipStripeMat = new THREE.MeshStandardMaterial({
    color: 0xd9582e,
    roughness: 0.55,
    metalness: 0.05,
  });
  const boxTopMat = new THREE.MeshStandardMaterial({
    color: 0x205d6b,
    roughness: 0.24,
    metalness: 0.18,
  });
  const boxTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    roughness: 0.62,
    metalness: 0.28,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.20,
    metalness: 0.88,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: 0x2b3440,
    roughness: 0.58,
    metalness: 0.65,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x1d4f5a,
    roughness: 0.68,
    metalness: 0.05,
  });
  const poleOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xe05a2b,
    roughness: 0.5,
  });
  const poleTealMat = new THREE.MeshStandardMaterial({
    color: 0x267587,
    roughness: 0.5,
  });

  // 1. Build Start Gate Arch at top of 7c Snowpark
  function buildStartGate() {
    const gx = SNOWPARK_7C_CORRIDOR.spawnX;
    const gz = -394.0;
    const span = 9.0;
    const leftY = terrainY(gx - span * 0.5, gz);
    const rightY = terrainY(gx + span * 0.5, gz);
    const baseY = Math.min(leftY, rightY);
    const topY = baseY + 5.4;
    const embedY = baseY - 1.2;
    const postH = topY - embedY;
    const archH = 5.4;

    const postGeo = new THREE.CylinderGeometry(0.16, 0.20, postH, 12);
    const postL = new THREE.Mesh(postGeo, stanchionMat);
    postL.position.set(gx - span * 0.5, embedY + postH * 0.5, gz);
    postL.castShadow = true;
    const postR = new THREE.Mesh(postGeo, stanchionMat);
    postR.position.set(gx + span * 0.5, embedY + postH * 0.5, gz);
    postR.castShadow = true;

    const beamGeo = new THREE.BoxGeometry(span + 0.8, 0.92, 0.28);
    const beam = new THREE.Mesh(beamGeo, bannerMat);
    beam.position.set(gx, baseY + archH + 0.1, gz);
    beam.castShadow = true;

    const trimGeo = new THREE.BoxGeometry(span + 0.82, 0.16, 0.30);
    const trim = new THREE.Mesh(trimGeo, lipStripeMat);
    trim.position.set(gx, baseY + archH - 0.36, gz);

    // Crisp canvas sign reading "7c · SNOWPARK"
    const cvs = document.createElement("canvas");
    cvs.width = 512;
    cvs.height = 96;
    const ctx = cvs.getContext("2d");
    ctx.fillStyle = "#1d4f5a";
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = "#e05a2b";
    ctx.fillRect(0, 82, 512, 14);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 50px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("7c · SNOWPARK", 256, 44);
    const signTex = new THREE.CanvasTexture(cvs);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55 });
    const signGeo = new THREE.PlaneGeometry(span * 0.9, 0.86);
    const signN = new THREE.Mesh(signGeo, signMat);
    signN.position.set(gx, baseY + archH + 0.1, gz - 0.15);
    signN.rotation.y = Math.PI;
    const signS = new THREE.Mesh(signGeo, signMat);
    signS.position.set(gx, baseY + archH + 0.1, gz + 0.15);

    group.add(postL, postR, beam, trim, signN, signS);
  }

  // 2. Build Sculpted Snow Kickers (matching `evalKickerOffset` identically!)
  function buildKickerMesh(def) {
    const segX = 18;
    const segZ = 34;
    const fullHalfW = def.halfWidth + 2.2;
    const positions = [];
    const indices = [];

    for (let iz = 0; iz <= segZ; iz++) {
      const tz = iz / segZ;
      const z = def.zStart + (def.zLandEnd - def.zStart) * tz;
      for (let ix = 0; ix <= segX; ix++) {
        const tx = ix / segX;
        const x = def.cx - fullHalfW + fullHalfW * 2 * tx;
        const baseY = terrainY(x, z);
        const k = evalKickerOffset(def, x, z);
        const h = k ? k.h : 0;
        positions.push(x, baseY + h - (h < 0.03 ? 0.06 : 0), z);
      }
    }
    const stride = segX + 1;
    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, snowDeckMat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);

    // High-contrast terracotta lip paint strips so takeoff edge reads clearly at speed
    const lipGeo = new THREE.BoxGeometry(def.halfWidth * 1.92, 0.08, 0.55);
    const lipY = terrainY(def.cx, def.zLip) + def.lipHeight + 0.02;
    const lipStrip = new THREE.Mesh(lipGeo, lipStripeMat);
    lipStrip.position.set(def.cx, lipY, def.zLip - 0.15);
    group.add(lipStrip);

    // Left/right lip marker bamboo stakes
    const stakeGeo = new THREE.CylinderGeometry(0.05, 0.06, 2.2, 8);
    for (const s of [-1, 1]) {
      const sx = def.cx + s * (def.halfWidth + 0.25);
      const sy = terrainY(sx, def.zLip) + def.lipHeight * 0.88;
      const stake = new THREE.Mesh(stakeGeo, poleOrangeMat);
      stake.position.set(sx, sy + 0.9, def.zLip);
      stake.castShadow = true;
      group.add(stake);
    }
  }

  // 3. Build Rails & Boxes + Register Pure-JS Grind Splines
  function buildRailFeature(def) {
    const y0Base = terrainY(def.x0, def.z0);
    const y1Base = terrainY(def.x1, def.z1);
    const p0 = new THREE.Vector3(def.x0, y0Base + def.heightOffset, def.z0);
    const p1 = new THREE.Vector3(def.x1, y1Base + def.heightOffset, def.z1);
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const length = dir.length();
    const unitDir = dir.clone().normalize();
    const mid = p0.clone().add(p1).multiplyScalar(0.5);

    const railGroup = new THREE.Group();
    railGroup.name = `park_${def.id}`;

    if (def.kind === "box") {
      // Wide forgiving practice box with slick teal top & dark side walls
      const topGeo = new THREE.BoxGeometry(def.width, 0.14, length);
      const topMesh = new THREE.Mesh(topGeo, boxTopMat);
      topMesh.position.copy(mid);
      topMesh.lookAt(mid.clone().add(unitDir));
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      railGroup.add(topMesh);

      const trimGeo = new THREE.BoxGeometry(def.width + 0.08, 0.10, length + 0.06);
      const trimMesh = new THREE.Mesh(trimGeo, boxTrimMat);
      trimMesh.position.copy(mid).add(new THREE.Vector3(0, -0.09, 0));
      trimMesh.lookAt(trimMesh.position.clone().add(unitDir));
      trimMesh.castShadow = true;
      railGroup.add(trimMesh);

      // Anchor base skirt cleanly into snow slope (zero floating corners)
      const legCount = 4;
      const legGeo = new THREE.BoxGeometry(def.width * 0.88, 1.4, 0.45);
      for (let i = 0; i < legCount; i++) {
        const t = legCount === 1 ? 0.5 : i / (legCount - 1);
        const px = def.x0 + (def.x1 - def.x0) * t;
        const pz = def.z0 + (def.z1 - def.z0) * t;
        const py = p0.y + (p1.y - p0.y) * t;
        const leg = new THREE.Mesh(legGeo, boxTrimMat);
        leg.position.set(px, py - 0.72, pz);
        leg.castShadow = true;
        railGroup.add(leg);
      }

      // Sculpted snow ride-on ramp kissing the box front edge flush (physical entry)
      const rampGeo = new THREE.BoxGeometry(def.width * 1.12, def.heightOffset * 0.85, 2.4);
      const ramp = new THREE.Mesh(rampGeo, snowDeckMat);
      ramp.position.set(p0.x, y0Base + def.heightOffset * 0.12, p0.z - 1.05);
      ramp.rotation.x = -0.16;
      ramp.receiveShadow = true;
      railGroup.add(ramp);
    } else {
      // Brushed steel cylindrical jib rail + anchored stanchion posts
      const tubeGeo = new THREE.CylinderGeometry(0.068, 0.068, length, 14);
      tubeGeo.rotateX(Math.PI / 2);
      const tubeMesh = new THREE.Mesh(tubeGeo, steelMat);
      tubeMesh.position.copy(mid);
      tubeMesh.lookAt(mid.clone().add(unitDir));
      tubeMesh.castShadow = true;
      railGroup.add(tubeMesh);

      // Subtle orange end caps for high visibility approaching downhill
      const capGeo = new THREE.SphereGeometry(0.072, 10, 8);
      const cap0 = new THREE.Mesh(capGeo, lipStripeMat);
      cap0.position.copy(p0);
      const cap1 = new THREE.Mesh(capGeo, lipStripeMat);
      cap1.position.copy(p1);
      railGroup.add(cap0, cap1);

      const postCount = length > 14 ? 4 : 3;
      for (let i = 0; i < postCount; i++) {
        const t = i / (postCount - 1);
        const px = def.x0 + (def.x1 - def.x0) * t;
        const pz = def.z0 + (def.z1 - def.z0) * t;
        const py = p0.y + (p1.y - p0.y) * t;
        const gY = terrainY(px, pz);
        const h = Math.max(0.5, py - gY + 0.35);
        const postGeo = new THREE.CylinderGeometry(0.048, 0.056, h, 8);
        const post = new THREE.Mesh(postGeo, stanchionMat);
        post.position.set(px, gY + h * 0.5 - 0.35, pz);
        post.castShadow = true;
        railGroup.add(post);
      }
    }

    group.add(railGroup);

    rails.push({
      id: def.id,
      label: def.label,
      kind: def.kind,
      x0: p0.x, y0: p0.y, z0: p0.z,
      x1: p1.x, y1: p1.y, z1: p1.z,
      dx: dir.x, dy: dir.y, dz: dir.z,
      lenSq: dir.lengthSq(),
      length,
      dirX: unitDir.x, dirY: unitDir.y, dirZ: unitDir.z,
      width: def.width,
      snapRadius: def.snapRadius,
    });
  }

  // 4. Flanking Park Marker Poles defining the flow corridor down to ref F platter base
  function buildCorridorFlags() {
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.055, 2.35, 8);
    const flagGeo = new THREE.BoxGeometry(0.55, 0.38, 0.03);
    const stations = [-382, -356, -328, -288, -258, -226, -186, -158, -124, -88];
    stations.forEach((z, idx) => {
      const cx = -950.0 - (idx / stations.length) * 10.0;
      const mat = idx % 2 === 0 ? poleOrangeMat : poleTealMat;
      for (const s of [-1, 1]) {
        const px = cx + s * 17.5;
        const py = terrainY(px, z);
        const pole = new THREE.Mesh(poleGeo, mat);
        pole.position.set(px, py + 1.05, z);
        const flag = new THREE.Mesh(flagGeo, mat);
        flag.position.set(px - s * 0.28, py + 1.95, z);
        group.add(pole, flag);
      }
    });
  }

  let initialized = false;
  function build() {
    if (initialized) return;
    initialized = true;
    buildStartGate();
    for (const k of KICKER_DEFS) buildKickerMesh(k);
    for (const r of RAIL_DEFS) buildRailFeature(r);
    buildCorridorFlags();
  }

  // Pure-JS terrain height override over kicker ramps/decks/landings
  function sampleParkHeight(x, z, baseSample) {
    if (x < -980 || x > -925 || z < -330 || z > -150) return null;
    for (let i = 0; i < KICKER_DEFS.length; i++) {
      const k = evalKickerOffset(KICKER_DEFS[i], x, z);
      if (k && k.h > 0.01) {
        // Combine terrain normal slope with kicker Z ramp slope
        const ny0 = Math.max(0.25, baseSample.ny);
        const dBaseDz = -baseSample.nz / ny0;
        const dBaseDx = -baseSample.nx / ny0;
        const totalDz = dBaseDz + k.dhdz;
        const nx = -dBaseDx;
        const ny = 1.0;
        const nz = -totalDz;
        const inv = 1.0 / Math.hypot(nx, ny, nz);
        return {
          y: baseSample.y + k.h,
          nx: nx * inv,
          ny: ny * inv,
          nz: nz * inv,
          isLipZone: k.isLipZone,
          featureId: KICKER_DEFS[i].id,
        };
      }
    }
    return null;
  }

  // Pure-JS rail/box proximity check (zero allocations)
  function queryRail(x, y, z, out) {
    if (x < -980 || x > -925 || z < -375 || z > -120) return null;
    for (let i = 0; i < rails.length; i++) {
      const r = rails[i];
      const tRaw = ((x - r.x0) * r.dx + (z - r.z0) * r.dz) / (r.dx * r.dx + r.dz * r.dz);
      if (tRaw < -0.02 || tRaw > 1.02) continue;
      const t = clamp(tRaw, 0, 1);
      const rx = r.x0 + r.dx * t;
      const ry = r.y0 + r.dy * t;
      const rz = r.z0 + r.dz * t;
      const dLat = Math.hypot(x - rx, z - rz);
      if (dLat > r.snapRadius) continue;
      const dy = y - ry;
      // Forgiving ride-on envelope for wide boxes; clean jump-on envelope for steel rails
      const minDy = r.kind === "box" ? -0.68 : -0.58;
      const maxDy = r.kind === "box" ? 0.76 : 0.78;
      if (dy < minDy || dy > maxDy) continue;

      out.hit = true;
      out.id = r.id;
      out.label = r.label;
      out.kind = r.kind;
      out.t = t;
      out.length = r.length;
      out.x0 = r.x0; out.y0 = r.y0; out.z0 = r.z0;
      out.x1 = r.x1; out.y1 = r.y1; out.z1 = r.z1;
      out.rx = rx;
      out.ry = ry;
      out.rz = rz;
      out.dirX = r.dirX;
      out.dirY = r.dirY;
      out.dirZ = r.dirZ;
      out.width = r.width;
      return out;
    }
    return null;
  }

  function getSummary() {
    return {
      corridor: SNOWPARK_7C_CORRIDOR,
      built: initialized,
      kickers: KICKER_DEFS.map((k) => ({ id: k.id, label: k.label, cx: k.cx, zStart: k.zStart, zLip: k.zLip, lipHeight: k.lipHeight })),
      rails: rails.map((r) => ({ id: r.id, label: r.label, kind: r.kind, length: r.length, x0: r.x0, y0: r.y0, z0: r.z0, x1: r.x1, y1: r.y1, z1: r.z1 })),
    };
  }

  return {
    group,
    build,
    sampleParkHeight,
    queryRail,
    getSummary,
    corridor: SNOWPARK_7C_CORRIDOR,
  };
}
