import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { LIFT_STYLE } from "./config.js";

/**
 * Bounded, reversible in-world integration of Bob-produced stylized assets:
 *  A. Optimized Meshy Gondola (gondola_bob_poc.glb, 4k tris) on Marolires - Violettes cable
 *  B. Stylized Gondola Support Tower (tower_bob.glb, 668 tris) at exact Pylon 0
 *  C. Small Evergreen Test Group (evergreen_bob.glb, 8 trees) beside existing forest
 *  D. Procedural Valais Alpine Hut (alpine_hut_bob.glb, 1.1k tris) at clear Marolires meadow
 *
 * Uses exact EPSG:2056-derived local coordinates from features_local.json & sampleTerrain().
 * Toggle cleanly at runtime via window.__CM_BOB__.setEnabled(bool).
 */

const EVERGREEN_TEST_OFFSETS = [
  [412, 458, 1.05, 0.4],
  [424, 466, 0.92, 1.9],
  [436, 454, 1.14, 3.1],
  [446, 468, 0.88, 0.9],
  [420, 438, 0.98, 2.5],
  [434, 430, 1.10, 4.2],
  [450, 444, 0.95, 5.1],
  [462, 432, 1.04, 1.2],
];

const HUT_POS_XZ = [388, 554];
const HUT_YAW = 0.28;

function configureShadows(obj) {
  // Bob `--scene` GLB exports embed world() lights & cameras via KHR_lights_punctual!
  // Strip them so they never stack blinding extra directional/ambient lights on the main world.
  const toRemove = [];
  obj.traverse((child) => {
    if (child.isLight || child.isCamera) toRemove.push(child);
  });
  for (const node of toRemove) node.parent?.remove(node);

  obj.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    // Slight roughness clamp so Bob's PBR metals/ceramic sit naturally in ACES winter lighting
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.name?.includes("ceramic") || m.color?.getHSL({ h: 0, s: 0, l: 0 }).l > 0.82) {
        m.roughness = Math.max(m.roughness ?? 0.85, 0.84);
      }
      m.needsUpdate = true;
    }
  });
}

function measureStats(root) {
  let meshes = 0;
  let tris = 0;
  const mats = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += g.index ? Math.floor(g.index.count / 3) : Math.floor((g.attributes.position?.count || 0) / 3);
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) if (m) mats.add(m);
  });
  return { meshes, tris, materials: mats.size };
}

export async function loadBobShowcase(lifts, sampleTerrain, baseUrl = "/data/bob_showcase") {
  const loader = new GLTFLoader();
  const group = new THREE.Group();
  group.name = "bob_world_integration_showcase";

  const [gondolaGltf, towerGltf, evergreenGltf, hutGltf] = await Promise.all([
    loader.loadAsync(`${baseUrl}/gondola_bob_poc.glb`),
    loader.loadAsync(`${baseUrl}/tower_bob.glb`),
    loader.loadAsync(`${baseUrl}/evergreen_bob.glb`),
    loader.loadAsync(`${baseUrl}/alpine_hut_bob.glb`),
  ]);
  // Immediately sanitize all loaded GLBs (strips embedded Bob KHR_lights_punctual lights/cameras)
  [gondolaGltf.scene, towerGltf.scene, evergreenGltf.scene, hutGltf.scene].forEach(configureShadows);

  // Locate Marolires - Violettes (Violettes Express) exact geographic data
  const violettes = lifts.find((l) => (l.name || "").includes("Marolires - Violettes")) || lifts.find((l) => l.liftType === "gondola");
  const placements = {};

  if (violettes && Array.isArray(violettes.pylonsLocal) && violettes.pylonsLocal.length >= 2) {
    const p0 = violettes.pylonsLocal[0];
    const p1 = violettes.pylonsLocal[1];
    const dx = p1.topLocal[0] - p0.topLocal[0];
    const dy = p1.topLocal[1] - p0.topLocal[1];
    const dz = p1.topLocal[2] - p0.topLocal[2];
    const horizLen = Math.hypot(dx, dz) || 1;
    const cableYaw = Math.atan2(dx, dz);
    const rightX = -dz / horizLen;
    const rightZ = dx / horizLen;
    const gaugeHalf = LIFT_STYLE.twinGaugeHalfM.gondola ?? 2.35;

    // B. Stylized Gondola Support Tower seated at exact Pylon 0
    const tower = towerGltf.scene;
    tower.name = "bob_tower_violettes_p0";
    const tGround = sampleTerrain(p0.groundLocal[0], p0.groundLocal[2]);
    const tY = tGround ? tGround.y : p0.groundLocal[1];
    const towerScaleY = (p0.topLocal[1] - tY) / 10.0;
    tower.position.set(p0.groundLocal[0], tY, p0.groundLocal[2]);
    tower.rotation.set(0, cableYaw, 0);
    tower.scale.set(1, towerScaleY, 1);
    configureShadows(tower);
    group.add(tower);
    placements.tower = {
      lift: violettes.name,
      osmId: p0.osmId,
      posLocal: [p0.groundLocal[0], +tY.toFixed(2), p0.groundLocal[2]],
      yawDeg: +THREE.MathUtils.radToDeg(cableYaw).toFixed(1),
      scaleY: +towerScaleY.toFixed(3),
      ...measureStats(tower),
    };

    // A. Optimized Meshy Gondola hanging directly on the real sagged uphill haul cable (t = 0.28)
    const gondola = gondolaGltf.scene;
    gondola.name = "bob_gondola_violettes_hero";
    const t = 0.28;
    const sag = Math.min(horizLen * LIFT_STYLE.catenarySagRatio, LIFT_STYLE.maxSagM);
    const sagY = 4.0 * t * (1.0 - t) * sag;
    const gx = p0.topLocal[0] + dx * t + rightX * gaugeHalf;
    const gy = p0.topLocal[1] + dy * t - sagY;
    const gz = p0.topLocal[2] + dz * t + rightZ * gaugeHalf;
    gondola.position.set(gx, gy, gz);
    // Align grip directly along lift cable direction
    gondola.rotation.set(0, cableYaw, 0);
    configureShadows(gondola);
    group.add(gondola);
    placements.gondola = {
      lift: violettes.name,
      span: "pylon0 -> pylon1 (t=0.28, sagged haul cable)",
      posLocal: [+gx.toFixed(2), +gy.toFixed(2), +gz.toFixed(2)],
      yawDeg: +THREE.MathUtils.radToDeg(cableYaw).toFixed(1),
      ...measureStats(gondola),
    };
  }

  // C. Stylized Evergreen small test group beside existing forest near Marolires
  const forestTestGroup = new THREE.Group();
  forestTestGroup.name = "bob_evergreen_test_group";
  const evProto = evergreenGltf.scene;
  configureShadows(evProto);
  const evStatsOne = measureStats(evProto);
  const placedTrees = [];

  for (let i = 0; i < EVERGREEN_TEST_OFFSETS.length; i++) {
    const [tx, tz, sc, yaw] = EVERGREEN_TEST_OFFSETS[i];
    const s = sampleTerrain(tx, tz);
    if (!s) continue;
    const tree = evProto.clone(true);
    tree.position.set(tx, s.y - 0.15, tz);
    tree.rotation.set(0, yaw, 0);
    tree.scale.set(sc, sc, sc);
    forestTestGroup.add(tree);
    placedTrees.push({ posLocal: [tx, +s.y.toFixed(2), tz], scale: sc });
  }
  group.add(forestTestGroup);
  placements.evergreens = {
    count: placedTrees.length,
    perTree: evStatsOne,
    totalTris: evStatsOne.tris * placedTrees.length,
    samplePos: placedTrees[0]?.posLocal || null,
  };

  // D. Procedural Stylized Valais Alpine Hut on verified clear Marolires meadow
  const hut = hutGltf.scene;
  hut.name = "bob_alpine_hut_marolires";
  const hSample = sampleTerrain(HUT_POS_XZ[0], HUT_POS_XZ[1]);
  const hy = hSample ? hSample.y : 162;
  hut.position.set(HUT_POS_XZ[0], hy, HUT_POS_XZ[1]);
  hut.rotation.set(0, HUT_YAW, 0);
  configureShadows(hut);
  group.add(hut);
  placements.hut = {
    location: "Marolires clear meadow (51.6 m from nearest real building)",
    posLocal: [HUT_POS_XZ[0], +hy.toFixed(2), HUT_POS_XZ[1]],
    slopeDeg: hSample ? +hSample.slopeDeg.toFixed(1) : null,
    yawDeg: +THREE.MathUtils.radToDeg(HUT_YAW).toFixed(1),
    ...measureStats(hut),
  };

  let enabled = true;
  return {
    group,
    placements,
    isEnabled: () => enabled,
    setEnabled(val) {
      enabled = Boolean(val);
      group.visible = enabled;
    },
  };
}
