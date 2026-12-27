/**
 * Phase 5 — Automated Browser Gameplay Test & Screenshot Capture Harness.
 * Self-contained: spawns Vite dev server + headless Edge (1280x800, D3D11),
 * drives REAL keyboard events via CDP Input.dispatchKeyEvent, validates all
 * 11 skiing gameplay tests, captures 8 screenshots, records FPS & console errors.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5176;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = process.argv[2] || "reports/phase_5_skiing";
const DEBUG_PORT = 9345;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

const KEY_DEFS = {
  KeyW: { key: "w", code: "KeyW", windowsVirtualKeyCode: 87 },
  KeyA: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65 },
  KeyS: { key: "s", code: "KeyS", windowsVirtualKeyCode: 83 },
  KeyD: { key: "d", code: "KeyD", windowsVirtualKeyCode: 68 },
  KeyR: { key: "r", code: "KeyR", windowsVirtualKeyCode: 82 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32 },
  F3: { key: "F3", code: "F3", windowsVirtualKeyCode: 114 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
};

function createCdpClient(wsUrl, consoleErrors = [], consoleWarnings = []) {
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
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        if (msg.params.type === "error") consoleErrors.push(text);
        else if (msg.params.type === "warning" && /webgl|three|shader|program/i.test(text)) consoleWarnings.push(text);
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
  for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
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

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p5-ski-"));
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
  const consoleWarnings = [];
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
    cdp = await createCdpClient(page.webSocketDebuggerUrl, consoleErrors, consoleWarnings);
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Page.reload", { ignoreCache: true });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    // Wait for full boot + LOD0 preload + Ski Mode enabled
    let ready = false;
    for (let i = 0; i < 120; i++) {
      ready = await ev(cdp, `Boolean(window.__CM_SKI__ && window.__CM_SKI__.isEnabled() && document.getElementById('boot-screen')?.classList.contains('done'))`);
      if (ready) break;
      await sleep(500);
    }
    if (!ready) throw new Error("App failed to boot into Ski Mode within 60s");
    await sleep(1200);

    // Ensure viewport focus for real keyboard events
    await ev(cdp, `document.activeElement?.blur?.(); true;`);

    // --- TEST 1: Standing still at default spawn ---
    await sleep(1500);
    const s1 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "01_spawn_standing.png");
    record(1, "Standing still at default spawn",
      s1.grounded && s1.speedMs < 0.25 && Math.abs(s1.groundClearance) < 0.05 && s1.mode === "idle" && s1.lod === 0,
      {
        chunk: s1.chunkId, lod: s1.lod, elev: Math.round(s1.absElev),
        slopeDeg: +s1.slopeDeg.toFixed(1), speedKmh: +s1.speedKmh.toFixed(2),
        groundClearance: +s1.groundClearance.toFixed(3), mode: s1.mode, surface: s1.surfaceType,
      }
    );

    // --- TEST 2: Accelerating downhill ---
    await keyDown(cdp, "KeyW");
    await sleep(2400);
    await keyUp(cdp, "KeyW");
    await sleep(2800);
    const s2 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "02_accelerating_downhill.png");
    record(2, "Accelerating downhill under gravity",
      s2.grounded && s2.speedKmh > 38 && s2.slopeDeg > 8 && s2.pos.y < s1.pos.y - 9.0,
      {
        speedKmh: +s2.speedKmh.toFixed(1), slopeDeg: +s2.slopeDeg.toFixed(1),
        dropM: +(s1.pos.y - s2.pos.y).toFixed(1), groundClearance: +s2.groundClearance.toFixed(3),
        mode: s2.mode, pos: [Math.round(s2.pos.x), Math.round(s2.pos.y), Math.round(s2.pos.z)],
      }
    );

    // --- TEST 3: Turning left & right (carving) ---
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1600);
    await keyUp(cdp, "KeyW");
    const s3Base = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyA");
    await sleep(850);
    const s3Left = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "03_carving_turn.png");
    await keyUp(cdp, "KeyA");
    await keyDown(cdp, "KeyD");
    await sleep(1500);
    const s3Right = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyD");
    const dLeft = wrapDegDelta(s3Base.headingDeg, s3Left.headingDeg);
    const dRight = wrapDegDelta(s3Left.headingDeg, s3Right.headingDeg);
    const velLeft = wrapDegDelta(s3Base.moveDirDeg, s3Left.moveDirDeg);
    const velRight = wrapDegDelta(s3Left.moveDirDeg, s3Right.moveDirDeg);
    record(3, "Turning left and right influences heading & velocity",
      dLeft > 20 && dRight < -25 && velLeft > 12 && velRight < -15 && s3Left.leanAngle < -0.1 && s3Right.leanAngle > 0.1,
      {
        dHeadingLeft: +dLeft.toFixed(1), dHeadingRight: +dRight.toFixed(1),
        dVelLeft: +velLeft.toFixed(1), dVelRight: +velRight.toFixed(1),
        leanLeft: +s3Left.leanAngle.toFixed(2), leanRight: +s3Right.leanAngle.toFixed(2),
        modeLeft: s3Left.mode, modeRight: s3Right.mode, speedRightKmh: +s3Right.speedKmh.toFixed(1),
      }
    );

    // --- TEST 4: Linking consecutive turns ---
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1500);
    await keyUp(cdp, "KeyW");
    const turnSpeeds = [];
    for (const [k, ms] of [["KeyA", 650], ["KeyD", 900], ["KeyA", 900], ["KeyD", 650]]) {
      await keyDown(cdp, k);
      await sleep(ms);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      turnSpeeds.push(+st.speedKmh.toFixed(1));
      if (k === "KeyA" && turnSpeeds.length === 3) {
        await shot(cdp, "04_linked_turns.png");
      }
      await keyUp(cdp, k);
    }
    const s4 = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(4, "Linking consecutive carving turns",
      s4.grounded && Number.isFinite(s4.speedKmh) && turnSpeeds.every((v) => v > 20),
      { turnSpeedsKmh: turnSpeeds, finalSpeedKmh: +s4.speedKmh.toFixed(1), chunk: s4.chunkId }
    );

    // --- TEST 5: Braking from high speed (progressive + snowplough) ---
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(2500);
    await keyUp(cdp, "KeyW");
    const s5Pre = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyS");
    await sleep(350);
    const s5Mid = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "05_braking_spray.png");
    await sleep(1900);
    const s5End = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyS");
    record(5, "Braking progressively from high speed & snowplough",
      s5Pre.speedKmh > 40 && s5Mid.speedKmh < s5Pre.speedKmh - 8 && s5Mid.speedKmh > 6 && s5End.speedKmh < 4 && (s5Mid.mode === "braking" || s5Mid.mode === "snowplough"),
      {
        preKmh: +s5Pre.speedKmh.toFixed(1), midKmh: +s5Mid.speedKmh.toFixed(1), endKmh: +s5End.speedKmh.toFixed(1),
        midMode: s5Mid.mode, midSpray: +s5Mid.sprayIntensity.toFixed(2), endMode: s5End.mode,
      }
    );

    // --- TEST 6: Traversing across a slope ---
    // Spawn on mid pitch facing ~75 deg east of fall line
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.7, -287.5, 1.48); true;`);
    await sleep(150);
    const s6Start = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(900);
    await keyUp(cdp, "KeyW");
    await sleep(1200);
    const s6End = await ev(cdp, `window.__CM_SKI__.getState()`);
    const dx6 = s6End.pos.x - s6Start.pos.x;
    const dz6 = s6End.pos.z - s6Start.pos.z;
    record(6, "Traversing across slope without sliding straight downhill",
      s6End.grounded && Math.abs(dx6) > Math.abs(dz6) * 0.9 && Math.abs(dx6) > 10 && Math.abs(s6End.slipDeg) < 28,
      {
        dxM: +dx6.toFixed(1), dzM: +dz6.toFixed(1), slipDeg: +s6End.slipDeg.toFixed(1),
        speedKmh: +s6End.speedKmh.toFixed(1), slopeDeg: +s6End.slopeDeg.toFixed(1),
      }
    );

    // --- TEST 7: Flatter terrain momentum retention ---
    // Flat bench at idx 136 (-132, -156) ~7 deg slope -> roll straight south across flat
    await ev(cdp, `window.__CM_SKI__.spawnAt(-134.7, -214.4, 0.05); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1800);
    await keyUp(cdp, "KeyW");
    const s7a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await sleep(1600);
    const s7b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(7, "Momentum retention across flatter terrain",
      s7b.grounded && s7b.speedKmh > 18,
      {
        preSlopeDeg: +s7a.slopeDeg.toFixed(1), preSpeedKmh: +s7a.speedKmh.toFixed(1),
        postSlopeDeg: +s7b.slopeDeg.toFixed(1), postSpeedKmh: +s7b.speedKmh.toFixed(1),
      }
    );

    // --- TEST 8: Leaving piste and skiing off-piste ---
    // Spawn on Piste Nationale (-148.7, -287.5) and ski West/East squarely off the red piste into off-piste snow
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.7, -287.5, -1.35); true;`);
    await sleep(150);
    const s8Start = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(3200);
    await keyUp(cdp, "KeyW");
    const s8End = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "06_offpiste_skiing.png");
    record(8, "Leaving groomed piste and skiing off-piste",
      s8End.grounded && s8Start.surfaceType.startsWith("groomed_") && !s8End.surfaceType.startsWith("groomed_") && s8End.speedKmh > 6,
      {
        startSurface: s8Start.surfaceType, endSurface: s8End.surfaceType,
        endSurfaceLabel: s8End.surfaceLabel, speedKmh: +s8End.speedKmh.toFixed(1),
        distM: +Math.hypot(s8End.pos.x - s8Start.pos.x, s8End.pos.z - s8Start.pos.z).toFixed(1),
      }
    );

    // --- TEST 9: Jumping, preventing double-jump, and landing ---
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(1800);
    await keyUp(cdp, "KeyW");
    await keyDown(cdp, "Space");
    await sleep(260);
    const s9Air1 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await shot(cdp, "07_jump_airborne.png");
    // Attempt accidental double-jump mid-air
    await keyUp(cdp, "Space");
    await sleep(80);
    await keyDown(cdp, "Space");
    await sleep(80);
    const s9Air2 = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "Space");
    // Wait for landing
    let s9Land = null;
    for (let i = 0; i < 30; i++) {
      await sleep(120);
      const st = await ev(cdp, `window.__CM_SKI__.getState()`);
      if (st.grounded) { s9Land = st; break; }
    }
    // Enable F3 dev telemetry overlay for screenshot 08
    await keyDown(cdp, "F3");
    await keyUp(cdp, "F3");
    await sleep(300);
    await shot(cdp, "08_landing_dev_telemetry.png");
    // Hide dev telemetry overlay again
    await keyDown(cdp, "F3");
    await keyUp(cdp, "F3");

    record(9, "Jumping, no double-jump mid-air, and reliable landing",
      !s9Air1.grounded && s9Air1.groundClearance > 0.35 && s9Air2.vel.y <= s9Air1.vel.y + 0.15 && Boolean(s9Land) && s9Land.grounded && Math.abs(s9Land.groundClearance) < 0.08,
      {
        air1ClearanceM: +s9Air1.groundClearance.toFixed(2), air1Vy: +s9Air1.vel.y.toFixed(2),
        air2Vy: +s9Air2.vel.y.toFixed(2), air1Mode: s9Air1.mode,
        landed: Boolean(s9Land), landClearanceM: s9Land ? +s9Land.groundClearance.toFixed(3) : null,
        landImpact: s9Land ? +s9Land.lastLandingImpact.toFixed(2) : null,
        landSpeedKmh: s9Land ? +s9Land.speedKmh.toFixed(1) : null,
      }
    );

    // --- TEST 10: Crossing chunk boundary (c_03_05 -> c_03_04 at z=0) ---
    await ev(cdp, `window.__CM_SKI__.spawnAt(-148.0, -24.0, -0.15); true;`);
    await sleep(250);
    const s10a = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyW");
    await sleep(3600);
    await keyUp(cdp, "KeyW");
    const s10b = await ev(cdp, `window.__CM_SKI__.getState()`);
    record(10, "Crossing terrain chunk boundary (c_03_05 -> c_03_04)",
      s10a.chunkId === "c_03_05" && s10b.chunkId === "c_03_04" && s10b.grounded && Math.abs(s10b.groundClearance) < 0.05 && s10b.lod === 0,
      {
        startChunk: s10a.chunkId, endChunk: s10b.chunkId,
        startZ: +s10a.pos.z.toFixed(1), endZ: +s10b.pos.z.toFixed(1),
        endLod: s10b.lod, groundClearance: +s10b.groundClearance.toFixed(3), speedKmh: +s10b.speedKmh.toFixed(1),
      }
    );

    // --- TEST 11: Collision zone boundary, blur focus loss, R reset, Map toggle & FPS ---
    // 11a: Scenery boundary check (cx=6->7 at x=3000, z=1500)
    await ev(cdp, `window.__CM_SKI__.spawnAt(2985.0, 1500.0, Math.PI / 2); true;`);
    await sleep(300);
    await keyDown(cdp, "KeyW");
    await sleep(2600);
    const s11Scen = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyW");

    // 11b: Focus loss clears held keys (use flat bench facing perpendicular to drop so gravity doesn't pull)
    await ev(cdp, `window.__CM_SKI__.spawnAt(-327.4, -381.2, 0.0); true;`);
    await sleep(200);
    await keyDown(cdp, "KeyW");
    await sleep(300);
    const s11PreBlur = await ev(cdp, `window.__CM_SKI__.getState()`);
    await ev(cdp, `window.dispatchEvent(new Event("blur")); true;`);
    await sleep(900);
    const s11Blur = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyUp(cdp, "KeyW");

    // 11c: R reset returns cleanly to spawn
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_steep"); true;`);
    await sleep(150);
    await keyDown(cdp, "KeyW");
    await sleep(1200);
    await keyUp(cdp, "KeyW");
    const s11PreR = await ev(cdp, `window.__CM_SKI__.getState()`);
    await keyDown(cdp, "KeyR");
    await keyUp(cdp, "KeyR");
    await sleep(250);
    const s11PostR = await ev(cdp, `window.__CM_SKI__.getState()`);

    // 11d: Map mode toggle roundtrip + Ski Mode FPS
    const mapOff = await ev(cdp, `window.__CM_SKI__.setEnabled(false); window.__CM_SKI__.isEnabled();`);
    await sleep(250);
    const skiOn = await ev(cdp, `window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.isEnabled();`);
    await ev(cdp, `window.__CM_SKI__.spawnPreset("nationale_start"); true;`);
    await sleep(500);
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

    record(11, "Scenery boundary, focus loss, R reset, mode toggle & FPS",
      s11Scen.collisionEnabled && s11Scen.pos.x < 3001 && s11Scen.boundaryBlocked &&
      s11PreBlur.mode === "accelerating" && s11Blur.mode !== "accelerating" &&
      Math.hypot(s11PostR.pos.x - (-148.7), s11PostR.pos.z - (-287.5)) < 0.5 && s11PostR.speedKmh < 5.0 &&
      !mapOff && skiOn && consoleErrors.length === 0,
      {
        sceneryBlocked: s11Scen.boundaryBlocked, sceneryStopX: +s11Scen.pos.x.toFixed(1), sceneryCol: s11Scen.collisionEnabled,
        preBlurMode: s11PreBlur.mode, preBlurKmh: +s11PreBlur.speedKmh.toFixed(2),
        blurMode: s11Blur.mode, blurFinalKmh: +s11Blur.speedKmh.toFixed(2),
        preResetDistM: +Math.hypot(s11PreR.pos.x - (-148.7), s11PreR.pos.z - (-287.5)).toFixed(1),
        postResetDistM: +Math.hypot(s11PostR.pos.x - (-148.7), s11PostR.pos.z - (-287.5)).toFixed(2),
        mapOff, skiOn, fpsInfo, calls: perf.render.calls, trisM: +(perf.render.triangles / 1e6).toFixed(2),
        lodCounts: perf.lodCounts, heapMB: perf.jsHeapMB,
        consoleErrors: consoleErrors.length,
      }
    );

    const passed = tests.filter((t) => t.pass).length;
    const summary = {
      capturedAt: new Date().toISOString(),
      passed,
      total: tests.length,
      consoleErrors,
      consoleWarnings,
      tests,
      perf: { fpsInfo, render: perf.render, lodCounts: perf.lodCounts, zoneStats: perf.zoneStats, jsHeapMB: perf.jsHeapMB },
    };
    fs.writeFileSync(path.join(OUT_DIR, "phase5_test_results.json"), JSON.stringify(summary, null, 2));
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
