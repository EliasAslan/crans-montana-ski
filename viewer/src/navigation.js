import * as THREE from "three";

/**
 * Unified Camera & Navigation Controller for Crans-Montana.
 *
 * Supports two seamlessly integrated non-skiing modes under a single input owner:
 * - "map"       (Aerial Orbit): 1-finger/RMB orbit, LMB/2-finger pan, pinch/wheel zoom, WASD glide, Space/Ctrl climb/descend.
 * - "spectator" (Free Camera): Minecraft-style 3D free-fly camera with unrestricted look, pointer-lock OR drag look,
 *                              WASD camera-relative fly, Space/E ascend, Ctrl/C/Q descend, Shift sprint, wheel fly speed.
 *
 * Guarantees:
 * - Single event owner per canvas; ignores interactions starting on UI elements.
 * - Simultaneous multi-touch pinch-zoom + two-finger panning + smooth finger handoff.
 * - Gesture-locked trackpad wheel intent (140 ms quiet window) so pan and zoom never fight mid-swipe.
 * - Clears keys, drags, touches, and wheel state on blur, tab hide, form focus, and mode switch.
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

const ORBIT_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "KeyQ", "KeyE", "KeyC",
  "Space", "ControlLeft", "ControlRight",
  "ShiftLeft", "ShiftRight",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
]);

const WORLD_CLAMP = { minX: -5200, maxX: 6200, minZ: -7200, maxZ: 6200 };
const SPECTATOR_BOUNDS = { minX: -14000, maxX: 14000, minY: -200, maxY: 8500, minZ: -14000, maxZ: 14000 };
const WHEEL_LOCK_IDLE_MS = 140;
const HALF_PI_CLAMP = Math.PI * 0.494; // ±88.9 deg (no gimbal flip)

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clampWorldXZ(vec) {
  vec.x = THREE.MathUtils.clamp(vec.x, WORLD_CLAMP.minX, WORLD_CLAMP.maxX);
  vec.z = THREE.MathUtils.clamp(vec.z, WORLD_CLAMP.minZ, WORLD_CLAMP.maxZ);
}

function isFormTarget(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function createNavigationController(camera, domElement, getSampleTerrain, onActiveViewChange) {
  const MIN_DIST = 10;
  const MAX_DIST = 14800;
  const DAMPING = 9.0;

  let mode = "map"; // "map" | "spectator"
  let enabled = true;

  // --- Shared Orbit state ("map") ---
  const target = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const desiredSpherical = new THREE.Spherical();
  const keyVel = new THREE.Vector3();
  let flight = null;
  let activeViewId = "overview";

  // --- Spectator Free-Camera state ("spectator") ---
  const specPos = new THREE.Vector3();
  const specVel = new THREE.Vector3();
  const specEuler = new THREE.Euler(0, 0, 0, "YXZ");
  let specTargetYaw = 0;
  let specTargetPitch = 0;
  let specFlySpeed = 65; // m/s default (scaled for 9x11 km alpine mountain; scroll adjusts 6..600)
  const SPEC_MIN_SPEED = 6;
  const SPEC_MAX_SPEED = 600;
  let specHasMoved = false;
  let pointerLocked = false;
  let skipFirstLockMove = false;
  let specLookCallbacks = new Set();
  const crosshairEl = document.getElementById("spectator-crosshair");

  // --- Input state ---
  const heldCodes = new Set();
  let dragMode = null; // "pan" | "orbit" | "look"
  let lastX = 0;
  let lastY = 0;
  let lastRightClickTs = 0;
  let lastTapTs = 0;
  const activeTouches = new Map();
  let prevTouchDist = 0;
  let prevTouchAngle = 0;
  let prevTouchMidX = 0;
  let prevTouchMidY = 0;

  // Trackpad wheel gesture intent lock (prevents zoom <-> pan fighting mid-swipe)
  let wheelIntent = null; // null | "pinch" | "pan" | "zoom" | "orbit"
  let wheelLastTs = 0;

  // Reusable scratch objects (zero per-frame allocations)
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const refPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const planeHit = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  const offsetTmp = new THREE.Vector3();
  const specFocusTmp = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  function isHeldAny(...codes) {
    for (let i = 0; i < codes.length; i++) {
      if (heldCodes.has(codes[i])) return true;
    }
    return false;
  }

  function isAnyMoveKeyHeld() {
    return isHeldAny(
      "KeyW", "KeyA", "KeyS", "KeyD",
      "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
      "KeyQ", "KeyE", "KeyC", "Space", "ControlLeft", "ControlRight"
    );
  }

  function clearInputs() {
    heldCodes.clear();
    dragMode = null;
    specPointerDownPos = null;
    activeTouches.clear();
    wheelIntent = null;
    wheelLastTs = 0;
    keyVel.set(0, 0, 0);
    specVel.set(0, 0, 0);
    if (domElement && enabled) {
      domElement.style.cursor = mode === "spectator" ? "crosshair" : "grab";
    }
  }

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

  function raycastForwardGround(outPoint, fallbackDist = 380) {
    camera.getWorldDirection(fwd);
    const sample = getSampleTerrain?.();
    if (sample) {
      const origin = camera.position;
      let prevT = 0;
      let t = 10;
      for (let i = 0; i < 44; i++) {
        const px = origin.x + fwd.x * t;
        const py = origin.y + fwd.y * t;
        const pz = origin.z + fwd.z * t;
        const g = sample(px, pz);
        if (g && py <= g.y) {
          let lo = prevT;
          let hi = t;
          for (let b = 0; b < 6; b++) {
            const mid = (lo + hi) * 0.5;
            const mg = sample(origin.x + fwd.x * mid, origin.z + fwd.z * mid);
            if (mg && origin.y + fwd.y * mid <= mg.y) hi = mid;
            else lo = mid;
          }
          const finalT = (lo + hi) * 0.5;
          outPoint.set(origin.x + fwd.x * finalT, origin.y + fwd.y * finalT, origin.z + fwd.z * finalT);
          const fg = sample(outPoint.x, outPoint.z);
          if (fg) outPoint.y = fg.y;
          return true;
        }
        prevT = t;
        t += Math.max(14, t * 0.15);
        if (t > 4500) break;
      }
    }
    outPoint.copy(camera.position).addScaledVector(fwd, fallbackDist);
    clampWorldXZ(outPoint);
    if (sample) {
      const fg = sample(outPoint.x, outPoint.z);
      if (fg && outPoint.y < fg.y) outPoint.y = fg.y;
    }
    return false;
  }

  function setFromPosTarget(posVec, tgtVec) {
    target.copy(tgtVec);
    desiredTarget.copy(tgtVec);
    offsetTmp.copy(posVec).sub(tgtVec);
    spherical.setFromVector3(offsetTmp);
    desiredSpherical.copy(spherical);
    camera.position.copy(posVec);
    camera.lookAt(target);
    syncSpectatorFromCamera();
  }

  function syncSpectatorFromCamera() {
    specPos.copy(camera.position);
    specVel.set(0, 0, 0);
    specEuler.setFromQuaternion(camera.quaternion, "YXZ");
    specEuler.z = 0; // never carry residual roll from Orbit/Ski camera!
    specTargetYaw = specEuler.y;
    specTargetPitch = THREE.MathUtils.clamp(specEuler.x, -HALF_PI_CLAMP, HALF_PI_CLAMP);
    specEuler.x = specTargetPitch;
    camera.quaternion.setFromEuler(specEuler);
  }

  function syncOrbitFromCamera() {
    flight = null;
    keyVel.set(0, 0, 0);
    camera.getWorldDirection(fwd);
    const sample = getSampleTerrain?.();

    // First try direct raycast along look direction (only if looking downward enough to hit real terrain)
    let hitFound = false;
    if (fwd.y < -0.06) {
      hitFound = raycastForwardGround(planeHit, 400);
    }

    if (!hitFound) {
      // Camera is looking near/above horizon: pick a grounded orbit pivot ahead along horizontal heading
      const hLen = Math.hypot(fwd.x, fwd.z);
      const hx = hLen > 1e-4 ? fwd.x / hLen : 0;
      const hz = hLen > 1e-4 ? fwd.z / hLen : -1;
      const curGround = sample ? sample(camera.position.x, camera.position.z) : null;
      const agl = curGround ? Math.max(camera.position.y - curGround.y, 80) : 600;
      const aheadDist = THREE.MathUtils.clamp(agl * 1.15, 160, 2200);
      planeHit.set(
        THREE.MathUtils.clamp(camera.position.x + hx * aheadDist, WORLD_CLAMP.minX, WORLD_CLAMP.maxX),
        0,
        THREE.MathUtils.clamp(camera.position.z + hz * aheadDist, WORLD_CLAMP.minZ, WORLD_CLAMP.maxZ)
      );
      const fg = sample ? sample(planeHit.x, planeHit.z) : null;
      planeHit.y = fg ? fg.y : (curGround ? curGround.y : 650);
    }

    // Derive spherical offset directly from current camera position so Y NEVER drops on transition!
    target.copy(planeHit);
    desiredTarget.copy(planeHit);
    offsetTmp.copy(camera.position).sub(target);
    if (offsetTmp.lengthSq() < MIN_DIST * MIN_DIST) {
      offsetTmp.set(0, Math.max(offsetTmp.y, 12), MIN_DIST).normalize().multiplyScalar(MIN_DIST * 2);
    }
    spherical.setFromVector3(offsetTmp);
    spherical.phi = THREE.MathUtils.clamp(spherical.phi, 0.08, Math.PI * 0.47);
    spherical.radius = THREE.MathUtils.clamp(spherical.radius, MIN_DIST, MAX_DIST);
    desiredSpherical.copy(spherical);
  }

  function cancelFlight() {
    if (!flight) return;
    flight = null;
    desiredTarget.copy(target);
    desiredSpherical.copy(spherical);
  }

  function flyTo(posArr, targetArr, duration = 0.85, viewId = null) {
    if (mode !== "map") setMode("map", { syncFromCamera: false });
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
    if (mode === "spectator") {
      specTargetYaw = 0;
      return;
    }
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

  function applySmoothPan(dx, dy) {
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) fwd.normalize();
    else fwd.set(0, 0, -1);
    right.set(-fwd.z, 0, fwd.x);

    const viewH = Math.max(domElement.clientHeight, 300);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const worldPerPx = (2 * desiredSpherical.radius * Math.tan(fovRad * 0.5)) / viewH;
    const tiltFactor = 1.0 / Math.max(Math.cos(spherical.phi), 0.38);

    desiredTarget.addScaledVector(right, -dx * worldPerPx);
    desiredTarget.addScaledVector(fwd, dy * worldPerPx * Math.min(tiltFactor, 2.2));
    clampWorldXZ(desiredTarget);
  }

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
        const dx = planeHit.x - desiredTarget.x;
        const dz = planeHit.z - desiredTarget.z;
        const distXZ = Math.hypot(dx, dz);
        const maxPullDist = prevRadius * 0.95;
        if (distXZ > maxPullDist && distXZ > 1e-4) {
          const s = maxPullDist / distXZ;
          planeHit.x = desiredTarget.x + dx * s;
          planeHit.z = desiredTarget.z + dz * s;
        }
        const pull = (1 - ratio) * 0.28;
        desiredTarget.x += (planeHit.x - desiredTarget.x) * pull;
        desiredTarget.z += (planeHit.z - desiredTarget.z) * pull;
        clampWorldXZ(desiredTarget);
      }

      if (nextRadius < 80 && desiredSpherical.phi < 1.24) {
        const closeT = 1.0 - nextRadius / 80;
        desiredSpherical.phi = THREE.MathUtils.lerp(desiredSpherical.phi, 1.30, (1 - ratio) * 0.45 * closeT);
      }
    }
    desiredSpherical.radius = nextRadius;
  }

  function applySpectatorLookDelta(dx, dy, sensitivity = 0.0026) {
    specTargetYaw -= dx * sensitivity;
    specTargetPitch = THREE.MathUtils.clamp(specTargetPitch - dy * sensitivity, -HALF_PI_CLAMP, HALF_PI_CLAMP);
    specHasMoved = true;
  }

  function adjustSpectatorSpeed(scrollDeltaY, isPinch = false) {
    const scale = isPinch ? 0.0065 : 0.0018;
    const clamped = Math.sign(scrollDeltaY) * Math.min(Math.abs(scrollDeltaY), 140);
    specFlySpeed = THREE.MathUtils.clamp(specFlySpeed * Math.exp(-clamped * scale), SPEC_MIN_SPEED, SPEC_MAX_SPEED);
  }

  function requestPointerLock() {
    if (!enabled || mode !== "spectator" || !domElement?.requestPointerLock) return;
    if (document.pointerLockElement === domElement) return;
    try {
      const p = domElement.requestPointerLock({ unadjustedMovement: false });
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {
      try {
        const p2 = domElement.requestPointerLock();
        if (p2 && typeof p2.catch === "function") p2.catch(() => {});
      } catch {}
    }
  }

  function exitPointerLock() {
    if (document.pointerLockElement === domElement) {
      try { document.exitPointerLock(); } catch {}
    }
  }

  function notifyPointerLock() {
    const wasLocked = pointerLocked;
    pointerLocked = document.pointerLockElement === domElement;
    if (pointerLocked && !wasLocked) {
      // Skip the synthetic Chromium warp delta that can fire immediately on lock acquire
      skipFirstLockMove = true;
      dragMode = null;
      specHasMoved = true;
      if (domElement) domElement.style.cursor = "none";
    } else if (!pointerLocked && wasLocked) {
      skipFirstLockMove = false;
      dragMode = null;
      if (domElement && enabled) domElement.style.cursor = mode === "spectator" ? "crosshair" : "grab";
    }
    if (crosshairEl) crosshairEl.classList.toggle("hidden", !(pointerLocked && mode === "spectator"));
    for (const cb of specLookCallbacks) {
      try { cb(pointerLocked); } catch {}
    }
  }
  document.addEventListener("pointerlockchange", notifyPointerLock);
  document.addEventListener("pointerlockerror", () => {
    pointerLocked = false;
    skipFirstLockMove = false;
    if (crosshairEl) crosshairEl.classList.add("hidden");
  });

  // --- Mouse & Multi-Touch Handlers (strictly owned by this controller when enabled) ---
  domElement.style.touchAction = "none";
  domElement.style.cursor = "grab";
  domElement.addEventListener("contextmenu", (e) => {
    if (enabled && e.target === domElement) e.preventDefault();
  });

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

  let specPointerDownPos = null;

  domElement.addEventListener("pointerdown", (e) => {
    if (!enabled) return;
    if (e.target !== domElement) return;
    syncModifierKeys(e);

    if (e.pointerType === "touch") {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { domElement.setPointerCapture(e.pointerId); } catch {}
      if (activeTouches.size === 1) {
        const now = performance.now();
        if (mode === "map" && now - lastTapTs < 300) {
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
      }
      return;
    }

    if (e.pointerType === "mouse") {
      lastX = e.clientX;
      lastY = e.clientY;
      if (mode === "spectator") {
        // Track click vs drag: clean click engages Minecraft-style Pointer Lock; drag falls back to smooth look!
        specPointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
        if (!pointerLocked) {
          dragMode = "look";
          domElement.style.cursor = "grabbing";
          try { domElement.setPointerCapture(e.pointerId); } catch {}
        }
        return;
      }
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
      try { domElement.setPointerCapture(e.pointerId); } catch {}
    }
  });

  // Safety sync: never let OS-swallowed Ctrl/Shift keyup leave camera zooming or descending forever!
  function syncModifierKeys(e) {
    if (!e) return;
    if (e.ctrlKey === false) {
      heldCodes.delete("ControlLeft");
      heldCodes.delete("ControlRight");
    }
    if (e.shiftKey === false) {
      heldCodes.delete("ShiftLeft");
      heldCodes.delete("ShiftRight");
    }
  }

  // Pointer-lock mouse look works via document mousemove even when cursor is hidden
  document.addEventListener("mousemove", (e) => {
    if (!enabled || mode !== "spectator" || !pointerLocked) return;
    if (skipFirstLockMove) {
      skipFirstLockMove = false;
      return;
    }
    const rawDx = e.movementX || 0;
    const rawDy = e.movementY || 0;
    if (rawDx === 0 && rawDy === 0) return;
    // Guard against browser warp spikes on lock/unlock
    const dx = THREE.MathUtils.clamp(rawDx, -120, 120);
    const dy = THREE.MathUtils.clamp(rawDy, -120, 120);
    applySpectatorLookDelta(dx, dy, 0.0022);
  });

  domElement.addEventListener("pointermove", (e) => {
    if (!enabled) return;
    syncModifierKeys(e);
    // Safety release if mouse button was released outside canvas without firing pointerup
    if (e.pointerType === "mouse" && dragMode && e.buttons === 0) {
      dragMode = null;
      specPointerDownPos = null;
      domElement.style.cursor = mode === "spectator" ? "crosshair" : "grab";
      return;
    }

    if (e.pointerType === "touch") {
      if (!activeTouches.has(e.pointerId)) return;
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      cancelFlight();

      if (activeTouches.size === 1) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        // 1-finger drag = camera rotation in both Orbit and Spectator modes!
        if (mode === "spectator") {
          applySpectatorLookDelta(dx, dy, 0.0042);
        } else {
          desiredSpherical.theta -= dx * 0.0052;
          desiredSpherical.phi -= dy * 0.0046;
        }
      } else if (activeTouches.size === 2) {
        const m = readTwoTouchMetrics();
        const dMidX = m.midX - prevTouchMidX;
        const dMidY = m.midY - prevTouchMidY;
        let dAng = m.angle - prevTouchAngle;
        if (dAng > Math.PI) dAng -= Math.PI * 2;
        if (dAng < -Math.PI) dAng += Math.PI * 2;

        // Simultaneous pinch-zoom + two-finger panning (zero exclusive intent lock!)
        if (mode === "spectator") {
          // Pinch pushes forward/back along view direction; two-finger drag strafes & elevates
          camera.getWorldDirection(fwd);
          right.crossVectors(fwd, upVec).normalize();
          const pinchRatio = prevTouchDist > 12 && m.dist > 12 ? m.dist / prevTouchDist - 1.0 : 0;
          if (Math.abs(pinchRatio) > 0.002) {
            specPos.addScaledVector(fwd, pinchRatio * specFlySpeed * 2.4);
          }
          specPos.addScaledVector(right, -dMidX * specFlySpeed * 0.015);
          specPos.y += dMidY * specFlySpeed * 0.015;
          specHasMoved = true;
        } else {
          if (prevTouchDist > 12 && m.dist > 12) {
            const zoomFactor = prevTouchDist / m.dist;
            if (Math.abs(zoomFactor - 1.0) > 0.002) {
              applyCursorZoom(m.midX, m.midY, zoomFactor);
            }
          }
          if (Math.abs(dMidX) + Math.abs(dMidY) > 0.5) {
            applySmoothPan(dMidX, dMidY);
          }
          if (Math.abs(dAng) > 0.025) {
            desiredSpherical.theta -= dAng * 0.7;
          }
        }

        prevTouchDist = m.dist;
        prevTouchAngle = m.angle;
        prevTouchMidX = m.midX;
        prevTouchMidY = m.midY;
      }
      return;
    }

    if (!dragMode || pointerLocked) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) === 0) return;

    if (mode === "spectator") {
      applySpectatorLookDelta(dx, dy, 0.0034);
      return;
    }

    cancelFlight();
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
      if (activeTouches.size === 1) {
        const rem = Array.from(activeTouches.values())[0];
        lastX = rem.x;
        lastY = rem.y;
      } else if (activeTouches.size === 2) {
        const m = readTwoTouchMetrics();
        prevTouchDist = m.dist;
        prevTouchAngle = m.angle;
        prevTouchMidX = m.midX;
        prevTouchMidY = m.midY;
      }
    } else {
      // In Free (Spectator) mode, a clean single left-click on canvas locks the mouse immediately!
      if (mode === "spectator" && !pointerLocked && specPointerDownPos && specPointerDownPos.button === 0 && e.target === domElement) {
        const clickDist = Math.hypot(e.clientX - specPointerDownPos.x, e.clientY - specPointerDownPos.y);
        if (clickDist <= 5) {
          requestPointerLock();
        }
      }
      specPointerDownPos = null;
      if (dragMode) {
        dragMode = null;
        if (enabled) domElement.style.cursor = mode === "spectator" ? (pointerLocked ? "none" : "crosshair") : "grab";
      }
    }
    try { domElement.releasePointerCapture(e.pointerId); } catch {}
  }
  domElement.addEventListener("pointerup", endPointer);
  domElement.addEventListener("pointercancel", endPointer);
  window.addEventListener("pointerup", (e) => {
    if (e.pointerType === "mouse" && dragMode) {
      dragMode = null;
      specPointerDownPos = null;
      if (enabled) domElement.style.cursor = mode === "spectator" ? (pointerLocked ? "none" : "crosshair") : "grab";
    }
  });

  // Double-click canvas in Spectator engages Pointer Lock for Minecraft-style look
  domElement.addEventListener("dblclick", (e) => {
    if (!enabled || e.target !== domElement) return;
    if (mode === "spectator") {
      if (pointerLocked) exitPointerLock();
      else requestPointerLock();
    }
  });

  // Wheel / Trackpad Pinch / Two-Finger Pan with gesture-lock window
  domElement.addEventListener(
    "wheel",
    (e) => {
      if (!enabled) return;
      if (e.target !== domElement) return;
      e.preventDefault();

      const now = performance.now();
      if (now - wheelLastTs > WHEEL_LOCK_IDLE_MS) {
        wheelIntent = null;
      }
      wheelLastTs = now;

      if (mode === "spectator") {
        // Scroll & trackpad pinch smoothly adjust spectator fly speed (like Minecraft scroll wheel)
        adjustSpectatorSpeed(e.deltaY, e.ctrlKey);
        return;
      }

      cancelFlight();

      if (e.ctrlKey) {
        wheelIntent = "pinch";
        const pinchDelta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 80);
        applyCursorZoom(e.clientX, e.clientY, Math.exp(pinchDelta * 0.0085));
        return;
      }

      // Lock intent for the duration of a trackpad swipe so diagonal pans never flip into zoom!
      if (!wheelIntent) {
        if (e.altKey) {
          wheelIntent = "orbit";
        } else if (e.shiftKey || (e.deltaMode === 0 && Math.abs(e.deltaX) > 1.5)) {
          wheelIntent = "pan";
        } else {
          wheelIntent = "zoom";
        }
      }

      if (wheelIntent === "orbit") {
        desiredSpherical.theta -= e.deltaX * 0.0038;
        desiredSpherical.phi -= e.deltaY * 0.0032;
      } else if (wheelIntent === "pan") {
        applySmoothPan(-e.deltaX * 0.95, -e.deltaY * 0.95);
      } else {
        const clamped = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120);
        applyCursorZoom(e.clientX, e.clientY, Math.exp(clamped * 0.0017));
      }
    },
    { passive: false }
  );

  // Physical key codes for layout-independent WASD/Space/Ctrl/Shift navigation
  function onKeyDown(e) {
    if (!enabled) return;
    if (isFormTarget(e.target) || isFormTarget(document.activeElement)) return;
    if (!ORBIT_KEYS.has(e.code)) return;

    if (e.code === "Space" || e.code.startsWith("Arrow")) {
      e.preventDefault();
    }
    heldCodes.add(e.code);
    if (mode === "map") cancelFlight();
    else specHasMoved = true;
  }

  function onKeyUp(e) {
    heldCodes.delete(e.code);
  }

  function onFocusIn(e) {
    if (isFormTarget(e.target)) {
      heldCodes.clear();
      keyVel.set(0, 0, 0);
      specVel.set(0, 0, 0);
    }
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearInputs();
  });
  document.addEventListener("focusin", onFocusIn);

  function updateSpectator(dt) {
    // Smooth look interpolation that settles cleanly to a dead stop (zero micro-drift!)
    const lookAlpha = 1.0 - Math.exp(-26.0 * dt);
    const dyaw = specTargetYaw - specEuler.y;
    const dpitch = specTargetPitch - specEuler.x;
    specEuler.y = Math.abs(dyaw) < 1e-4 ? specTargetYaw : specEuler.y + dyaw * lookAlpha;
    specEuler.x = Math.abs(dpitch) < 1e-4 ? specTargetPitch : specEuler.x + dpitch * lookAlpha;
    specEuler.z = 0;
    camera.quaternion.setFromEuler(specEuler);

    // Camera-relative 3D movement vector (full Minecraft spectator feel)
    camera.getWorldDirection(fwd);
    right.crossVectors(fwd, upVec).normalize();

    move.set(0, 0, 0);
    if (isHeldAny("KeyW", "ArrowUp")) move.add(fwd);
    if (isHeldAny("KeyS", "ArrowDown")) move.sub(fwd);
    if (isHeldAny("KeyD", "ArrowRight")) move.add(right);
    if (isHeldAny("KeyA", "ArrowLeft")) move.sub(right);
    if (isHeldAny("Space", "KeyE")) move.y += 1;
    if (isHeldAny("ControlLeft", "ControlRight", "KeyC", "KeyQ")) move.y -= 1;

    const sprint = isHeldAny("ShiftLeft", "ShiftRight") ? 3.0 : 1.0;
    const maxSpd = specFlySpeed * sprint;
    if (move.lengthSq() > 0) move.normalize().multiplyScalar(maxSpd);

    const velAlpha = 1.0 - Math.exp(-11.5 * dt);
    specVel.lerp(move, velAlpha);
    if (move.lengthSq() === 0 && specVel.lengthSq() < 0.04) {
      specVel.set(0, 0, 0);
    } else if (specVel.lengthSq() > 0.005) {
      specPos.addScaledVector(specVel, dt);
      specPos.x = THREE.MathUtils.clamp(specPos.x, SPECTATOR_BOUNDS.minX, SPECTATOR_BOUNDS.maxX);
      specPos.y = THREE.MathUtils.clamp(specPos.y, SPECTATOR_BOUNDS.minY, SPECTATOR_BOUNDS.maxY);
      specPos.z = THREE.MathUtils.clamp(specPos.z, SPECTATOR_BOUNDS.minZ, SPECTATOR_BOUNDS.maxZ);
    }

    camera.position.copy(specPos);

    // Tight near plane near ground so close inspection never clips
    const sample = getSampleTerrain?.();
    const g = sample ? sample(specPos.x, specPos.z) : null;
    const agl = g ? Math.abs(specPos.y - g.y) : 100;
    let desiredNear = camera.near;
    if (agl < 120) desiredNear = 0.25;
    else if (agl > 1800) desiredNear = 4.0;
    else if (agl > 180 && agl < 1500) desiredNear = 1.5;
    if (camera.near !== desiredNear) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
  }

  function updateOrbit(dt) {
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
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() > 1e-6) fwd.normalize();
      else fwd.set(0, 0, -1);
      right.set(-fwd.z, 0, fwd.x);

      const boost = isHeldAny("ShiftLeft", "ShiftRight") ? 2.4 : 1.0;
      const maxSpd = THREE.MathUtils.clamp(desiredSpherical.radius * 0.85, 32, 3200) * boost;

      move.set(0, 0, 0);
      if (isHeldAny("KeyW", "ArrowUp")) move.add(fwd);
      if (isHeldAny("KeyS", "ArrowDown")) move.sub(fwd);
      if (isHeldAny("KeyD", "ArrowRight")) move.add(right);
      if (isHeldAny("KeyA", "ArrowLeft")) move.sub(right);
      if (move.lengthSq() > 0) move.normalize().multiplyScalar(maxSpd);

      // Space / E ascend (pull out/higher); Ctrl / C / Q descend (move closer/lower)
      if (isHeldAny("Space", "KeyE")) {
        desiredSpherical.radius = Math.min(desiredSpherical.radius * Math.exp(1.12 * boost * 0.65 * dt), MAX_DIST);
      }
      if (isHeldAny("ControlLeft", "ControlRight", "KeyC", "KeyQ")) {
        desiredSpherical.radius = Math.max(desiredSpherical.radius * Math.exp(-1.12 * boost * 0.65 * dt), MIN_DIST);
      }

      const velAlpha = 1.0 - Math.exp(-8.5 * dt);
      keyVel.lerp(move, velAlpha);
      if (move.lengthSq() === 0 && keyVel.lengthSq() < 0.08) {
        keyVel.set(0, 0, 0);
      } else if (keyVel.lengthSq() > 0.04) {
        desiredTarget.addScaledVector(keyVel, dt);
        clampWorldXZ(desiredTarget);
      }

      // Only gently track terrain elevation when the user is actively moving target XZ
      // (stops idle camera creep / slope-fighting feedback loops!)
      const targetMovedXZ = Math.abs(desiredTarget.x - target.x) + Math.abs(desiredTarget.z - target.z) > 0.25;
      if (sample && (keyVel.lengthSq() > 0.04 || targetMovedXZ)) {
        const tg = sample(desiredTarget.x, desiredTarget.z);
        if (tg) {
          const trackRate = 1.0 - Math.exp(-6.0 * dt);
          desiredTarget.y += (tg.y - desiredTarget.y) * trackRate;
        }
      }

      const closeFactor = 1.0 - THREE.MathUtils.smoothstep(desiredSpherical.radius, 16, 130);
      const maxPhi = THREE.MathUtils.lerp(Math.PI * 0.475, Math.PI * 0.56, closeFactor);
      desiredSpherical.phi = THREE.MathUtils.clamp(desiredSpherical.phi, 0.08, maxPhi);
      desiredSpherical.radius = THREE.MathUtils.clamp(desiredSpherical.radius, MIN_DIST, MAX_DIST);

      const alpha = 1.0 - Math.exp(-DAMPING * dt);
      if (target.distanceToSquared(desiredTarget) < 1e-4) target.copy(desiredTarget);
      else target.lerp(desiredTarget, alpha);

      const dr = desiredSpherical.radius - spherical.radius;
      const dp = desiredSpherical.phi - spherical.phi;
      const dtht = desiredSpherical.theta - spherical.theta;
      spherical.radius = Math.abs(dr) < 1e-3 ? desiredSpherical.radius : spherical.radius + dr * alpha;
      spherical.phi = Math.abs(dp) < 1e-4 ? desiredSpherical.phi : spherical.phi + dp * alpha;
      spherical.theta = Math.abs(dtht) < 1e-4 ? desiredSpherical.theta : spherical.theta + dtht * alpha;

      offsetTmp.setFromSpherical(spherical);
      camera.position.copy(target).add(offsetTmp);

      if (sample) {
        const footRad = THREE.MathUtils.clamp(spherical.radius * 0.04, 3.0, 14.0);
        const safeGroundY = sampleSafeGroundY(sample, camera.position.x, camera.position.z, footRad);
        const minClearance = THREE.MathUtils.lerp(9.0, 3.2, 1.0 - THREE.MathUtils.smoothstep(spherical.radius, 15, 110));
        if (safeGroundY !== null && camera.position.y < safeGroundY + minClearance) {
          camera.position.y = safeGroundY + minClearance;
          // Only lift desiredPhi gently when below clearance, never ping-pong idle camera
          if (targetMovedXZ || Math.abs(dr) > 0.1 || Math.abs(dp) > 1e-3) {
            desiredSpherical.phi = Math.min(desiredSpherical.phi, Math.PI * 0.46);
          }
        }
      }

      camera.lookAt(target);
    }

    let desiredNear = camera.near;
    if (spherical.radius < 220) desiredNear = 0.35;
    else if (spherical.radius > 2200) desiredNear = 6.0;
    else if (spherical.radius > 280 && spherical.radius < 1900) desiredNear = 2.0;
    if (camera.near !== desiredNear) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
  }

  function update(dt) {
    if (!enabled) return;
    if (mode === "spectator") updateSpectator(dt);
    else updateOrbit(dt);
  }

  function getNorthAngleDeg() {
    camera.getWorldDirection(fwd);
    return (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI;
  }

  function setMode(nextMode, { syncFromCamera = true } = {}) {
    const normalized = nextMode === "spectator" ? "spectator" : "map";
    if (normalized !== "spectator") exitPointerLock();
    clearInputs();
    mode = normalized;
    if (crosshairEl) crosshairEl.classList.toggle("hidden", !(pointerLocked && mode === "spectator"));
    if (syncFromCamera) {
      if (mode === "spectator") syncSpectatorFromCamera();
      else syncOrbitFromCamera();
    }
    if (enabled) {
      domElement.style.cursor = mode === "spectator" ? "crosshair" : "grab";
    }
    if (mode === "spectator") {
      specHasMoved = false;
      camera.fov = 62;
      camera.updateProjectionMatrix();
    } else if (Math.abs(camera.fov - 48) > 0.05) {
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
    return mode;
  }

  function setEnabled(val, nextMode = null) {
    const next = Boolean(val);
    if (nextMode && (nextMode === "map" || nextMode === "spectator")) {
      mode = nextMode;
    }
    if (!next) {
      enabled = false;
      exitPointerLock();
      clearInputs();
      cancelFlight();
      domElement.style.cursor = "default";
      return;
    }
    enabled = true;
    domElement.style.cursor = mode === "spectator" ? "crosshair" : "grab";
  }

  function getFocusPoint() {
    if (mode === "spectator") {
      camera.getWorldDirection(fwd);
      specFocusTmp.copy(camera.position).addScaledVector(fwd, 120);
      return specFocusTmp;
    }
    return target;
  }

  function getSpectatorStats() {
    const sample = getSampleTerrain?.();
    const g = sample ? sample(camera.position.x, camera.position.z) : null;
    const elevM = g ? Math.round(g.absElev + (camera.position.y - g.y)) : Math.round(1500 + camera.position.y);
    const aglM = g ? Math.round(camera.position.y - g.y) : null;
    return {
      elevM,
      aglM,
      flySpeedMs: Math.round(specFlySpeed),
      pointerLocked,
      hasMoved: specHasMoved,
    };
  }

  const initial = SECTOR_VIEWS[0];
  setFromPosTarget(new THREE.Vector3(...initial.pos), new THREE.Vector3(...initial.target));

  return {
    target,
    getFocusPoint,
    raycastTerrainAt,
    flyToSector,
    alignNorth,
    focusPoint,
    focusFeaturePoints,
    setMode,
    getMode: () => mode,
    setEnabled,
    isEnabled: () => enabled,
    requestPointerLock,
    exitPointerLock,
    isPointerLocked: () => pointerLocked,
    resetSpectatorSpeed: () => { specFlySpeed = 65; },
    onPointerLockChange(cb) {
      specLookCallbacks.add(cb);
      return () => specLookCallbacks.delete(cb);
    },
    getSpectatorStats,
    clearInputs,
    setView(posArr, tgtArr) {
      cancelFlight();
      setFromPosTarget(new THREE.Vector3(...posArr), new THREE.Vector3(...tgtArr));
    },
    getView() {
      if (mode === "spectator") {
        camera.getWorldDirection(fwd);
        return {
          mode,
          pos: camera.position.toArray(),
          target: camera.position.clone().addScaledVector(fwd, 200).toArray(),
          flySpeedMs: Math.round(specFlySpeed),
        };
      }
      return { mode, pos: camera.position.toArray(), target: target.toArray() };
    },
    update,
    getNorthAngleDeg,
    getActiveViewId: () => activeViewId,
  };
}
