/**
 * Track B Visual Validation & Rig Verification Script (Headless Edge D3D11).
 * Captures in-game screenshots of `freestyle_skier.glb`:
 *   01_front_neutral.png
 *   02_rear_neutral.png
 *   03_side_neutral.png
 *   04_carving_lean.png
 *   05_crouch_tuck.png
 *   06_airborne_jump.png
 *   07_procedural_compare.png
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5180;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = "reports/trackb_freestyle_qa";
const DEBUG_PORT = 9355;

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
  if (!up) {
    if (vite.pid) try { spawn("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    throw new Error("Vite dev server failed to start");
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-trackb-"));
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
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 80; i++) {
      const ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_SKI__.getRigInfo().rigLoaded && document.getElementById('boot-screen')?.classList.contains('done'))");
      if (ready) break;
      await sleep(400);
    }

    const rigInfo = await ev(cdp, "window.__CM_SKI__.getRigInfo()");
    console.log("RIG INFO:", JSON.stringify(rigInfo));

    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('nationale_start'); window.__CM_SKI__.setCameraPreset('close');");
    await sleep(900);
    await shot(cdp, "02_rear_neutral.png");

    await ev(cdp, "window.__CM_SKI__.setCameraPreset('front'); window.__CM_SKI__.adjustCameraZoom(-1200);");
    await sleep(900);
    await shot(cdp, "01_front_neutral.png");

    // Side view using RMB free-look drag
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('close');");
    await sleep(600);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 400, button: "right", buttons: 2, clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 320, y: 400, button: "right", buttons: 2 });
    await sleep(250);
    await shot(cdp, "03_side_neutral.png");
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 320, y: 400, button: "right", buttons: 0 });

    // Carving left lean
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ accelerate: true, left: true });");
    await sleep(1100);
    await shot(cdp, "04_carving_lean.png");

    // High-speed crouch / tuck
    await ev(cdp, "window.__CM_SKI__.setInput({ accelerate: true, left: false, right: false });");
    await sleep(1300);
    await shot(cdp, "05_crouch_tuck.png");

    // Airborne jump posture
    await ev(cdp, "window.__CM_SKI__.setInput({ accelerate: true, jump: true });");
    await sleep(180);
    await ev(cdp, "window.__CM_SKI__.setInput({ accelerate: true, jump: false });");
    await sleep(240);
    await shot(cdp, "06_airborne_jump.png");
    await ev(cdp, "window.__CM_SKI__.clearInput();");

    // Procedural comparison
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_start'); window.__CM_SKI__.setCharacterMode('procedural'); window.__CM_SKI__.setCameraPreset('close');");
    await sleep(700);
    await shot(cdp, "07_procedural_compare.png");

    console.log("CONSOLE ERRORS:", consoleErrors.length, consoleErrors);
    fs.writeFileSync(path.join(OUT_DIR, "rig_verification.json"), JSON.stringify({ rigInfo, consoleErrors }, null, 2));
    if (consoleErrors.length > 0 || !rigInfo.rigLoaded) process.exitCode = 1;
  } finally {
    cdp?.close();
    edge.kill();
    if (vite.pid) try { spawn("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    vite.kill();
    await sleep(400);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
  process.exit(process.exitCode || 0);
}

main().catch((err) => {
  console.error("TRACK B TEST FAILED:", err);
  process.exit(1);
});
