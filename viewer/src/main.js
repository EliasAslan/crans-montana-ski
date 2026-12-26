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
  createValleyClouds,
} from "./environment.js";
import { createWorldLabels } from "./labels.js";
import { createNavigationController, SECTOR_VIEWS } from "./navigation.js";
import { createUIController } from "./ui.js";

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

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 2, 68000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
// Cap DPR at 1.5 to cut HiDPI fill-rate cost by ~44% while staying razor sharp
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = LIGHTING_PRESETS.noon.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Smart on-demand shadow rendering: skip 2048x2048 shadow redraws when camera & sun are stationary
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
  cloudsLayer: null,
  gapGroupRef: null,
  terrainMatRef: null,
  setContoursRef: null,
  syncTerrainAtmoRef: null,
  horizonRing: null,
  cutawaySkirtRef: null,
};

let sampleTerrainFn = null;
let snowSurfaceModel = null;
let updateDynamicLodFn = null;
let coordsCfg = null;
let terrainMeshes = [];
let allPickables = [];
let shadowDirty = true;

function markShadowDirty() {
  shadowDirty = true;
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
sunLight.shadow.mapSize.width = 1536;
sunLight.shadow.mapSize.height = 1536;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.35;
sunLight.shadow.radius = 2.4;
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

const ui = createUIController({
  nav,
  sectorViews: SECTOR_VIEWS,
  getLayers: () => layers,
  onPresetSelect(key) {
    if (LIGHTING_PRESETS[key]) {
      activePresetKey = key;
      targetPreset = LIGHTING_PRESETS[key];
      if (envMaps[key]) scene.environment = envMaps[key];
      markShadowDirty();
    }
  },
  onShadowDirty: markShadowDirty,
});

function updateLighting(dt) {
  const k = Math.min(1, dt * 4.5);
  sunDirTmp.copy(targetPreset.sunPos).normalize();
  currentSunDir.lerp(sunDirTmp, k).normalize();

  const distToTarget = camera.position.distanceTo(nav.target);
  const shadowExtent = THREE.MathUtils.clamp(distToTarget * 0.65, 200, 2600);
  const shadowCam = sunLight.shadow.camera;
  if (Math.abs(shadowCam.right - shadowExtent) > 16) {
    shadowCam.left = -shadowExtent;
    shadowCam.right = shadowExtent;
    shadowCam.top = shadowExtent;
    shadowCam.bottom = -shadowExtent;
    shadowCam.updateProjectionMatrix();
    shadowDirty = true;
  }

  if (
    lastShadowTarget.distanceToSquared(nav.target) > 9.0 ||
    lastShadowSunDir.distanceToSquared(currentSunDir) > 1e-6
  ) {
    sunLight.target.position.copy(nav.target);
    sunLight.position.copy(nav.target).addScaledVector(currentSunDir, 7500);
    lastShadowTarget.copy(nav.target);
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

// Click to select piste/lift (including instanced lift stations); double-click terrain to focus
let pointerDownPos = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", (e) => {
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
  layers.pisteLayers?.highlight(hitMeta.featureType === "piste" ? hitMeta.data.id : null);
  layers.liftLayers?.highlight(hitMeta.featureType === "lift" ? hitMeta.data.id : null);
  ui.renderInspector(hitMeta);
});

const hoverPt = new THREE.Vector3();

renderer.domElement.addEventListener("dblclick", (e) => {
  if (!sampleTerrainFn) return;
  if (nav.raycastTerrainAt(e.clientX, e.clientY, hoverPt)) {
    nav.focusPoint(hoverPt);
  }
});

let lastTelemTs = 0;
renderer.domElement.addEventListener("pointermove", (e) => {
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
  const [manifest, features, buildingsData, auditData, pistePropsData, { registry: assetRegistry }] = await Promise.all([
    fetch("/data/terrain/manifest.json").then((r) => r.json()),
    fetch("/data/features_local.json").then((r) => r.json()),
    fetch("/data/buildings_local.json").then((r) => (r.ok ? r.json() : { buildings: [] })).catch(() => ({ buildings: [] })),
    fetch("/data/connection_audit.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch("/data/piste_props.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    loadAssetRegistry("/models"),
  ]);
  coordsCfg = manifest.coordinates;

  const [terrainRes, snowModel] = await Promise.all([
    loadTerrainGroup(manifest, "/data/terrain", (loaded, total) => {
      const pct = 14 + Math.round((loaded / total) * 56);
      setBootProgress(pct, `Loading terrain chunks ${loaded}/${total}`);
      loadingPill.textContent = `Loading terrain ${loaded}/${total}`;
    }),
    loadSnowSurfaceModel(manifest, "/data/terrain"),
  ]);
  snowSurfaceModel = snowModel;

  const {
    group: terrainGroup,
    terrainChunkMeshes,
    skirtGroup,
    material: terrainMat,
    setContours,
    syncAtmosphere,
    sampleTerrain,
    updateDynamicLod,
  } = terrainRes;
  sampleTerrainFn = sampleTerrain;
  updateDynamicLodFn = updateDynamicLod;
  layers.terrainMatRef = terrainMat;
  layers.setContoursRef = setContours;
  layers.syncTerrainAtmoRef = syncAtmosphere;
  layers.cutawaySkirtRef = skirtGroup;
  terrainMeshes = terrainChunkMeshes;
  scene.add(terrainGroup);

  setBootProgress(76, "Sculpting Valais horizon & pistes…");
  await new Promise((r) => requestAnimationFrame(r));

  layers.horizonRing = createValaisHorizonRing(manifest, sampleTerrain);
  scene.add(layers.horizonRing.mesh);

  layers.pisteLayers = createPisteLayers(features.pistes, sampleTerrain);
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
    layers.liftLayers.stationExcludeZones
  );
  scene.add(layers.buildingsLayer.group);

  setBootProgress(92, "Planting alpine forest & atmosphere…");
  await new Promise((r) => requestAnimationFrame(r));

  layers.forestLayer = createAlpineForest(
    manifest,
    sampleTerrain,
    features.pistes,
    features.lifts,
    buildingsData.buildings || [],
    assetRegistry
  );
  scene.add(layers.forestLayer.group);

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

  layers.worldLabels = createWorldLabels(features.pistes, features.lifts, labelOverlay);

  allPickables = [...layers.pisteLayers.pickables, ...layers.liftLayers.pickables];

  ui.bindLayerEvents();
  ui.syncAllLayersFromDom();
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

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  nav.update(dt);
  if (updateDynamicLodFn) updateDynamicLodFn(camera.position, nav.target);
  updateLighting(dt);
  layers.forestLayer?.updateForest(dt);
  layers.liftLayers?.updateCarriers(dt);
  layers.snowLayer?.updateSnow(dt, camera);
  layers.ridgeSpindrift?.update(dt);
  layers.chimneySmoke?.update(dt);
  layers.cloudsLayer?.updateClouds(dt);
  layers.ambientSkiers?.updateSkiers(dt);
  layers.worldLabels?.updateLabels(camera, window.innerWidth, window.innerHeight);

  const compassDeg = -Math.round(nav.getNorthAngleDeg() * 2) * 0.5;
  if (compassDeg !== lastCompassDeg) {
    compassNeedle.style.transform = `rotate(${compassDeg}deg)`;
    lastCompassDeg = compassDeg;
  }

  if (shadowDirty) {
    renderer.shadowMap.needsUpdate = true;
    shadowDirty = false;
  }
  renderer.render(scene, camera);
}
animate();
