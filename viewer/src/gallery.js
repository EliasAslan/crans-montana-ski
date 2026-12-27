import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

/**
 * Development-only AI 3D Asset Preview Gallery.
 * Loads actual supplied .fbx / converted .glb models on a neutral studio ground plane
 * with consistent lighting, camera framing, orbit controls, and geometry diagnostics.
 */

const ASSETS = [
  {
    id: "gondola",
    label: "Red Summit Gondola",
    purpose: "Aerial gondola cabin (slot: gondola.glb)",
    fbxUrl: "/ai-raw/Meshy_AI_Red_Summit_Gondola_20261227_generate.fbx",
    glbUrl: "/ai-processed/glb/gondola_red_summit.glb",
    refUrl: "/ai-raw/Gemini_Generated_Image_04435e1797e91234.jpeg",
    targetHeightM: 3.1,
    pivotMode: "top_center", // cable grip sits at y=0, cabin hangs below
  },
  {
    id: "pylon",
    label: "Skyline Cable Support",
    purpose: "Lift pylon tower (slot: pylon.glb)",
    fbxUrl: "/ai-raw/Meshy_AI_Skyline_Cable_Support_20261227_generate.fbx",
    glbUrl: "/ai-processed/glb/pylon_skyline_support.glb",
    refUrl: "/ai-raw/Gemini_Generated_Image_ab901cf3d6c29841.jpeg",
    targetHeightM: 12.0,
    pivotMode: "bottom_center", // concrete base sits at y=0
  },
  {
    id: "station",
    label: "Alpine Gondola Station",
    purpose: "Lift station concept (fused cabins/pylon check)",
    fbxUrl: "/ai-raw/Meshy_AI_Alpine_Gondola_Station_20261227_generate.fbx",
    glbUrl: "/ai-processed/glb/station_alpine_gondola.glb",
    refUrl: "/ai-raw/Gemini_Generated_Image_285511944cd42d5d.jpeg",
    targetHeightM: 10.5,
    pivotMode: "bottom_center",
  },
  {
    id: "evergreen",
    label: "Snow-Crowned Evergreen",
    purpose: "Stylized spruce tree (slot: spruce.glb candidate)",
    fbxUrl: "/ai-raw/Meshy_AI_Snow_Crowned_Evergreen_20261227_generate.fbx",
    glbUrl: "/ai-processed/glb/evergreen_snow_crowned.glb",
    refUrl: "/ai-raw/Gemini_Generated_Image_fd36bb80b656ba07.jpeg",
    targetHeightM: 15.0,
    pivotMode: "bottom_center",
  },
  {
    id: "bob_gondola",
    label: "Bob PoC: Gondola (4k tris)",
    purpose: "Meshy GLB rotated, scaled, decimated & PBR-shaded via Bob",
    fbxUrl: "/ai-raw/Meshy_AI_Red_Summit_Gondola_20261227_generate.fbx",
    glbUrl: "/bob-poc/gondola_bob_poc.glb",
    refUrl: "/bob-poc/gondola_bob_poc_preview.png",
    targetHeightM: 3.29,
    pivotMode: "top_center",
  },
  {
    id: "bob_hut",
    label: "Bob PoC: Valais Alpine Hut",
    purpose: "Original 12-part procedural hut modeled in Bob (1.1k tris)",
    fbxUrl: "/bob-poc/alpine_hut_bob.glb",
    glbUrl: "/bob-poc/alpine_hut_bob.glb",
    refUrl: "/bob-poc/alpine_hut_bob_preview.png",
    targetHeightM: 7.14,
    pivotMode: "bottom_center",
  },
];

const LIGHT_MODES = {
  studio: {
    bg: 0x1a222d,
    hemiSky: 0xeef5ff,
    hemiGround: 0x3b4450,
    hemiInt: 0.95,
    keyCol: 0xffffff,
    keyInt: 2.0,
    keyPos: [10, 14, 12],
    fillCol: 0xaec8e8,
    fillInt: 0.75,
    exposure: 1.0,
  },
  noon: {
    bg: 0xcbdced,
    hemiSky: 0x8ec1f4,
    hemiGround: 0x3b5882,
    hemiInt: 0.65,
    keyCol: 0xfff1d6,
    keyInt: 2.35,
    keyPos: [9, 10, 14],
    fillCol: 0x9ec0e8,
    fillInt: 0.45,
    exposure: 1.05,
  },
  golden: {
    bg: 0x9eb0c9,
    hemiSky: 0x5e86c2,
    hemiGround: 0x283a62,
    hemiInt: 0.55,
    keyCol: 0xffae60,
    keyInt: 2.55,
    keyPos: [-16, 4.5, 10],
    fillCol: 0x7ea0d0,
    fillInt: 0.45,
    exposure: 1.08,
  },
};

const host = document.getElementById("canvas-host");
const assetListEl = document.getElementById("asset-list");
const statsEl = document.getElementById("stats");
const statusEl = document.getElementById("status");
const refThumbEl = document.getElementById("ref-thumb");

const scene = new THREE.Scene();
scene.background = new THREE.Color(LIGHT_MODES.studio.bg);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.05, 500);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;

// Neutral studio ground plane + crisp 1 m reference grid
const groundGeo = new THREE.PlaneGeometry(80, 80);
groundGeo.rotateX(-Math.PI / 2);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.92, metalness: 0.0 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(32, 32, 0x5f7185, 0x384452);
grid.position.y = 0.005;
scene.add(grid);

const axes = new THREE.AxesHelper(2.5);
axes.position.y = 0.01;
scene.add(axes);

// Consistent studio lighting rig
const hemi = new THREE.HemisphereLight(0xeef5ff, 0x3b4450, 0.95);
scene.add(hemi);
const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
keyLight.position.set(10, 14, 12);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 60;
keyLight.shadow.camera.left = -12;
keyLight.shadow.camera.right = 12;
keyLight.shadow.camera.top = 12;
keyLight.shadow.camera.bottom = -12;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xaec8e8, 0.75);
fillLight.position.set(-10, 6, -10);
scene.add(fillLight);

function applyLightMode(mode) {
  const cfg = LIGHT_MODES[mode] || LIGHT_MODES.studio;
  scene.background.setHex(cfg.bg);
  hemi.color.setHex(cfg.hemiSky);
  hemi.groundColor.setHex(cfg.hemiGround);
  hemi.intensity = cfg.hemiInt;
  keyLight.color.setHex(cfg.keyCol);
  keyLight.intensity = cfg.keyInt;
  keyLight.position.set(...cfg.keyPos);
  fillLight.color.setHex(cfg.fillCol);
  fillLight.intensity = cfg.fillInt;
  renderer.toneMappingExposure = cfg.exposure;
  groundMat.color.setHex(mode === "studio" ? 0x2b3440 : 0xdde7f0);
  document.querySelectorAll("[data-light]").forEach((b) => b.classList.toggle("active", b.dataset.light === mode));
}

const fbxLoader = new FBXLoader();
const gltfLoader = new GLTFLoader();
const exporter = new GLTFExporter();

let activeId = ASSETS[0].id;
let activeSource = "glb";
let activeRoot = null;
let activeBoxHelper = null;
let wireMode = false;
let showBounds = true;
let currentModelStats = null;
let loadedModelRaw = null;

function inspectObject(root) {
  let meshCount = 0;
  let vertexCount = 0;
  let triCount = 0;
  let degenerateTris = 0;
  let missingNormals = 0;
  let missingUvs = 0;
  const matSet = new Set();
  const texSet = new Set();
  const texInfo = [];
  const meshes = [];

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    meshCount++;
    const g = obj.geometry;
    const pos = g.attributes.position;
    const vCnt = pos ? pos.count : 0;
    const idx = g.index;
    const tCnt = idx ? Math.floor(idx.count / 3) : Math.floor(vCnt / 3);
    vertexCount += vCnt;
    triCount += tCnt;
    if (!g.attributes.normal) missingNormals++;
    if (!g.attributes.uv) missingUvs++;

    // Sample degenerate triangle check (zero-area faces)
    if (pos && tCnt > 0) {
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      const ab = new THREE.Vector3(), ac = new THREE.Vector3(), cr = new THREE.Vector3();
      for (let i = 0; i < tCnt; i++) {
        const i0 = idx ? idx.getX(i * 3) : i * 3;
        const i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
        const i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1);
        c.fromBufferAttribute(pos, i2);
        ab.subVectors(b, a);
        ac.subVectors(c, a);
        cr.crossVectors(ab, ac);
        if (cr.lengthSq() < 1e-12) degenerateTris++;
      }
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      matSet.add(m);
      for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap"]) {
        const t = m[k];
        if (t && !texSet.has(t)) {
          texSet.add(t);
          const img = t.image;
          texInfo.push({ slot: k, w: img?.width || 0, h: img?.height || 0 });
        }
      }
    }
    meshes.push({ name: obj.name || "(unnamed)", verts: vCnt, tris: tCnt });
  });

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  return {
    meshCount,
    vertexCount,
    triCount,
    degenerateTris,
    missingNormals,
    missingUvs,
    materialCount: matSet.size,
    textureCount: texSet.size,
    textures: texInfo,
    meshes,
    bboxMin: box.min.toArray().map((n) => +n.toFixed(4)),
    bboxMax: box.max.toArray().map((n) => +n.toFixed(4)),
    size: size.toArray().map((n) => +n.toFixed(4)),
    center: center.toArray().map((n) => +n.toFixed(4)),
  };
}

function frameObject(obj, viewAngle = "iso") {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 1.0);
  const dist = maxDim * 1.9;
  controls.target.copy(center);
  if (viewAngle === "front") camera.position.set(center.x, center.y + maxDim * 0.12, center.z + dist);
  else if (viewAngle === "back") camera.position.set(center.x, center.y + maxDim * 0.12, center.z - dist);
  else if (viewAngle === "side") camera.position.set(center.x + dist, center.y + maxDim * 0.12, center.z);
  else if (viewAngle === "top") camera.position.set(center.x, center.y + dist * 1.15, center.z + 0.01);
  else camera.position.set(center.x + dist * 0.72, center.y + dist * 0.42, center.z + dist * 0.78);
  camera.lookAt(center);
  controls.update();
}

function normalizeForDisplay(root, asset) {
  const wrapper = new THREE.Group();
  wrapper.name = `preview_${asset.id}`;
  wrapper.add(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  // Display scale: normalize largest vertical height to a comfortable preview height (~4.2 units)
  const displayScale = 4.2 / Math.max(size.y, size.x, size.z, 1e-4);
  root.scale.multiplyScalar(displayScale);
  root.updateMatrixWorld(true);
  const nBox = new THREE.Box3().setFromObject(root);
  const nCenter = new THREE.Vector3();
  nBox.getCenter(nCenter);
  // Place resting neatly on neutral ground plane y = 0
  root.position.set(-nCenter.x, -nBox.min.y, -nCenter.z);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

function applyMaterialFlags(root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      m.wireframe = wireMode;
      // FBX Phong -> slightly calm specular for accurate preview
      if (m.isMeshPhongMaterial && m.shininess > 35) m.shininess = 28;
      m.needsUpdate = true;
    }
  });
}

function renderStats(asset, rawStats, sourceUsed) {
  const [sx, sy, sz] = rawStats.size;
  const maxTex = rawStats.textures.reduce((m, t) => Math.max(m, t.w, t.h), 0);
  statsEl.innerHTML = `
    <div class="stats-grid">
      <div class="stats-k">Source</div><div class="stats-v">${sourceUsed.toUpperCase()}</div>
      <div class="stats-k">File</div><div class="stats-v" style="word-break:break-all">${(sourceUsed === "glb" ? asset.glbUrl : asset.fbxUrl).split("/").pop()}</div>
      <div class="stats-k">Meshes</div><div class="stats-v">${rawStats.meshCount}</div>
      <div class="stats-k">Vertices</div><div class="stats-v">${rawStats.vertexCount.toLocaleString()}</div>
      <div class="stats-k">Triangles</div><div class="stats-v">${rawStats.triCount.toLocaleString()}</div>
      <div class="stats-k">Degenerate</div><div class="stats-v">${rawStats.degenerateTris.toLocaleString()}</div>
      <div class="stats-k">Materials</div><div class="stats-v">${rawStats.materialCount}</div>
      <div class="stats-k">Textures</div><div class="stats-v">${rawStats.textureCount}${maxTex ? ` (${maxTex}px)` : ""}</div>
      <div class="stats-k">Raw Size (X/Y/Z)</div><div class="stats-v">${sx.toFixed(2)} × ${sy.toFixed(2)} × ${sz.toFixed(2)}</div>
      <div class="stats-k">Raw Origin Min Y</div><div class="stats-v">${rawStats.bboxMin[1].toFixed(3)}</div>
      <div class="stats-k">Missing Norm/UV</div><div class="stats-v">${rawStats.missingNormals} / ${rawStats.missingUvs}</div>
    </div>
  `;
}

async function loadAsset(id, source = activeSource, viewAngle = "iso") {
  const asset = ASSETS.find((a) => a.id === id) || ASSETS[0];
  activeId = asset.id;
  activeSource = source;
  refThumbEl.src = asset.refUrl;
  statusEl.textContent = `Loading ${asset.label} (${source.toUpperCase()})…`;

  document.querySelectorAll(".asset-btn").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
  document.querySelectorAll("[data-source]").forEach((b) => b.classList.toggle("active", b.dataset.source === source));

  if (activeRoot) { scene.remove(activeRoot); activeRoot = null; }
  if (activeBoxHelper) { scene.remove(activeBoxHelper); activeBoxHelper = null; }

  let loadedObj = null;
  let actualSource = source;
  if (source === "glb") {
    try {
      const gltf = await gltfLoader.loadAsync(asset.glbUrl);
      loadedObj = gltf.scene;
    } catch {
      actualSource = "fbx";
      loadedObj = await fbxLoader.loadAsync(asset.fbxUrl);
      statusEl.textContent = `GLB not built yet — showing raw FBX`;
    }
  } else {
    loadedObj = await fbxLoader.loadAsync(asset.fbxUrl);
  }

  loadedModelRaw = loadedObj;
  const rawStats = inspectObject(loadedObj);
  currentModelStats = rawStats;

  const wrapper = normalizeForDisplay(loadedObj, asset);
  applyMaterialFlags(wrapper);
  scene.add(wrapper);
  activeRoot = wrapper;

  activeBoxHelper = new THREE.BoxHelper(wrapper, 0xf1c40f);
  activeBoxHelper.visible = showBounds;
  scene.add(activeBoxHelper);

  frameObject(wrapper, viewAngle);
  renderStats(asset, rawStats, actualSource);
  statusEl.textContent = `Loaded ${asset.label} (${actualSource.toUpperCase()})`;
  return { asset, rawStats, source: actualSource };
}

function buildSidebar() {
  assetListEl.innerHTML = "";
  ASSETS.forEach((a, i) => {
    const btn = document.createElement("button");
    btn.className = "asset-btn" + (a.id === activeId ? " active" : "");
    btn.dataset.id = a.id;
    btn.innerHTML = `<span>${i + 1}. ${a.label}</span><span class="badge badge-raw">${a.id}</span>`;
    btn.addEventListener("click", () => loadAsset(a.id, activeSource));
    assetListEl.appendChild(btn);
  });
}

// Wire controls
document.querySelectorAll("[data-source]").forEach((b) =>
  b.addEventListener("click", () => loadAsset(activeId, b.dataset.source))
);
document.querySelectorAll("[data-light]").forEach((b) =>
  b.addEventListener("click", () => applyLightMode(b.dataset.light))
);
document.getElementById("btn-wire").addEventListener("click", (e) => {
  wireMode = !wireMode;
  e.currentTarget.classList.toggle("active", wireMode);
  if (activeRoot) applyMaterialFlags(activeRoot);
});
document.getElementById("btn-axes").addEventListener("click", (e) => {
  axes.visible = !axes.visible;
  e.currentTarget.classList.toggle("active", axes.visible);
});
document.getElementById("btn-bbox").addEventListener("click", (e) => {
  showBounds = !showBounds;
  e.currentTarget.classList.toggle("active", showBounds);
  if (activeBoxHelper) activeBoxHelper.visible = showBounds;
});
document.getElementById("btn-reset").addEventListener("click", () => {
  if (activeRoot) frameObject(activeRoot, "iso");
});
window.addEventListener("keydown", (e) => {
  const idx = parseInt(e.key, 10) - 1;
  if (idx >= 0 && idx < ASSETS.length) loadAsset(ASSETS[idx].id, activeSource);
});
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Export helper used by scripts/convert_and_inspect_ai_assets.mjs to produce clean GLB copies
async function exportCurrentNormalizedGlb(assetId) {
  const asset = ASSETS.find((a) => a.id === assetId);
  if (!asset) throw new Error("Unknown asset: " + assetId);
  const fbx = await fbxLoader.loadAsync(asset.fbxUrl);
  const rawStats = inspectObject(fbx);

  // Convert MeshPhongMaterial -> PBR MeshStandardMaterial for clean Three.js/glTF renderer compatibility
  fbx.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      if (m.isMeshStandardMaterial) return m;
      return new THREE.MeshStandardMaterial({
        name: m.name || `${asset.id}_mat`,
        color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
        map: m.map || null,
        normalMap: m.normalMap || null,
        roughnessMap: m.roughnessMap || null,
        metalnessMap: m.metalnessMap || null,
        emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
        emissiveMap: m.emissiveMap || null,
        roughness: 0.72,
        metalness: 0.08,
      });
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });

  // Normalize to real-world target height and pivot mode (preserving original .fbx untouched!)
  const box = new THREE.Box3().setFromObject(fbx);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const scaleFactor = asset.targetHeightM / Math.max(size.y, 1e-4);
  fbx.scale.multiplyScalar(scaleFactor);
  fbx.updateMatrixWorld(true);
  const sBox = new THREE.Box3().setFromObject(fbx);
  const sCenter = new THREE.Vector3();
  sBox.getCenter(sCenter);
  if (asset.pivotMode === "top_center") {
    fbx.position.set(-sCenter.x, -sBox.max.y, -sCenter.z);
  } else {
    fbx.position.set(-sCenter.x, -sBox.min.y, -sCenter.z);
  }
  const group = new THREE.Group();
  group.name = asset.id;
  group.add(fbx);
  group.updateMatrixWorld(true);
  const finalStats = inspectObject(group);

  const arrayBuffer = await new Promise((resolve, reject) => {
    exporter.parse(group, (res) => resolve(res), reject, { binary: true });
  });
  const bytes = new Uint8Array(arrayBuffer);
  // Base64 encode in chunks to safely cross CDP JSON boundary
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return {
    id: asset.id,
    glbFile: asset.glbUrl.split("/").pop(),
    targetHeightM: asset.targetHeightM,
    pivotMode: asset.pivotMode,
    scaleFactor: +scaleFactor.toFixed(5),
    byteLength: bytes.length,
    rawStats,
    finalStats,
    base64: btoa(bin),
  };
}

window.__ASSET_GALLERY__ = {
  assets: ASSETS,
  loadAsset,
  setLight: applyLightMode,
  setView: (angle) => { if (activeRoot) frameObject(activeRoot, angle); },
  setOverlays: ({ wire, axes: ax, bounds: bb }) => {
    if (typeof wire === "boolean") { wireMode = wire; if (activeRoot) applyMaterialFlags(activeRoot); }
    if (typeof ax === "boolean") axes.visible = ax;
    if (typeof bb === "boolean") { showBounds = bb; if (activeBoxHelper) activeBoxHelper.visible = bb; }
  },
  getStats: () => currentModelStats,
  exportCurrentNormalizedGlb,
};

buildSidebar();
applyLightMode("studio");
loadAsset(ASSETS[0].id, "glb").then(() => {
  window.__ASSET_GALLERY_READY__ = true;
});

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
