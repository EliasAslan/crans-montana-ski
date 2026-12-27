/**
 * Phase 5 Camera Upgrade — Automated Browser Test & Screenshot Capture Harness.
 * Verifies RMB Free Look, Smooth Damped Return (~0.8-1.5 s), V Camera Presets,
 * Scroll-Wheel Zoom limits & preset defaults, Forest/Terrain Anti-Clipping,
 * and Skiing / Map Mode regressions using real CDP mouse & keyboard events.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5179;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = process.argv[2] || "reports/phase_5_camera";
const DEBUG_PORT = 9349;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

const KEY_DEFS = {
  KeyW: { key: "w", code: "KeyW", windowsVirtualKeyCode: 87 },
  KeyA: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65 },
  KeyS: { key: "s", code: "KeyS", windowsVirtualKeyCode: 83 },
  KeyD: { key: "d", code: "KeyD", windowsVirtualKeyCode: 68 },
  KeyV: { key: "v", code: "KeyV", windowsVirtualKeyCode: 86 },
  KeyR: { key: "r", code: "KeyR", windowsVirtualKeyCode: 82 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32 },
};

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

async function keyDown(cdp, code) {
  const d = KEY_DEFS[code];
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown", key: d.key, code: d.code,
    windowsVirtualKeyCode: d.windowsVirtualKeyCode, nativeVirtualKeyCode: d.windowsVirtualKeyCode,
  });
}

async function keyUp(cdp, code) {
  const d = KEY_DEFS[code];
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp", key: d.key, code: d.code,
    windowsVirtualKeyCode: d.windowsVirtualKeyCode, nativeVirtualKeyCode: d.windowsVirtualKeyCode,
  });
}

async function pressKey(cdp, code) {
  await keyDown(cdp, code);
  await sleep(60);
  await keyUp(cdp, code);
}

async function rmbDown(cdp, x = 640, y = 400) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", buttons: 2, x, y, clickCount: 1 });
}

async function rmbMove(cdp, x, y) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", button: "right", buttons: 2, x, y });
}

async function rmbUp(cdp, x = 640, y = 400) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", buttons: 0, x, y, clickCount: 1 });
}

async function dragRmb(cdp, fromX, fromY, toX, toY, steps = 8) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await rmbMove(cdp, fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
    await sleep(24);
  }
}

async function wheel(cdp, deltaY, times = 1) {
  for (let i = 0; i < times; i++) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 640, y: 400, deltaX: 0, deltaY });
    await sleep(45);
  }
}

async function shot(cdp, name) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if ((await fetch(url)).ok) return true; } catch {}
    await sleep(300);
  }
  return false;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let viteProc = null;
  if (!(await waitForServer(TARGET_URL, 1000))) {
    viteProc = spawn("npx.cmd", ["vite", "--port", String(PORT), "--strictPort"], {
      cwd: path.resolve("viewer"), stdio: "ignore", shell: true,
    });
    if (!(await waitForServer(TARGET_URL, 15000))) throw new Error("Vite failed to start on " + PORT);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p5-cam-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--disable-background-timer-throttling",
    "--no-first-run", TARGET_URL,
  ], { stdio: "ignore" });

  let cdp = null;
  const consoleErrors = [];
  const tests = [];
  function record(id, name, pass, metrics) {
    tests.push({ id, name, pass, metrics });
    console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}`, JSON.stringify(metrics));
  }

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

    let ready = false;
    for (let i = 0; i < 120; i++) {
      ready = await ev(cdp, `Boolean(window.__CM_SKI__ && window.__CM_SKI__.isEnabled() && document.getElementById('boot-screen')?.classList.contains('done'))`);
      if (ready) break;
      await sleep(500);
    }
    if (!ready) throw new Error("App failed to boot into Ski Mode within 60s");
    await sleep(1000);
    await ev(cdp, `document.activeElement?.blur?.(); true;`);

    // 1. Free-look while skiing straight (steering must stay completely independent!)
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(900);
    const s1Before = await ev(cdp, `window.__CM_SKI__.getState()`);
    await rmbDown(cdp, 640, 400);
    await dragRmb(cdp, 640, 400, 420, 320, 8); // look left & slightly up
    await sleep(180);
    const s1During = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "01_freelook_carving.png");
    await rmbUp(cdp, 420, 320);
    await keyUp(cdp, "KeyW");

    // Verify heading barely changed despite > 50 deg camera yaw orbit
    const hdgDrift = Math.abs(s1During.headingDeg - s1Before.headingDeg);
    record(1, "Free-look while skiing straight (skier steering independent)",
      s1During.camera.freeLookActive && Math.abs(s1During.camera.freeLookYawDeg) > 35 && hdgDrift < 12,
      {
        freeLookActive: s1During.camera.freeLookActive,
        camYawDeg: s1During.camera.freeLookYawDeg,
        camPitchDeg: s1During.camera.freeLookPitchDeg,
        skierHeadingDriftDeg: +hdgDrift.toFixed(1),
        speedKmh: +s1During.speedKmh.toFixed(1),
      }
    );

    // 2. Looking behind while downhill + vertical pitch clamping
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1100);
    await rmbDown(cdp, 640, 400);
    await dragRmb(cdp, 640, 400, 1290, 60, 12); // ~180 deg right orbit, extreme upward drag
    await sleep(180);
    const s2Up = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "02_freelook_behind.png");
    await dragRmb(cdp, 1290, 60, 1290, 740, 8); // extreme downward drag (overhead clamp)
    await sleep(120);
    const s2Down = await ev(cdp, `window.__CM_SKI__.getState()`);
    await rmbUp(cdp, 1290, 740);
    await keyUp(cdp, "KeyW");
    record(2, "Looking behind downhill & vertical pitch clamping",
      Math.abs(s2Up.camera.freeLookYawDeg) > 140 &&
      s2Up.camera.freeLookPitchDeg >= -13.0 &&
      s2Down.camera.freeLookPitchDeg <= 62.5 &&
      s2Up.camera.camGroundClearance >= 1.0,
      {
        yawBehindDeg: s2Up.camera.freeLookYawDeg,
        pitchMinClampDeg: s2Up.camera.freeLookPitchDeg,
        pitchMaxClampDeg: s2Down.camera.freeLookPitchDeg,
        groundClearanceM: s2Up.camera.camGroundClearance,
      }
    );

    // 3. Smooth damped return after releasing RMB during a turn (~0.8-1.5 s, zero snap)
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await keyDown(cdp, "KeyA");
    await sleep(600);
    await rmbDown(cdp, 640, 400);
    await dragRmb(cdp, 640, 400, 360, 380, 8);
    await sleep(120);
    const s3Held = await ev(cdp, `window.__CM_SKI__.getState()`);
    await rmbUp(cdp, 360, 380);
    await sleep(100); // within brief return delay -> should NOT have snapped!
    const s3Early = await ev(cdp, `window.__CM_SKI__.getState()`);
    await sleep(550);
    const s3Mid = await ev(cdp, `window.__CM_SKI__.getState()`);
    await sleep(950);
    const s3Settled = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyA");
    await keyUp(cdp, "KeyW");
    record(3, "Smooth damped return releasing RMB during turn",
      Math.abs(s3Held.camera.freeLookYawDeg) > 35 &&
      Math.abs(s3Early.camera.freeLookYawDeg) > Math.abs(s3Held.camera.freeLookYawDeg) * 0.7 &&
      Math.abs(s3Mid.camera.freeLookYawDeg) < Math.abs(s3Early.camera.freeLookYawDeg) * 0.5 &&
      Math.abs(s3Settled.camera.freeLookYawDeg) < 3.5,
      {
        heldDeg: s3Held.camera.freeLookYawDeg,
        early100msDeg: s3Early.camera.freeLookYawDeg,
        mid650msDeg: s3Mid.camera.freeLookYawDeg,
        settled1600msDeg: s3Settled.camera.freeLookYawDeg,
        settledBlend: s3Settled.camera.freeLookBlend,
      }
    );

    // 4. Smooth recentering during jump & landing
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1200);
    await rmbDown(cdp, 640, 400);
    await dragRmb(cdp, 640, 400, 440, 380, 5);
    await keyDown(cdp, "Space");
    await sleep(180);
    await keyUp(cdp, "Space");
    await rmbUp(cdp, 440, 380);
    let minClearJump = 999;
    for (let i = 0; i < 16; i++) {
      await sleep(90);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      if (st.camera.camGroundClearance < minClearJump) minClearJump = st.camera.camGroundClearance;
    }
    const s4End = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyW");
    record(4, "Smooth recentering through jump & landing",
      minClearJump >= 1.0 && s4End.grounded && Math.abs(s4End.camera.freeLookYawDeg) < 4.0,
      { minCamClearanceM: +minClearJump.toFixed(2), endGrounded: s4End.grounded, endYawDeg: s4End.camera.freeLookYawDeg }
    );

    // 5. All 4 camera presets cycled via V + HUD badge text check
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(300);
    await keyDown(cdp, "KeyW");
    await sleep(800);
    await keyUp(cdp, "KeyW");

    const seenPresets = [];
    const shotNames = ["03_preset_default.png", "04_preset_close.png", "05_preset_wide.png", "06_preset_front.png"];
    for (let i = 0; i < 4; i++) {
      await sleep(900);
      const info = await ev(cdp, `({ cam: window.__CM_SKI__.getCameraState(), hud: document.getElementById('btn-ski-cam')?.textContent })`);
      seenPresets.push({ id: info.cam.presetId, label: info.cam.presetLabel, hud: info.hud, dist: info.cam.effectiveDist });
      await shot(cdp, shotNames[i]);
      await pressKey(cdp, "KeyV");
    }
    await sleep(400);
    const wrappedId = await ev(cdp, `window.__CM_SKI__.getCameraState().presetId`);
    record(5, "All 4 camera presets cycle via V & update HUD",
      seenPresets.map((p) => p.id).join(",") === "default,close,wide,front" &&
      seenPresets.every((p) => p.label === p.hud) &&
      wrappedId === "default",
      { seenPresets, wrappedId }
    );

    // 6. Scroll-wheel zoom limits & preset default preservation
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_start"); true;`);
    await sleep(400);
    const defDist = await ev(cdp, `window.__CM_SKI__.getCameraState().effectiveDist`);
    await wheel(cdp, -120, 14); // zoom far in -> clamp near zoomMinDist (2.3)
    await sleep(500);
    const minDist = await ev(cdp, `window.__CM_SKI__.getCameraState().effectiveDist`);
    await wheel(cdp, 120, 26); // zoom far out -> clamp near zoomMaxDist (16.0)
    await sleep(500);
    const maxDist = await ev(cdp, `window.__CM_SKI__.getCameraState().effectiveDist`);
    await ev(cdp, `window.__CM_SKI__.resetCameraZoom(); true;`);
    await sleep(600);
    const resetDist = await ev(cdp, `window.__CM_SKI__.getCameraState().effectiveDist`);
    record(6, "Scroll-wheel zoom clamping & preset default reset",
      minDist >= 2.25 && minDist <= 3.0 && maxDist >= 14.5 && maxDist <= 16.05 && Math.abs(resetDist - defDist) < 0.35,
      { defDist, minDist, maxDist, resetDist }
    );

    // 7. Near trees & steep terrain anti-clipping (forest_offpiste)
    await ev(cdp, `window.__CM_SKI__.spawnPreset("forest_offpiste"); true;`);
    await sleep(500);
    await rmbDown(cdp, 640, 400);
    await dragRmb(cdp, 640, 400, 320, 120, 10);
    await wheel(cdp, 120, 6);
    await sleep(300);
    const s7 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "07_freelook_forest_clearance.png");
    await rmbUp(cdp, 320, 120);
    record(7, "Forest & steep terrain camera anti-clipping",
      s7.camera.camGroundClearance >= 1.0 && s7.camera.freeLookActive,
      { groundClearanceM: s7.camera.camGroundClearance, effectiveDist: s7.camera.effectiveDist, pitchDeg: s7.camera.freeLookPitchDeg }
    );

    // 8. Regressions: R reset, Map Mode toggle roundtrip, FPS & zero console errors
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(900);
    await keyUp(cdp, "KeyW");
    await pressKey(cdp, "KeyR");
    await sleep(200);
    const s8R = await ev(cdp, `window.__CM_SKI__.getState()`);
    const mapOff = await ev(cdp, `window.__CM_SKI__.setEnabled(false); window.__CM_SKI__.isEnabled();`);
    await sleep(250);
    const skiOn = await ev(cdp, `window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.isEnabled();`);
    await sleep(600);
    const fpsInfo = await ev(cdp, `new Promise((resolve) => {
      const times = []; let last = performance.now(); const t0 = last;
      function tick(now) {
        times.push(now - last); last = now;
        if (now - t0 >= 1200) {
          times.sort((a, b) => a - b);
          const avg = times.reduce((s, x) => s + x, 0) / times.length;
          resolve({ avgFps: Math.round(10000 / avg) / 10, medianMs: Math.round(times[Math.floor(times.length * 0.5)] * 10) / 10 });
        } else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })`);
    const perf = await ev(cdp, `window.__CM_PERF__()`);
    record(8, "Regressions: R reset, Map toggle, FPS & zero errors",
      Math.hypot(s8R.pos.x - (-148.7), s8R.pos.z - (-287.5)) < 0.8 && !mapOff && skiOn && consoleErrors.length === 0,
      { postResetDistM: +Math.hypot(s8R.pos.x - (-148.7), s8R.pos.z - (-287.5)).toFixed(2), mapOff, skiOn, fpsInfo, calls: perf.render.calls, consoleErrors: consoleErrors.length }
    );

    const passed = tests.filter((t) => t.pass).length;
    fs.writeFileSync(path.join(OUT_DIR, "phase5_camera_results.json"), JSON.stringify({ capturedAt: new Date().toISOString(), passed, total: tests.length, consoleErrors, tests }, null, 2));
    console.log(`\nSUMMARY: ${passed}/${tests.length} passed | Console errors: ${consoleErrors.length} | FPS: ${fpsInfo.avgFps} (med ${fpsInfo.medianMs} ms)`);
    if (passed !== tests.length || consoleErrors.length > 0) process.exitCode = 1;
  } finally {
    cdp?.close();
    proc.kill();
    if (viteProc) viteProc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
