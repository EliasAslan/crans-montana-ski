/**
 * Reproducible AI 3D Asset Conversion & Inspection Pipeline.
 * Uses the dev-only Three.js gallery page (FBXLoader -> MeshStandardMaterial -> GLTFExporter -> GLTFLoader)
 * so zero extra npm dependencies are required.
 *
 * - Preserves originals in data/raw/ai_assets/ untouched.
 * - Writes processed GLB files to data/processed/ai_assets/glb/.
 * - Writes measured telemetry to data/processed/ai_assets/asset_inventory.json.
 * - Captures multi-angle visual inspection screenshots to reports/ai_asset_inspection/.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5176;
const TARGET_URL = `http://localhost:${PORT}/gallery.html`;
const OUT_GLB_DIR = path.resolve("data/processed/ai_assets/glb");
const OUT_INV = path.resolve("data/processed/ai_assets/asset_inventory.json");
const OUT_SHOTS = path.resolve("reports/ai_asset_inspection");
const DEBUG_PORT = 9344;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

function createCdpClient(wsUrl, consoleErrors = []) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    ws.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { ws.close(); },
      });
    });
    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data.toString());
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params?.exceptionDetails;
        consoleErrors.push(d?.exception?.description || d?.text || "Runtime exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function ev(cdp, expr) {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  }
  return r.result.value;
}

async function main() {
  fs.mkdirSync(OUT_GLB_DIR, { recursive: true });
  fs.mkdirSync(OUT_SHOTS, { recursive: true });

  const viteProc = spawn("npx.cmd", ["vite", "--port", String(PORT), "--strictPort"], {
    cwd: path.resolve("viewer"),
    stdio: "ignore",
    shell: true,
  });
  if (!(await waitForServer(TARGET_URL, 15000))) {
    viteProc.kill();
    throw new Error("Vite server failed to start on " + PORT);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-aigal-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--disable-background-timer-throttling",
    "--no-first-run", TARGET_URL,
  ], { stdio: "ignore" });

  let cdp = null;
  const consoleErrors = [];
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      try {
        targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        if (targets.some((t) => t.url.includes("gallery.html"))) break;
      } catch {}
    }
    const page = targets.find((t) => t.url.includes("gallery.html"));
    cdp = await createCdpClient(page.webSocketDebuggerUrl, consoleErrors);
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 80; i++) {
      if (await ev(cdp, `Boolean(window.__ASSET_GALLERY_READY__)`)) break;
      await sleep(400);
    }

    const assetIds = await ev(cdp, `window.__ASSET_GALLERY__.assets.map(a => a.id)`);
    const inventory = [];

    // 1. Convert each raw FBX -> normalized PBR GLB copy
    for (const id of assetIds) {
      console.log(`Converting ${id}...`);
      const res = await ev(cdp, `window.__ASSET_GALLERY__.exportCurrentNormalizedGlb(${JSON.stringify(id)})`);
      const buf = Buffer.from(res.base64, "base64");
      const outPath = path.join(OUT_GLB_DIR, res.glbFile);
      fs.writeFileSync(outPath, buf);
      console.log(`  -> ${res.glbFile} (${(buf.length / (1024 * 1024)).toFixed(2)} MB) | tris=${res.finalStats.triCount.toLocaleString()} | mats=${res.finalStats.materialCount} | tex=${res.finalStats.textureCount}`);
      inventory.push({
        id: res.id,
        glbFile: `glb/${res.glbFile}`,
        glbBytes: buf.length,
        targetHeightM: res.targetHeightM,
        pivotMode: res.pivotMode,
        scaleFactor: res.scaleFactor,
        rawStats: res.rawStats,
        finalStats: res.finalStats,
      });
    }

    // 2. Reload actual converted GLB files in the gallery and capture iso + back + side screenshots
    await ev(cdp, `window.__ASSET_GALLERY__.setLight('studio'); window.__ASSET_GALLERY__.setOverlays({ wire: false, axes: true, bounds: true }); true;`);
    for (const id of assetIds) {
      await ev(cdp, `window.__ASSET_GALLERY__.loadAsset(${JSON.stringify(id)}, 'glb', 'iso')`);
      await sleep(600);
      const rIso = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_SHOTS, `${id}_glb_iso.png`), Buffer.from(rIso.data, "base64"));

      await ev(cdp, `window.__ASSET_GALLERY__.setView('back'); true;`);
      await sleep(300);
      const rBack = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_SHOTS, `${id}_glb_back.png`), Buffer.from(rBack.data, "base64"));

      await ev(cdp, `window.__ASSET_GALLERY__.setView('side'); true;`);
      await sleep(300);
      const rSide = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_SHOTS, `${id}_glb_side.png`), Buffer.from(rSide.data, "base64"));

      console.log(`Captured iso/back/side for ${id}`);
    }

    // 3. One Alpine Noon preview shot to confirm lighting preset toggle works cleanly
    await ev(cdp, `window.__ASSET_GALLERY__.setLight('noon'); window.__ASSET_GALLERY__.loadAsset('gondola', 'glb', 'iso')`);
    await sleep(500);
    const rNoon = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(OUT_SHOTS, `gallery_noon_gondola.png`), Buffer.from(rNoon.data, "base64"));

    fs.writeFileSync(OUT_INV, JSON.stringify({
      generatedAtUtc: new Date().toISOString(),
      pipeline: "FBXLoader -> MeshStandardMaterial -> GLTFExporter (Three.js r172)",
      originalsPreservedIn: "data/raw/ai_assets/",
      consoleErrors,
      assets: inventory,
    }, null, 2));
    console.log("DONE ->", OUT_INV, "ERRORS:", consoleErrors.length);
  } finally {
    if (consoleErrors.length) console.error("CONSOLE_ERRORS:", consoleErrors);
    cdp?.close();
    proc.kill();
    viteProc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
