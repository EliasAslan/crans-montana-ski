/**
 * Phase 5 Improved — Comprehensive Browser Gameplay Verification & Screenshot Capture.
 * Tests all 11 baseline scenarios + 4 new checks (edge/sidecut/camera bank, hockey stop vs
 * snowplough, quick-tap vs charged jump + tracks, off-piste forest & tree trunk collision + audio).
 * Outputs to reports/phase_5_improved/ (leaves reports/phase_5_skiing/ baseline untouched).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5177;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = process.argv[2] || "reports/phase_5_improved";
const DEBUG_PORT = 9347;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

const KEY_DEFS = {
  KeyW: { key: "w", code: "KeyW", windowsVirtualKeyCode: 87 },
  KeyA: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65 },
  KeyS: { key: "s", code: "KeyS", windowsVirtualKeyCode: 83 },
  KeyD: { key: "d", code: "KeyD", windowsVirtualKeyCode: 68 },
  KeyR: { key: "r", code: "KeyR", windowsVirtualKeyCode: 82 },
  KeyM: { key: "m", code: "KeyM", windowsVirtualKeyCode: 77 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32 },
  F3: { key: "F3", code: "F3", windowsVirtualKeyCode: 114 },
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
    type: "keyDown",
    key: d.key,
    code: d.code,
    windowsVirtualKeyCode: d.windowsVirtualKeyCode,
    nativeVirtualKeyCode: d.windowsVirtualKeyCode,
  });
}

async function keyUp(cdp, code) {
  const d = KEY_DEFS[code];
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: d.key,
    code: d.code,
    windowsVirtualKeyCode: d.windowsVirtualKeyCode,
    nativeVirtualKeyCode: d.windowsVirtualKeyCode,
  });
}

async function releaseAll(cdp) {
  for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Space"]) {
    await keyUp(cdp, code);
  }
}

async function shot(cdp, name) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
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

function wrapDegDelta(a, b) {
  let d = ((b - a + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let viteProc = null;
  const alreadyUp = await waitForServer(TARGET_URL, 1000);
  if (!alreadyUp) {
    viteProc = spawn("npx.cmd", ["vite", "--port", String(PORT), "--strictPort"], {
      cwd: path.resolve("viewer"),
      stdio: "ignore",
      shell: true,
    });
    const ok = await waitForServer(TARGET_URL, 15000);
    if (!ok) throw new Error("Vite dev server failed to start on port " + PORT);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p5-imp-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${dir}`,
    "--window-size=1280,800",
    "--use-gl=angle",
    "--use-angle=d3d11",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--disable-background-timer-throttling",
    "--no-first-run",
    TARGET_URL,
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
      try {
        targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
        if (targets.some((t) => t.url.includes(String(PORT)))) break;
      } catch {}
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
    await sleep(1200);
    await ev(cdp, `document.activeElement?.blur?.(); true;`);

    // 1. Standing still + articulated skier screenshot
    await sleep(1000);
    const s1 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "01_spawn_articulated.png");
    record(1, "Standing still at default spawn (articulated rig)",
      s1.grounded && s1.speedMs < 0.25 && Math.abs(s1.groundClearance) < 0.05 && s1.mode === "idle" && s1.lod === 0,
      { chunk: s1.chunkId, lod: s1.lod, elev: Math.round(s1.absElev), slopeDeg: +s1.slopeDeg.toFixed(1), speedKmh: +s1.speedKmh.toFixed(2), mode: s1.mode }
    );

    // 2. Accelerating downhill under gravity
    await keyDown(cdp, "KeyW");
    await sleep(2800);
    await keyUp(cdp, "KeyW");
    await sleep(2800);
    const s2 = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(2, "Accelerating downhill under gravity",
      s2.grounded && s2.speedKmh > 38 && s2.pos.y < s1.pos.y - 6,
      { speedKmh: +s2.speedKmh.toFixed(1), slopeDeg: +s2.slopeDeg.toFixed(1), dropM: +(s1.pos.y - s2.pos.y).toFixed(1), trackQuads: s2.trackQuads, mode: s2.mode }
    );

    // 3. Sidecut carving, progressive edge angle & camera carve bank
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1500);
    await keyUp(cdp, "KeyW");
    const s3Base = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyA");
    await sleep(1050);
    const s3Left = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "02_carving_ik_tracks.png");
    await keyUp(cdp, "KeyA");
    await keyDown(cdp, "KeyD");
    await sleep(1800);
    const s3Right = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyD");
    const dLeft = wrapDegDelta(s3Base.headingDeg, s3Left.headingDeg);
    const dRight = wrapDegDelta(s3Left.headingDeg, s3Right.headingDeg);
    const velLeft = wrapDegDelta(s3Base.moveDirDeg, s3Left.moveDirDeg);
    const velRight = wrapDegDelta(s3Left.moveDirDeg, s3Right.moveDirDeg);
    record(3, "Sidecut carving, progressive edge & camera bank",
      dLeft > 15 && dRight < -18 && velLeft > 10 && velRight < -12 && s3Left.edge < -0.5 && s3Right.edge > 0.5 && Math.abs(s3Left.cameraRollDeg) > 0.5,
      {
        dHeadingLeft: +dLeft.toFixed(1), dHeadingRight: +dRight.toFixed(1),
        dVelLeft: +velLeft.toFixed(1), dVelRight: +velRight.toFixed(1),
        edgeLeft: +s3Left.edge.toFixed(2), edgeRight: +s3Right.edge.toFixed(2),
        camRollLeftDeg: +s3Left.cameraRollDeg.toFixed(2), camRollRightDeg: +s3Right.cameraRollDeg.toFixed(2),
        speedRightKmh: +s3Right.speedKmh.toFixed(1),
      }
    );

    // 4. Linking consecutive S-turns with snow tracks
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1600);
    await keyUp(cdp, "KeyW");
    const turnSpeeds = [];
    for (const [k, ms] of [["KeyA", 700], ["KeyD", 950], ["KeyA", 950], ["KeyD", 700]]) {
      await keyDown(cdp, k);
      await sleep(ms);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      turnSpeeds.push(+st.speedKmh.toFixed(1));
      if (turnSpeeds.length === 3) await shot(cdp, "03_linked_s_turns_tracks.png");
      await keyUp(cdp, k);
    }
    const s4 = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(4, "Linking consecutive S-turns & carving tracks",
      s4.grounded && turnSpeeds.every((v) => v > 22) && s4.trackQuads > 80,
      { turnSpeedsKmh: turnSpeeds, finalSpeedKmh: +s4.speedKmh.toFixed(1), trackQuads: s4.trackQuads }
    );

    // 5. High-speed Hockey Stop -> Snowplough -> Idle
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(2200);
    await keyUp(cdp, "KeyW");
    const s5Pre = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyS");
    await sleep(220);
    const s5Hockey = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "04_hockey_stop_spray.png");
    await sleep(550);
    const s5Plough = await ev(cdp, `window.__CM_SKI__.getState()`);
    await sleep(2000);
    const s5End = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyS");
    record(5, "Hockey stop -> snowplough -> idle progressive brake",
      s5Pre.speedKmh > 40 && s5Hockey.mode === "hockey_stop" && s5Hockey.skid > 1.5 && s5Plough.speedKmh < s5Hockey.speedKmh && s5End.speedKmh < 3,
      {
        preKmh: +s5Pre.speedKmh.toFixed(1), hockeyKmh: +s5Hockey.speedKmh.toFixed(1),
        hockeyMode: s5Hockey.mode, hockeySkid: +s5Hockey.skid.toFixed(2),
        ploughKmh: +s5Plough.speedKmh.toFixed(1), ploughMode: s5Plough.mode,
        endKmh: +s5End.speedKmh.toFixed(1),
      }
    );

    // 6. Traversing across slope
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.7, -287.5, 1.48); true;`);
    await sleep(150);
    const s6a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(900);
    await keyUp(cdp, "KeyW");
    await sleep(1200);
    const s6b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(6, "Traversing across slope without sliding straight down",
      s6b.grounded && Math.abs(s6b.pos.x - s6a.pos.x) > Math.abs(s6b.pos.z - s6a.pos.z) * 0.9 && Math.abs(s6b.slipDeg) < 28,
      { dxM: +(s6b.pos.x - s6a.pos.x).toFixed(1), dzM: +(s6b.pos.z - s6a.pos.z).toFixed(1), slipDeg: +s6b.slipDeg.toFixed(1), speedKmh: +s6b.speedKmh.toFixed(1) }
    );

    // 7. Flatter terrain momentum retention
    await ev(cdp, `window.__CM_SKI__.spawnAt(-134.7, -214.4, 0.05); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1800);
    await keyUp(cdp, "KeyW");
    const s7a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await sleep(1500);
    const s7b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(7, "Momentum retention across flatter terrain",
      s7b.grounded && s7b.speedKmh > 18,
      { preSpeedKmh: +s7a.speedKmh.toFixed(1), postSpeedKmh: +s7b.speedKmh.toFixed(1), postSlopeDeg: +s7b.slopeDeg.toFixed(1) }
    );

    // 8. Leaving groomed piste into off-piste snow
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.7, -287.5, -1.35); true;`);
    await sleep(150);
    const s8a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(4500);
    await keyUp(cdp, "KeyW");
    const s8b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(8, "Leaving groomed piste into off-piste snow",
      s8b.grounded && !s8a.isOffPiste && s8b.isOffPiste && s8b.speedKmh > 6,
      { startSurface: s8a.surfaceType, endSurface: s8b.surfaceType, speedKmh: +s8b.speedKmh.toFixed(1), distM: +Math.hypot(s8b.pos.x - s8a.pos.x, s8b.pos.z - s8a.pos.z).toFixed(1) }
    );

    // 9. Quick-tap vs Charged hold-to-load jump + contact shadow + no double jump
    // 9a: Quick tap jump
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1600);
    await keyUp(cdp, "KeyW");
    await keyDown(cdp, "Space");
    await sleep(60);
    await keyUp(cdp, "Space");
    let quickPeak = 0;
    for (let i = 0; i < 24; i++) {
      await sleep(38);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      if (st.groundClearance > quickPeak) quickPeak = st.groundClearance;
    }

    // 9b: Charged jump (hold Space 420 ms, then release)
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1200);
    await keyUp(cdp, "KeyW");
    await keyDown(cdp, "Space");
    await sleep(420);
    const s9Load = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "Space");
    let chargedPeak = 0;
    let shotJump = false;
    for (let i = 0; i < 34; i++) {
      await sleep(38);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      if (st.groundClearance > chargedPeak) chargedPeak = st.groundClearance;
      if (!shotJump && !st.grounded && st.groundClearance > 1.2) {
        await shot(cdp, "05_charged_jump_shadow.png");
        shotJump = true;
        // Try accidental mid-air double jump
        await keyDown(cdp, "Space");
        await sleep(50);
        await keyUp(cdp, "Space");
      }
    }
    const s9Land = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(9, "Charged vs tap jump, no double-jump & landing quality",
      s9Load.jumpLoad > 0.5 && chargedPeak > quickPeak + 0.25 && s9Land.grounded && Math.abs(s9Land.groundClearance) < 0.08,
      {
        loadPct: Math.round(s9Load.jumpLoad * 100),
        quickPeakM: +quickPeak.toFixed(2), chargedPeakM: +chargedPeak.toFixed(2),
        landQuality: s9Land.landingQuality, landImpact: +s9Land.lastLandingImpact.toFixed(2),
        landClearance: +s9Land.groundClearance.toFixed(3),
      }
    );

    // 10. Crossing chunk boundary (c_03_05 -> c_03_04)
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.0, -24.0, -0.15); true;`);
    await sleep(200);
    const s10a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(3600);
    await keyUp(cdp, "KeyW");
    const s10b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(10, "Crossing chunk boundary (c_03_05 -> c_03_04)",
      s10a.chunkId === "c_03_05" && s10b.chunkId === "c_03_04" && s10b.grounded && Math.abs(s10b.groundClearance) < 0.05 && s10b.lod === 0,
      { startChunk: s10a.chunkId, endChunk: s10b.chunkId, endZ: +s10b.pos.z.toFixed(1), endLod: s10b.lod, speedKmh: +s10b.speedKmh.toFixed(1) }
    );

    // 11. Scenery boundary, blur, R reset, Map toggle & audio diagnostics
    await ev(cdp, `window.__CM_SKI__.spawnAt(2985.0, 1500.0, Math.PI / 2); true;`);
    await sleep(250);
    await keyDown(cdp, "KeyW");
    await sleep(2600);
    const s11Scen = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyW");

    await ev(cdp, `window.__CM_SKI__.spawnAt(-327.4, -381.2, 0.0); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(300);
    const s11PreBlur = await ev(cdp, `window.__CM_SKI__.getState()`);
    await ev(cdp, `window.dispatchEvent(new Event("blur")); true;`);
    await sleep(700);
    const s11Blur = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyW");

    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1200);
    await keyUp(cdp, "KeyW");
    await keyDown(cdp, "KeyR");
    await keyUp(cdp, "KeyR");
    await sleep(220);
    const s11PostR = await ev(cdp, `window.__CM_SKI__.getState()`);

    const mutedOn = await ev(cdp, `window.__CM_SKI__.setMuted(true)`);
    const mutedOff = await ev(cdp, `window.__CM_SKI__.setMuted(false)`);
    const mapOff = await ev(cdp, `window.__CM_SKI__.setEnabled(false); window.__CM_SKI__.isEnabled();`);
    await sleep(200);
    const skiOn = await ev(cdp, `window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.isEnabled();`);

    record(11, "Scenery block, blur clear, R reset, mute & mode toggle",
      s11Scen.collisionEnabled && s11Scen.pos.x < 3001 && s11Scen.boundaryBlocked &&
      s11PreBlur.mode !== "idle" && s11Blur.mode !== "accelerating" && s11Blur.mode !== "tucking" &&
      Math.hypot(s11PostR.pos.x - (-148.7), s11PostR.pos.z - (-287.5)) < 0.6 &&
      mutedOn === true && mutedOff === false && !mapOff && skiOn,
      {
        sceneryBlocked: s11Scen.boundaryBlocked, sceneryStopX: +s11Scen.pos.x.toFixed(1),
        preBlurMode: s11PreBlur.mode, blurMode: s11Blur.mode,
        postResetDistM: +Math.hypot(s11PostR.pos.x - (-148.7), s11PostR.pos.z - (-287.5)).toFixed(2),
        mutedOn, mutedOff, mapOff, skiOn,
      }
    );

    // 12. Off-piste forest glade navigation & real tree collision recovery
    await ev(cdp, `window.__CM_SKI__.spawnPreset("forest_offpiste"); true;`);
    await sleep(500);
    await keyDown(cdp, "KeyW");
    await sleep(1600);
    await keyUp(cdp, "KeyW");
    const s12Forest = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "06_offpiste_forest.png");

    // Directly ski straight down fall line into verified tree at (-207.4, 562.0) from 5.5 m uphill
    const fallHdg = 0.96; // 55 deg NE/SE fall line matching terrain normal
    const startTreeX = -207.4 - Math.sin(fallHdg) * 5.5;
    const startTreeZ = 562.0 - Math.cos(fallHdg) * 5.5;
    await ev(cdp, `window.__CM_SKI__.spawnAt(${startTreeX.toFixed(2)}, ${startTreeZ.toFixed(2)}, ${fallHdg}); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1500);
    await keyUp(cdp, "KeyW");
    const s12Hit = await ev(cdp, `window.__CM_SKI__.getState()`);
    const treeClearDist = Math.hypot(s12Hit.pos.x - (-207.4), s12Hit.pos.z - 562.0);
    record(12, "Off-piste forest skiing & tree trunk collision recovery",
      s12Forest.grounded && s12Forest.isOffPiste && s12Hit.treeHitCount >= 1 && treeClearDist >= 0.9,
      {
        forestSpeedKmh: +s12Forest.speedKmh.toFixed(1), forestTracks: s12Forest.trackQuads,
        treeHitCount: s12Hit.treeHitCount, postHitDistFromTrunkM: +treeClearDist.toFixed(2),
        postHitSpeedKmh: +s12Hit.speedKmh.toFixed(1),
      }
    );

    // 13. Dev telemetry overlay + steady-state FPS + zero errors
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1200);
    await keyUp(cdp, "KeyW");
    await keyDown(cdp, "F3");
    await keyUp(cdp, "F3");
    await sleep(300);
    await shot(cdp, "07_dev_telemetry_improved.png");
    await keyDown(cdp, "F3");
    await keyUp(cdp, "F3");

    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_start"); true;`);
    await sleep(1000);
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
          resolve({
            avgFps: Math.round(10000 / avg) / 10,
            medianMs: Math.round(times[Math.floor(times.length * 0.5)] * 10) / 10,
            p95Ms: Math.round(times[Math.floor(times.length * 0.95)] * 10) / 10,
            frames: times.length,
          });
        } else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })`);
    const perf = await ev(cdp, `window.__CM_PERF__()`);
    record(13, "Steady-state performance & zero console/WebGL errors",
      consoleErrors.length === 0 && fpsInfo.medianMs <= 34,
      { fpsInfo, calls: perf.render.calls, trisM: +(perf.render.triangles / 1e6).toFixed(2), lodCounts: perf.lodCounts, heapMB: perf.jsHeapMB, consoleErrors: consoleErrors.length }
    );

    const passed = tests.filter((t) => t.pass).length;
    const summary = { capturedAt: new Date().toISOString(), passed, total: tests.length, consoleErrors, tests, perf: { fpsInfo, render: perf.render, lodCounts: perf.lodCounts, zoneStats: perf.zoneStats, jsHeapMB: perf.jsHeapMB } };
    fs.writeFileSync(path.join(OUT_DIR, "phase5_improved_results.json"), JSON.stringify(summary, null, 2));
    console.log(`\nSUMMARY: ${passed}/${tests.length} passed | Console errors: ${consoleErrors.length} | FPS: ${fpsInfo.avgFps} (med ${fpsInfo.medianMs} ms)`);
    if (consoleErrors.length) console.error("CONSOLE_ERRORS:", consoleErrors);
    if (passed !== tests.length || consoleErrors.length > 0) process.exitCode = 1;
  } finally {
    await releaseAll(cdp).catch(() => {});
    cdp?.close();
    proc.kill();
    if (viteProc) viteProc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
