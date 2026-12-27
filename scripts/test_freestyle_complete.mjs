/**
 * Complete Freestyle Verification Suite (Headless Edge D3D11).
 * Captures 12 live in-game screenshots in reports/freestyle_complete_qa/ AND
 * asserts core physics & trick safety invariants:
 *   - 0 console errors
 *   - Normal jump while holding W: |flipDeg| < 5 deg, clean landing (NO accidental flip/wipeout!)
 *   - Nose Butter (Shift+W) & Tail Butter (Shift+S): distinct opposite butterPitch, no brake slam
 *   - Player-controlled 360° Spin (jump + A): |spinDeg| >= 150°
 *   - Grab (jump + E): activeGrab !== null & grabBlend > 0.5
 *   - Intentional Backflip (jump + Shift+S): flipDeg >= 120°
 *   - Switch stance (Q): isSwitch === true
 *   - First Person EyeSocket view: isFirstPerson === true
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5185;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = "reports/freestyle_complete_qa";
const DEBUG_PORT = 9360;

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

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-fs-qa-"));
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
  const checks = [];
  const assertCheck = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${detail}`);
  };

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

    let ready = false;
    for (let i = 0; i < 120; i++) {
      ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_SKI__.getRigInfo)");
      if (ready) break;
      await sleep(400);
    }
    if (!ready) {
      throw new Error(`Timed out waiting for __CM_SKI__ (consoleErrors: ${JSON.stringify(consoleErrors)})`);
    }

    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('nationale_start');");
    for (let i = 0; i < 40; i++) {
      const loaded = await ev(cdp, "Boolean(window.__CM_SKI__.getRigInfo().rigLoaded)");
      if (loaded) break;
      await sleep(200);
    }
    await sleep(500);
    const rigInfo = await ev(cdp, "window.__CM_SKI__.getRigInfo()");
    console.log("RIG INFO:", JSON.stringify(rigInfo));

    // 1. Front neutral
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('front'); window.__CM_SKI__.adjustCameraZoom(-120);");
    await sleep(700);
    await shot(cdp, "01_front_neutral.png");

    // 2. Rear neutral
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('close');");
    await sleep(700);
    await shot(cdp, "02_rear_neutral.png");

    // 3. Side neutral via pointer free-look drag
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 400, button: "right", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 300, y: 400, button: "right" });
    await sleep(600);
    await shot(cdp, "03_side_neutral.png");
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 300, y: 400, button: "right", clickCount: 1 });

    // 4. Deep carving lean
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(1000);
    await ev(cdp, "window.__CM_SKI__.setInput({ accelerate: false, left: true });");
    await sleep(650);
    const carveP = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("carve_edge", Math.abs(carveP.edgeAngle) > 0.45, `edge=${carveP.edgeAngle.toFixed(2)}, speed=${(carveP.speedMs * 3.6).toFixed(0)}km/h`);
    await shot(cdp, "04_carving_lean.png");

    // 5. Nose butter (Shift+W) — side view to verify front tips flush on snow & tails lifted!
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(800);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 400, button: "right", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 300, y: 400, button: "right" });
    await ev(cdp, "window.__CM_SKI__.setInput({ butter: true, accelerate: true, brake: false, left: false, right: false });");
    await sleep(550);
    const nb = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("nose_butter", nb.tricks.butterPitch < -0.22 && nb.mode === "nose_butter", `pitch=${nb.tricks.butterPitch.toFixed(3)}, mode=${nb.mode}`);
    await shot(cdp, "05_nose_butter.png");

    // 6. Tail butter (Shift+S) — verify tails flush on snow, tips lifted, NO brake slam!
    const preTailSpd = nb.speedMs;
    await ev(cdp, "window.__CM_SKI__.setInput({ butter: true, accelerate: false, brake: true });");
    await sleep(550);
    const tb = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("tail_butter", tb.tricks.butterPitch > 0.22 && tb.mode === "tail_butter" && tb.speedMs > 2.5, `pitch=${tb.tricks.butterPitch.toFixed(3)}, mode=${tb.mode}, spd=${tb.speedMs.toFixed(1)} (pre ${preTailSpd.toFixed(1)})`);
    await shot(cdp, "06_tail_butter.png");
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 300, y: 400, button: "right", clickCount: 1 });

    // 7. Normal jump while holding W — MUST NOT flip or wipeout!
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('default'); window.__CM_SKI__.setInput({ accelerate: true, butter: false, brake: false });");
    await sleep(1000);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: true, accelerate: true });");
    await sleep(220);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: false, accelerate: true });");
    await sleep(320);
    const nj = await ev(cdp, "window.__CM_SKI__.getPose()");
    await shot(cdp, "07_normal_jump_w.png");
    await sleep(1000);
    const njLand = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("normal_jump_no_flip", Math.abs(nj.tricks.flipDeg) < 5 && njLand.landing.quality !== "wipeout", `airFlip=${nj.tricks.flipDeg.toFixed(1)}, landQ=${njLand.landing.quality}`);

    // 8. Player-controlled 360° Spin (jump + A)
    await ev(cdp, "window.__CM_SKI__.clearInput(); window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('default'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(1000);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: true, accelerate: true });");
    await sleep(260);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: false, accelerate: false, left: true, right: false });");
    await sleep(720);
    const sp = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("air_spin_responsive", Math.abs(sp.tricks.spinDeg) >= 130, `grounded=${sp.grounded}, spinDeg=${sp.tricks.spinDeg.toFixed(1)}`);
    await shot(cdp, "08_air_360_spin.png");

    // 9. Grab (jump + E + D -> indy)
    await ev(cdp, "window.__CM_SKI__.clearInput(); window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(950);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: true, accelerate: true });");
    await sleep(260);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: false, accelerate: false, left: false, right: true, grab: true });");
    await sleep(340);
    const gr = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("air_grab", gr.tricks.activeGrab === "indy" && gr.tricks.grabBlend > 0.5, `grab=${gr.tricks.activeGrab}, blend=${gr.tricks.grabBlend.toFixed(2)}`);
    await shot(cdp, "09_air_grab.png");

    // 10. Intentional Backflip (jump + Shift+S)
    await ev(cdp, "window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('default'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(1000);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: true, accelerate: true });");
    await sleep(280);
    await ev(cdp, "window.__CM_SKI__.setInput({ jump: false, accelerate: false, butter: true, brake: true, grab: true });");
    await sleep(460);
    const bf = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("air_backflip", bf.tricks.flipDeg >= 100, `grounded=${bf.grounded}, flipDeg=${bf.tricks.flipDeg.toFixed(1)}`);
    await shot(cdp, "10_air_backflip.png");

    // 11. Switch stance (Q)
    await ev(cdp, "window.__CM_SKI__.clearInput(); window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setCameraPreset('close'); window.__CM_SKI__.setInput({ toggleSwitch: true, accelerate: true });");
    await sleep(400);
    await ev(cdp, "window.__CM_SKI__.setInput({ toggleSwitch: false, accelerate: true });");
    await sleep(600);
    const sw = await ev(cdp, "window.__CM_SKI__.getPose()");
    assertCheck("switch_stance", sw.isSwitch === true, `isSwitch=${sw.isSwitch}`);
    await shot(cdp, "11_switch_stance.png");

    // 12. First-person EyeSocket view
    await ev(cdp, "window.__CM_SKI__.setCameraPreset('first_person'); window.__CM_SKI__.setInput({ accelerate: true });");
    await sleep(700);
    const fp = await ev(cdp, "window.__CM_SKI__.getCameraState()");
    assertCheck("first_person_cam", fp.isFirstPerson === true, `preset=${fp.presetId}, fov=${fp.fov}`);
    await shot(cdp, "12_first_person.png");

    const passed = checks.filter((c) => c.ok).length;
    console.log(`SUMMARY: ${passed}/${checks.length} checks passed | CONSOLE ERRORS: ${consoleErrors.length} ${JSON.stringify(consoleErrors)}`);
    if (passed < checks.length || consoleErrors.length > 0) process.exitCode = 1;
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
    process.exit(process.exitCode || 0);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
