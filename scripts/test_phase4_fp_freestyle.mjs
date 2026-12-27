/**
 * Phase 4 Verification Script: EyeSocket First-Person Camera + Freestyle Physics
 * (Headless Edge D3D11, saves screenshots to reports/phase4_fp_freestyle_qa/)
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5181;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = "reports/phase4_fp_freestyle_qa";
const DEBUG_PORT = 9356;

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

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p4-qa-"));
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
  const results = {};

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
      const ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_SKI__.getRigInfo)");
      if (ready) break;
      await sleep(300);
    }

    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('nationale_steep');");
    for (let i = 0; i < 30; i++) {
      const loaded = await ev(cdp, "Boolean(window.__CM_SKI__.getRigInfo().rigLoaded)");
      if (loaded) break;
      await sleep(200);
    }
    await sleep(600);

    // 1. First-person EyeSocket camera
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('first_person'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(1100);
    results.fpCam = await ev(cdp, "window.__CM_SKI__.getCameraState()");
    await shot(cdp, "01_first_person.png");

    // 2. Switch stance (Q)
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ accelerate: true, toggleSwitch: true });");
    await sleep(500);
    await ev(cdp, "window.__CM_SKI__.setInput({ toggleSwitch: false, accelerate: true });");
    await sleep(600);
    results.switchPose = await ev(cdp, "window.__CM_SKI__.getPose()");
    await shot(cdp, "02_switch_stance.png");

    // 3. Tail butter press (Shift + S)
    await ev(cdp, "window.__CM_SKI__.setInput({ accelerate: false, butter: true, brake: true });");
    await sleep(450);
    results.butterPose = await ev(cdp, "window.__CM_SKI__.getPose()");
    await shot(cdp, "03_butter_press.png");

    // 4. Jump + spin + grab (Space release -> A + E)
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('default'); window.__CM_SKI__.setInput({ accelerate: true, brake: false, butter: false });");
    await sleep(1100);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: true });");
    await sleep(160);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: false, left: true, grab: true, accelerate: false });");
    await sleep(360);
    results.airPose = await ev(cdp, "window.__CM_SKI__.getPose()");
    await shot(cdp, "04_air_spin_grab.png");

    // Clear input and wait for landing
    await ev(cdp, "window.__CM_SKI__.clearInput();");
    await sleep(1200);
    results.afterLandPose = await ev(cdp, "window.__CM_SKI__.getPose()");

    console.log("FP CAM:", JSON.stringify({ presetId: results.fpCam?.presetId, isFirstPerson: results.fpCam?.isFirstPerson, fov: results.fpCam?.fov }));
    console.log("SWITCH:", JSON.stringify({ isSwitch: results.switchPose?.isSwitch, mode: results.switchPose?.mode }));
    console.log("BUTTER:", JSON.stringify({ butterPitch: Number((results.butterPose?.tricks?.butterPitch || 0).toFixed(3)), mode: results.butterPose?.mode }));
    console.log("AIR:", JSON.stringify({ grounded: results.airPose?.grounded, grab: results.airPose?.tricks?.activeGrab, spinDeg: Math.round(results.airPose?.tricks?.spinDeg || 0), mode: results.airPose?.mode }));
    console.log("LANDED:", JSON.stringify({ grounded: results.afterLandPose?.grounded, quality: results.afterLandPose?.landing?.quality, mode: results.afterLandPose?.mode }));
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
