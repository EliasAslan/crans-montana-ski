/**
 * 7-view QA capture, perf snapshot & reversibility check for the 35 km² Crans-Montana prototype
 * (Overview, Plaine Morte, Bella Lui, Cry d'Er, Violettes, Aminona, Village).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const TARGET_URL = "http://localhost:5175/";
const OUT_DIR = "reports/north_expansion_qa";
const DEBUG_PORT = 9339;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchJson = async (url) => (await fetch(url)).json();

function createCdpClient(wsUrl) {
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
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function ev(cdp, expr) {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-north-"));
  const proc = spawn(EDGE_PATH, [
    "--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir}`,
    "--window-size=1280,800", "--use-gl=angle", "--use-angle=d3d11",
    "--enable-webgl", "--ignore-gpu-blocklist", "--no-first-run", TARGET_URL,
  ], { stdio: "ignore" });

  let cdp = null;
  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try { targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`); if (targets.some((t) => t.url.includes("5175"))) break; } catch {}
    }
    const page = targets.find((t) => t.url.includes("5175"));
    cdp = await createCdpClient(page.webSocketDebuggerUrl);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 80; i++) {
      if (await ev(cdp, `Boolean(window.__CM_PERF__ && window.__CM_PROTO__ && document.getElementById('boot-screen')?.classList.contains('done'))`)) break;
      await sleep(500);
    }
    await sleep(1200);

    const capture = async (key, name) => {
      if (key) {
        await ev(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}' })); true;`);
        await sleep(1600);
      }
      const r = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
      const p = await ev(cdp, `window.__CM_PERF__()`);
      console.log(name, JSON.stringify({ calls: p.render.calls, triangles: p.render.triangles, forestStats: p.forestStats, jsHeapMB: p.jsHeapMB }));
      return { view: name, calls: p.render.calls, triangles: p.render.triangles, forestStats: p.forestStats, jsHeapMB: p.jsHeapMB };
    };

    const stats = [];
    stats.push(await capture("1", "01_overview_35km2.png"));
    stats.push(await capture("2", "02_plaine_morte.png"));
    stats.push(await capture("3", "03_bella_lui.png"));
    stats.push(await capture("4", "04_cry_der.png"));
    stats.push(await capture("5", "05_violettes.png"));
    stats.push(await capture("6", "06_aminona.png"));
    stats.push(await capture("7", "07_village.png"));

    // Verify reversible toggle: OFF -> ON
    const toggleOff = await ev(cdp, `window.__CM_PROTO__.setEnabled(false); window.__CM_PROTO__.isEnabled();`);
    await sleep(250);
    const toggleOn = await ev(cdp, `window.__CM_PROTO__.setEnabled(true); window.__CM_PROTO__.isEnabled();`);
    const protoInfo = await ev(cdp, `window.__CM_PROTO__.counts`);
    fs.writeFileSync(path.join(OUT_DIR, "north_expansion_perf.json"), JSON.stringify({ protoCounts: protoInfo, toggleCheck: { toggleOff, toggleOn }, stats }, null, 2));
    console.log("PROTO_COUNTS:", JSON.stringify(protoInfo), "TOGGLE:", { toggleOff, toggleOn });
  } finally {
    cdp?.close();
    proc.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
