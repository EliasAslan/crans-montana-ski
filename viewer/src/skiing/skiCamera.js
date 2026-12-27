import * as THREE from "three";
import { SKI_CAMERA_PRESETS } from "./skiConfig.js";

/**
 * Smooth Third-Person Skiing Camera.
 * Preserves existing carve banking, turn look-ahead, landing suspension dip,
 * 5-point terrain footprint anti-clipping, and tree trunk clearance — extended with:
 * - Right-mouse-button Free Look (unbounded yaw, clamped pitch, independent of skiing)
 * - Natural damped smooth return relative to the skier's live direction (~0.8-1.5 s)
 * - Four smoothly transitioning camera presets cycled via V (Default, Close, Wide, Front)
 * - Smooth scroll-wheel zoom preserving each preset's default distance on reset
 */

const TWO_PI = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const FOOTPRINT_OFFSETS = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

export function createSkiCamera(
  camera,
  config,
  sampleTerrain,
  queryTreeCollision = null,
  domElement = null
) {
  const cfg = config.camera;
  const presets = SKI_CAMERA_PRESETS;

  let presetIndex = Math.max(
    0,
    presets.findIndex((p) => p.id === cfg.defaultPresetId)
  );
  let activePreset = presets[presetIndex];

  // Smoothed live preset parameters (zero allocations per frame)
  let curBaseDist = activePreset.baseDist;
  let curSpeedDistBonus = activePreset.speedDistBonus;
  let curBaseHeight = activePreset.baseHeight;
  let curSlopeHeightBonus = activePreset.slopeHeightBonus;
  let curLookAheadBase = activePreset.lookAheadBase;
  let curLookAheadSpeedFactor = activePreset.lookAheadSpeedFactor;
  let curLookTargetHeight = activePreset.lookTargetHeight;
  let curBaseFov = activePreset.baseFov;
  let curMaxFov = activePreset.maxFov;
  let curFrontBlend = activePreset.isFront ? 1.0 : 0.0;
  let presetOrbitYaw = activePreset.isFront ? Math.PI : 0.0;

  // Follow & effects state
  let active = false;
  let initialized = false;
  let camYaw = 0;
  let currentFov = activePreset.baseFov;
  let currentRoll = 0;
  let camDip = 0;
  let camDipVel = 0;

  // Free look & smooth return state
  let freeLookActive = false;
  let freeLookPointerId = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let freeLookYaw = 0;
  let freeLookPitch = cfg.freeLookDefaultPitch;
  let freeLookBlend = 0;
  let returnDelayTimer = 0;

  // Smooth zoom offset relative to active preset's baseDist
  let targetZoomOffset = 0;
  let curZoomOffset = 0;

  // Diagnostics cache
  let lastEffectiveDist = activePreset.baseDist;
  let lastCamGroundClearance = cfg.minTerrainClearance;

  // Preallocated scratch objects (zero per-frame allocations)
  const smoothedPos = new THREE.Vector3();
  const smoothedLook = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const chaseLook = new THREE.Vector3();
  const freeLookTarget = new THREE.Vector3();
  const sampleTmp = { y: 0 };
  const treeTmp = { dx: 0, dz: 0, overlap: 0 };

  function sampleSafeGroundY(x, z, radiusM = 1.5, pivotX = x, pivotZ = z, includeSightline = false) {
    if (!sampleTerrain) return null;
    let maxY = -Infinity;
    for (let i = 0; i < FOOTPRINT_OFFSETS.length; i++) {
      const ox = FOOTPRINT_OFFSETS[i][0] * radiusM;
      const oz = FOOTPRINT_OFFSETS[i][1] * radiusM;
      const s = sampleTerrain(x + ox, z + oz, sampleTmp);
      if (s && s.y > maxY) maxY = s.y;
    }
    if (includeSightline) {
      for (const t of [0.5, 0.8]) {
        const s = sampleTerrain(pivotX + (x - pivotX) * t, pivotZ + (z - pivotZ) * t, sampleTmp);
        if (s && s.y > maxY) maxY = s.y;
      }
    }
    return maxY > -Infinity ? maxY : null;
  }

  function applyTreeClearance(vec) {
    if (!queryTreeCollision) return;
    const th = queryTreeCollision(vec.x, vec.z, cfg.treeCollisionRadius, treeTmp);
    if (th) {
      const len = Math.hypot(th.dx, th.dz) || 1;
      vec.x += (th.dx / len) * (th.overlap + 0.3);
      vec.z += (th.dz / len) * (th.overlap + 0.3);
    }
  }

  function computeDesiredYaw(state) {
    const hSpeed = state.horizSpeedMs;
    if (hSpeed > 2.0) {
      const velYaw = Math.atan2(state.vel.x, state.vel.z);
      const blend = clamp((hSpeed - 2.0) / 8.0, 0, 0.72);
      return wrapAngle(state.renderHeading + wrapAngle(velYaw - state.renderHeading) * blend);
    }
    return state.renderHeading;
  }

  function endFreeLook(startReturnDelay = true) {
    if (!freeLookActive) return;
    freeLookActive = false;
    if (freeLookPointerId !== null && domElement) {
      try { domElement.releasePointerCapture(freeLookPointerId); } catch {}
    }
    freeLookPointerId = null;
    freeLookYaw = wrapAngle(freeLookYaw);
    if (startReturnDelay) {
      returnDelayTimer = cfg.freeLookReturnDelaySec;
    }
  }

  function adjustZoom(deltaY) {
    const delta = Math.sign(deltaY) * Math.min(Math.abs(deltaY), 120);
    if (delta === 0) return;
    const curTarget = activePreset.baseDist + targetZoomOffset;
    const nextTarget = clamp(
      curTarget * Math.exp(delta * cfg.zoomWheelStep),
      cfg.zoomMinDist,
      cfg.zoomMaxDist
    );
    targetZoomOffset = nextTarget - activePreset.baseDist;
  }

  function resetZoom() {
    targetZoomOffset = 0;
  }

  function setPreset(idOrIndex) {
    let nextIdx = presetIndex;
    if (typeof idOrIndex === "number" && Number.isFinite(idOrIndex)) {
      nextIdx = ((Math.round(idOrIndex) % presets.length) + presets.length) % presets.length;
    } else if (typeof idOrIndex === "string") {
      const found = presets.findIndex((p) => p.id === idOrIndex);
      if (found >= 0) nextIdx = found;
    }
    presetIndex = nextIdx;
    activePreset = presets[presetIndex];
    // Preserve each preset's default distance when switching presets
    targetZoomOffset = 0;
    return { id: activePreset.id, label: activePreset.label, index: presetIndex };
  }

  function cyclePreset() {
    return setPreset(presetIndex + 1);
  }

  // --- DOM Pointer / Wheel / Touch / Focus Handlers (strictly gated by `active` & `e.target === domElement`) ---
  const skiTouches = new Map();
  let skiPrevTouchDist = 0;

  function onContextMenu(e) {
    if (active && (!domElement || e.target === domElement)) e.preventDefault();
  }

  function onPointerDown(e) {
    if (!active) return;
    if (domElement && e.target !== domElement) return;
    if (e.pointerType === "touch") {
      skiTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (domElement) {
        try { domElement.setPointerCapture(e.pointerId); } catch {}
      }
      if (skiTouches.size === 1) {
        freeLookActive = true;
        freeLookPointerId = e.pointerId;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        returnDelayTimer = 0;
      } else if (skiTouches.size === 2) {
        const pts = Array.from(skiTouches.values());
        skiPrevTouchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        endFreeLook(false);
      }
      return;
    }
    if (e.button !== 2) return;
    e.preventDefault();
    freeLookActive = true;
    freeLookPointerId = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    returnDelayTimer = 0;

    // Seed pitch from current camera elevation angle to prevent any vertical jump on drag start
    if (freeLookBlend < 0.05) {
      const dx = smoothedPos.x - smoothedLook.x;
      const dz = smoothedPos.z - smoothedLook.z;
      const horiz = Math.max(Math.hypot(dx, dz), 0.5);
      const curPitch = Math.atan2(smoothedPos.y - (smoothedLook.y + 0.15), horiz);
      freeLookPitch = clamp(curPitch, cfg.freeLookMinPitch, cfg.freeLookMaxPitch);
    }

    if (domElement) {
      try { domElement.setPointerCapture(e.pointerId); } catch {}
    }
  }

  function onPointerMove(e) {
    if (!active) return;
    if (e.pointerType === "touch" && skiTouches.has(e.pointerId)) {
      skiTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (skiTouches.size === 2) {
        const pts = Array.from(skiTouches.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (skiPrevTouchDist > 12 && d > 12) {
          adjustZoom((skiPrevTouchDist - d) * 1.4);
        }
        skiPrevTouchDist = d;
        return;
      }
    }
    if (!freeLookActive) return;
    if (e.pointerType === "mouse" && e.buttons === 0) {
      endFreeLook(true);
      return;
    }
    if (freeLookPointerId !== null && e.pointerId !== freeLookPointerId) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    if (dx === 0 && dy === 0) return;

    freeLookYaw -= dx * cfg.freeLookYawSensitivity;
    freeLookPitch = clamp(
      freeLookPitch + dy * cfg.freeLookPitchSensitivity,
      cfg.freeLookMinPitch,
      cfg.freeLookMaxPitch
    );
  }

  function onPointerUp(e) {
    if (e.pointerType === "touch") {
      skiTouches.delete(e.pointerId);
      if (skiTouches.size === 0 && freeLookActive) endFreeLook(true);
      return;
    }
    if (!freeLookActive) return;
    if (e.pointerId === freeLookPointerId || e.button === 2) {
      endFreeLook(true);
    }
  }

  function onWheel(e) {
    if (!active) return;
    if (domElement && e.target !== domElement) return;
    e.preventDefault();
    const mult = e.ctrlKey ? 2.2 : 1.0;
    adjustZoom(e.deltaY * mult);
  }

  function onBlurOrHide() {
    skiTouches.clear();
    if (freeLookActive) endFreeLook(true);
  }

  function onVisibilityChange() {
    if (document.hidden) onBlurOrHide();
  }

  if (domElement) {
    domElement.addEventListener("contextmenu", onContextMenu);
    domElement.addEventListener("pointerdown", onPointerDown);
    domElement.addEventListener("pointermove", onPointerMove);
    domElement.addEventListener("pointerup", onPointerUp);
    domElement.addEventListener("pointercancel", onPointerUp);
    domElement.addEventListener("wheel", onWheel, { passive: false });
  }
  window.addEventListener("blur", onBlurOrHide);
  document.addEventListener("visibilitychange", onVisibilityChange);

  function computeTargets(state, yaw) {
    const rPos = state.renderPos;

    if (activePreset.isFirstPerson) {
      lastEffectiveDist = 0;
      const crouchDrop = (state.crouchAmount || 0) * 0.22 + (state.jumpLoad || 0) * 0.14;
      const eyeY = rPos.y + cfg.fpEyeHeight - crouchDrop - camDip * 0.65;
      const lookYaw = yaw + freeLookYaw;
      const fx = Math.sin(lookYaw);
      const fz = Math.cos(lookYaw);
      const fpPitch = freeLookActive || freeLookBlend > 0.01
        ? (freeLookPitch - cfg.freeLookDefaultPitch) * freeLookBlend
        : 0;
      desiredPos.set(
        rPos.x + Math.sin(yaw) * cfg.fpForwardOffset,
        eyeY,
        rPos.z + Math.cos(yaw) * cfg.fpForwardOffset
      );
      const slopeDrop = Math.sin(state.slopeDeg * DEG_TO_RAD) * 4.0;
      desiredLook.set(
        desiredPos.x + fx * 18.0,
        eyeY - slopeDrop - Math.sin(fpPitch) * 18.0,
        desiredPos.z + fz * 18.0
      );
      return;
    }

    const spdT = clamp(state.speedMs / 30.0, 0, 1);
    const slopeT = clamp(state.slopeDeg / 25.0, 0, 1);
    const totalDist = clamp(
      curBaseDist + curZoomOffset + curSpeedDistBonus * spdT,
      cfg.zoomMinDist,
      cfg.zoomMaxDist
    );
    lastEffectiveDist = totalDist;

    const pivotY = rPos.y + cfg.freeLookPivotHeight - camDip * 0.5;
    const chaseHeight = curBaseHeight + curSlopeHeightBonus * slopeT - camDip;
    const chasePitch = Math.atan2(chaseHeight - cfg.freeLookPivotHeight, Math.max(totalDist, 1.0));

    // Spherical orbit blend: glides cleanly around the skier at constant radius (never through body!)
    const orbitYaw = yaw + presetOrbitYaw + freeLookYaw;
    const orbitPitch = chasePitch + (freeLookPitch - chasePitch) * freeLookBlend;
    const cosP = Math.cos(orbitPitch);
    const sinP = Math.sin(orbitPitch);

    desiredPos.set(
      rPos.x - Math.sin(orbitYaw) * cosP * totalDist,
      pivotY + sinP * totalDist,
      rPos.z - Math.cos(orbitYaw) * cosP * totalDist
    );

    applyTreeClearance(desiredPos);
    const safeGroundY = sampleSafeGroundY(desiredPos.x, desiredPos.z, 1.5, rPos.x, rPos.z, true);
    if (safeGroundY !== null && desiredPos.y < safeGroundY + cfg.minTerrainClearance) {
      desiredPos.y = safeGroundY + cfg.minTerrainClearance;
    }

    // Look target blends between chase look-ahead, skier torso (front view), and free-look pivot
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);
    const lookDist = curLookAheadBase + state.horizSpeedMs * curLookAheadSpeedFactor;
    const slopeDrop = Math.sin(state.slopeDeg * DEG_TO_RAD) * 2.1;
    const leadOffset = (state.edge || 0) * cfg.turnLookLead * clamp(state.speedMs / 10, 0, 1);

    chaseLook.set(
      rPos.x + (fx * lookDist + rx * leadOffset) * (1 - curFrontBlend),
      rPos.y + curLookTargetHeight - slopeDrop * (1 - curFrontBlend),
      rPos.z + (fz * lookDist + rz * leadOffset) * (1 - curFrontBlend)
    );
    freeLookTarget.set(rPos.x, pivotY, rPos.z);
    desiredLook.lerpVectors(chaseLook, freeLookTarget, freeLookBlend);
  }

  function applyProjectionIfNeeded(nextFov) {
    let dirty = false;
    const targetNear = activePreset.isFirstPerson ? 0.08 : 0.25;
    if (Math.abs(camera.fov - nextFov) > 0.02) {
      camera.fov = nextFov;
      dirty = true;
    }
    if (camera.near !== targetNear) {
      camera.near = targetNear;
      dirty = true;
    }
    if (dirty) camera.updateProjectionMatrix();
  }

  function snapToState(state) {
    endFreeLook(false);
    freeLookYaw = 0;
    freeLookPitch = cfg.freeLookDefaultPitch;
    freeLookBlend = 0;
    returnDelayTimer = 0;
    curZoomOffset = targetZoomOffset;

    curBaseDist = activePreset.baseDist;
    curSpeedDistBonus = activePreset.speedDistBonus;
    curBaseHeight = activePreset.baseHeight;
    curSlopeHeightBonus = activePreset.slopeHeightBonus;
    curLookAheadBase = activePreset.lookAheadBase;
    curLookAheadSpeedFactor = activePreset.lookAheadSpeedFactor;
    curLookTargetHeight = activePreset.lookTargetHeight;
    curBaseFov = activePreset.baseFov;
    curMaxFov = activePreset.maxFov;
    curFrontBlend = activePreset.isFront ? 1.0 : 0.0;
    presetOrbitYaw = activePreset.isFront ? Math.PI : 0.0;

    camYaw = state.renderHeading;
    currentFov = curBaseFov;
    currentRoll = 0;
    camDip = 0;
    camDipVel = 0;
    computeTargets(state, camYaw);
    smoothedPos.copy(desiredPos);
    smoothedLook.copy(desiredLook);
    camera.position.copy(smoothedPos);
    camera.lookAt(smoothedLook);
    applyProjectionIfNeeded(currentFov);
    initialized = true;
  }

  function update(dt, state) {
    if (!initialized) {
      snapToState(state);
      return;
    }

    // Delta-time-independent preset & zoom smoothing
    const pAlpha = 1 - Math.exp(-cfg.presetTransitionRate * dt);
    curBaseDist += (activePreset.baseDist - curBaseDist) * pAlpha;
    curSpeedDistBonus += (activePreset.speedDistBonus - curSpeedDistBonus) * pAlpha;
    curBaseHeight += (activePreset.baseHeight - curBaseHeight) * pAlpha;
    curSlopeHeightBonus += (activePreset.slopeHeightBonus - curSlopeHeightBonus) * pAlpha;
    curLookAheadBase += (activePreset.lookAheadBase - curLookAheadBase) * pAlpha;
    curLookAheadSpeedFactor += (activePreset.lookAheadSpeedFactor - curLookAheadSpeedFactor) * pAlpha;
    curLookTargetHeight += (activePreset.lookTargetHeight - curLookTargetHeight) * pAlpha;
    curBaseFov += (activePreset.baseFov - curBaseFov) * pAlpha;
    curMaxFov += (activePreset.maxFov - curMaxFov) * pAlpha;
    curFrontBlend += ((activePreset.isFront ? 1.0 : 0.0) - curFrontBlend) * pAlpha;
    const targetOrbit = activePreset.isFront ? Math.PI : 0.0;
    presetOrbitYaw += wrapAngle(targetOrbit - presetOrbitYaw) * pAlpha;

    const zAlpha = 1 - Math.exp(-cfg.zoomSmoothingRate * dt);
    curZoomOffset += (targetZoomOffset - curZoomOffset) * zAlpha;

    // Damped vertical suspension dip on landings
    if (state.justLanded && state.lastLandingImpact > 2.2) {
      camDipVel += clamp(state.lastLandingImpact * cfg.landingDipScale * 14, 0, 4.5);
    }
    camDipVel += (-75 * camDip - 12 * camDipVel) * dt;
    camDip = clamp(camDip + camDipVel * dt, -0.15, 0.55);

    // Follow yaw always tracks skier's live heading/velocity so return recenters naturally
    const targetYaw = computeDesiredYaw(state);
    camYaw = wrapAngle(camYaw + wrapAngle(targetYaw - camYaw) * (1 - Math.exp(-cfg.yawFollowRate * dt)));

    // Free-look blend & natural damped return (~0.8-1.5 s including brief release delay)
    if (freeLookActive) {
      freeLookBlend += (1 - freeLookBlend) * (1 - Math.exp(-14.0 * dt));
    } else if (returnDelayTimer > 0) {
      returnDelayTimer = Math.max(0, returnDelayTimer - dt);
    } else if (freeLookBlend > 0.001 || Math.abs(freeLookYaw) > 0.001) {
      const retAlpha = 1 - Math.exp(-cfg.freeLookReturnRate * dt);
      freeLookYaw *= 1 - retAlpha;
      freeLookPitch += (cfg.freeLookDefaultPitch - freeLookPitch) * retAlpha;
      freeLookBlend *= 1 - retAlpha;
      if (Math.abs(freeLookYaw) < 0.001) freeLookYaw = 0;
      if (freeLookBlend < 0.001) freeLookBlend = 0;
    }

    computeTargets(state, camYaw);

    const posRate = activePreset.isFirstPerson ? 24.0 : freeLookActive ? cfg.freeLookFollowRate : cfg.posFollowRate;
    const posAlpha = 1 - Math.exp(-posRate * dt);
    const airYAlpha = activePreset.isFirstPerson || (state.grounded && state.landingTimer <= 0.05)
      ? posAlpha
      : 1 - Math.exp(-(freeLookActive ? cfg.freeLookFollowRate : cfg.airYFollowRate) * dt);

    smoothedPos.x += (desiredPos.x - smoothedPos.x) * posAlpha;
    smoothedPos.z += (desiredPos.z - smoothedPos.z) * posAlpha;
    smoothedPos.y += (desiredPos.y - smoothedPos.y) * airYAlpha;

    // Hard anti-clipping guarantee (trees + terrain footprint) after damping (skip tree push in FP)
    if (!activePreset.isFirstPerson) {
      applyTreeClearance(smoothedPos);
      const safeGroundY = sampleSafeGroundY(smoothedPos.x, smoothedPos.z, 1.5);
      if (safeGroundY !== null && smoothedPos.y < safeGroundY + cfg.minTerrainClearance) {
        smoothedPos.y = safeGroundY + cfg.minTerrainClearance;
      }
    }
    const centerGround = sampleTerrain ? sampleTerrain(smoothedPos.x, smoothedPos.z, sampleTmp) : null;
    lastCamGroundClearance = centerGround ? smoothedPos.y - centerGround.y : cfg.minTerrainClearance;

    const lookRate = freeLookActive ? 20.0 : 14.0;
    const lookAlpha = 1 - Math.exp(-lookRate * dt);
    smoothedLook.lerp(desiredLook, lookAlpha);

    camera.position.copy(smoothedPos);
    camera.lookAt(smoothedLook);

    // Subtle horizon bank leaning into carving turns (fades out during free-look / front view)
    const bankWeight = (1 - freeLookBlend) * (1 - curFrontBlend);
    const rollAmt = activePreset.isFirstPerson ? cfg.fpCarveRollAmount : cfg.carveRollAmount;
    const targetRoll = state.grounded
      ? clamp(
          (state.edge || 0) * rollAmt * clamp(state.speedMs / 8, 0, 1) * bankWeight,
          -cfg.maxRollRad * 1.4,
          cfg.maxRollRad * 1.4
        )
      : 0;
    currentRoll += (targetRoll - currentRoll) * (1 - Math.exp(-7.0 * dt));
    if (Math.abs(currentRoll) > 1e-4) {
      camera.rotateZ(-currentRoll);
    }

    const spdFovT = clamp((state.speedMs - 6.0) / 24.0, 0, 1);
    const targetFov = curBaseFov + (curMaxFov - curBaseFov) * spdFovT;
    currentFov += (targetFov - currentFov) * (1 - Math.exp(-5.0 * dt));
    applyProjectionIfNeeded(currentFov);
  }

  function setActive(val) {
    active = Boolean(val);
    if (!active) endFreeLook(false);
  }

  function getCameraState() {
    return {
      presetId: activePreset.id,
      presetLabel: activePreset.label,
      presetIndex,
      isFirstPerson: Boolean(activePreset.isFirstPerson),
      freeLookActive,
      freeLookBlend: Number(freeLookBlend.toFixed(3)),
      freeLookYawDeg: Number((freeLookYaw * RAD_TO_DEG).toFixed(1)),
      freeLookPitchDeg: Number((freeLookPitch * RAD_TO_DEG).toFixed(1)),
      returnDelayTimer: Number(returnDelayTimer.toFixed(3)),
      zoomOffset: Number(targetZoomOffset.toFixed(2)),
      effectiveDist: Number(lastEffectiveDist.toFixed(2)),
      fov: Number(currentFov.toFixed(1)),
      rollDeg: Number((currentRoll * RAD_TO_DEG).toFixed(2)),
      camGroundClearance: Number(lastCamGroundClearance.toFixed(2)),
      pos: {
        x: Number(smoothedPos.x.toFixed(2)),
        y: Number(smoothedPos.y.toFixed(2)),
        z: Number(smoothedPos.z.toFixed(2)),
      },
    };
  }

  function dispose() {
    endFreeLook(false);
    if (domElement) {
      domElement.removeEventListener("contextmenu", onContextMenu);
      domElement.removeEventListener("pointerdown", onPointerDown);
      domElement.removeEventListener("pointermove", onPointerMove);
      domElement.removeEventListener("pointerup", onPointerUp);
      domElement.removeEventListener("pointercancel", onPointerUp);
      domElement.removeEventListener("wheel", onWheel);
    }
    window.removeEventListener("blur", onBlurOrHide);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  }

  return {
    snapToState,
    update,
    setActive,
    cyclePreset,
    setPreset,
    getPreset: () => ({ id: activePreset.id, label: activePreset.label, index: presetIndex, isFirstPerson: Boolean(activePreset.isFirstPerson) }),
    isFirstPerson: () => Boolean(activePreset.isFirstPerson),
    adjustZoom,
    resetZoom,
    getRollDeg: () => currentRoll * RAD_TO_DEG,
    getCameraState,
    dispose,
    reset() {
      initialized = false;
      endFreeLook(false);
      freeLookYaw = 0;
      freeLookPitch = cfg.freeLookDefaultPitch;
      freeLookBlend = 0;
      returnDelayTimer = 0;
    },
  };
}
