/**
 * Phase 4.5A — Forest Density, Off-Piste Readiness & Gameplay-Aware Terrain LOD QA Harness.
 * Self-contained: spawns Vite dev server + headless Edge (1280x800, D3D11), captures 9 views,
 * verifies zone LOD & prototype toggles, records telemetry & console errors, and cleans up.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5175;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = process.argv[2] || "reports/phase_4_5a_qa";
const DEBUG_PORT = 9343;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

// 6 required forest views + 3 regression/boundary views
const VIEWS = [
  { name: "01_forest_aerial_overview.png", pos: [-1600, 3400, 5000], target: [-100, 650, -900] },
  { name: "02_forest_medium_height.png", pos: [1480, 740, 1280], target: [860, 290, 280] },
  { name: "03_forest_skier_height.png", pos: [1555, 124.7, -120], target: [1500, 137.9, -80] },
  { name: "04_forest_dense_stand.png", pos: [1500, 137.9, -80], target: [1455, 134.9, -25] },
  { name: "05_forest_open_woodland.png", pos: [-1500, 351.8, 880], target: [-1545, 338.4, 935] },
  { name: "06_forest_transition_treeline.png", pos: [1680, 780, 420], target: [1080, 420, -460] },
  { name: "07_village_crans_montana.png", pos: [-1950, 520, 3150], target: [-920, 20, 2050] },
  { name: "08_plaine_morte_treeless.png", pos: [-1100, 2150, -2550], target: [-130, 1360, -4380] },
  { name: "09_piste_closeup_nationale.png", pos: [-380, 610, 680], target: [-110, 390, 80] },
];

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

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Reuse existing server if running, otherwise spawn Vite locally for this run
  let viteProc = null;
  const alreadyUp = await waitForServer(TARGET_URL, 1200);
  if (!alreadyUp) {
    viteProc = spawn("npx.cmd", ["vite", "--port", String(PORT), "--strictPort"], {
      cwd: path.resolve("viewer"),
      stdio: "ignore",
      shell: true,
    });
    const ok = await waitForServer(TARGET_URL, 15000);
    if (!ok) throw new Error("Vite dev server failed to start on port " + PORT);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p45a-"));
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
      try { targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`); if (targets.some((t) => t.url.includes(String(PORT)))) break; } catch {}
    }
    const page = targets.find((t) => t.url.includes(String(PORT)));
    cdp = await createCdpClient(page.webSocketDebuggerUrl, consoleErrors);
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Page.reload", { ignoreCache: true });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 100; i++) {
      if (await ev(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && window.__CM_ZONES__ && window.__CM_NAV__ && document.getElementById('boot-screen')?.classList.contains('done'))`)) break;
      await sleep(500);
    }
    await sleep(1400);

    const stats = [];
    for (const v of VIEWS) {
      await ev(cdp, `window.__CM_NAV__.setView(${JSON.stringify(v.pos)}, ${JSON.stringify(v.target)}); true;`);
      await sleep(1400);

      // Measure frame time (~1.2 s)
      const fpsInfo = await ev(cdp, `new Promise((resolve) => {
        const times = [];
        let last = performance.now();
        const t0 = last;
        function tick(now) {
          times.push(now - last);
          last = now;
          if (now - t0 >= 1200) {
            times.sort((a, b) => a - b);
            const avg = times.reduce((s, x) => s + x, 0) / times.length;
            const med = times[Math.floor(times.length * 0.5)];
            const p95 = times[Math.floor(times.length * 0.95)];
            resolve({ avgFps: Math.round(10000 / avg) / 10, medianMs: Math.round(med * 10) / 10, p95Ms: Math.round(p95 * 10) / 10, frames: times.length });
          } else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      })`);

      const r = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_DIR, v.name), Buffer.from(r.data, "base64"));
      const p = await ev(cdp, `window.__CM_PERF__()`);
      const row = {
        view: v.name,
        ...fpsInfo,
        calls: p.render.calls,
        triangles: p.render.triangles,
        lodCounts: p.lodCounts,
        zoneStats: p.zoneStats,
        forestStats: p.forestStats,
        jsHeapMB: p.jsHeapMB,
      };
      stats.push(row);
      console.log(v.name, JSON.stringify({
        fps: row.avgFps,
        medMs: row.medianMs,
        p95Ms: row.p95Ms,
        calls: row.calls,
        trisM: +(row.triangles / 1e6).toFixed(2),
        lod: row.lodCounts,
        heap: row.jsHeapMB,
      }));
    }

    // Verify both reversible toggles
    const protoOff = await ev(cdp, `window.__CM_PROTO__.setEnabled(false); window.__CM_PROTO__.isEnabled();`);
    const protoOn = await ev(cdp, `window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.isEnabled();`);
    const zoneOff = await ev(cdp, `window.__CM_ZONES__.setEnabled(false); window.__CM_ZONES__.isEnabled();`);
    const zoneOn = await ev(cdp, `window.__CM_ZONES__.setEnabled(true); window.__CM_ZONES__.isEnabled();`);
    const zoneQueryPlayable = await ev(cdp, `window.__CM_ZONES__.getZoneAt(-910, -490)`);
    const zoneQueryScenery = await ev(cdp, `window.__CM_ZONES__.getZoneAt(-3500, -4500)`);
    const protoCounts = await ev(cdp, `window.__CM_PROTO__.counts`);

    const summary = {
      capturedAt: new Date().toISOString(),
      protoCounts,
      toggles: { protoOff, protoOn, zoneOff, zoneOn },
      zoneSpotChecks: {
        cryDer: { zone: zoneQueryPlayable?.zone, collisionEnabled: zoneQueryPlayable?.collisionEnabled, minLod: zoneQueryPlayable?.minLod },
        nwSceneryCorner: { zone: zoneQueryScenery?.zone, collisionEnabled: zoneQueryScenery?.collisionEnabled, minLod: zoneQueryScenery?.minLod },
      },
      consoleErrors,
      stats,
    };
    fs.writeFileSync(path.join(OUT_DIR, "phase4_5a_perf.json"), JSON.stringify(summary, null, 2));
    console.log("DONE ->", OUT_DIR, "ERRORS:", consoleErrors.length, "TOGGLES:", summary.toggles);
  } finally {
    if (consoleErrors.length) console.error("CONSOLE_ERRORS:", consoleErrors);
    cdp?.close();
    proc.kill();
    if (viteProc) viteProc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
