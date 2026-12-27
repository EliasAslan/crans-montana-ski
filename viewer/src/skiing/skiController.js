import { createSkiConfig, DEFAULT_SPAWN_ID, SKI_SPAWNS } from "./skiConfig.js";
import { createLiftRideController } from "../liftRideController.js";
import { createSkiInput } from "./skiInput.js";
import { createSkiPhysics } from "./skiPhysics.js";
import { createSkierRig } from "./skierRig.js";
import { createSkiCamera } from "./skiCamera.js";
import { createSkiTracks } from "./skiTracks.js";
import { createSkiAudio } from "./skiAudio.js";
import { createSkiDebugOverlay } from "./skiDebugOverlay.js";
import { cloneSkierPose, createSkierPoseSnapshot, fillSkierPoseFromState } from "./skierPoseContract.js";

/**
 * High-level orchestrator bridging decoupled skiing physics, input,
 * articulated IK skier model, snow tracks, Web Audio synthesizer,
 * third-person camera, HUD, and dev telemetry overlay.
 */

export function createSkiController({
  camera,
  domElement = null,
  scene = null,
  getRideableLifts = null,
  worldQuery = null,
  sampleTerrain,
  sampleSurface,
  queryTreeCollision = null,
  onModeChange = null,
  getWorldLabels = null,
  onClosePanels = null,
  onShadowDirty = null,
  snowpark = null,
}) {
  const effSampleTerrain = worldQuery?.sampleTerrain || sampleTerrain;
  const effSampleSurface = worldQuery?.sampleSurface || sampleSurface;
  const effTreeCollision = worldQuery?.queryObstacleCollision || queryTreeCollision;

  const config = createSkiConfig();
  const physics = createSkiPhysics({
    config,
    sampleTerrain: effSampleTerrain,
    sampleSurface: effSampleSurface,
    queryTreeCollision: effTreeCollision,
    snowpark,
  });
  const skierModel = createSkierRig();
  const skiTracks = createSkiTracks(effSampleTerrain);
  const skiAudio = createSkiAudio();
  const skiCamera = createSkiCamera(camera, config, effSampleTerrain, effTreeCollision, domElement);
  const liftRide = createLiftRideController({
    scene,
    getRideableLifts,
    sampleTerrain: effSampleTerrain,
  });
  const poseSnapshot = createSkierPoseSnapshot();

  let currentSpawnId = DEFAULT_SPAWN_ID;
  let hasSpawned = false;
  let enabled = false;
  let savedLabelsVisible = null;
  let lastHudMs = 0;

  const debugOverlay = createSkiDebugOverlay({
    config,
    onSpawnSelect(spawnId) {
      if (SKI_SPAWNS[spawnId]) {
        currentSpawnId = spawnId;
        spawnPreset(spawnId);
      }
    },
  });

  // HUD refs
  const skiHud = document.getElementById("ski-hud");
  const skiHudSpeedVal = document.getElementById("ski-hud-speed-val");
  const skiHudGrip = document.getElementById("ski-hud-grip");
  const skiHudNeedle = document.getElementById("ski-hud-needle");
  const skiHudMetric = document.getElementById("ski-hud-metric");
  const skiControlsDock = document.getElementById("ski-controls-dock");
  const btnSkiPark = document.getElementById("btn-ski-park");
  const btnSkiKeys = document.getElementById("btn-ski-keys");
  const skiKeysPopover = document.getElementById("ski-keys-popover");
  const skiTrickToast = document.getElementById("ski-trick-toast");
  const btnSkiMute = document.getElementById("btn-ski-mute");
  const btnSkiCam = document.getElementById("btn-ski-cam");
  const skiBoundaryPill = document.getElementById("ski-boundary-pill");
  const liftRidePrompt = document.getElementById("lift-ride-prompt");
  const sectorDock = document.getElementById("sector-dock");
  const telemetryBar = document.getElementById("telemetry-bar");
  const btnSkiMode = document.getElementById("btn-ski-mode");
  const btnSkiModeLabel = btnSkiMode?.querySelector("span");

  function syncMuteButton() {
    if (!btnSkiMute) return;
    const isMuted = skiAudio.isMuted();
    btnSkiMute.textContent = isMuted ? "Muted" : "Audio";
    btnSkiMute.classList.toggle("muted", isMuted);
    btnSkiMute.setAttribute("aria-pressed", String(!isMuted));
  }

  function syncCamButton() {
    const preset = skiCamera.getPreset();
    skierModel.setHeadVisible(!preset.isFirstPerson);
    if (!btnSkiCam) return;
    btnSkiCam.textContent = preset.label;
    btnSkiCam.title = `Camera preset: ${preset.label} (V to cycle, double-click to reset zoom)`;
  }

  const input = createSkiInput({
    onToggleDebug() {
      if (enabled) debugOverlay.toggle();
    },
    onToggleMute() {
      if (!enabled) return;
      skiAudio.unlock();
      skiAudio.toggleMute();
      syncMuteButton();
    },
    onCycleCamera() {
      if (!enabled) return;
      skiCamera.cyclePreset();
      syncCamButton();
    },
    onUserGesture() {
      if (enabled) skiAudio.unlock();
    },
  });

  btnSkiMute?.addEventListener("click", () => {
    btnSkiMute.blur();
    skiAudio.unlock();
    skiAudio.toggleMute();
    syncMuteButton();
  });
  btnSkiCam?.addEventListener("click", () => {
    btnSkiCam.blur();
    skiCamera.cyclePreset();
    syncCamButton();
  });
  btnSkiCam?.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    skiCamera.resetZoom();
  });
  btnSkiPark?.addEventListener("click", () => {
    btnSkiPark.blur();
    if (liftRide.isRiding()) liftRide.disembark();
    spawnPreset("snowpark_7c");
  });
  btnSkiKeys?.addEventListener("click", () => {
    btnSkiKeys.blur();
    if (!skiKeysPopover) return;
    const isHidden = skiKeysPopover.classList.toggle("hidden");
    btnSkiKeys.classList.toggle("active", !isHidden);
    btnSkiKeys.setAttribute("aria-expanded", String(!isHidden));
  });
  syncMuteButton();
  syncCamButton();

  function syncModeChrome(active) {
    if (skiHud) skiHud.classList.toggle("hidden", !active);
    if (skiControlsDock) skiControlsDock.classList.toggle("hidden", !active);
    if (!active && skiKeysPopover) {
      skiKeysPopover.classList.add("hidden");
      btnSkiKeys?.classList.remove("active");
      btnSkiKeys?.setAttribute("aria-expanded", "false");
    }
    if (!active && skiTrickToast) skiTrickToast.classList.add("hidden");
    if (!active && skiBoundaryPill) skiBoundaryPill.classList.add("hidden");
    if (!active && liftRidePrompt) liftRidePrompt.classList.add("hidden");
    if (sectorDock) sectorDock.classList.toggle("hidden", active);
    if (telemetryBar) telemetryBar.classList.toggle("hidden", active);
    if (btnSkiMode) {
      btnSkiMode.classList.toggle("active", active);
      btnSkiMode.setAttribute("aria-pressed", String(active));
      if (btnSkiModeLabel) btnSkiModeLabel.textContent = active ? "Map View" : "Ski Mode";
    }
  }

  function spawnAt(x, z, heading = 0) {
    physics.spawn(x, z, heading);
    skierModel.resetEffects();
    skiTracks.reset();
    skierModel.update(1 / 60, physics.state, camera, window.innerHeight, fillSkierPoseFromState(physics.state, poseSnapshot));
    skiCamera.snapToState(physics.state);
    hasSpawned = true;
    onShadowDirty?.();
    return physics.state;
  }

  function spawnPreset(spawnId = currentSpawnId) {
    const preset = SKI_SPAWNS[spawnId] || SKI_SPAWNS[DEFAULT_SPAWN_ID];
    currentSpawnId = preset.id;
    debugOverlay.setSpawnValue(currentSpawnId);
    return spawnAt(preset.x, preset.z, preset.heading);
  }

  function reset() {
    if (!hasSpawned) return spawnPreset(currentSpawnId);
    physics.resetToLastSpawn();
    skierModel.resetEffects();
    skiTracks.reset();
    skierModel.update(1 / 60, physics.state, camera, window.innerHeight, fillSkierPoseFromState(physics.state, poseSnapshot));
    skiCamera.snapToState(physics.state);
    onShadowDirty?.();
    return physics.state;
  }

  function setEnabled(val) {
    const next = Boolean(val);
    if (enabled === next) return enabled;
    enabled = next;

    const worldLabels = getWorldLabels?.();

    if (enabled) {
      onClosePanels?.();
      const labelChk = document.getElementById("toggle-labels");
      savedLabelsVisible = labelChk ? Boolean(labelChk.checked) : true;
      worldLabels?.setVisible?.(false);

      skierModel.setVisible(true);
      skiTracks.setVisible(true);
      input.setEnabled(true);
      skiAudio.setEnabled(true);
      skiCamera.setActive(true);
      if (!hasSpawned) {
        spawnPreset(currentSpawnId);
      } else {
        skiCamera.snapToState(physics.state);
      }
      syncCamButton();
      syncModeChrome(true);
      onShadowDirty?.();
    } else {
      input.setEnabled(false);
      skiAudio.setEnabled(false);
      skiCamera.setActive(false);
      skierModel.setVisible(false);
      skiTracks.setVisible(false);
      debugOverlay.setVisible(false);
      syncModeChrome(false);

      if (savedLabelsVisible !== null) {
        worldLabels?.setVisible?.(savedLabelsVisible);
        savedLabelsVisible = null;
      }

      if (Math.abs(camera.fov - 48) > 0.05) {
        camera.fov = 48;
        camera.updateProjectionMatrix();
      }
      onShadowDirty?.();
    }

    onModeChange?.(enabled);
    return enabled;
  }

  function update(dt) {
    if (!enabled) return;

    const inp = input.getInput();
    if (inp.consumeReset()) {
      if (liftRide.isRiding()) liftRide.disembark();
      reset();
      return;
    }

    // Phase 6 interactive lift boarding & real-time ride loop
    if (inp.consumeInteract?.()) {
      if (liftRide.isRiding()) {
        const exit = liftRide.disembark();
        if (exit) {
          physics.spawn(exit.x, exit.z, exit.heading);
          if (exit.exitSpeedMs > 0) {
            physics.state.vel.x = Math.sin(exit.heading) * exit.exitSpeedMs;
            physics.state.vel.z = Math.cos(exit.heading) * exit.exitSpeedMs;
          }
          skiCamera.snapToState(physics.state);
        }
      } else {
        const near = liftRide.findNearbyLift(physics.state.pos.x, physics.state.pos.z);
        if (near) {
          liftRide.boardLift(near.lift);
          const ls = liftRide.getState();
          physics.state.renderPos.x = ls.worldPos.x;
          physics.state.renderPos.y = ls.worldPos.y;
          physics.state.renderPos.z = ls.worldPos.z;
          physics.state.renderHeading = ls.heading;
          skiCamera.snapToState(physics.state);
        }
      }
    }

    if (liftRide.isRiding()) {
      const stepRes = liftRide.update(dt, inp.butterHeld);
      const ls = liftRide.getState();
      physics.state.pos.x = ls.worldPos.x;
      physics.state.pos.y = ls.worldPos.y;
      physics.state.pos.z = ls.worldPos.z;
      physics.state.renderPos.x = ls.worldPos.x;
      physics.state.renderPos.y = ls.worldPos.y;
      physics.state.renderPos.z = ls.worldPos.z;
      physics.state.renderHeading = ls.heading;
      physics.state.heading = ls.heading;
      physics.state.speedMs = ls.speedMs;
      physics.state.speedKmh = ls.speedMs * 3.6;
      physics.state.horizSpeedMs = ls.speedMs;
      physics.state.grounded = ls.liftType === "platter";
      physics.state.edge = 0;
      physics.state.slopeDeg = 0;
      physics.state.gripLabel = `${ls.liftName} (${Math.round(ls.progressPct)}%)`;

      fillSkierPoseFromState(physics.state, poseSnapshot);
      poseSnapshot.bodyYaw = ls.heading;
      poseSnapshot.lift.riding = true;
      poseSnapshot.lift.type = ls.liftType;
      poseSnapshot.lift.sway = ls.sway;

      skierModel.setHeadVisible(!skiCamera.isFirstPerson());
      skierModel.update(dt, physics.state, camera, window.innerHeight, poseSnapshot);
      skiCamera.update(dt, physics.state);

      if (skiHudSpeedVal) skiHudSpeedVal.textContent = `${Math.round(ls.speedMs * 3.6)}`;
      if (skiHudGrip) skiHudGrip.textContent = `${Math.round(ls.progressPct)}%`;
      if (skiHudMetric) skiHudMetric.textContent = "Lift";
      if (liftRidePrompt) {
        liftRidePrompt.classList.remove("hidden");
        const pTxt = ls.totalPylons > 0 ? ` · Pylon ${ls.pylonIndex}/${ls.totalPylons}` : "";
        liftRidePrompt.textContent = `${ls.liftName}${pTxt} · F Disembark · Shift Fast`;
      }
      if (stepRes?.reachedTop) {
        const exit = liftRide.disembark();
        if (exit) {
          physics.spawn(exit.x, exit.z, exit.heading);
          physics.state.vel.x = Math.sin(exit.heading) * 3.5;
          physics.state.vel.z = Math.cos(exit.heading) * 3.5;
          poseSnapshot.lift.riding = false;
          skiCamera.snapToState(physics.state);
        }
      }
      return;
    }

    poseSnapshot.lift.riding = false;
    poseSnapshot.lift.type = null;
    poseSnapshot.lift.sway = 0;
    const nearbyLift = liftRide.findNearbyLift(physics.state.pos.x, physics.state.pos.z);
    if (liftRidePrompt) {
      if (nearbyLift) {
        liftRidePrompt.classList.remove("hidden");
        liftRidePrompt.textContent = `F · Board ${nearbyLift.lift.name || nearbyLift.lift.id}`;
      } else {
        liftRidePrompt.classList.add("hidden");
      }
    }

    const state = physics.update(dt, inp);
    fillSkierPoseFromState(state, poseSnapshot);
    skierModel.setHeadVisible(!skiCamera.isFirstPerson());
    skierModel.update(dt, state, camera, window.innerHeight, poseSnapshot);
    skiTracks.update(state);
    skiCamera.update(dt, state);
    skiAudio.update(state);

    const now = performance.now();
    if (now - lastHudMs >= 66) {
      lastHudMs = now;
      if (skiHudSpeedVal) skiHudSpeedVal.textContent = `${Math.round(state.speedKmh)}`;
      if (skiHudGrip) skiHudGrip.textContent = state.gripLabel;
      if (skiHudMetric) {
        skiHudMetric.textContent = state.grounded
          ? `${Math.round(state.slopeDeg || 0)}°`
          : `${state.airTime.toFixed(1)}s`;
      }
      if (skiHudNeedle) {
        const deg = state.grounded ? Math.max(-48, Math.min(48, (state.edge || 0) * 42)) : 0;
        skiHudNeedle.style.transform = `rotate(${deg.toFixed(1)}deg)`;
        skiHudNeedle.dataset.state = state.grindSplineId
          ? "grind"
          : state.mode === "hockey_stop" || state.skid > 4.5
          ? "brake"
          : Math.abs(state.edge || 0) > 0.25 && state.grounded
          ? "carve"
          : "idle";
      }
      if (skiTrickToast) {
        const showToast = state.trickToastTimer > 0 && Boolean(state.trickToastText);
        skiTrickToast.classList.toggle("hidden", !showToast);
        if (showToast) {
          skiTrickToast.textContent = state.trickToastText;
          skiTrickToast.dataset.kind = state.trickToastKind || "clean";
        }
      }
      if (skiBoundaryPill) skiBoundaryPill.classList.toggle("hidden", !state.boundaryBlocked);
    }

    debugOverlay.update(state, {
      trackQuads: skiTracks.getQuadCount(),
      camera: skiCamera.getCameraState(),
    });
  }

  function getStateSnapshot() {
    const s = physics.state;
    return {
      enabled,
      spawnId: currentSpawnId,
      pos: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
      vel: { x: s.vel.x, y: s.vel.y, z: s.vel.z },
      heading: s.heading,
      headingDeg: s.headingDeg,
      moveDirDeg: s.moveDirDeg,
      slipDeg: s.slipDeg,
      speedMs: s.speedMs,
      speedKmh: s.speedKmh,
      horizSpeedMs: s.horizSpeedMs,
      grounded: s.grounded,
      airTime: s.airTime,
      groundY: s.groundY,
      groundClearance: s.groundClearance,
      lastLandingImpact: s.lastLandingImpact,
      landingQuality: s.landingQuality,
      jumpLoad: s.jumpLoad,
      airPitch: s.airPitch,
      edge: s.edge,
      skid: s.skid,
      brakeFactor: s.brakeFactor,
      mode: s.mode,
      gripLabel: s.gripLabel,
      slopeDeg: s.slopeDeg,
      absElev: s.absElev,
      leanAngle: s.leanAngle,
      crouchAmount: s.crouchAmount,
      snowploughFactor: s.snowploughFactor,
      sprayIntensity: s.sprayIntensity,
      chunkId: s.chunkId,
      lod: s.lod,
      zone: s.zone,
      collisionEnabled: s.collisionEnabled,
      boundaryBlocked: s.boundaryBlocked,
      surfaceType: s.surfaceType,
      surfaceLabel: s.surfaceLabel,
      isOffPiste: s.isOffPiste,
      treeHitCount: s.treeHitCount,
      stunTimer: s.stunTimer,
      trackQuads: skiTracks.getQuadCount(),
      grindSplineId: s.grindSplineId || null,
      grindDistM: s.grindDistM || 0,
      trickToastText: s.trickToastText || "",
      cameraRollDeg: skiCamera.getRollDeg(),
      camera: skiCamera.getCameraState(),
      audioState: skiAudio.getDiagnostics(),
    };
  }

  skierModel.setVisible(false);
  skiTracks.setVisible(false);
  syncModeChrome(false);

  return {
    config,
    input,
    physics,
    skierModel,
    skiTracks,
    skiAudio,
    skiCamera,
    debugOverlay,
    setEnabled,
    isEnabled: () => enabled,
    toggleEnabled: () => setEnabled(!enabled),
    spawnAt,
    spawnPreset,
    reset,
    update,
    getFocusTarget: () => skierModel.group.position,
    getState: getStateSnapshot,
    getPose: () => cloneSkierPose(fillSkierPoseFromState(physics.state, poseSnapshot)),
    setCharacterMode: (m) => skierModel.setCharacterMode(m),
    getCharacterMode: () => skierModel.getCharacterMode(),
    getRigInfo: () => skierModel.getRigInfo(),
    setHeadVisible: (v) => skierModel.setHeadVisible(v),
    setInput: (partial) => input.setOverride(partial),
    clearInput: () => input.clearOverride(),
    setDebugVisible: (v) => debugOverlay.setVisible(v),
    setMuted: (v) => {
      const m = skiAudio.setMuted(v);
      syncMuteButton();
      return m;
    },
    cycleCamera: () => {
      const p = skiCamera.cyclePreset();
      syncCamButton();
      return p;
    },
    setCameraPreset: (id) => {
      const p = skiCamera.setPreset(id);
      syncCamButton();
      return p;
    },
    adjustCameraZoom: (deltaY) => skiCamera.adjustZoom(deltaY),
    resetCameraZoom: () => skiCamera.resetZoom(),
    getCameraState: () => skiCamera.getCameraState(),
    boardNearestLift: () => {
      const near = liftRide.findNearbyLift(physics.state.pos.x, physics.state.pos.z);
      if (!near) return false;
      const ok = liftRide.boardLift(near.lift);
      if (ok) {
        const ls = liftRide.getState();
        physics.state.renderPos.x = ls.worldPos.x;
        physics.state.renderPos.y = ls.worldPos.y;
        physics.state.renderPos.z = ls.worldPos.z;
        physics.state.renderHeading = ls.heading;
        skiCamera.snapToState(physics.state);
      }
      return ok;
    },
    boardLift: (id) => {
      const ok = liftRide.boardLift(id);
      if (ok) {
        const ls = liftRide.getState();
        physics.state.renderPos.x = ls.worldPos.x;
        physics.state.renderPos.y = ls.worldPos.y;
        physics.state.renderPos.z = ls.worldPos.z;
        physics.state.renderHeading = ls.heading;
        skiCamera.snapToState(physics.state);
      }
      return ok;
    },
    disembarkLift: () => {
      const exit = liftRide.disembark();
      if (exit) {
        physics.spawn(exit.x, exit.z, exit.heading);
        if (exit.exitSpeedMs > 0) {
          physics.state.vel.x = Math.sin(exit.heading) * exit.exitSpeedMs;
          physics.state.vel.z = Math.cos(exit.heading) * exit.exitSpeedMs;
        }
        poseSnapshot.lift.riding = false;
        skiCamera.snapToState(physics.state);
      }
      return exit;
    },
    getLiftRideState: () => liftRide.getState(),
    getSnowparkSummary: () => snowpark?.getSummary?.() || null,
    resetConfig: () => {
      config.resetPhysics();
      config.resetCamera();
    },
    spawns: SKI_SPAWNS,
  };
}
