import * as THREE from "three";

/**
 * Rock-Solid, Zero-Shake Aerial Camera & Navigation Rig:
 *
 * Stability guarantees:
 * - Zero feedback oscillation during pan (exact FOV-calibrated projection pan, never lagging ray feedback)
 * - Zero sudden zoom jumps (clamped horizontal-plane cursor pull + smooth terrain Y tracking)
 * - Zero terrain clipping (5-point terrain footprint clearance around camera + smooth uphill lift)
 * - Zero mode-switching snaps (one unified spherical rig for Mouse, Trackpad, Touch, and WASD)
 *
 * Controls:
 * - Left-drag: smooth 1:1 ground-plane Pan (when holding WASD, steers camera smoothly!)
 * - Right-drag / Middle-drag / Shift+Left: smooth turntable Orbit & Pitch
 * - Wheel / Trackpad Pinch: smooth cursor-anchored exponential Zoom (14.5 km -> 10 m)
 * - Double-Left-Click: smooth cubic glide to point; Double-Right-Click: smooth zoom out
 * - WASD / Arrows: smooth velocity-damped aerial glide (Q/E climb/descend, Shift turbo)
 *   + dragging EITHER mouse button while pressing WASD steers your heading & pitch effortlessly!
 */

export const SECTOR_VIEWS = [
  { id: "overview", key: "1", label: "Overview", pos: [-1600, 3400, 5000], target: [-100, 650, -900] },
  { id: "plaine-morte", key: "2", label: "Plaine Morte", pos: [-1100, 2150, -2550], target: [-130, 1360, -4380] },
  { id: "bella-lui", key: "3", label: "Bella Lui", pos: [-1650, 1750, -350], target: [-395, 1020, -1690] },
  { id: "cry-der", key: "4", label: "Cry d'Er", pos: [-2050, 1520, 1050], target: [-890, 755, -490] },
  { id: "violettes", key: "5", label: "Violettes", pos: [1750, 1500, 250], target: [580, 720, -1325] },
  { id: "aminona", key: "6", label: "Aminona", pos: [4050, 1550, 700], target: [2150, 680, -1550] },
  { id: "village", key: "7", label: "Village", pos: [-2550, 920, 3950], target: [-1150, 45, 2050] },
];

const FLY_KEYS = new Set(["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
const WORLD_CLAMP = { minX: -4600, maxX: 5600, minZ: -6600, maxZ: 5600 };

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clampWorldXZ(vec) {
  vec.x = THREE.MathUtils.clamp(vec.x, WORLD_CLAMP.minX, WORLD_CLAMP.maxX);
  vec.z = THREE.MathUtils.clamp(vec.z, WORLD_CLAMP.minZ, WORLD_CLAMP.maxZ);
}

export function createNavigationController(camera, domElement, getSampleTerrain, onActiveViewChange) {
  const MIN_DIST = 10;
  const MAX_DIST = 14800;
  const DAMPING = 9.0;

  const target = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const desiredSpherical = new THREE.Spherical();

  const keyVel = new THREE.Vector3();
  let flight = null;
  let activeViewId = "overview";
  const keys = new Set();

  // Reusable scratch objects (zero per-frame allocations)
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const refPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const planeHit = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  const offsetTmp = new THREE.Vector3();

  function isAnyMoveKeyHeld() {
    for (const k of keys) {
      if (FLY_KEYS.has(k)) return true;
    }
    return false;
  }

  /**
   * 5-point terrain footprint max height around (x, z) so steep 40+ deg slopes never clip
   * the camera's near plane. Costs 5 O(1) lookups (~0.002 ms).
   */
  function sampleSafeGroundY(sample, x, z, radiusM) {
    let maxY = -Infinity;
    const c = sample(x, z);
    if (c) maxY = Math.max(maxY, c.y);
    const e1 = sample(x + radiusM, z);
    if (e1) maxY = Math.max(maxY, e1.y);
    const e2 = sample(x - radiusM, z);
    if (e2) maxY = Math.max(maxY, e2.y);
    const e3 = sample(x, z + radiusM);
    if (e3) maxY = Math.max(maxY, e3.y);
    const e4 = sample(x, z - radiusM);
    if (e4) maxY = Math.max(maxY, e4.y);
    return maxY > -Infinity ? maxY : null;
  }

  /**
   * Ultra-fast (~0.02 ms) analytical heightfield raymarch for hover telemetry & double-click focus.
   */
  function raycastTerrainAt(clientX, clientY, outPoint) {
    const rect = domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const sample = getSampleTerrain?.();
    if (sample) {
      const origin = raycaster.ray.origin;
      const dir = raycaster.ray.direction;
      let prevT = 0;
      let t = 8;
      for (let i = 0; i < 48; i++) {
        const px = origin.x + dir.x * t;
        const py = origin.y + dir.y * t;
        const pz = origin.z + dir.z * t;
        const g = sample(px, pz);
        if (g && py <= g.y) {
          let lo = prevT;
          let hi = t;
          for (let b = 0; b < 6; b++) {
            const mid = (lo + hi) * 0.5;
            const mg = sample(origin.x + dir.x * mid, origin.z + dir.z * mid);
            if (mg && origin.y + dir.y * mid <= mg.y) hi = mid;
            else lo = mid;
          }
          const finalT = (lo + hi) * 0.5;
          outPoint.set(origin.x + dir.x * finalT, origin.y + dir.y * finalT, origin.z + dir.z * finalT);
          const fg = sample(outPoint.x, outPoint.z);
          if (fg) outPoint.y = fg.y;
          return true;
        }
        prevT = t;
        t += Math.max(12, t * 0.14);
        if (t > 24000) break;
      }
    }

    refPlane.constant = -target.y;
    return Boolean(raycaster.ray.intersectPlane(refPlane, outPoint));
  }

  function setFromPosTarget(posVec, tgtVec) {
    target.copy(tgtVec);
    desiredTarget.copy(tgtVec);
    offsetTmp.copy(posVec).sub(tgtVec);
    spherical.setFromVector3(offsetTmp);
    desiredSpherical.copy(spherical);
    camera.position.copy(posVec);
    camera.lookAt(target);
  }

  function cancelFlight() {
    if (!flight) return;
    flight = null;
    desiredTarget.copy(target);
    desiredSpherical.copy(spherical);
  }

  function flyTo(posArr, targetArr, duration = 0.85, viewId = null) {
    keyVel.set(0, 0, 0);
    flight = {
      startPos: camera.position.clone(),
      startTarget: target.clone(),
      endPos: new THREE.Vector3(...posArr),
      endTarget: new THREE.Vector3(...targetArr),
      elapsed: 0,
      duration,
    };
    if (viewId !== null) {
      activeViewId = viewId;
      onActiveViewChange?.(viewId);
    }
  }

  function flyToSector(id) {
    const view = SECTOR_VIEWS.find((v) => v.id === id);
    if (!view) return;
    flyTo(view.pos, view.target, 0.9, view.id);
  }

  function alignNorth() {
    cancelFlight();
    desiredSpherical.theta = 0;
  }

  function focusPoint(worldPoint) {
    const nextDist = THREE.MathUtils.clamp(spherical.radius * 0.44, 24, 1500);
    offsetTmp.copy(camera.position).sub(target);
    if (offsetTmp.lengthSq() < 1) offsetTmp.set(0, 0.45, 0.88);
    offsetTmp.normalize().multiplyScalar(nextDist);
    const minY = nextDist < 65 ? Math.max(6, nextDist * 0.20) : Math.max(18, nextDist * 0.30);
    if (offsetTmp.y < minY) offsetTmp.y = minY;
    const nextPos = worldPoint.clone().add(offsetTmp);
    flyTo([nextPos.x, nextPos.y, nextPos.z], [worldPoint.x, worldPoint.y, worldPoint.z], 0.72);
  }

  function zoomOutStep() {
    cancelFlight();
    desiredSpherical.radius = THREE.MathUtils.clamp(desiredSpherical.radius * 2.15, MIN_DIST, MAX_DIST);
    if (desiredSpherical.phi > Math.PI * 0.43) desiredSpherical.phi = Math.PI * 0.40;
  }

  function focusFeaturePoints(pointsLocal) {
    if (!pointsLocal || pointsLocal.length === 0) return;
    const box = new THREE.Box3();
    for (const pt of pointsLocal) box.expandByPoint(new THREE.Vector3(pt[0], pt[1], pt[2]));
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const radius = Math.max(size.length() * 0.5, 80);
    const dist = THREE.MathUtils.clamp(radius * 1.4, 140, 2400);
    offsetTmp.copy(camera.position).sub(target);
    if (offsetTmp.lengthSq() < 1) offsetTmp.set(-0.4, 0.55, 0.7);
    offsetTmp.normalize().multiplyScalar(dist);
    if (offsetTmp.y < dist * 0.3) offsetTmp.y = dist * 0.35;
    const nextPos = center.clone().add(offsetTmp);
    flyTo([nextPos.x, nextPos.y, nextPos.z], [center.x, center.y, center.z], 0.80);
  }

  /**
   * FOV-calibrated, zero-oscillation 1:1 ground-plane pan.
   * Uses exact viewport height & camera FOV so dragging 100 px moves the terrain cleanly
   * under the cursor without any damped-camera ray feedback loop!
   */
  function applySmoothPan(dx, dy) {
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) fwd.normalize();
    else fwd.set(0, 0, -1);
    right.set(-fwd.z, 0, fwd.x);

    const viewH = Math.max(domElement.clientHeight, 300);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const worldPerPx = (2 * desiredSpherical.radius * Math.tan(fovRad * 0.5)) / viewH;
    // Slightly boost forward pan at grazing pitch angles so panning feels uniform
    const tiltFactor = 1.0 / Math.max(Math.cos(spherical.phi), 0.38);

    desiredTarget.addScaledVector(right, -dx * worldPerPx);
    desiredTarget.addScaledVector(fwd, dy * worldPerPx * Math.min(tiltFactor, 2.2));
    clampWorldXZ(desiredTarget);
  }

  /**
   * Stable, zero-jump cursor-anchored exponential zoom.
   * Intersects the horizontal plane through desiredTarget.y and clamps pull distance so
   * scrolling over a steep ridge or valley edge can NEVER teleport the camera!
   */
  function applyCursorZoom(clientX, clientY, zoomFactor) {
    const prevRadius = desiredSpherical.radius;
    const nextRadius = THREE.MathUtils.clamp(prevRadius * zoomFactor, MIN_DIST, MAX_DIST);
    const ratio = nextRadius / Math.max(prevRadius, 1e-4);

    if (ratio < 0.999) {
      const rect = domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);

      refPlane.constant = -desiredTarget.y;
      if (raycaster.ray.intersectPlane(refPlane, planeHit)) {
        // Clamp cursor pull offset so shallow horizon rays never cause a sudden jump
        const dx = planeHit.x - desiredTarget.x;
        const dz = planeHit.z - desiredTarget.z;
        const distXZ = Math.hypot(dx, dz);
        const maxPullDist = prevRadius * 0.95;
        if (distXZ > maxPullDist && distXZ > 1e-4) {
          const s = maxPullDist / distXZ;
          planeHit.x = desiredTarget.x + dx * s;
          planeHit.z = desiredTarget.z + dz * s;
        }
        const pull = (1 - ratio) * 0.28; // restrained pull so zooming in/out stays anchored on target
        desiredTarget.x += (planeHit.x - desiredTarget.x) * pull;
        desiredTarget.z += (planeHit.z - desiredTarget.z) * pull;
        clampWorldXZ(desiredTarget);
      }

      // Gentle auto-tilt toward horizon when zooming below 80 m
      if (nextRadius < 80 && desiredSpherical.phi < 1.24) {
        const closeT = 1.0 - nextRadius / 80;
        desiredSpherical.phi = THREE.MathUtils.lerp(desiredSpherical.phi, 1.30, (1 - ratio) * 0.45 * closeT);
      }
    }
    desiredSpherical.radius = nextRadius;
  }

  // --- Mouse & Multi-Touch Handlers ---
  let dragMode = null; // "pan" | "orbit"
  let lastX = 0;
  let lastY = 0;
  let lastRightClickTs = 0;
  let lastTapTs = 0;
  const activeTouches = new Map();
  let prevTouchDist = 0;
  let prevTouchAngle = 0;
  let prevTouchMidX = 0;
  let prevTouchMidY = 0;
  let touchIntent = null; // null | "pinch" | "pan" | "rotate" — prevents fighting gestures

  domElement.style.touchAction = "none";
  domElement.style.cursor = "grab";
  domElement.addEventListener("contextmenu", (e) => e.preventDefault());

  function readTwoTouchMetrics() {
    const pts = Array.from(activeTouches.values());
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.hypot(dx, dy),
      angle: Math.atan2(dy, dx),
      midX: (pts[0].x + pts[1].x) * 0.5,
      midY: (pts[0].y + pts[1].y) * 0.5,
    };
  }

  domElement.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      domElement.setPointerCapture(e.pointerId);
      if (activeTouches.size === 1) {
        const now = performance.now();
        if (now - lastTapTs < 300) {
          if (raycastTerrainAt(e.clientX, e.clientY, planeHit)) focusPoint(planeHit);
          lastTapTs = 0;
        } else {
          lastTapTs = now;
        }
        lastX = e.clientX;
        lastY = e.clientY;
      } else if (activeTouches.size === 2) {
        const m = readTwoTouchMetrics();
        prevTouchDist = m.dist;
        prevTouchAngle = m.angle;
        prevTouchMidX = m.midX;
        prevTouchMidY = m.midY;
        touchIntent = null;
      }
      return;
    }

    if (e.pointerType === "mouse") {
      lastX = e.clientX;
      lastY = e.clientY;
      if (e.button === 2) {
        const now = performance.now();
        if (now - lastRightClickTs < 330) {
          zoomOutStep();
          lastRightClickTs = 0;
          return;
        }
        lastRightClickTs = now;
        dragMode = "orbit";
        domElement.style.cursor = "move";
      } else if (e.button === 1 || (e.button === 0 && (e.shiftKey || e.altKey || e.ctrlKey))) {
        dragMode = "orbit";
        domElement.style.cursor = "move";
      } else if (e.button === 0) {
        dragMode = "pan";
        domElement.style.cursor = "grabbing";
      }
      domElement.setPointerCapture(e.pointerId);
    }
  });

  domElement.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") {
      if (!activeTouches.has(e.pointerId)) return;
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      cancelFlight();

      if (activeTouches.size === 1) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        applySmoothPan(dx, dy);
      } else if (activeTouches.size === 2) {
        const m = readTwoTouchMetrics();
        const dDist = m.dist - prevTouchDist;
        const dMid = Math.hypot(m.midX - prevTouchMidX, m.midY - prevTouchMidY);
        let dAng = m.angle - prevTouchAngle;
        if (dAng > Math.PI) dAng -= Math.PI * 2;
        if (dAng < -Math.PI) dAng += Math.PI * 2;

        // Lock gesture intent once a clear movement threshold is crossed so gestures never fight!
        if (!touchIntent) {
          if (Math.abs(dDist) > 10) touchIntent = "pinch";
          else if (Math.abs(dAng) > 0.08) touchIntent = "rotate";
          else if (dMid > 8) touchIntent = "pan";
        }
        if (touchIntent === "pinch" && prevTouchDist > 12 && m.dist > 12) {
          applyCursorZoom(m.midX, m.midY, prevTouchDist / m.dist);
        } else if (touchIntent === "rotate") {
          desiredSpherical.theta -= dAng * 0.9;
        } else if (touchIntent === "pan") {
          applySmoothPan(m.midX - prevTouchMidX, m.midY - prevTouchMidY);
        }

        prevTouchDist = m.dist;
        prevTouchAngle = m.angle;
        prevTouchMidX = m.midX;
        prevTouchMidY = m.midY;
      }
      return;
    }

    if (!dragMode) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) === 0) return;

    cancelFlight();

    // SMART WASD + MOUSE HARMONY: while gliding with WASD, dragging EITHER mouse button
    // smoothly steers your heading & pitch around the rig — zero fight, zero mode snap!
    if (dragMode === "orbit" || isAnyMoveKeyHeld()) {
      desiredSpherical.theta -= dx * 0.0042;
      desiredSpherical.phi -= dy * 0.0042;
    } else if (dragMode === "pan") {
      applySmoothPan(dx, dy);
    }
  });

  function endPointer(e) {
    if (e.pointerType === "touch") {
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2) touchIntent = null;
      if (activeTouches.size === 1) {
        const rem = Array.from(activeTouches.values())[0];
        lastX = rem.x;
        lastY = rem.y;
      }
    } else if (dragMode) {
      dragMode = null;
      domElement.style.cursor = "grab";
    }
    try { domElement.releasePointerCapture(e.pointerId); } catch {}
  }
  domElement.addEventListener("pointerup", endPointer);
  domElement.addEventListener("pointercancel", endPointer);

  // Mouse Wheel + Trackpad Pinch / Two-Finger Pan
  domElement.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      cancelFlight();

      if (e.ctrlKey) {
        const pinchDelta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 60);
        applyCursorZoom(e.clientX, e.clientY, Math.exp(pinchDelta * 0.008));
        return;
      }

      // Only treat as two-finger pan when horizontal motion clearly dominates vertical scroll
      // (prevents slight finger wobble during vertical zoom scrolling from hijacking into panning!)
      const isTrackpadPan = e.deltaMode === 0 && Math.abs(e.deltaX) > 4 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.1;
      if (isTrackpadPan) {
        if (e.altKey || e.shiftKey) {
          desiredSpherical.theta -= e.deltaX * 0.0038;
          desiredSpherical.phi -= e.deltaY * 0.0038;
        } else {
          applySmoothPan(-e.deltaX * 0.9, -e.deltaY * 0.9);
        }
        return;
      }

      const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120);
      applyCursorZoom(e.clientX, e.clientY, Math.exp(delta * 0.0017));
    },
    { passive: false }
  );

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    const k = e.key.toLowerCase();
    if (FLY_KEYS.has(k) || k === "shift") {
      keys.add(k);
      cancelFlight();
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());

  function update(dt) {
    const sample = getSampleTerrain?.();

    if (flight) {
      flight.elapsed += dt;
      const t = Math.min(flight.elapsed / flight.duration, 1);
      const k = easeInOutCubic(t);
      camera.position.lerpVectors(flight.startPos, flight.endPos, k);
      target.lerpVectors(flight.startTarget, flight.endTarget, k);
      offsetTmp.copy(camera.position).sub(target);
      spherical.setFromVector3(offsetTmp);
      desiredSpherical.copy(spherical);
      desiredTarget.copy(target);
      if (t >= 1) flight = null;
      camera.lookAt(target);
    } else {
      // Smooth velocity-damped WASD / Arrow / Q / E aerial glide
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() > 1e-6) fwd.normalize();
      else fwd.set(0, 0, -1);
      right.set(-fwd.z, 0, fwd.x);

      const boost = keys.has("shift") ? 2.4 : 1.0;
      const maxSpd = THREE.MathUtils.clamp(desiredSpherical.radius * 0.85, 32, 3200) * boost;

      move.set(0, 0, 0);
      if (keys.has("w") || keys.has("arrowup")) move.add(fwd);
      if (keys.has("s") || keys.has("arrowdown")) move.sub(fwd);
      if (keys.has("d") || keys.has("arrowright")) move.add(right);
      if (keys.has("a") || keys.has("arrowleft")) move.sub(right);
      if (move.lengthSq() > 0) move.normalize().multiplyScalar(maxSpd);

      if (keys.has("e")) desiredSpherical.radius = Math.min(desiredSpherical.radius * Math.exp(1.15 * dt), MAX_DIST);
      if (keys.has("q")) desiredSpherical.radius = Math.max(desiredSpherical.radius * Math.exp(-1.15 * dt), MIN_DIST);

      const velAlpha = 1.0 - Math.exp(-8.5 * dt);
      keyVel.lerp(move, velAlpha);
      if (keyVel.lengthSq() > 0.04) {
        desiredTarget.addScaledVector(keyVel, dt);
        clampWorldXZ(desiredTarget);
      }

      // Gently keep desiredTarget.y tracking the terrain surface at all times (prevents underground targets!)
      if (sample) {
        const tg = sample(desiredTarget.x, desiredTarget.z);
        if (tg) {
          const trackRate = 1.0 - Math.exp(-5.0 * dt);
          desiredTarget.y += (tg.y - desiredTarget.y) * trackRate;
        }
      }

      // Smooth pitch bounds (unlocks looking up below 130 m)
      const closeFactor = 1.0 - THREE.MathUtils.smoothstep(desiredSpherical.radius, 16, 130);
      const maxPhi = THREE.MathUtils.lerp(Math.PI * 0.475, Math.PI * 0.56, closeFactor);
      desiredSpherical.phi = THREE.MathUtils.clamp(desiredSpherical.phi, 0.08, maxPhi);
      desiredSpherical.radius = THREE.MathUtils.clamp(desiredSpherical.radius, MIN_DIST, MAX_DIST);

      const alpha = 1.0 - Math.exp(-DAMPING * dt);
      target.lerp(desiredTarget, alpha);
      spherical.radius += (desiredSpherical.radius - spherical.radius) * alpha;
      spherical.phi += (desiredSpherical.phi - spherical.phi) * alpha;
      spherical.theta += (desiredSpherical.theta - spherical.theta) * alpha;

      offsetTmp.setFromSpherical(spherical);
      camera.position.copy(target).add(offsetTmp);

      // 5-point terrain footprint anti-clipping (prevents steep hillsides from ever clipping the lens!)
      if (sample) {
        const footRad = THREE.MathUtils.clamp(spherical.radius * 0.04, 3.0, 14.0);
        const safeGroundY = sampleSafeGroundY(sample, camera.position.x, camera.position.z, footRad);
        const minClearance = THREE.MathUtils.lerp(9.0, 3.2, 1.0 - THREE.MathUtils.smoothstep(spherical.radius, 15, 110));
        if (safeGroundY !== null && camera.position.y < safeGroundY + minClearance) {
          // Hard no-clip guarantee + gentle desiredPhi lift so it doesn't fight the terrain on the next frame
          camera.position.y = safeGroundY + minClearance;
          desiredSpherical.phi = Math.min(desiredSpherical.phi, Math.PI * 0.46);
        }
      }

      camera.lookAt(target);
    }

    // 3-tier quantized near plane (with hysteresis) prevents constant projection matrix updates during zoom
    let desiredNear = camera.near;
    if (spherical.radius < 220) desiredNear = 0.35;
    else if (spherical.radius > 2200) desiredNear = 6.0;
    else if (spherical.radius > 280 && spherical.radius < 1900) desiredNear = 2.0;
    if (camera.near !== desiredNear) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
  }

  function getNorthAngleDeg() {
    camera.getWorldDirection(fwd);
    return (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI;
  }

  const initial = SECTOR_VIEWS[0];
  setFromPosTarget(new THREE.Vector3(...initial.pos), new THREE.Vector3(...initial.target));

  return {
    target,
    raycastTerrainAt,
    flyToSector,
    alignNorth,
    focusPoint,
    focusFeaturePoints,
    update,
    getNorthAngleDeg,
    getActiveViewId: () => activeViewId,
  };
}
