/**
 * Controlled 7-case A/B Performance Benchmark for Crans-Montana 3D Viewer via Edge CDP.
 * Uses Node built-in WebSocket (zero external npm packages).
 *
 * Tests (identical 1280x800 viewport, view '4' Cry d'Er, 2200 ms window each):
 *   1. Original world, stationary
 *   2. Original world, moving camera (orbit + zoom)
 *   3. Prototype enabled, stationary
 *   4. Prototype enabled, moving camera (orbit + zoom)
 *   5. Prototype enabled, shadows disabled, moving
 *   6. Prototype enabled, trees disabled, moving
 *   7. Prototype enabled, rocks disabled, moving
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = process.argv[2] || "http://localhost:5175/";
const OUT_JSON = process.argv[3] || "reports/perf_ab_results.json";
const DEBUG_PORT = 9333;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(url) {
  const res = await fetch(url);
  return res.json();
}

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
        close() {
          ws.close();
        },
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

async function evalJs(cdp, expression) {
  const r = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) {
    throw new Error(`JS error: ${r.exceptionDetails.text}`);
  }
  return r.result.value;
}

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-edge-"));
  const proc = spawn(
    EDGE_PATH,
    [
      "--headless=new",
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1280,800",
      "--use-gl=angle",
      "--use-angle=d3d11",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--disable-background-timer-throttling",
      "--no-first-run",
      TARGET_URL,
    ],
    { stdio: "ignore" }
  );

  let cdp = null;
  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try {
        targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        if (targets.some((t) => t.type === "page" && t.url.includes("5175"))) break;
      } catch {}
    }
    const page = targets.find((t) => t.type === "page" && t.url.includes("5175")) || targets.find((t) => t.type === "page");
    if (!page) throw new Error("No CDP page target found.");

    cdp = await createCdpClient(page.webSocketDebuggerUrl);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    // Wait for boot screen completion & __CM_PERF__
    let ready = false;
    for (let i = 0; i < 80; i++) {
      ready = await evalJs(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && document.getElementById('boot-screen')?.classList.contains('done'))`);
      if (ready) break;
      await sleep(500);
    }
    if (!ready) throw new Error("Viewer did not finish booting in time.");
    await sleep(1200);

    // Move camera to view '4' Cry d'Er
    await evalJs(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`);
    await sleep(1600);

    const runCase = async (name, setupJs, moving) => {
      await evalJs(cdp, setupJs);
      await sleep(600);
      const result = await evalJs(cdp, `(async () => {
        const before = window.__CM_PERF__();
        const canvas = document.querySelector('canvas');
        const deltas = [];
        let last = performance.now();
        let active = true;
        let step = 0;
        const duration = 2200;
        const start = last;

        if (${moving}) {
          const timer = setInterval(() => {
            if (!active) { clearInterval(timer); return; }
            const x = 640 + Math.sin(step * 0.25) * 140;
            const y = 400 + Math.cos(step * 0.2) * 40;
            canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 640, clientY: 400, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            if (step % 4 === 0) {
              const dir = (step % 8 === 0) ? -75 : 75;
              canvas.dispatchEvent(new WheelEvent('wheel', { clientX: 640, clientY: 400, deltaY: dir, bubbles: true, cancelable: true }));
            }
            step++;
          }, 55);
        }

        await new Promise((resolve) => {
          function tick(now) {
            deltas.push(now - last);
            last = now;
            if (now - start >= duration) { active = false; resolve(); return; }
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        const after = window.__CM_PERF__();
        deltas.shift();
        deltas.sort((a, b) => a - b);
        const avgMs = deltas.reduce((a, b) => a + b, 0) / Math.max(deltas.length, 1);
        const medMs = deltas[Math.floor(deltas.length * 0.5)] || 0;
        const p95Ms = deltas[Math.floor(deltas.length * 0.95)] || 0;
        return {
          frames: deltas.length,
          avgFps: Math.round((1000 / Math.max(avgMs, 0.1)) * 10) / 10,
          avgMs: Math.round(avgMs * 10) / 10,
          medianMs: Math.round(medMs * 10) / 10,
          p95Ms: Math.round(p95Ms * 10) / 10,
          calls: after.render.calls,
          triangles: after.render.triangles,
          shadowUpdatesDelta: (after.shadowUpdates ?? 0) - (before.shadowUpdates ?? 0),
          shadowExtent: after.shadowExtent,
          lodCounts: after.lodCounts,
          jsHeapMB: after.jsHeapMB,
        };
      })()`);
      console.log(`${name}:`, JSON.stringify(result));
      return { name, ...result };
    };

    const glInfo = await evalJs(cdp, `(() => {
      const c = document.querySelector('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    })()`);
    console.log("WebGL Renderer:", glInfo);

    const results = [];
    results.push(await runCase("1_orig_stationary", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(false); window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`, false));
    results.push(await runCase("2_orig_moving", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(false); true;`, true));
    results.push(await runCase("3_proto_stationary", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.setTreesVisible(true); window.__CM_PROTO__.setRocksVisible(true); window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })); true;`, false));
    results.push(await runCase("4_proto_moving", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.setTreesVisible(true); window.__CM_PROTO__.setRocksVisible(true); true;`, true));
    results.push(await runCase("5_proto_no_shadows_moving", `window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.setTreesVisible(true); window.__CM_PROTO__.setRocksVisible(true); window.__CM_PROTO__.setShadowsEnabled(false); true;`, true));
    results.push(await runCase("6_proto_no_trees_moving", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.setRocksVisible(true); window.__CM_PROTO__.setTreesVisible(false); true;`, true));
    results.push(await runCase("7_proto_no_rocks_moving", `window.__CM_PROTO__.setShadowsEnabled(true); window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.setTreesVisible(true); window.__CM_PROTO__.setRocksVisible(false); true;`, true));

    const payload = { timestamp: new Date().toISOString(), viewport: "1280x800", targetUrl: TARGET_URL, webglRenderer: glInfo, results };
    fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
    fs.writeFileSync(OUT_JSON, JSON.stringify(payload, null, 2));
    console.log(`Saved -> ${OUT_JSON}`);
  } finally {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
