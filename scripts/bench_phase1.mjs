/**
 * Phase 1 Performance & Streaming Benchmark (Headless Edge D3D11).
 * Measures repeatable BEFORE / AFTER stats across:
 *   1. Ski Mode dense forest (forest_offpiste)
 *   2. Fast skiing across multiple terrain chunks (nationale_steep -> z=0)
 *   3. LOD transitions & revisit (cry_der_top -> east/aminona -> return nationale_start)
 *   4. Map Mode (Overview & Village)
 *   5. Long session repeated streaming (eviction / heap plateau check)
 *
 * Usage: node scripts/bench_phase1.mjs <output-json-path> [profile]
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5178;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_FILE = process.argv[2] || "reports/phase_1_foundation/bench_before.json";
const PROFILE_ID = process.argv[3] || "";
const DEBUG_PORT = 9351;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

function createCdpClient(wsUrl, consoleErrors) {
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
        consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "));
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

async function sampleFrames(cdp, durationMs = 2400) {
  return ev(cdp, `(async () => {
    const dts = [];
    let last = performance.now();
    const end = last + ${durationMs};
    await new Promise((resolve) => {
      function step(now) {
        dts.push(now - last);
        last = now;
        if (now >= end) resolve();
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    const sorted = dts.slice(1).sort((a, b) => a - b);
    const n = sorted.length || 1;
    const sum = sorted.reduce((a, b) => a + b, 0);
    const avg = sum / n;
    const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] || 0;
    const perf = window.__CM_PERF__ ? window.__CM_PERF__() : null;
    return {
      frames: n,
      avgFps: Number((1000 / Math.max(avg, 0.1)).toFixed(1)),
      avgMs: Number(avg.toFixed(2)),
      medianMs: Number(p(0.5).toFixed(2)),
      p95Ms: Number(p(0.95).toFixed(2)),
      p99Ms: Number(p(0.99).toFixed(2)),
      maxMs: Number((sorted[sorted.length - 1] || 0).toFixed(2)),
      calls: perf?.render?.calls ?? null,
      triangles: perf?.render?.triangles ?? null,
      geometries: perf?.memory?.geometries ?? null,
      textures: perf?.memory?.textures ?? null,
      lodCounts: perf?.lodCounts ?? null,
      jsHeapMB: perf?.jsHeapMB ?? null,
      terrainCache: perf?.terrainCache ?? null,
      shadowUpdates: perf?.shadowUpdates ?? null,
    };
  })()`);
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const vite = spawn("npm.cmd", ["--prefix", "viewer", "run", "dev", "--", "--port", String(PORT), "--strictPort"], {
    stdio: "pipe",
    shell: true,
  });

  // Wait for Vite
  let up = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(TARGET_URL);
      if (r.ok) { up = true; break; }
    } catch {}
    await sleep(300);
  }
  if (!up) {
    vite.kill();
    throw new Error("Vite dev server failed to start");
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p1-bench-"));
  const edge = spawn(EDGE_PATH, [
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1280,800",
    "--disable-gpu-sandbox",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--use-gl=angle",
    "--use-angle=d3d11",
    "--no-first-run",
    TARGET_URL,
  ], { stdio: "ignore" });

  const consoleErrors = [];
  let cdp = null;
  try {
    let target = null;
    for (let i = 0; i < 40; i++) {
      try {
        const list = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        target = list.find((t) => t.type === "page" && t.url.includes(`:${PORT}`));
        if (target?.webSocketDebuggerUrl) break;
      } catch {}
      await sleep(300);
    }
    if (!target) throw new Error("Edge CDP target not found");

    cdp = await createCdpClient(target.webSocketDebuggerUrl, consoleErrors);
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280, height: 800, deviceScaleFactor: 1, mobile: false,
    });

    // Wait for __CM_SKI__ and __CM_PERF__
    for (let i = 0; i < 80; i++) {
      const ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_PERF__ && document.getElementById('boot-screen')?.classList.contains('done'))");
      if (ready) break;
      await sleep(400);
    }

    if (PROFILE_ID) {
      await ev(cdp, `window.__CM_QUALITY__?.setProfile(${JSON.stringify(PROFILE_ID)})`);
      await sleep(500);
    }

    const activeProfile = await ev(cdp, "window.__CM_QUALITY__?.getProfile()?.id || 'baseline'");
    const results = {
      timestamp: new Date().toISOString(),
      profile: activeProfile,
      url: TARGET_URL,
      scenarios: {},
      consoleErrors: [],
    };

    // 1. Ski Mode — Dense Forest Glade
    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('forest_offpiste');");
    await sleep(1600);
    results.scenarios.ski_forest = await sampleFrames(cdp, 2400);

    // 2. Fast skiing across multiple terrain chunks (nationale_steep accelerate -> z=0 crossing)
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(350);
    const fastRun = await sampleFrames(cdp, 3600);
    const fastState = await ev(cdp, "window.__CM_SKI__.getState()");
    await ev(cdp, "window.__CM_SKI__.clearInput();");
    results.scenarios.ski_fast_chunk_cross = {
      ...fastRun,
      endPos: fastState.pos,
      endChunk: fastState.chunkId,
      endLod: fastState.lod,
      speedKmh: Math.round(fastState.speedKmh),
    };

    // 3. Long streaming & LOD revisit session (hop across 6 distant locations & return)
    const hops = [
      ["cry_der_top", -972.5, -566.1],
      ["plaine_morte", 100.0, -4200.0],
      ["aminona_east", 2200.0, -1600.0],
      ["violettes", 620.0, -1350.0],
      ["arnouva", -900.0, 1300.0],
      ["nationale_start_revisit", -327.4, -381.2],
    ];
    const hopStats = [];
    for (const [name, x, z] of hops) {
      await ev(cdp, `window.__CM_SKI__.spawnAt(${x}, ${z}, 0.8);`);
      await sleep(900);
      const s = await sampleFrames(cdp, 1200);
      hopStats.push({
        hop: name,
        p95Ms: s.p95Ms,
        maxMs: s.maxMs,
        geometries: s.geometries,
        jsHeapMB: s.jsHeapMB,
        terrainCache: s.terrainCache,
      });
    }
    results.scenarios.streaming_revisit_hops = hopStats;

    // 4. Repeat second cycle to test steady-state memory / eviction plateau
    for (const [name, x, z] of hops) {
      await ev(cdp, `window.__CM_SKI__.spawnAt(${x}, ${z}, 0.5);`);
      await sleep(500);
    }
    await sleep(800);
    results.scenarios.long_session_plateau = await sampleFrames(cdp, 1800);

    // 5. Map Mode — Overview & Village
    await ev(cdp, "window.__CM_SKI__.setEnabled(false); window.__CM_NAV__.setView([1600, 2600, 4400], [400, 350, -900]);");
    await sleep(1400);
    results.scenarios.map_overview = await sampleFrames(cdp, 2000);

    await ev(cdp, "window.__CM_NAV__.setView([-450, 340, 2600], [-300, 20, 1400]);");
    await sleep(1200);
    results.scenarios.map_village = await sampleFrames(cdp, 2000);

    results.consoleErrors = consoleErrors;
    fs.writeFileSync(OUT_FILE, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } finally {
    cdp?.close();
    edge.kill();
    if (vite.pid) {
      try { spawn("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    }
    vite.kill();
    await sleep(400);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("BENCH FAILED:", err);
  process.exit(1);
});
