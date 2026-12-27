import { SKI_SPAWNS } from "./skiConfig.js";

/**
 * Unobtrusive dev-only telemetry & physics tuning overlay.
 * Hidden by default in normal gameplay; toggle with F3 / ` or ?debug=1.
 */

const TUNING_SLIDERS = [
  { key: "gravity", label: "Gravity", min: 6, max: 20, step: 0.4 },
  { key: "sidecutRadius", label: "Sidecut radius (m)", min: 10, max: 38, step: 1 },
  { key: "edgeGripMaxLatAccel", label: "Edge grip max G", min: 10, max: 36, step: 1 },
  { key: "carveSpeedLossCoeff", label: "Carve speed loss", min: 0.0, max: 1.2, step: 0.04 },
  { key: "brakeDecel", label: "Brake decel", min: 4.0, max: 22.0, step: 0.5 },
  { key: "jumpMinSpeed", label: "Jump base pop", min: 3.0, max: 9.0, step: 0.2 },
  { key: "jumpLoadBonus", label: "Jump charge bonus", min: 0.5, max: 5.0, step: 0.2 },
  { key: "baseGlideFriction", label: "Glide friction", min: 0.01, max: 0.12, step: 0.002 },
  { key: "airDragCoeff", label: "Air drag", min: 0.002, max: 0.018, step: 0.0005 },
];

export function createSkiDebugOverlay({ config, onSpawnSelect }) {
  const el = document.createElement("aside");
  el.id = "ski-debug-overlay";
  el.className = "chrome mono";
  el.setAttribute("aria-label", "Ski physics telemetry");
  el.style.cssText = [
    "position:fixed",
    "top:68px",
    "right:16px",
    "width:300px",
    "padding:12px 14px",
    "border-radius:12px",
    "z-index:15",
    "font-size:12px",
    "line-height:1.45",
    "color:#dce3ec",
    "display:none",
    "max-height:calc(100vh - 100px)",
    "overflow-y:auto",
  ].join(";");

  const spawnOptions = Object.values(SKI_SPAWNS)
    .map((s) => `<option value="${s.id}">${s.label}</option>`)
    .join("");

  const sliderRows = TUNING_SLIDERS.map(
    (s) => `
      <label style="display:block;margin-top:6px;">
        <div style="display:flex;justify-content:space-between;color:#9aa5b4;">
          <span>${s.label}</span>
          <span id="skidbg-val-${s.key}" style="color:#f2f4f7;">${config.physics[s.key]}</span>
        </div>
        <input id="skidbg-in-${s.key}" type="range" min="${s.min}" max="${s.max}" step="${s.step}"
          value="${config.physics[s.key]}"
          style="width:100%;height:14px;margin:2px 0 0 0;accent-color:#e04848;cursor:pointer;" />
      </label>`
  ).join("");

  el.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.1);">
      <span style="font-weight:600;color:#f2f4f7;letter-spacing:0.02em;">SKI DEV TELEMETRY</span>
      <span style="color:#9aa5b4;font-size:12px;">F3 / \`</span>
    </div>
    <div style="display:grid;grid-template-columns:92px 1fr;gap:3px 8px;">
      <span style="color:#9aa5b4;">Speed</span><span id="skidbg-speed" style="text-align:right;color:#f2f4f7;">0.0 km/h</span>
      <span style="color:#9aa5b4;">State</span><span id="skidbg-ground" style="text-align:right;">grounded</span>
      <span style="color:#9aa5b4;">Mode</span><span id="skidbg-mode" style="text-align:right;color:#74b4fa;">idle</span>
      <span style="color:#9aa5b4;">Edge / Skid</span><span id="skidbg-edge" style="text-align:right;">0° · 0.0 m/s</span>
      <span style="color:#9aa5b4;">Jump / Land</span><span id="skidbg-jump" style="text-align:right;">0% · clean</span>
      <span style="color:#9aa5b4;">Slope</span><span id="skidbg-slope" style="text-align:right;">0.0°</span>
      <span style="color:#9aa5b4;">Direction</span><span id="skidbg-dir" style="text-align:right;">0° (slip 0°)</span>
      <span style="color:#9aa5b4;">Surface</span><span id="skidbg-surf" style="text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">—</span>
      <span style="color:#9aa5b4;">Tracks / Hits</span><span id="skidbg-tracks" style="text-align:right;">0 q · 0 hits</span>
      <span style="color:#9aa5b4;">Camera</span><span id="skidbg-cam" style="text-align:right;">Default Chase · 5.0 m</span>
      <span style="color:#9aa5b4;">Chunk</span><span id="skidbg-chunk" style="text-align:right;">—</span>
      <span style="color:#9aa5b4;">Elevation</span><span id="skidbg-elev" style="text-align:right;">—</span>
    </div>
    <div style="margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);">
      <div style="color:#9aa5b4;margin-bottom:4px;">Spawn</div>
      <select id="skidbg-spawn" style="width:100%;height:28px;border-radius:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:#f2f4f7;font-size:12px;padding:0 6px;">
        ${spawnOptions}
      </select>
    </div>
    <details style="margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);">
      <summary style="cursor:pointer;color:#c5cdd8;font-weight:500;user-select:none;">Physics tuning</summary>
      <div style="margin-top:4px;">
        ${sliderRows}
        <button id="skidbg-reset" type="button" style="margin-top:8px;width:100%;height:28px;border-radius:6px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);color:#dce3ec;font-size:12px;">Reset defaults</button>
      </div>
    </details>
  `;

  document.body.appendChild(el);

  const refs = {
    speed: el.querySelector("#skidbg-speed"),
    ground: el.querySelector("#skidbg-ground"),
    mode: el.querySelector("#skidbg-mode"),
    edge: el.querySelector("#skidbg-edge"),
    jump: el.querySelector("#skidbg-jump"),
    slope: el.querySelector("#skidbg-slope"),
    dir: el.querySelector("#skidbg-dir"),
    surf: el.querySelector("#skidbg-surf"),
    tracks: el.querySelector("#skidbg-tracks"),
    cam: el.querySelector("#skidbg-cam"),
    chunk: el.querySelector("#skidbg-chunk"),
    elev: el.querySelector("#skidbg-elev"),
    spawn: el.querySelector("#skidbg-spawn"),
    reset: el.querySelector("#skidbg-reset"),
  };

  refs.spawn.addEventListener("change", () => {
    const id = refs.spawn.value;
    refs.spawn.blur();
    onSpawnSelect?.(id);
  });

  function syncSlidersFromConfig() {
    for (const s of TUNING_SLIDERS) {
      const inp = el.querySelector(`#skidbg-in-${s.key}`);
      const val = el.querySelector(`#skidbg-val-${s.key}`);
      if (inp) inp.value = String(config.physics[s.key]);
      if (val) val.textContent = String(config.physics[s.key]);
    }
  }

  for (const s of TUNING_SLIDERS) {
    const inp = el.querySelector(`#skidbg-in-${s.key}`);
    const val = el.querySelector(`#skidbg-val-${s.key}`);
    inp?.addEventListener("input", () => {
      const num = Number(inp.value);
      config.physics[s.key] = num;
      if (val) val.textContent = String(num);
    });
    inp?.addEventListener("change", () => inp.blur());
  }

  refs.reset.addEventListener("click", () => {
    config.resetPhysics();
    syncSlidersFromConfig();
    refs.reset.blur();
  });

  let visible = false;
  let lastUpdateMs = 0;

  return {
    setVisible(val) {
      visible = Boolean(val);
      el.style.display = visible ? "block" : "none";
      if (visible) syncSlidersFromConfig();
    },
    isVisible: () => visible,
    toggle() {
      this.setVisible(!visible);
    },
    setSpawnValue(id) {
      if (refs.spawn && id) refs.spawn.value = id;
    },
    update(state, extras = null) {
      if (!visible) return;
      const now = performance.now();
      if (now - lastUpdateMs < 66) return;
      lastUpdateMs = now;

      refs.speed.textContent = `${state.speedKmh.toFixed(1)} km/h (${state.speedMs.toFixed(1)} m/s)`;
      refs.ground.textContent = state.grounded
        ? (state.lastLandingImpact > 0.5 && state.landingTimer > 0 ? `grounded (imp ${state.lastLandingImpact.toFixed(1)})` : "grounded")
        : `airborne (${state.airTime.toFixed(2)} s, +${state.groundClearance.toFixed(1)} m)`;
      refs.ground.style.color = state.grounded ? "#86efac" : "#fbbf24";
      refs.mode.textContent = state.mode;
      refs.edge.textContent = `${Math.round((state.edge || 0) * 57.3)}° · ${(state.skid || 0).toFixed(1)} m/s`;
      refs.jump.textContent = `${Math.round((state.jumpLoad || 0) * 100)}% · ${state.landingQuality || "clean"}`;
      refs.slope.textContent = `${state.slopeDeg.toFixed(1)}°`;
      refs.dir.textContent = `${Math.round(state.moveDirDeg)}° (slip ${Math.round(state.slipDeg)}°)`;
      refs.surf.textContent = state.surfaceLabel;
      const tq = extras?.trackQuads ?? 0;
      refs.tracks.textContent = `${tq} q · ${state.treeHitCount || 0} hits`;
      if (refs.cam && extras?.camera) {
        const c = extras.camera;
        const fl = c.freeLookActive ? " [FL]" : c.freeLookBlend > 0.02 ? " [RT]" : "";
        refs.cam.textContent = `${c.presetLabel} · ${c.effectiveDist.toFixed(1)} m${fl}`;
      }
      refs.chunk.textContent = `${state.chunkId} L${state.lod} ${state.zone}`;
      refs.elev.textContent = `${Math.round(state.absElev).toLocaleString()} m`;
    },
  };
}
