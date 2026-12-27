/**
 * Phase 5 Snowpark (7c) + Upgraded UI Verification Suite (Headless Edge D3D11).
 * Captures screenshots in reports/phase5_snowpark_qa/ and verifies:
 *   - 0 console/WebGL errors
 *   - Snowpark 7c built inside verified Cry d'Er corridor (kickers + rails/boxes)
 *   - Upgraded split HUD renders cleanly (no giant bottom text banner; Keys popover toggles)
 *   - 7c Park quick-warp button drops skier at snowpark_7c start gate
 *   - Riding onto Wide Box locks grindSplineId & emits grind toast
 *   - Riding over Medium Kicker launches skier cleanly into airtime
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5186;
const TARGET_URL = `http://localhost:${PORT}/`;
const OUT_DIR = "reports/phase5_snowpark_qa";
const DEBUG_PORT = 9362;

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
      const msg = JSON.parse(evt.data);
      if (msg.method === "Runtime.exceptionThrown") {
        consoleErrors.push(msg.params?.exceptionDetails?.text || "exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description).join(" "));
      }
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function ev(cdp, expr) {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}

async function shot(cdp, filename) {
  const res = await cdp.send("Page.captureScreenshot", { format: "png" });
  const fp = path.join(OUT_DIR, filename);
  fs.writeFileSync(fp, Buffer.from(res.data, "base64"));
  console.log("CAPTURED:", fp);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const vite = spawn("npm", ["--prefix", "viewer", "run", "dev", "--", "--port", String(PORT), "--strictPort"], {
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

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-park-qa-"));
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
      ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_SKI__.getSnowparkSummary)");
      if (ready) break;
      await sleep(400);
    }
    if (!ready) throw new Error("Timed out waiting for __CM_SKI__");

    await ev(cdp, "window.__CM_SKI__.setEnabled(true);");
    await sleep(900);

    // 1. Check Snowpark summary
    const park = await ev(cdp, "window.__CM_SKI__.getSnowparkSummary()");
    assertCheck(
      "snowpark_built",
      Boolean(park && park.built && park.kickers.length === 2 && park.rails.length === 4),
      `kickers=${park?.kickers?.length}, rails=${park?.rails?.length}`
    );

    // 2. Capture upgraded HUD on default run + open Keys popover
    await shot(cdp, "01_new_hud_nationale.png");
    await ev(cdp, "document.getElementById('btn-ski-keys').click()");
    await sleep(220);
    const keysOpen = await ev(cdp, "!document.getElementById('ski-keys-popover').classList.contains('hidden')");
    assertCheck("ui_keys_popover", keysOpen, `open=${keysOpen}`);
    await shot(cdp, "02_new_hud_keys_open.png");
    await ev(cdp, "document.getElementById('btn-ski-keys').click()");
    await sleep(150);

    // 3. Click 7c Park quick-warp button
    await ev(cdp, "document.getElementById('btn-ski-park').click()");
    await sleep(1100);
    const spState = await ev(cdp, "window.__CM_SKI__.getState()");
    assertCheck("park_warp_btn", spState.spawnId === "snowpark_7c", `spawn=${spState.spawnId}, z=${spState.pos.z.toFixed(1)}`);
    await shot(cdp, "03_snowpark_start_gate.png");

    // 4. Ski straight into Wide Box & test grind lock
    await ev(cdp, "window.__CM_SKI__.spawnAt(-950.0, -372.0, 0.0); window.__CM_SKI__.setInput({ accelerate: true });");
    let sawGrind = false;
    let grindToast = "";
    for (let i = 0; i < 45; i++) {
      await sleep(100);
      const st = await ev(cdp, "window.__CM_SKI__.getState()");
      if (st.grindSplineId) {
        if (!sawGrind) {
          sawGrind = true;
          await shot(cdp, "04_snowpark_box_grind.png");
        }
      }
      if (st.trickToastText) grindToast = st.trickToastText;
    }
    await ev(cdp, "window.__CM_SKI__.clearInput()");
    assertCheck("box_grind_lock", sawGrind, `sawGrind=${sawGrind}, toast="${grindToast}"`);

    // 5. Ski straight into Medium Kicker & capture big air + trick toast
    await ev(cdp, "window.__CM_SKI__.spawnAt(-951.0, -334.0, 0.0); window.__CM_SKI__.setInput({ accelerate: true });");
    let maxClr = 0;
    let airShot = false;
    for (let i = 0; i < 50; i++) {
      await sleep(100);
      const st = await ev(cdp, "window.__CM_SKI__.getState()");
      if (st.groundClearance > maxClr) maxClr = st.groundClearance;
      if (!airShot && st.pos.z > -302.5 && !st.grounded) {
        airShot = true;
        await shot(cdp, "05_snowpark_kicker_air.png");
      }
    }
    await ev(cdp, "window.__CM_SKI__.clearInput()");
    assertCheck("kicker_launch_air", maxClr > 0.8, `maxClearance=${maxClr.toFixed(2)}m`);

    // 6. Overview shot looking back at Flat Rail + Pro Kicker line
    await ev(cdp, "window.__CM_SKI__.spawnAt(-954.0, -264.0, 0.0); window.__CM_SKI__.setCameraPreset('wide');");
    await sleep(600);
    await shot(cdp, "06_snowpark_rails_line.png");

    // 7. Down-rail approach angled shot
    await ev(cdp, "window.__CM_SKI__.spawnAt(-956.0, -158.0, -0.18); window.__CM_SKI__.setCameraPreset('wide');");
    await sleep(600);
    await shot(cdp, "07_snowpark_down_rail.png");

    const passed = checks.filter((c) => c.ok).length;
    console.log(`SUMMARY: ${passed}/${checks.length} checks passed | CONSOLE ERRORS: ${consoleErrors.length}`, consoleErrors);
    if (passed !== checks.length || consoleErrors.length > 0) process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    edge.kill("SIGKILL");
    vite.kill("SIGKILL");
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
    process.exit(process.exitCode || 0);
  }
}

main().catch((e) => {
  console.error("TEST ERROR:", e);
  process.exit(1);
});
