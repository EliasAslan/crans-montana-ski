import * as THREE from "three";
import { LIGHTING_PRESETS } from "./config.js";
import { loadAssetRegistry } from "./assets.js";
import { localToLv95 } from "./coords.js";
import { loadTerrainGroup } from "./terrain.js";
import { loadSnowSurfaceModel } from "./snowPhysics.js";
import { createValaisHorizonRing } from "./horizon.js";
import { createPisteLayers } from "./pistes.js";
import { createLiftLayers } from "./lifts.js";
import {
  createAlpineForest,
  createAmbientSkiers,
  createBuildingLayer,
  createChimneySmoke,
  createConnectionGapLayer,
  createLakeLayer,
  createPisteMarkerPoles,
  createRidgeSpindrift,
  createSkyDome,
  createSnowSpindrift,
  createSunLensFlare,
  createSwissBuildings3DPilot,
  createValleyClouds,
} from "./environment.js";
import { createWorldLabels } from "./labels.js";
import { createNavigationController, SECTOR_VIEWS } from "./navigation.js";
import { createUIController } from "./ui.js";
import { loadPrototypeCorridor } from "./prototypeCorridor.js";
import { loadBobShowcase } from "./bobShowcase.js";
import { createSkiController } from "./skiing/skiController.js";
import { createSnowpark } from "./skiing/snowpark.js";
import { DEFAULT_SPAWN_ID, SKI_SPAWNS } from "./skiing/skiConfig.js";
import { createQualityProfileManager, detectInitialQualityProfile } from "./qualityProfiles.js";
import { createEnvironmentState } from "./environmentState.js";
import { createWorldQuery } from "./worldQuery.js";

const host = document.getElementById("canvas-host");
const labelOverlay = document.getElementById("label-overlay");
const loadingPill = document.getElementById("loading-pill");
const bootScreen = document.getElementById("boot-screen");
const bootBarFill = document.getElementById("boot-bar-fill");
const bootStatus = document.getElementById("boot-status");
const bootPct = document.getElementById("boot-pct");
const compassNeedle = document.getElementById("compass-needle");
const telemElev = document.getElementById("telem-elev");
const telemLv95 = document.getElementById("telem-lv95");

function setBootProgress(pct, msg) {
  const clamped = Math.min(Math.max(Math.round(pct), 0), 100);
  if (bootBarFill) bootBarFill.style.transform = `scaleX(${Math.max(clamped / 100, 0.04)})`;
  if (bootStatus && msg) bootStatus.textContent = msg;
  if (bootPct) bootPct.textContent = `${clamped}%`;
}

const scene = new THREE.Scene();
scene.background = LIGHTING_PRESETS.noon.fogColor.clone();
scene.fog = new THREE.FogExp2(LIGHTING_PRESETS.noon.fogColor.getHex(), LIGHTING_PRESETS.noon.fogDensity);

const urlParamsInit = new URLSearchParams(window.location.search);
const qualityManager = createQualityProfileManager(detectInitialQualityProfile(urlParamsInit.get("quality")));
let activeQuality = qualityManager.getProfile();
const environmentState = createEnvironmentState({ timeOfDay: "noon" });

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 2, 68000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, activeQuality.pixelRatioMax));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = LIGHTING_PRESETS.noon.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Smart on-demand shadow rendering: skip shadow redraws when camera & sun are stationary
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
host.appendChild(renderer.domElement);

// Dynamic 3-preset procedural alpine sky PMREM environment maps (morning / noon / golden)
const ENV_INTENSITY_BY_PRESET = { morning: 0.50, noon: 0.45, golden: 0.62 };
const envMaps = {};
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envGeo = new THREE.SphereGeometry(50, 16, 12);

  function buildPresetEnvMap(preset) {
    const envScene = new THREE.Scene();
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uGround: { value: preset.hemiGround.clone() },
        uHorizon: { value: preset.skyHorizon.clone() },
        uZenith: { value: preset.skyZenith.clone() },
        uSunGlow: { value: preset.sunGlow.clone() },
        uSunDir: { value: preset.sunPos.clone().normalize() },
      },
      vertexShader: `varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uGround;
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform vec3 uSunGlow;
        uniform vec3 uSunDir;
        varying vec3 vPos;
        void main() {
          vec3 d = normalize(vPos);
          float t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = t < 0.5 ? mix(uGround, uHorizon, t * 2.0) : mix(uHorizon, uZenith, (t - 0.5) * 2.0);
          float sunLobe = pow(max(dot(d, normalize(uSunDir)), 0.0), 14.0);
          col += uSunGlow * (sunLobe * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));
    const tex = pmrem.fromScene(envScene, 0.04).texture;
    envMat.dispose();
    return tex;
  }

  for (const key of Object.keys(LIGHTING_PRESETS)) {
    envMaps[key] = buildPresetEnvMap(LIGHTING_PRESETS[key]);
  }
  scene.environment = envMaps.noon;
  scene.environmentIntensity = ENV_INTENSITY_BY_PRESET.noon;
  envGeo.dispose();
  pmrem.dispose();
}

const layers = {
  pisteLayers: null,
  liftLayers: null,
  worldLabels: null,
  snowLayer: null,
  ridgeSpindrift: null,
  chimneySmoke: null,
  ambientSkiers: null,
  forestLayer: null,
  buildingsLayer: null,
  sb3dPilotLayer: null,
  cloudsLayer: null,
  gapGroupRef: null,
  terrainMatRef: null,
  setContoursRef: null,
  setPrototypeOverlayRef: null,
  syncTerrainAtmoRef: null,
  protoCorridor: null,
  horizonRing: null,
  cutawaySkirtRef: null,
};

let sampleTerrainFn = null;
let snowSurfaceModel = null;
let updateDynamicLodFn = null;
let processUploadQueueFn = null;
let preloadAreaLod0Fn = null;
let applyTerrainProfileFn = null;
let getTerrainCacheStatsFn = null;
let skiController = null;
let worldQuery = null;
let coordsCfg = null;
let terrainMeshes = [];
let allPickables = [];
let shadowDirty = true;
let shadowUpdatesCount = 0;
let lastShadowRenderTs = 0;
let lastShadowExtent = -1;
let shadowMinIntervalMs = activeQuality.shadowIntervalMs;
const SHADOW_TARGET_SNAP_M = 48.0; // snap shadow target to 48 m grid (eliminates 3 m redraw storm & shimmer)
const SHADOW_EXTENT_STEP_M = 250.0; // quantize shadow frustum sizing instead of every 16 m

function markShadowDirty() {
  shadowDirty = true;
  lastShadowRenderTs = 0; // force immediate refresh on explicit lighting/preset change
}

const nav = createNavigationController(
  camera,
  renderer.domElement,
  () => sampleTerrainFn,
  (id) => ui.updateSectorButtons(id)
);

const skyDome = createSkyDome();
scene.add(skyDome.mesh);

const sunFlare = createSunLensFlare();
scene.add(sunFlare.sprite);

const hemiLight = new THREE.HemisphereLight(
  LIGHTING_PRESETS.noon.hemiSky.getHex(),
  LIGHTING_PRESETS.noon.hemiGround.getHex(),
  LIGHTING_PRESETS.noon.hemiIntensity
);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(
  LIGHTING_PRESETS.noon.sunColor.getHex(),
  LIGHTING_PRESETS.noon.sunIntensity
);
sunLight.position.copy(LIGHTING_PRESETS.noon.sunPos);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = activeQuality.shadowMapSize;
sunLight.shadow.mapSize.height = activeQuality.shadowMapSize;
sunLight.shadow.bias = -0.0012;
sunLight.shadow.normalBias = 1.25;
sunLight.shadow.radius = 2.2;
sunLight.shadow.camera.near = 200;
sunLight.shadow.camera.far = 18000;
sunLight.shadow.camera.left = -1600;
sunLight.shadow.camera.right = 1600;
sunLight.shadow.camera.top = 1600;
sunLight.shadow.camera.bottom = -1600;
scene.add(sunLight);
scene.add(sunLight.target);

// Cool alpine sky bounce rim light opposite the sun for 3D sculptural shadow dimension
const rimLight = new THREE.DirectionalLight(0x7aa8e6, 0.32);
rimLight.position.set(-4000, 3200, -5000);
scene.add(rimLight);

let activePresetKey = "noon";
let targetPreset = LIGHTING_PRESETS.noon;
const sunDirTmp = new THREE.Vector3();
const currentSunDir = LIGHTING_PRESETS.noon.sunPos.clone().normalize();
let currentWindowGlow = LIGHTING_PRESETS.noon.windowGlow;
let currentFlareOpacity = LIGHTING_PRESETS.noon.flareOpacity;
const currentCloudTint = LIGHTING_PRESETS.noon.cloudTint.clone();
const lastShadowTarget = new THREE.Vector3(Infinity, Infinity, Infinity);
const lastShadowSunDir = new THREE.Vector3(Infinity, Infinity, Infinity);

let currentMode = "map"; // "ski" | "map" | "spectator" (Orbit is default startup mode)
const specDropDirTmp = new THREE.Vector3();
const FREE_TO_SKI_MAX_AGL_M = 260;

function setInteractionMode(nextMode, { syncFromCamera = true } = {}) {
  const targetMode = nextMode === "ski" ? "ski" : nextMode === "spectator" ? "spectator" : "map";
  if (targetMode === currentMode && (targetMode !== "ski" || skiController?.isEnabled())) {
    ui.syncModeUI(currentMode);
    return currentMode;
  }

  // Always exit pointer lock and close floating overlays when switching major modes
  nav.exitPointerLock?.();
  const prevMode = currentMode;
  currentMode = targetMode;

  if (targetMode === "ski") {
    if (skiController) {
      // If switching from Free (spectator) mode while close to the playable mountain,
      // drop the skier right at the camera's XZ location facing the camera's look direction!
      let dropInPlace = null;
      if (prevMode === "spectator" && sampleTerrainFn) {
        const cx = camera.position.x;
        const cz = camera.position.z;
        const g = sampleTerrainFn(cx, cz);
        const agl = g ? camera.position.y - g.y : Infinity;
        if (g && g.collisionEnabled !== false && agl >= -15 && agl <= FREE_TO_SKI_MAX_AGL_M) {
          camera.getWorldDirection(specDropDirTmp);
          const heading = Math.atan2(specDropDirTmp.x, specDropDirTmp.z);
          dropInPlace = { x: cx, z: cz, heading };
        }
      }

      nav.setEnabled(false);
      if (dropInPlace) {
        // spawnAt sets hasSpawned = true so setEnabled(true) keeps the exact drop spot
        skiController.spawnAt(dropInPlace.x, dropInPlace.z, dropInPlace.heading);
        skiController.setEnabled(true);
        if (preloadAreaLod0Fn) {
          preloadAreaLod0Fn(dropInPlace.x, dropInPlace.z, 900).catch(() => {});
        }
      } else {
        skiController.setEnabled(true);
      }
    } else {
      currentMode = "map";
    }
  } else {
    if (skiController?.isEnabled()) {
      skiController.setEnabled(false);
    }
    nav.setMode(targetMode, { syncFromCamera: syncFromCamera && prevMode !== targetMode });
    nav.setEnabled(true, targetMode);
  }

  // Show cartographic piste color ribbons cleanly in Orbit/Free map modes; keep snow 100% natural in Ski Mode!
  if (layers.pisteLayers) {
    const chk = document.getElementById("toggle-ribbons");
    const wantMapRibbons = chk ? chk.checked : true;
    layers.pisteLayers.ribbonGroup.visible = currentMode !== "ski" && wantMapRibbons;
  }

  ui.syncModeUI(currentMode);
  markShadowDirty();
  return currentMode;
}

function selectFeature(hitMeta, { focus = false } = {}) {
  if (!hitMeta?.featureType) {
    ui.closeInspector();
    return;
  }
  const fId = hitMeta.data?.id || hitMeta.data?.osmId || null;
  layers.pisteLayers?.highlight(hitMeta.featureType === "piste" ? fId : null);
  layers.liftLayers?.highlight(hitMeta.featureType === "lift" ? fId : null);
  layers.worldLabels?.setSelected(fId);
  ui.renderInspector(hitMeta);

  if (focus) {
    if (currentMode !== "map") setInteractionMode("map", { syncFromCamera: false });
    if (hitMeta.featureType === "piste") {
      nav.focusFeaturePoints(hitMeta.data.pointsLocal);
    } else if (hitMeta.featureType === "lift") {
      nav.focusFeaturePoints(hitMeta.data.cablePathLocal || hitMeta.data.cableEndpointsLocal);
    } else if (hitMeta.featureType === "sector" && hitMeta.data.posLocal) {
      const p = hitMeta.data.posLocal;
      nav.focusFeaturePoints([p, [p[0] + 120, p[1], p[2] + 120]]);
    } else if (hitMeta.featureType === "landmark") {
      const b = hitMeta.data;
      nav.focusFeaturePoints([[b.x, b.y + 8, b.z], [b.x + 60, b.y + 8, b.z + 60]]);
    }
  }
}

const ui = createUIController({
  nav,
  sectorViews: SECTOR_VIEWS,
  getLayers: () => layers,
  onPresetSelect(key) {
    if (LIGHTING_PRESETS[key]) {
      activePresetKey = key;
      targetPreset = LIGHTING_PRESETS[key];
      environmentState.setTimeOfDay(key);
      if (envMaps[key]) scene.environment = envMaps[key];
      markShadowDirty();
    }
  },
  onShadowDirty: markShadowDirty,
  onSelectFeature: selectFeature,
  getMode: () => currentMode,
  setMode: (m) => setInteractionMode(m),
  isSkiMode: () => currentMode === "ski",
  onClearInputs: () => {
    nav.clearInputs?.();
    skiController?.input?.clear?.();
  },
  onToggleSkiMode() {
    setInteractionMode(currentMode === "ski" ? "map" : "ski");
  },
});

function updateLighting(dt) {
  const k = Math.min(1, dt * 4.5);
  sunDirTmp.copy(targetPreset.sunPos).normalize();
  currentSunDir.lerp(sunDirTmp, k).normalize();

  const isSkiing = currentMode === "ski" && Boolean(skiController?.isEnabled());
  const isSpec = currentMode === "spectator";
  const focusTarget = isSkiing ? skiController.getFocusTarget() : nav.getFocusPoint();

  // Tighter shadow frustum & normalBias in Ski Mode & close Spectator flight
  let quantizedExtent;
  let snapStep;
  if (isSkiing) {
    quantizedExtent = activeQuality.shadowExtentSki;
    snapStep = 12.0;
    if (sunLight.shadow.normalBias !== 0.18) {
      sunLight.shadow.normalBias = 0.18;
      sunLight.shadow.bias = -0.0004;
      shadowDirty = true;
    }
  } else if (isSpec) {
    quantizedExtent = 450;
    snapStep = 32.0;
    if (sunLight.shadow.normalBias !== 0.85) {
      sunLight.shadow.normalBias = 0.85;
      sunLight.shadow.bias = -0.0008;
      shadowDirty = true;
    }
  } else {
    const distToTarget = camera.position.distanceTo(nav.target);
    const rawExtent = THREE.MathUtils.clamp(distToTarget * 0.65, 250, activeQuality.shadowExtentMapMax);
    quantizedExtent = Math.round(rawExtent / SHADOW_EXTENT_STEP_M) * SHADOW_EXTENT_STEP_M;
    snapStep = SHADOW_TARGET_SNAP_M;
    if (sunLight.shadow.normalBias !== 1.25) {
      sunLight.shadow.normalBias = 1.25;
      sunLight.shadow.bias = -0.0012;
      shadowDirty = true;
    }
  }
  const shadowCam = sunLight.shadow.camera;
  if (lastShadowExtent < 0 || Math.abs(quantizedExtent - lastShadowExtent) >= (isSkiing ? 10 : SHADOW_EXTENT_STEP_M)) {
    lastShadowExtent = quantizedExtent;
    shadowCam.left = -quantizedExtent;
    shadowCam.right = quantizedExtent;
    shadowCam.top = quantizedExtent;
    shadowCam.bottom = -quantizedExtent;
    shadowCam.updateProjectionMatrix();
    shadowDirty = true;
  }

  // Snap shadow center to grid so tiny movements never trigger redundant shadow passes
  const snapX = Math.round(focusTarget.x / snapStep) * snapStep;
  const snapY = Math.round(focusTarget.y / snapStep) * snapStep;
  const snapZ = Math.round(focusTarget.z / snapStep) * snapStep;
  if (
    Math.abs(lastShadowTarget.x - snapX) > 0.5 ||
    Math.abs(lastShadowTarget.y - snapY) > 0.5 ||
    Math.abs(lastShadowTarget.z - snapZ) > 0.5 ||
    lastShadowSunDir.distanceToSquared(currentSunDir) > 1e-5
  ) {
    sunLight.target.position.set(snapX, snapY, snapZ);
    sunLight.position.set(snapX, snapY, snapZ).addScaledVector(currentSunDir, 7500);
    lastShadowTarget.set(snapX, snapY, snapZ);
    lastShadowSunDir.copy(currentSunDir);
    shadowDirty = true;
  }

  sunLight.color.lerp(targetPreset.sunColor, k);
  sunLight.intensity += (targetPreset.sunIntensity - sunLight.intensity) * k;
  hemiLight.color.lerp(targetPreset.hemiSky, k);
  hemiLight.groundColor.lerp(targetPreset.hemiGround, k);
  hemiLight.intensity += (targetPreset.hemiIntensity - hemiLight.intensity) * k;

  scene.fog.color.lerp(targetPreset.fogColor, k);
  scene.background.copy(scene.fog.color);
  scene.fog.density += (targetPreset.fogDensity - scene.fog.density) * k;
  renderer.toneMappingExposure += (targetPreset.exposure - renderer.toneMappingExposure) * k;

  currentWindowGlow += (targetPreset.windowGlow - currentWindowGlow) * k;
  layers.buildingsLayer?.setWindowGlow(currentWindowGlow);
  layers.sb3dPilotLayer?.setWindowGlow(currentWindowGlow);
  layers.liftLayers?.setWindowGlow(currentWindowGlow);

  const targetEnvInt = ENV_INTENSITY_BY_PRESET[activePresetKey] ?? 0.45;
  scene.environmentIntensity += (targetEnvInt - scene.environmentIntensity) * k;

  currentCloudTint.lerp(targetPreset.cloudTint, k);
  layers.cloudsLayer?.syncLighting(
    currentSunDir,
    skyDome.uniforms.uSunGlowColor.value,
    currentCloudTint
  );
  layers.snowLayer?.setTint(currentCloudTint);
  layers.ambientSkiers?.setTint(currentCloudTint);
  layers.ridgeSpindrift?.setTint(currentCloudTint);
  layers.chimneySmoke?.setTint(currentCloudTint);
  currentFlareOpacity += (targetPreset.flareOpacity - currentFlareOpacity) * k;

  skyDome.uniforms.uTime.value += dt;
  skyDome.uniforms.uSunDir.value.copy(currentSunDir);
  skyDome.uniforms.uZenithColor.value.lerp(targetPreset.skyZenith, k);
  skyDome.uniforms.uHorizonColor.value.lerp(targetPreset.skyHorizon, k);
  skyDome.uniforms.uSunGlowColor.value.lerp(targetPreset.sunGlow, k);
  skyDome.mesh.position.copy(camera.position);

  // Keep cool alpine rim light opposite the active sun azimuth
  rimLight.position.set(-currentSunDir.x * 6000, 3500, -currentSunDir.z * 6000);
  rimLight.color.copy(skyDome.uniforms.uZenithColor.value).lerp(new THREE.Color(0xa8ccf4), 0.45);

  layers.syncTerrainAtmoRef?.(
    currentSunDir,
    skyDome.uniforms.uSunGlowColor.value,
    skyDome.uniforms.uHorizonColor.value
  );

  sunFlare.update(camera, currentSunDir, skyDome.uniforms.uSunGlowColor.value, currentFlareOpacity);

  layers.horizonRing?.syncLighting(
    currentSunDir,
    sunLight.color,
    skyDome.uniforms.uSunGlowColor.value,
    skyDome.uniforms.uZenithColor.value,
    skyDome.uniforms.uHorizonColor.value,
    scene.fog.color
  );
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function isObjectVisible(obj) {
  let cur = obj;
  while (cur) {
    if (cur.visible === false) return false;
    cur = cur.parent;
  }
  return true;
}

// Click to select piste/lift (Map mode only, primary button only, canvas target only)
let pointerDownPos = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
  if (currentMode !== "map" || e.target !== renderer.domElement || e.button !== 0 || e.pointerType === "touch") {
    pointerDownPos = null;
    return;
  }
  pointerDownPos = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", (e) => {
  if (currentMode !== "map" || e.target !== renderer.domElement || e.button !== 0) {
    pointerDownPos = null;
    return;
  }
  if (!pointerDownPos) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  pointerDownPos = null;
  if (dist > 6) return;

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const visiblePickables = allPickables.filter(isObjectVisible);
  const hits = raycaster.intersectObjects(visiblePickables, false);
  if (hits.length === 0) {
    ui.closeInspector();
    return;
  }
  const firstHit = hits[0];
  let hitMeta = firstHit.object.userData;
  if (hitMeta?.instanceMeta && firstHit.instanceId !== undefined) {
    hitMeta = hitMeta.instanceMeta[firstHit.instanceId];
  }
  if (!hitMeta?.featureType) {
    ui.closeInspector();
    return;
  }
  selectFeature(hitMeta, { focus: false });
});

const hoverPt = new THREE.Vector3();

renderer.domElement.addEventListener("dblclick", (e) => {
  if (currentMode !== "map" || e.target !== renderer.domElement || !sampleTerrainFn) return;
  if (nav.raycastTerrainAt(e.clientX, e.clientY, hoverPt)) {
    nav.focusPoint(hoverPt);
  }
});

let lastTelemTs = 0;
renderer.domElement.addEventListener("pointermove", (e) => {
  if (currentMode !== "map" || e.target !== renderer.domElement) return;
  const now = performance.now();
  if (now - lastTelemTs < 70 || !coordsCfg || !sampleTerrainFn) return;
  lastTelemTs = now;
  if (!nav.raycastTerrainAt(e.clientX, e.clientY, hoverPt)) return;
  const s = sampleTerrainFn(hoverPt.x, hoverPt.z);
  const [lvE, lvN] = localToLv95(hoverPt.x, hoverPt.y, hoverPt.z, coordsCfg);
  if (s) {
    const surf = snowSurfaceModel ? snowSurfaceModel.sampleSurface(hoverPt.x, hoverPt.z, s) : null;
    const surfTxt = surf ? ` · ${surf.label}` : "";
    telemElev.textContent = `${Math.round(s.absElev).toLocaleString()} m · ${Math.round(s.slopeDeg)}°${surfTxt}`;
    telemLv95.textContent = `LV95 ${Math.round(lvE)}, ${Math.round(lvN)}`;
  }
});

async function init() {
  setBootProgress(8, "Fetching Crans-Montana map & asset data…");
  const [manifest, features, buildingsData, auditData, pistePropsData, pisteWidthsData, sb3dPilotMeta, forestMaskBuf, terrainZones, { registry: assetRegistry }] = await Promise.all([
    fetch("/data/terrain/manifest.json").then((r) => r.json()),
    fetch("/data/features_local.json").then((r) => r.json()),
    fetch("/data/buildings_local.json").then((r) => (r.ok ? r.json() : { buildings: [] })).catch(() => ({ buildings: [] })),
    fetch("/data/connection_audit.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch("/data/piste_props.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch("/data/piste_widths.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch("/data/swissbuildings3d_expanded.json")
      .then((r) => (r.ok ? r.json() : fetch("/data/swissbuildings3d_pilot.json").then((p) => (p.ok ? p.json() : null))))
      .catch(() => null),
    fetch("/data/terrain/forest_mask_grid.bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
    fetch("/data/terrain/terrain_zones.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    loadAssetRegistry("/models"),
  ]);
  const forestMaskGrid = forestMaskBuf ? new Uint8Array(forestMaskBuf) : null;
  const sb3dPilotBin = sb3dPilotMeta
    ? await fetch(`/data/${sb3dPilotMeta.binFile}`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
    : null;
  coordsCfg = manifest.coordinates;

  const [terrainRes, snowModel] = await Promise.all([
    loadTerrainGroup(manifest, "/data/terrain", (loaded, total) => {
      const pct = 14 + Math.round((loaded / total) * 56);
      setBootProgress(pct, `Loading terrain chunks ${loaded}/${total}`);
      loadingPill.textContent = `Loading terrain ${loaded}/${total}`;
    }, terrainZones),
    loadSnowSurfaceModel(manifest, "/data/terrain"),
  ]);
  snowSurfaceModel = snowModel;

  const {
    group: terrainGroup,
    terrainChunkMeshes,
    skirtGroup,
    material: terrainMat,
    setContours,
    setPrototypeOverlay,
    syncAtmosphere,
    sampleTerrain,
    updateDynamicLod,
    processUploadQueue,
    applyQualityProfile,
    getCacheStats,
    preloadAreaLod0,
    getChunkZone,
    isCollisionEnabled,
    getZoneStats,
    setZoneLodEnabled,
    isZoneLodEnabled,
  } = terrainRes;
  sampleTerrainFn = sampleTerrain;
  updateDynamicLodFn = updateDynamicLod;
  processUploadQueueFn = processUploadQueue;
  preloadAreaLod0Fn = preloadAreaLod0;
  applyTerrainProfileFn = applyQualityProfile;
  getTerrainCacheStatsFn = getCacheStats;
  applyQualityProfile(activeQuality);
  layers.terrainMatRef = terrainMat;
  layers.setContoursRef = setContours;
  layers.setPrototypeOverlayRef = setPrototypeOverlay;
  layers.syncTerrainAtmoRef = syncAtmosphere;
  layers.cutawaySkirtRef = skirtGroup;
  terrainMeshes = terrainChunkMeshes;
  scene.add(terrainGroup);

  setBootProgress(76, "Sculpting Valais horizon & pistes…");
  await new Promise((r) => requestAnimationFrame(r));

  layers.horizonRing = createValaisHorizonRing(manifest, sampleTerrain);
  scene.add(layers.horizonRing.mesh);

  layers.pisteLayers = createPisteLayers(features.pistes, sampleTerrain, pisteWidthsData);
  scene.add(layers.pisteLayers.ribbonGroup);
  scene.add(layers.pisteLayers.downhillGroup);
  scene.add(layers.pisteLayers.otherGroup);
  scene.add(layers.pisteLayers.anomalyGroup);

  const { group: pistePolesGroup } = createPisteMarkerPoles(pistePropsData);
  scene.add(pistePolesGroup);

  setBootProgress(84, "Building lifts, stations & village chalets…");
  await new Promise((r) => requestAnimationFrame(r));

  layers.liftLayers = createLiftLayers(features.lifts, assetRegistry);
  scene.add(layers.liftLayers.cableGroup);
  scene.add(layers.liftLayers.pylonGroup);
  scene.add(layers.liftLayers.carrierGroup);
  scene.add(layers.liftLayers.groundGroup);
  scene.add(layers.liftLayers.stationGroup);
  scene.add(layers.liftLayers.qaStationGroup);

  layers.buildingsLayer = createBuildingLayer(
    buildingsData,
    assetRegistry,
    layers.liftLayers.stationExcludeZones,
    sb3dPilotMeta?.matchedOsmIds || null
  );
  scene.add(layers.buildingsLayer.group);

  if (sb3dPilotMeta && sb3dPilotBin) {
    layers.sb3dPilotLayer = createSwissBuildings3DPilot(sb3dPilotMeta, sb3dPilotBin);
    scene.add(layers.sb3dPilotLayer.group);
  }

  setBootProgress(92, "Planting alpine forest & atmosphere…");
  await new Promise((r) => requestAnimationFrame(r));

  layers.forestLayer = createAlpineForest(
    manifest,
    sampleTerrain,
    features.pistes,
    features.lifts,
    buildingsData.buildings || [],
    assetRegistry,
    pisteWidthsData,
    forestMaskGrid
  );
  scene.add(layers.forestLayer.group);

  // Isolated Cry d'Er - Bella Lui - Nationale Prototype Corridor (default ON; toggle via window.__CM_PROTO__)
  const protoCorridor = await loadPrototypeCorridor(assetRegistry, "/data/prototype").catch(() => null);
  if (protoCorridor) {
    layers.protoCorridor = protoCorridor;
    scene.add(protoCorridor.group);
    const applyProto = (on) => {
      protoCorridor.setEnabled(on);
      layers.forestLayer?.setHideBox(on, protoCorridor.meta.boundsLocal);
      layers.setPrototypeOverlayRef?.(on, protoCorridor.meta.boundsLocal, protoCorridor.protoForestTex, protoCorridor.protoPisteTex);
      markShadowDirty();
    };
    applyProto(true);
    window.__CM_PROTO__ = {
      setEnabled: applyProto,
      isEnabled: () => protoCorridor.isEnabled(),
      setTreesVisible: (v) => { protoCorridor.setTreesVisible(v); markShadowDirty(); },
      setRocksVisible: (v) => { protoCorridor.setRocksVisible(v); markShadowDirty(); },
      setRockDebugMode: (m) => { protoCorridor.setRockDebugMode(m); },
      setShadowsEnabled: (v) => {
        renderer.shadowMap.enabled = Boolean(v);
        sunLight.castShadow = Boolean(v);
        markShadowDirty();
      },
      counts: protoCorridor.counts,
      boundsLocal: protoCorridor.meta.boundsLocal,
    };
  }

  // Bounded, reversible Bob world-integration showcase (toggle via window.__CM_BOB__)
  const bobShowcase = await loadBobShowcase(features.lifts, sampleTerrain, "/data/bob_showcase").catch((e) => {
    console.warn("Bob showcase skipped:", e);
    return null;
  });
  if (bobShowcase) {
    layers.bobShowcase = bobShowcase;
    scene.add(bobShowcase.group);
    window.__CM_BOB__ = {
      setEnabled: (v) => {
        const on = Boolean(v);
        bobShowcase.setEnabled(on);
        const tp = bobShowcase.placements?.tower?.posLocal;
        if (tp) layers.liftLayers?.setPylonHiddenNear?.(tp[0], tp[2], on);
        markShadowDirty();
      },
      isEnabled: () => bobShowcase.isEnabled(),
      placements: bobShowcase.placements,
    };
    const tp0 = bobShowcase.placements?.tower?.posLocal;
    if (tp0) layers.liftLayers?.setPylonHiddenNear?.(tp0[0], tp0[2], true);
  }

  const { group: gapGroup } = createConnectionGapLayer(auditData);
  layers.gapGroupRef = gapGroup;
  scene.add(gapGroup);

  layers.cloudsLayer = createValleyClouds();
  scene.add(layers.cloudsLayer.group);

  const { group: lakeGroup } = createLakeLayer(features.lakes || []);
  scene.add(lakeGroup);

  layers.snowLayer = createSnowSpindrift(1800);
  scene.add(layers.snowLayer.points);

  layers.ridgeSpindrift = createRidgeSpindrift(manifest, sampleTerrain);
  scene.add(layers.ridgeSpindrift.points);

  layers.chimneySmoke = createChimneySmoke(layers.buildingsLayer.chimneyPositions);
  scene.add(layers.chimneySmoke.points);

  layers.ambientSkiers = createAmbientSkiers(features.pistes, sampleTerrain, assetRegistry);
  scene.add(layers.ambientSkiers.group);

  const enrichedPistes = features.pistes.map((p) => {
    const wInfo = pisteWidthsData?.perPiste?.[p.id];
    if (!wInfo) return p;
    return {
      ...p,
      widthSource: wInfo.widthSource,
      widthConfidence: wInfo.confidence,
      widthMinM: wInfo.minM,
      widthMedianM: wInfo.medianM,
      widthMaxM: wInfo.maxM,
    };
  });

  layers.worldLabels = createWorldLabels(enrichedPistes, features.lifts, labelOverlay, selectFeature);
  ui.setSearchIndex({
    pistes: enrichedPistes,
    lifts: features.lifts,
    sectors: layers.worldLabels.sectors,
    buildings: buildingsData.buildings || [],
  });

  allPickables = [...layers.pisteLayers.pickables, ...layers.liftLayers.pickables];

  // Read-only diagnostic handle for Phase 5 performance & LOD auditing (zero per-frame overhead)
  window.__CM_MODE__ = {
    getMode: () => currentMode,
    setMode: (m) => setInteractionMode(m),
    listModes: () => ["ski", "map", "spectator"],
  };
  window.__CM_NAV__ = {
    setView: (pos, tgt) => {
      if (currentMode !== "map") setInteractionMode("map", { syncFromCamera: false });
      nav.setView(pos, tgt);
      markShadowDirty();
    },
    getView: () => nav.getView(),
    setPreset: (key) => {
      if (LIGHTING_PRESETS[key]) {
        activePresetKey = key;
        targetPreset = LIGHTING_PRESETS[key];
        environmentState.setTimeOfDay(key);
        if (envMaps[key]) scene.environment = envMaps[key];
        document.querySelectorAll(".preset-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.preset === key);
        });
        markShadowDirty();
      }
    },
    setLabelsVisible: (v) => {
      layers.worldLabels?.setVisible?.(v);
    },
  };
  window.__CM_ZONES__ = {
    setEnabled: (v) => setZoneLodEnabled(v),
    isEnabled: () => isZoneLodEnabled(),
    getStats: () => getZoneStats(),
    getZoneAt: (x, z) => getChunkZone(x, z),
    isCollisionEnabled: (x, z) => isCollisionEnabled(x, z),
  };
  window.__CM_PERF__ = () => {
    const lodCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const m of terrainMeshes) {
      const l = m.userData?.lod ?? -1;
      if (l in lodCounts) lodCounts[l]++;
    }
    return {
      render: { ...renderer.info.render },
      memory: { ...renderer.info.memory },
      programs: renderer.info.programs?.length ?? 0,
      shadowUpdates: shadowUpdatesCount,
      shadowExtent: lastShadowExtent,
      qualityProfile: activeQuality.id,
      terrainCache: getTerrainCacheStatsFn ? getTerrainCacheStatsFn() : null,
      environment: environmentState.getSnapshot(),
      lodCounts,
      zoneStats: getZoneStats(),
      forestStats: layers.forestLayer?.getStats ? layers.forestLayer.getStats() : null,
      cameraPos: camera.position.toArray().map((n) => Math.round(n)),
      targetPos: nav.target.toArray().map((n) => Math.round(n)),
      sb3dBuildings: layers.sb3dPilotLayer?.buildingCount ?? 0,
      proceduralBuildings: layers.buildingsLayer?.buildingCount ?? 0,
      trees: layers.forestLayer?.treeCount ?? 0,
      carriers: layers.liftLayers?.carrierCount ?? 0,
      skiers: layers.ambientSkiers?.skierCount ?? 0,
      labelsTotal: layers.worldLabels?.counts?.total ?? 0,
      jsHeapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null,
    };
  };

  ui.bindLayerEvents();
  ui.syncAllLayersFromDom();
  ui.updateDynamicCounts({
    buildingsTotal: (layers.sb3dPilotLayer?.buildingCount ?? 0) + (layers.buildingsLayer?.buildingCount ?? 0),
    pylonsTotal: features.lifts.reduce((sum, l) => sum + (l.pylonsLocal?.length || 0), 0),
  });

  // Orbit ("map") is the standard startup mode unless overridden by ?mode=ski|spectator
  const urlParams = new URLSearchParams(window.location.search);
  const requestedMode = urlParams.get("mode");
  const startInSkiMode = requestedMode === "ski";
  const defaultSpawn = SKI_SPAWNS[DEFAULT_SPAWN_ID];
  if (startInSkiMode && defaultSpawn && preloadAreaLod0) {
    setBootProgress(96, "Streaming high-detail piste terrain…");
    await preloadAreaLod0(defaultSpawn.x, defaultSpawn.z, 1400);
  }

  // Apply active quality profile across renderer, terrain, forest, and snow particles
  function applyQualityToSystems(profile) {
    activeQuality = profile;
    shadowMinIntervalMs = profile.shadowIntervalMs;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.pixelRatioMax));
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (sunLight.shadow.mapSize.width !== profile.shadowMapSize) {
      sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    applyTerrainProfileFn?.(profile);
    layers.forestLayer?.setQualitySettings(profile.forest);
    layers.snowLayer?.setDrawFraction(profile.particles.snowDrawFraction);
    lastShadowExtent = -1;
    markShadowDirty();
  }
  applyQualityToSystems(activeQuality);
  qualityManager.onChange(applyQualityToSystems);

  window.__CM_QUALITY__ = {
    getProfile: () => qualityManager.getProfile(),
    setProfile: (id) => qualityManager.setProfile(id),
    listProfiles: () => qualityManager.listProfiles(),
  };
  window.__CM_ENV__ = {
    getState: () => environmentState.getSnapshot(),
    update: (partial) => {
      const s = environmentState.update(partial);
      // Safely reflect wind speed onto existing swaying conifer shader without rewriting environment.js
      if (layers.forestLayer?.setWindStrength) {
        layers.forestLayer.setWindStrength(0.08 + Math.min(s.wind.speedMs / 20, 1) * 0.48);
      }
      return environmentState.getSnapshot();
    },
    setWeather: (id) => {
      environmentState.setWeather(id);
      const s = environmentState.getState();
      if (layers.forestLayer?.setWindStrength) {
        layers.forestLayer.setWindStrength(0.08 + Math.min(s.wind.speedMs / 20, 1) * 0.48);
      }
      return environmentState.getSnapshot();
    },
    reset: () => {
      environmentState.reset();
      layers.forestLayer?.setWindStrength?.(0.22);
      return environmentState.getSnapshot();
    },
  };

  worldQuery = createWorldQuery({
    sampleTerrain,
    sampleSurface: snowSurfaceModel ? (x, z, s) => snowSurfaceModel.sampleSurface(x, z, s) : null,
    queryTreeCollision: layers.protoCorridor?.queryTreeCollision || null,
    getChunkZone,
    isCollisionEnabled,
  });
  window.__CM_WORLD__ = worldQuery;

  const snowpark = createSnowpark({ sampleTerrain });
  if (preloadAreaLod0) {
    // Preload LOD0 around verified 7c Snowpark so kickers/rails seat tightly on 2 m DEM
    await preloadAreaLod0(-954, -240, 260);
  }
  snowpark.build();
  scene.add(snowpark.group);

  skiController = createSkiController({
    camera,
    domElement: renderer.domElement,
    scene,
    snowpark,
    getRideableLifts: () => layers.liftLayers?.getRideableLifts?.() || [],
    worldQuery,
    sampleTerrain,
    sampleSurface: snowSurfaceModel ? (x, z, s) => snowSurfaceModel.sampleSurface(x, z, s) : null,
    queryTreeCollision: layers.protoCorridor?.queryTreeCollision || null,
    getWorldLabels: () => layers.worldLabels,
    onClosePanels: () => {
      ui.closeInspector();
      document.getElementById("layers-drawer")?.classList.add("hidden");
      document.getElementById("btn-layers")?.classList.remove("active");
      document.getElementById("help-popover")?.classList.add("hidden");
      document.getElementById("btn-help")?.classList.remove("active");
      document.getElementById("search-popover")?.classList.add("hidden");
      document.getElementById("btn-search")?.classList.remove("active");
    },
    onModeChange: (active) => {
      if (active) {
        currentMode = "ski";
        nav.setEnabled(false);
        renderer.domElement.style.cursor = "default";
      } else if (currentMode === "ski") {
        currentMode = "map";
        nav.setEnabled(true, "map");
      }
      ui.syncModeUI(currentMode);
      markShadowDirty();
    },
    onShadowDirty: markShadowDirty,
  });
  scene.add(skiController.skierModel.group);
  scene.add(skiController.skierModel.contactShadow);
  scene.add(skiController.skierModel.sprayMesh);
  scene.add(skiController.skiTracks.mesh);

  window.__CM_SKI__ = {
    setEnabled: (v) => skiController.setEnabled(v),
    isEnabled: () => skiController.isEnabled(),
    reset: () => skiController.reset(),
    spawnAt: (x, z, heading) => skiController.spawnAt(x, z, heading),
    spawnPreset: (id) => skiController.spawnPreset(id),
    getState: () => skiController.getState(),
    getPose: () => skiController.getPose(),
    setCharacterMode: (m) => skiController.setCharacterMode(m),
    getCharacterMode: () => skiController.getCharacterMode(),
    getRigInfo: () => skiController.getRigInfo(),
    getSnowparkSummary: () => skiController.getSnowparkSummary(),
    setHeadVisible: (v) => skiController.setHeadVisible(v),
    setInput: (partial) => skiController.setInput(partial),
    clearInput: () => skiController.clearInput(),
    setDebugVisible: (v) => skiController.setDebugVisible(v),
    setMuted: (v) => skiController.setMuted(v),
    cycleCamera: () => skiController.cycleCamera(),
    setCameraPreset: (id) => skiController.setCameraPreset(id),
    adjustCameraZoom: (deltaY) => skiController.adjustCameraZoom(deltaY),
    resetCameraZoom: () => skiController.resetCameraZoom(),
    getCameraState: () => skiController.getCameraState(),
    boardNearestLift: () => skiController.boardNearestLift(),
    boardLift: (id) => skiController.boardLift(id),
    disembarkLift: () => skiController.disembarkLift(),
    getLiftRideState: () => skiController.getLiftRideState(),
    config: skiController.config,
    resetConfig: () => skiController.resetConfig(),
    spawns: skiController.spawns,
  };

  if (startInSkiMode) {
    setInteractionMode("ski");
    if (urlParams.get("debug") === "1") skiController.setDebugVisible(true);
  } else {
    setInteractionMode(requestedMode === "spectator" ? "spectator" : "map", { syncFromCamera: false });
  }

  markShadowDirty();
  setBootProgress(100, "Ready");
  loadingPill.classList.add("done");
  // Wait 2 animation frames so shaders compile & first full shadow frame renders before fading out
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      bootScreen?.classList.add("done");
    });
  });
}

init().catch((err) => {
  setBootProgress(100, `Load error: ${err.message}`);
  loadingPill.textContent = `Load error: ${err.message}`;
  console.error(err);
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
let lastCompassDeg = -999;
let perfFrames = 0;
let perfAccum = 0;
const qaPerfEl = document.getElementById("qa-perf-readout");

const compassFwdTmp = new THREE.Vector3();

let lastSpecHudMs = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const skiing = currentMode === "ski" && Boolean(skiController?.isEnabled());
  const isSpec = currentMode === "spectator";
  if (skiing) {
    skiController.update(dt);
  } else {
    nav.update(dt);
  }
  // Use actual camera position for LOD distance in Map & Spectator modes so far-overview
  // views never waste millions of triangles on sub-pixel Tier-1 trees & LOD0 chunks!
  const lodFocus = skiing ? skiController.getFocusTarget() : camera.position;
  if (updateDynamicLodFn) updateDynamicLodFn(camera.position, lodFocus);
  if (processUploadQueueFn) processUploadQueueFn(camera.position, lodFocus);
  updateLighting(dt);
  layers.forestLayer?.updateForest(dt, camera.position, lodFocus);
  layers.protoCorridor?.update(dt, camera.position, lodFocus);
  layers.liftLayers?.updateCarriers(dt);
  layers.snowLayer?.updateSnow(dt, camera);
  layers.ridgeSpindrift?.update(dt);
  layers.chimneySmoke?.update(dt);
  layers.cloudsLayer?.updateClouds(dt);
  layers.ambientSkiers?.updateSkiers(dt);
  if (!skiing) {
    layers.worldLabels?.updateLabels(camera, window.innerWidth, window.innerHeight);
  }
  if (isSpec) {
    const nowSpec = performance.now();
    if (nowSpec - lastSpecHudMs >= 80) {
      lastSpecHudMs = nowSpec;
      ui.updateSpectatorHud(nav.getSpectatorStats());
    }
  }

  let northDeg;
  if (skiing) {
    camera.getWorldDirection(compassFwdTmp);
    northDeg = (Math.atan2(compassFwdTmp.x, -compassFwdTmp.z) * 180) / Math.PI;
  } else {
    northDeg = nav.getNorthAngleDeg();
  }
  const compassDeg = -Math.round(northDeg * 2) * 0.5;
  if (compassDeg !== lastCompassDeg) {
    compassNeedle.style.transform = `rotate(${compassDeg}deg)`;
    lastCompassDeg = compassDeg;
  }

  if (shadowDirty) {
    const nowMs = performance.now();
    if (lastShadowRenderTs === 0 || nowMs - lastShadowRenderTs >= shadowMinIntervalMs) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
      lastShadowRenderTs = nowMs;
      shadowUpdatesCount++;
    }
  }
  renderer.render(scene, camera);

  // Update QA-only live performance readout every ~0.5 s (zero work when drawer isn't in QA mode)
  perfFrames++;
  perfAccum += dt;
  if (perfAccum >= 0.5 && qaPerfEl && window.__CM_PERF__) {
    const fps = Math.round(perfFrames / perfAccum);
    perfFrames = 0;
    perfAccum = 0;
    if (qaPerfEl.offsetParent !== null) {
      const p = window.__CM_PERF__();
      const lodTxt = `L0:${p.lodCounts[0]} L1:${p.lodCounts[1]} L2:${p.lodCounts[2]} L3:${p.lodCounts[3]}`;
      const heapTxt = p.jsHeapMB !== null ? ` · ${p.jsHeapMB} MB` : "";
      qaPerfEl.textContent = `${fps} fps · ${p.render.calls} calls · ${(p.render.triangles / 1000).toFixed(0)}k tris · ${lodTxt}${heapTxt}`;
    }
  }
}
animate();
