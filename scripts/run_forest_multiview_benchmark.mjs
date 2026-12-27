/**
 * Multi-view Performance Benchmark for 99-Chunk Spatial Forest (Edge CDP, 1280x800).
 * Measures Overview (1), Bella Lui (3), Cry d'Er (4), Village (7), plus moving orbit+zoom.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = process.argv[2] || "http://localhost:5175/";
const OUT_JSON = process.argv[3] || "reports/perf_forest_multiview_after.json";
const DEBUG_PORT = 9335;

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

async function evalJs(cdp, expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`JS error: ${r.exceptionDetails.text}`);
  return r.result.value;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-mv-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--disable-background-timer-throttling",
    "--no-first-run", TARGET_URL,
  ], { stdio: "ignore" });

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
    const page = targets.find((t) => t.type === "page" && t.url.includes("5175"));
    cdp = await createCdpClient(page.webSocketDebuggerUrl);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    let ready = false;
    for (let i = 0; i < 80; i++) {
      ready = await evalJs(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && document.getElementById('boot-screen')?.classList.contains('done'))`);
      if (ready) break;
      await sleep(500);
    }
    if (!ready) throw new Error("Boot timeout");
    await sleep(1000);

    const measure = async (label, key, moving) => {
      if (key) {
        await evalJs(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}' })); true;`);
        await sleep(1500);
      }
      const res = await evalJs(cdp, `(async () => {
        const before = window.__CM_PERF__();
        const canvas = document.querySelector('canvas');
        const deltas = [];
        let last = performance.now();
        let active = true;
        let step = 0;
        const start = last;
        if (${moving}) {
          const timer = setInterval(() => {
            if (!active) { clearInterval(timer); return; }
            const x = 640 + Math.sin(step * 0.25) * 140;
            const y = 400 + Math.cos(step * 0.2) * 40;
            canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 640, clientY: 400, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, button: 2, pointerId: 9, pointerType: 'mouse', bubbles: true }));
            if (step % 4 === 0) canvas.dispatchEvent(new WheelEvent('wheel', { clientX: 640, clientY: 400, deltaY: (step % 8 === 0) ? -75 : 75, bubbles: true, cancelable: true }));
            step++;
          }, 55);
        }
        await new Promise((resolve) => {
          function tick(now) {
            deltas.push(now - last);
            last = now;
            if (now - start >= 2200) { active = false; resolve(); return; }
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        const after = window.__CM_PERF__();
        deltas.shift();
        deltas.sort((a, b) => a - b);
        const avgMs = deltas.reduce((a, b) => a + b, 0) / Math.max(deltas.length, 1);
        return {
          avgFps: Math.round((1000 / Math.max(avgMs, 0.1)) * 10) / 10,
          medianMs: Math.round((deltas[Math.floor(deltas.length * 0.5)] || 0) * 10) / 10,
          p95Ms: Math.round((deltas[Math.floor(deltas.length * 0.95)] || 0) * 10) / 10,
          calls: after.render.calls,
          triangles: after.render.triangles,
          shadowUpdatesDelta: (after.shadowUpdates ?? 0) - (before.shadowUpdates ?? 0),
          lodCounts: after.lodCounts,
          forestStats: after.forestStats,
          jsHeapMB: after.jsHeapMB,
        };
      })()`);
      console.log(label, JSON.stringify(res));
      return { label, ...res };
    };

    const results = [];
    results.push(await measure("overview_stationary", "1", false));
    results.push(await measure("overview_moving", null, true));
    results.push(await measure("bella_lui_stationary", "3", false));
    results.push(await measure("cry_der_stationary", "4", false));
    results.push(await measure("cry_der_moving", null, true));
    results.push(await measure("village_stationary", "7", false));
    results.push(await measure("village_moving", null, true));

    fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
    fs.writeFileSync(OUT_JSON, JSON.stringify({ timestamp: new Date().toISOString(), viewport: "1280x800", results }, null, 2));
    console.log(`Saved -> ${OUT_JSON}`);
  } finally {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
