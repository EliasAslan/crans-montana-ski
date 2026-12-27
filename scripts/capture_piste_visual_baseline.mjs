/**
 * Captures 6 consistent representative piste views inside the 12-chunk prototype corridor
 * (Edge CDP, 1280x800, D3D11). Pass output dir as argv[2] for baseline vs. after comparison.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = "http://localhost:5175/";
const OUT_DIR = process.argv[2] || "reports/visual_baseline/before";
const DEBUG_PORT = 9337;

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-vb-"));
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
    await sleep(1200);

    // 1. Overview (wide landscape transition)
    await shot(cdp, "01_overview.png");

    // 2. Bella Lui rocky ridge & sheer west escarpment (Noon)
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' })); true;`);
    await sleep(1600);
    await shot(cdp, "02_bella_lui_rocky_ridge.png");

    // 3. Cry d'Er open snow & multi-piste intersection hub
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`);
    await sleep(1600);
    await shot(cdp, "03_cry_der_open_hub.png");

    // 4. Skiing perspective closer to Cry d'Er / Bellalui junction (6 zoom ticks in)
    await ev(cdp, `(() => { const c = document.querySelector('canvas'); for (let i = 0; i < 7; i++) c.dispatchEvent(new WheelEvent('wheel', { clientX: 640, clientY: 400, deltaY: -90, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(1200);
    await shot(cdp, "04_cry_der_closeup_ski.png");

    // 5. Village / Lower forest-lined piste transition ('7')
    await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '7' })); true;`);
    await sleep(1600);
    await shot(cdp, "05_village_forest_transition.png");

    // 6. Bella Lui Golden Hour (lighting & shadow contrast on rock/snow)
    await ev(cdp, `document.querySelector('[data-preset="golden"]')?.click(); window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' })); true;`);
    await sleep(1600);
    await shot(cdp, "06_bella_lui_golden.png");

    const perf = await ev(cdp, `window.__CM_PERF__()`);
    fs.writeFileSync(path.join(OUT_DIR, "perf_snapshot.json"), JSON.stringify(perf, null, 2));
    console.log("PERF:", JSON.stringify({ calls: perf.render.calls, triangles: perf.render.triangles, forestStats: perf.forestStats }));
  } finally {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
