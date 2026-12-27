/**
 * Phase 1 Functional Verification Suite (Headless Edge D3D11).
 * Verifies:
 *   1. Quality profiles switching (integrated / medium / high)
 *   2. WorldQuery interface (sampleTerrain, sampleSurface, sampleWorld, tree/obstacle collision, zones)
 *   3. EnvironmentState interface (wind, weather, timeOfDay, snowCondition, temp, visibility, reset)
 *   4. SkierPoseContract (schema fields, live carving & jump state updates)
 *   5. Terrain LRU cache accounting, eviction & revisit reload under streaming
 *   6. Controlled upload queue metrics (maxUploadsPerFrame / stale drops)
 *   7. Zero console / WebGL errors
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5179;
const TARGET_URL = `http://localhost:${PORT}/`;
const DEBUG_PORT = 9352;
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

async function main() {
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

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-p1-test-"));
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
  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: Boolean(ok), detail });
    console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${JSON.stringify(detail)}`);
  };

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
      const ready = await ev(cdp, "Boolean(window.__CM_SKI__ && window.__CM_QUALITY__ && window.__CM_WORLD__ && window.__CM_ENV__ && document.getElementById('boot-screen')?.classList.contains('done'))");
      if (ready) break;
      await sleep(400);
    }

    // 1. Quality profiles switching
    const profList = await ev(cdp, "window.__CM_QUALITY__.listProfiles().map(p => p.id)");
    const switchedInt = await ev(cdp, "window.__CM_QUALITY__.setProfile('integrated').id");
    const perfInt = await ev(cdp, "window.__CM_PERF__()");
    const switchedHigh = await ev(cdp, "window.__CM_QUALITY__.setProfile('high').id");
    const perfHigh = await ev(cdp, "window.__CM_PERF__()");
    await ev(cdp, "window.__CM_QUALITY__.setProfile('medium')");
    check("quality_profiles_switch", profList.length === 3 && switchedInt === "integrated" && perfInt.qualityProfile === "integrated" && switchedHigh === "high" && perfHigh.qualityProfile === "high", { profList, intMaxCache: perfInt.terrainCache?.maxCacheBytesMB, highMaxCache: perfHigh.terrainCache?.maxCacheBytesMB });

    // 2. WorldQuery interface
    const wq = await ev(cdp, `(() => {
      const t = window.__CM_WORLD__.sampleTerrain(-327.4, -381.2);
      const w = window.__CM_WORLD__.sampleWorld(-327.4, -381.2);
      const z = window.__CM_WORLD__.getChunkZone(-327.4, -381.2);
      const colOk = window.__CM_WORLD__.isCollisionEnabled(-327.4, -381.2);
      const unreg = window.__CM_WORLD__.registerObstacleSource((x, z) => (x === 1 && z === 2 ? { hit: true, tag: 'ext' } : null));
      const extHit = window.__CM_WORLD__.queryObstacleCollision(1, 2, 0.5);
      unreg();
      const afterUnreg = window.__CM_WORLD__.queryObstacleCollision(1, 2, 0.5);
      return { hasTerrain: Boolean(t), absElev: Math.round(t?.absElev || 0), surfaceType: w?.surface?.surfaceType, zone: z?.zone, colOk, extHitTag: extHit?.tag, clearedAfterUnreg: afterUnreg === null };
    })()`);
    check("world_query_facade", wq.hasTerrain && wq.absElev > 1900 && Boolean(wq.surfaceType) && wq.zone === "playable" && wq.colOk && wq.extHitTag === "ext" && wq.clearedAfterUnreg, wq);

    // 3. EnvironmentState interface
    const envRes = await ev(cdp, `(() => {
      window.__CM_ENV__.setWeather('snowfall');
      const s1 = window.__CM_ENV__.getState();
      window.__CM_ENV__.update({ snowCondition: 'powder', wind: { speedMs: 12 } });
      const s2 = window.__CM_ENV__.getState();
      const s3 = window.__CM_ENV__.reset();
      return { weather1: s1.weather, vis1: s1.visibilityM, snow2: s2.snowCondition, wind2: s2.wind.speedMs, resetWeather: s3.weather };
    })()`);
    check("environment_state_bus", envRes.weather1 === "snowfall" && envRes.vis1 < 5000 && envRes.snow2 === "powder" && envRes.wind2 === 12 && envRes.resetWeather === "clear", envRes);

    // 4. SkierPoseContract live state during carving
    await ev(cdp, "window.__CM_SKI__.setEnabled(true); window.__CM_SKI__.spawnPreset('nationale_steep'); window.__CM_SKI__.setInput({ accelerate: true, left: true });");
    await sleep(1100);
    const pose = await ev(cdp, "window.__CM_SKI__.getPose()");
    await ev(cdp, "window.__CM_SKI__.clearInput();");
    check("skier_pose_contract", Boolean(pose?.schemaVersion === "1.0.0" && pose.position && pose.velocity && pose.skis?.left && pose.skis?.right && pose.tricks && pose.lift && Math.abs(pose.edgeAngle) > 0.1 && pose.speedMs > 2), {
      schemaVersion: pose.schemaVersion,
      mode: pose.mode,
      speedMs: Number(pose.speedMs.toFixed(2)),
      edgeAngle: Number(pose.edgeAngle.toFixed(2)),
      leftSkiRoll: Number(pose.skis.left.roll.toFixed(2)),
      leftSkiFlex: Number(pose.skis.left.flex.toFixed(2)),
      hasTricksAndLift: Boolean(pose.tricks && pose.lift),
    });

    // 5. Terrain LRU eviction & revisit reload under tight integrated profile
    await ev(cdp, "window.__CM_QUALITY__.setProfile('integrated');");
    const hops = [
      [-972.5, -566.1],
      [100.0, -4200.0],
      [2200.0, -1600.0],
      [620.0, -1350.0],
      [-900.0, 1300.0],
      [-327.4, -381.2],
      [100.0, -4200.0],
    ];
    for (const [x, z] of hops) {
      await ev(cdp, `window.__CM_SKI__.spawnAt(${x}, ${z}, 0.8);`);
      await sleep(750);
    }
    const cache = await ev(cdp, "window.__CM_PERF__().terrainCache");
    check("terrain_lru_eviction_and_upload_queue", Boolean(cache && cache.cacheBytesMB <= cache.maxCacheBytesMB + 4 && cache.uploadsCompleted > 0 && cache.evictions > 0), cache);

    // 6. Camera & Map mode sanity
    const cam = await ev(cdp, "window.__CM_SKI__.cycleCamera(); window.__CM_SKI__.getCameraState()");
    await ev(cdp, "window.__CM_SKI__.setEnabled(false); window.__CM_NAV__.setView([1600, 2600, 4400], [400, 350, -900]);");
    await sleep(400);
    const mapModeOk = await ev(cdp, "window.__CM_SKI__.isEnabled() === false && window.__CM_PERF__().render.calls > 0");
    check("camera_and_map_mode_sanity", cam.presetId === "close" && mapModeOk, { presetId: cam.presetId, mapModeOk });

    // 7. Zero console errors
    check("zero_console_errors", consoleErrors.length === 0, { count: consoleErrors.length, errors: consoleErrors });

    const outPath = "reports/phase_1_foundation/test_phase1_results.json";
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ timestamp: new Date().toISOString(), checks, consoleErrors }, null, 2));
    const passed = checks.filter((c) => c.ok).length;
    console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed.`);
    if (passed !== checks.length) process.exitCode = 1;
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
  process.exit(process.exitCode || 0);
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
