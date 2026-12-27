import * as THREE from "three";
import { samplePolyline } from "./utils.js";

/**
 * Reusable Interactive Lift Ride Controller (Phase 6 Vertical Slice #1).
 *
 * Uses the exact catenary cable polyline LUTs built by `lifts.js` (zero duplicated
 * coordinates or routes). Supports:
 * - Real-time operation by default (chair 5 m/s, gondola 6 m/s, platter 3.2 m/s)
 * - Smooth station acceleration/deceleration ramps (1.2 m/s creep in station zones)
 * - Optional accelerated travel while holding Shift (3.5x convenience boost)
 * - Pylon sheave crossing telemetry
 * - Visible rideable carrier attachment (chairlift with safety bar, gondola cabin, platter)
 * - Clean disembark directly onto DEM snow surface at base or summit unload ramp
 */

const BOARD_RADIUS_M = 24.0;
const STATION_RAMP_M = 24.0;
const FAST_MULT = 3.5;

function baseSpeedForType(liftType, isSurface) {
  if (isSurface) return 3.2;
  if (liftType === "funitel") return 7.0;
  if (liftType === "gondola" || liftType === "cable_car") return 6.0;
  return 5.0; // modern detachable express chairlift
}

function createChairRiderVisual() {
  const g = new THREE.Group();
  g.name = "active_ride_chair_carrier";
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.45, metalness: 0.65 });
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.78, metalness: 0.08 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.35, metalness: 0.2 });

  // Vertical hanger arm up to haul cable (origin sits at cable attachment point)
  const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.35, 8), steelMat);
  hanger.position.set(0, -1.18, 0);
  g.add(hanger);

  // Overhead grip clamp
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.56), steelMat);
  grip.position.set(0, 0.02, 0);
  g.add(grip);

  // Crossbar + bench seat & backrest
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.14, 0.52), cushionMat);
  seat.position.set(0, -2.35, 0.05);
  g.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.62, 0.12), accentMat);
  back.position.set(0, -2.02, -0.18);
  g.add(back);

  // Lowered safety bar + footrest
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.06, 0.06), steelMat);
  bar.position.set(0, -1.85, 0.38);
  g.add(bar);

  const footRest = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.05, 0.08), steelMat);
  footRest.position.set(0, -2.85, 0.38);
  g.add(footRest);

  return g;
}

function createGondolaRiderVisual() {
  const g = new THREE.Group();
  g.name = "active_ride_gondola_carrier";
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.45, metalness: 0.65 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.32, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x89b7d8,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });

  const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.45, 8), steelMat);
  hanger.position.set(0, -0.72, 0);
  g.add(hanger);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 2.05), steelMat);
  floor.position.set(0, -3.35, 0);
  g.add(floor);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.22, 2.05), bodyMat);
  roof.position.set(0, -1.45, 0);
  g.add(roof);

  const lowerShell = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.85, 2.02), bodyMat);
  lowerShell.position.set(0, -2.88, 0);
  g.add(lowerShell);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.96, 1.94), glassMat);
  glass.position.set(0, -2.02, 0);
  g.add(glass);

  return g;
}

function createPlatterVisual() {
  const g = new THREE.Group();
  g.name = "active_ride_platter_carrier";
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.5, metalness: 0.5 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.65, 6), poleMat);
  shaft.position.set(0, 0.85, 0);
  g.add(shaft);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 10), discMat);
  disc.position.set(0, 0.05, 0);
  g.add(disc);
  return g;
}

export function createLiftRideController({ scene, getRideableLifts, sampleTerrain }) {
  const visualGroup = new THREE.Group();
  visualGroup.name = "active_lift_ride_visual";
  visualGroup.visible = false;
  if (scene) scene.add(visualGroup);

  const chairVis = createChairRiderVisual();
  const gondolaVis = createGondolaRiderVisual();
  const platterVis = createPlatterVisual();
  visualGroup.add(chairVis, gondolaVis, platterVis);

  const posTmp = new THREE.Vector3();
  const dirTmp = new THREE.Vector3();
  const groundTmp = { y: 0, nx: 0, ny: 1, nz: 0 };

  let activeLift = null;
  let distM = 0;
  let elapsed = 0;
  let lastPylonIdx = -1;
  let justCrossedPylon = false;
  let curSpeedMs = 0;
  let curSway = 0;
  let curHeading = 0;
  let fastForward = false;
  const riderWorldPos = { x: 0, y: 0, z: 0 };

  function syncVisualVisibility() {
    if (!activeLift) {
      visualGroup.visible = false;
      return;
    }
    visualGroup.visible = true;
    const isSurf = Boolean(activeLift.isSurfaceLift);
    const isGond = !isSurf && activeLift.liftType !== "chairlift";
    chairVis.visible = !isSurf && !isGond;
    gondolaVis.visible = isGond;
    platterVis.visible = isSurf;
  }

  function findNearbyLift(x, z, radiusM = BOARD_RADIUS_M) {
    const lifts = getRideableLifts?.() || [];
    let best = null;
    let bestD = radiusM;
    for (let i = 0; i < lifts.length; i++) {
      const l = lifts[i];
      if (!l.baseStationLocal || !l.upLut) continue;
      const d = Math.hypot(x - l.baseStationLocal[0], z - l.baseStationLocal[2]);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best ? { lift: best, distanceM: bestD } : null;
  }

  function boardLift(liftOrId) {
    const lifts = getRideableLifts?.() || [];
    const target =
      typeof liftOrId === "string"
        ? lifts.find((l) => l.id === liftOrId || (l.name || "").toLowerCase().includes(liftOrId.toLowerCase()))
        : liftOrId;
    if (!target || !target.upLut) return false;

    activeLift = target;
    distM = 0;
    elapsed = 0;
    lastPylonIdx = -1;
    justCrossedPylon = false;
    fastForward = false;
    syncVisualVisibility();
    update(0, false);
    return true;
  }

  function disembark() {
    if (!activeLift) return null;
    const lift = activeLift;
    const atTop = distM >= Math.max(1, lift.upLut.total - 40);

    let exitX = riderWorldPos.x;
    let exitZ = riderWorldPos.z;
    let exitHeading = curHeading;

    if (atTop && lift.topStationLocal) {
      // Glide naturally 10 m past the unload ramp directly onto snow
      exitX = lift.topStationLocal[0] + Math.sin(curHeading) * 10.0;
      exitZ = lift.topStationLocal[2] + Math.cos(curHeading) * 10.0;
    } else if (lift.baseStationLocal && distM < 40) {
      exitX = lift.baseStationLocal[0] - Math.sin(curHeading) * 8.0;
      exitZ = lift.baseStationLocal[2] - Math.cos(curHeading) * 8.0;
    }

    const gSample = sampleTerrain ? sampleTerrain(exitX, exitZ, groundTmp) : null;
    const exitY = gSample ? gSample.y : riderWorldPos.y;

    activeLift = null;
    distM = 0;
    curSpeedMs = 0;
    fastForward = false;
    syncVisualVisibility();

    return {
      x: exitX,
      y: exitY,
      z: exitZ,
      heading: exitHeading,
      exitSpeedMs: atTop ? 3.5 : 0.0,
      atTop,
      liftName: lift.name || lift.id,
    };
  }

  function update(dt, accelerateHeld = false) {
    justCrossedPylon = false;
    if (!activeLift) return null;

    elapsed += dt;
    fastForward = Boolean(accelerateHeld);
    const total = Math.max(activeLift.upLut.total, 1);
    const cruise = baseSpeedForType(activeLift.liftType, activeLift.isSurfaceLift);

    // Smooth station creep ramps at base boarding & summit unloading ends
    const edgeDist = Math.min(distM, Math.max(0, total - distM));
    const rampT = Math.min(1, edgeDist / STATION_RAMP_M);
    const rampSpeed = 1.25 + (cruise - 1.25) * rampT;
    curSpeedMs = rampSpeed * (fastForward ? FAST_MULT : 1.0);

    distM = Math.min(total, distM + curSpeedMs * dt);

    samplePolyline(activeLift.upLut, distM, posTmp, dirTmp);
    curHeading = Math.atan2(dirTmp.x, dirTmp.z);
    curSway = activeLift.isSurfaceLift ? 0 : Math.sin(elapsed * 1.4) * 0.04;

    visualGroup.position.copy(posTmp);
    visualGroup.rotation.set(0, curHeading, curSway);

    // Rider sits on chair bench / stands on gondola floor / glides on snow for platter
    if (activeLift.isSurfaceLift) {
      const gs = sampleTerrain ? sampleTerrain(posTmp.x, posTmp.z, groundTmp) : null;
      riderWorldPos.x = posTmp.x;
      riderWorldPos.y = gs ? gs.y : posTmp.y;
      riderWorldPos.z = posTmp.z;
      visualGroup.position.set(riderWorldPos.x, riderWorldPos.y, riderWorldPos.z);
    } else if (activeLift.liftType === "chairlift") {
      riderWorldPos.x = posTmp.x;
      riderWorldPos.y = posTmp.y - 2.38;
      riderWorldPos.z = posTmp.z;
    } else {
      riderWorldPos.x = posTmp.x;
      riderWorldPos.y = posTmp.y - 3.25;
      riderWorldPos.z = posTmp.z;
    }

    // Check pylon crossings along haul cable
    const pDists = activeLift.pylonDistances || [];
    let pIdx = -1;
    for (let i = 0; i < pDists.length; i++) {
      if (distM >= pDists[i]) pIdx = i;
    }
    if (pIdx > lastPylonIdx && pIdx >= 0) {
      lastPylonIdx = pIdx;
      justCrossedPylon = true;
    }

    const reachedTop = distM >= total - 0.5;
    return {
      reachedTop,
      justCrossedPylon,
      pylonIndex: Math.max(0, lastPylonIdx + 1),
      totalPylons: pDists.length,
    };
  }

  function getState() {
    if (!activeLift) {
      return { riding: false, liftId: null, liftName: null, liftType: null, progressPct: 0 };
    }
    const total = Math.max(activeLift.upLut.total, 1);
    return {
      riding: true,
      liftId: activeLift.id,
      liftName: activeLift.name || activeLift.id,
      liftType: activeLift.isSurfaceLift ? "platter" : activeLift.liftType,
      distanceM: Number(distM.toFixed(1)),
      totalM: Number(total.toFixed(1)),
      progressPct: Number(((distM / total) * 100).toFixed(1)),
      speedMs: Number(curSpeedMs.toFixed(2)),
      fastForward,
      pylonIndex: Math.max(0, lastPylonIdx + 1),
      totalPylons: (activeLift.pylonDistances || []).length,
      heading: curHeading,
      sway: curSway,
      worldPos: { ...riderWorldPos },
    };
  }

  return {
    findNearbyLift,
    boardLift,
    disembark,
    update,
    isRiding: () => Boolean(activeLift),
    getState,
    getVisualGroup: () => visualGroup,
    getRiderPos: () => riderWorldPos,
    getHeading: () => curHeading,
  };
}
