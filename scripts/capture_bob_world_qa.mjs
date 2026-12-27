/**
 * Bob In-World Integration QA Harness.
 * Captures 6 consistent views BEFORE (Bob OFF) and AFTER (Bob ON) + performance comparison.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 5178, DBG = 9346;
const OUT = path.resolve("reports/bob_world_integration");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const VIEWS = [
  { name: "01_station_normal", pos: [332, 204, 520], target: [370, 174, 448] },
  { name: "02_station_closeup", pos: [360, 181, 446], target: [374.6, 178.4, 436.5] },
  { name: "03_tower_context", pos: [348, 178, 474], target: [370.3, 170.5, 452.5] },
  { name: "04_evergreens_context", pos: [396, 194, 504], target: [432, 170, 448] },
  { name: "05_hut_context", pos: [368, 158, 578], target: [388, 150.5, 554] },
  { name: "06_wider_overview", pos: [260, 290, 620], target: [382, 172, 465] },
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const vite = spawn("npx.cmd", ["vite", "--port", String(PORT), "--strictPort"], {
    cwd: path.resolve("viewer"),
    stdio: "ignore",
    shell: true,
  });
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch {}
    await sleep(300);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-bw-"));
  const edge = spawn(EDGE, [
    "--headless=new", `--remote-debugging-port=${DBG}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--disable-background-timer-throttling",
    "--no-first-run", `http://localhost:${PORT}/`,
  ], { stdio: "ignore" });

  try {
    let page;
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      try {
        const list = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();
        page = list.find((t) => t.url.includes(`:${PORT}/`));
        if (page) break;
      } catch {}
    }
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    let id = 1;
    const pend = new Map();
    const errs = [];
    await new Promise((res) => ws.addEventListener("open", res));
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data.toString());
      if (m.id && pend.has(m.id)) {
        const p = pend.get(m.id); pend.delete(m.id);
        m.error ? p.rej(m.error) : p.res(m.result);
      } else if (m.method === "Runtime.exceptionThrown") errs.push(m.params?.exceptionDetails?.text);
      else if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") errs.push((m.params.args || []).map((a) => a.value || a.description).join(" "));
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const i = id++; pend.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };

    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    for (let i = 0; i < 100; i++) {
      if (await ev("Boolean(window.__CM_PERF__ && window.__CM_BOB__ && window.__CM_NAV__ && document.getElementById('boot-screen')?.classList.contains('done'))")) break;
      await sleep(500);
    }
    await sleep(1200);
    // Hide floating HTML labels during close-up asset inspection for unobstructed views
    await ev("window.__CM_NAV__.setLabelsVisible(false); true;");

    const placements = await ev("window.__CM_BOB__.placements");
    const perfResults = [];

    for (const mode of ["after", "before"]) {
      const bobOn = mode === "after";
      await ev(`window.__CM_BOB__.setEnabled(${bobOn}); true;`);
      await sleep(400);
      for (const v of VIEWS) {
        await ev(`window.__CM_NAV__.setView(${JSON.stringify(v.pos)}, ${JSON.stringify(v.target)}); true;`);
        await sleep(1000);
        const shot = await send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(path.join(OUT, `${v.name}_${mode}.png`), Buffer.from(shot.data, "base64"));
        const p = await ev("window.__CM_PERF__()");
        perfResults.push({ mode, view: v.name, calls: p.render.calls, triangles: p.render.triangles, heapMB: p.jsHeapMB });
        console.log(`${mode.padEnd(6)} ${v.name.padEnd(22)} calls=${p.render.calls} tris=${(p.render.triangles / 1e6).toFixed(2)}M`);
      }
    }

    fs.writeFileSync(path.join(OUT, "bob_world_metrics.json"), JSON.stringify({
      capturedAt: new Date().toISOString(),
      consoleErrors: errs,
      placements,
      perfResults,
    }, null, 2));
    console.log("DONE ->", OUT, "ERRORS:", errs.length);
    ws.close();
  } finally {
    edge.kill();
    vite.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
