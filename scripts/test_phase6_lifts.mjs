/**
 * Phase 6 Verification Script: Interactive Rideable Lift System
 * Tests Nationale Express chairlift (base prompt, boarding, real-time ride,
 * accelerated Shift cruise, pylon tracking, First-Person & Third-Person views,
 * clean disembark) + Snowpark platter + Crans-Merbé-Cry d'Er gondola.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5182;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = "reports/phase6_lifts_qa";
const DEBUG_PORT = 9357;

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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

async function shot(cdp, filename) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" });
  const fp = path.join(OUT_DIR, filename);
  fs.writeFileSync(fp, Buffer.from(r.data, "base64"));
  console.log("CAPTURED:", fp);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const vite = spawn("npm.cmd", ["--prefix", "viewer", "run", "dev", "--", "--port", String(PORT), "--strictPort"], {
    stdio: "pipe",
    shell: true,
  });

  let up = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(TARGET_URL);
      if (r.ok) { up = true; break; }
    } catch {}
    await sleep(300);
  }
  if (!up) throw new Error("Vite dev server failed to start");

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p6-qa-"));
  const edge = spawn(EDGE_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profileDir}`,
    "--window-size=1280,800",
    "--headless=new",
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=d3d11",
    "--ignore-gpu-blocklist",
    "--no-first-run",
    "--no-default-browser-check",
    TARGET_URL,
  ], { stdio: "ignore" });

  let cdp = null;
  const consoleErrors = [];

  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try {
        targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        if (targets.length) break;
      } catch {}
      await sleep(250);
    }
    const page = targets.find((t) => t.type === "page") || targets[0];
    cdp = await createCdpClient(page.webSocketDebuggerUrl, consoleErrors);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");

    for (let i = 0; i < 60; i++) {
      const ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_SKI__.boardLift)");
      if (ready) break;
      await sleep(300);
    }

    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('nationale_base');");
    for (let i = 0; i < 30; i++) {
      const loaded = await ev(cdp, "Boolean(window.__CM_SKI__.getRigInfo().rigLoaded)");
      if (loaded) break;
      await sleep(200);
    }
    await sleep(700);
    await shot(cdp, "01_base_prompt.png");

    // Board Nationale Express chairlift & accelerate along cable
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('wide'); window.__CM_SKI__.boardNearestLift(); window.__CM_SKI__.setInput({ butter: true });");
    await sleep(3200);
    const chairState = await ev(cdp, "window.__CM_SKI__.getLiftRideState()");
    await shot(cdp, "02_nationale_chair_tp.png");

    // Switch to First-Person riding view
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('first_person');");
    await sleep(800);
    await shot(cdp, "03_nationale_chair_fp.png");

    // Disembark cleanly onto snow & resume skiing
    const exitInfo = await ev(cdp, "window.__CM_SKI__.clearInput(); window.__CM_SKI__.disembarkLift();");
    await sleep(400);

    // Quick test: Snowpark platter + Gondola boarding
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('default'); window.__CM_SKI__.boardLift('Snowpark');");
    await sleep(900);
    const platterState = await ev(cdp, "window.__CM_SKI__.getLiftRideState()");
    await shot(cdp, "04_snowpark_platter.png");

    await ev(cdp, "window.__CM_SKI__.boardLift('Crans-Merbé'); window.__CM_SKI__.setCameraPreset('wide');");
    await sleep(1600);
    const gondolaState = await ev(cdp, "window.__CM_SKI__.getLiftRideState()");
    await shot(cdp, "05_gondola_ride.png");

    console.log("CHAIR:", JSON.stringify({ name: chairState.liftName, type: chairState.liftType, pct: chairState.progressPct, pylon: `${chairState.pylonIndex}/${chairState.totalPylons}`, speed: chairState.speedMs }));
    console.log("EXIT:", JSON.stringify(exitInfo));
    console.log("PLATTER:", JSON.stringify({ name: platterState.liftName, type: platterState.liftType, pct: platterState.progressPct }));
    console.log("GONDOLA:", JSON.stringify({ name: gondolaState.liftName, type: gondolaState.liftType, pct: gondolaState.progressPct, totalPylons: gondolaState.totalPylons }));
    console.log("CONSOLE ERRORS:", consoleErrors.length, JSON.stringify(consoleErrors));
  } catch (err) {
    console.error("TEST ERROR:", err);
    process.exitCode = 1;
  } finally {
    cdp?.close();
    try { edge.kill(); } catch {}
    try {
      spawn("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
    await sleep(250);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    process.exit(process.exitCode || (consoleErrors.length ? 1 : 0));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
