/**
 * Phase 4 — 12-View Visual QA Capture & Telemetry Harness (Headless Edge CDP, 1280x800, D3D11).
 * Usage: node scripts/capture_phase4_qa.mjs reports/phase_4_qa/before
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = "http://localhost:5175/";
const OUT_DIR = process.argv[2] || "reports/phase_4_qa/before";
const DEBUG_PORT = 9341;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

// 12 exact, reproducible camera views covering the full 35 km² Crans-Montana world
const PHASE4_VIEWS = [
  { name: "01_overview_35km2.png", pos: [-1600, 3400, 5000], target: [-100, 650, -900] },
  { name: "02_village_crans_montana.png", pos: [-1950, 520, 3150], target: [-920, 20, 2050] },
  { name: "03_arnouva.png", pos: [-1520, 520, 2080], target: [-960, 235, 1340] },
  { name: "04_cry_der.png", pos: [-1680, 1180, 380], target: [-910, 755, -490] },
  { name: "05_bella_lui.png", pos: [-1650, 1750, -350], target: [-395, 1020, -1690] },
  { name: "06_violettes.png", pos: [1480, 1220, -280], target: [590, 725, -1350] },
  { name: "07_aminona.png", pos: [3380, 640, 820], target: [2480, 120, -150] },
  { name: "08_plaine_morte.png", pos: [-1100, 2150, -2550], target: [-130, 1360, -4380] },
  { name: "09_mont_bonvin.png", pos: [2550, 1520, -1100], target: [1480, 920, -2550] },
  { name: "10_piste_closeup_nationale.png", pos: [-380, 610, 680], target: [-110, 390, 80] },
  { name: "11_forest_transition.png", pos: [1680, 780, 420], target: [1080, 420, -460] },
  { name: "12_rock_formations.png", pos: [-960, 1380, -1420], target: [60, 955, -1920] },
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

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p4-"));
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
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try { targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`); if (targets.some((t) => t.url.includes("5175"))) break; } catch {}
    }
    const page = targets.find((t) => t.url.includes("5175"));
    cdp = await createCdpClient(page.webSocketDebuggerUrl, consoleErrors);
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Page.reload", { ignoreCache: true });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 80; i++) {
      if (await ev(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && window.__CM_NAV__ && document.getElementById('boot-screen')?.classList.contains('done'))`)) break;
      await sleep(500);
    }
    await sleep(1200);

    // Capture all 12 views with clean telemetry
    const stats = [];
    for (const v of PHASE4_VIEWS) {
      await ev(cdp, `window.__CM_NAV__.setView(${JSON.stringify(v.pos)}, ${JSON.stringify(v.target)}); true;`);
      await sleep(1100);
      const r = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_DIR, v.name), Buffer.from(r.data, "base64"));
      const p = await ev(cdp, `window.__CM_PERF__()`);
      const row = {
        view: v.name,
        calls: p.render.calls,
        triangles: p.render.triangles,
        lodCounts: p.lodCounts,
        forestStats: p.forestStats,
        jsHeapMB: p.jsHeapMB,
      };
      stats.push(row);
      console.log(v.name, JSON.stringify({ calls: row.calls, tris: row.triangles, t1: row.forestStats?.t1, t2: row.forestStats?.t2, t3: row.forestStats?.t3, heap: row.jsHeapMB }));
    }

    // Extra lighting preset check: Village Golden Hour (tests architectural warmth & shadow readability!)
    await ev(cdp, `window.__CM_NAV__.setPreset('golden'); window.__CM_NAV__.setView([-1950, 520, 3150], [-920, 20, 2050]); true;`);
    await sleep(1800);
    const rg = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(OUT_DIR, "13_village_golden.png"), Buffer.from(rg.data, "base64"));
    console.log("13_village_golden.png captured");

    // Verify prototype toggle reversibility & console cleanliness
    const toggleOff = await ev(cdp, `window.__CM_PROTO__.setEnabled(false); window.__CM_PROTO__.isEnabled();`);
    await sleep(250);
    const toggleOn = await ev(cdp, `window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.isEnabled();`);
    const protoInfo = await ev(cdp, `window.__CM_PROTO__.counts`);
    fs.writeFileSync(path.join(OUT_DIR, "phase4_perf.json"), JSON.stringify({
      capturedAt: new Date().toISOString(),
      protoCounts: protoInfo,
      toggleCheck: { toggleOff, toggleOn },
      consoleErrors,
      stats,
    }, null, 2));
    console.log("DONE ->", OUT_DIR, "TOGGLE:", { toggleOff, toggleOn });
  } finally {
    if (consoleErrors.length) console.error("CONSOLE_ERRORS:", consoleErrors);
    cdp?.close();
    proc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
