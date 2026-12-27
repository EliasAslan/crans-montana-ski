/**
 * Interactive Navigation Verification & Rock Visibility Screenshot Capture (Edge CDP, 1280x800).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = "http://localhost:5175/";
const OUT_DIR = "reports/prototype_qa/nav_rock";
const DEBUG_PORT = 9336;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

function createCdpClient(wsUrl) {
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
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function ev(cdp, expr) {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}

async function shot(cdp, filename) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(r.data, "base64"));
  console.log("Captured", path.join(OUT_DIR, filename));
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-nr-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--no-first-run", TARGET_URL,
  ], { stdio: "ignore" });

  let cdp = null;
  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try { targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`); if (targets.some((t) => t.url.includes("5175"))) break; } catch {}
    }
    const page = targets.find((t) => t.url.includes("5175"));
    cdp = await createCdpClient(page.webSocketDebuggerUrl);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 80; i++) {
      if (await ev(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && document.getElementById('boot-screen')?.classList.contains('done'))`)) break;
      await sleep(500);
    }
    await sleep(1400);

    // 1. Overview
    await shot(cdp, "01_overview.png");

    // 2. Navigation interaction tests starting from Cry d'Er ('4')
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`);
    await sleep(1500);
    const p0 = await ev(cdp, `window.__CM_PERF__()`);

    // Test wheel zoom in + out (verify target stays anchored!)
    await ev(cdp, `(() => {
      const c = document.querySelector('canvas');
      for (let i = 0; i < 6; i++) c.dispatchEvent(new WheelEvent('wheel', { clientX: 640, clientY: 400, deltaY: -80, deltaX: 3, bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(900);
    const pZoomIn = await ev(cdp, `window.__CM_PERF__()`);
    await ev(cdp, `(() => {
      const c = document.querySelector('canvas');
      for (let i = 0; i < 6; i++) c.dispatchEvent(new WheelEvent('wheel', { clientX: 640, clientY: 400, deltaY: 80, deltaX: -3, bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(900);
    const pZoomOut = await ev(cdp, `window.__CM_PERF__()`);

    // Test right-drag orbit
    await ev(cdp, `(() => {
      const c = document.querySelector('canvas');
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: 640, clientY: 400, button: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
      for (let i = 1; i <= 8; i++) c.dispatchEvent(new PointerEvent('pointermove', { clientX: 640 + i * 18, clientY: 400, button: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointerup', { clientX: 784, clientY: 400, button: 2, pointerId: 1, pointerType: 'mouse', bubbles: true }));
      return true;
    })()`);
    await sleep(900);
    const pOrbit = await ev(cdp, `window.__CM_PERF__()`);
    console.log("NAV_TEST:", JSON.stringify({
      startCam: p0.cameraPos, startTgt: p0.targetPos,
      zoomInCam: pZoomIn.cameraPos, zoomInTgt: pZoomIn.targetPos,
      zoomOutCam: pZoomOut.cameraPos, zoomOutTgt: pZoomOut.targetPos,
      orbitCam: pOrbit.cameraPos, orbitTgt: pOrbit.targetPos,
    }));

    // 3. Cry d'Er shot
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`);
    await sleep(1400);
    await shot(cdp, "04_cry_der_normal.png");

    // 4. Bella Lui normal vs exposed-rock debug A/B
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' })); true;`);
    await sleep(1600);
    await ev(cdp, `window.__CM_PROTO__.setRockDebugMode('normal'); true;`);
    await sleep(300);
    await shot(cdp, "02_bella_lui_normal.png");

    await ev(cdp, `window.__CM_PROTO__.setRockDebugMode('exposed'); true;`);
    await sleep(300);
    await shot(cdp, "03_bella_lui_exposed_debug.png");

    // Restore normal & capture Golden Hour
    await ev(cdp, `window.__CM_PROTO__.setRockDebugMode('normal'); document.querySelector('[data-preset=\"golden\"]')?.click(); true;`);
    await sleep(1200);
    await shot(cdp, "05_bella_lui_golden.png");
  } finally {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
