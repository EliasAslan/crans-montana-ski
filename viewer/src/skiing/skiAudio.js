/**
 * Procedural Web Audio synthesizer for Skiing Mode (zero external audio files).
 * - Continuous filtered snow hiss scaling with speed, edge angle, skid & surface
 * - Softer low-pass wind rush when airborne
 * - One-shot landing thump & tree brush thud
 * - Safe no-op in headless/restricted environments without throwing errors
 */

export function createSkiAudio() {
  let ctx = null;
  let noiseBuf = null;
  let mainFilter = null;
  let mainGain = null;
  let masterGain = null;
  let unlocked = false;
  let enabled = false;
  let muted = false;
  let currentGain = 0;
  let currentFreq = 700;

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      mainFilter = ctx.createBiquadFilter();
      mainFilter.type = "bandpass";
      mainFilter.Q.value = 0.7;
      mainFilter.frequency.value = 700;

      mainGain = ctx.createGain();
      mainGain.gain.value = 0;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 1;

      src.connect(mainFilter);
      mainFilter.connect(mainGain);
      mainGain.connect(masterGain);
      masterGain.connect(ctx.destination);
      src.start();
      unlocked = true;
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx.state === "suspended" && enabled && !muted && !document.hidden) {
      ctx.resume().catch(() => {});
    }
  }

  function playLandingThump(impact) {
    if (!ctx || !noiseBuf || !masterGain || muted || !enabled || ctx.state !== "running") return;
    try {
      const now = ctx.currentTime;
      const amt = Math.min(Math.max(impact / 12, 0.2), 1.0);

      // Low sine body thump
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
      og.gain.setValueAtTime(0.18 * amt, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(og);
      og.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.17);

      // Snow puff burst
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(520 + amt * 450, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.2 * amt, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(flt);
      flt.connect(ng);
      ng.connect(masterGain);
      src.start(now, Math.random(), 0.2);
    } catch {}
  }

  function playTreeThud(speed) {
    if (!ctx || !masterGain || muted || !enabled || ctx.state !== "running") return;
    try {
      const now = ctx.currentTime;
      const amt = Math.min(Math.max(speed / 12, 0.25), 1.0);
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
      og.gain.setValueAtTime(0.26 * amt, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(og);
      og.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.21);
    } catch {}
  }

  function syncMute() {
    if (!ctx || !masterGain) return;
    masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.04);
  }

  function setEnabled(val) {
    enabled = Boolean(val);
    if (!ctx) return;
    if (!enabled || document.hidden) {
      if (ctx.state === "running") ctx.suspend().catch(() => {});
    } else if (!muted && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  }

  function setMuted(val) {
    muted = Boolean(val);
    syncMute();
    if (ctx && enabled && !muted && !document.hidden && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  function handleVisibility() {
    if (!ctx) return;
    if (document.hidden) {
      if (ctx.state === "running") ctx.suspend().catch(() => {});
    } else if (enabled && !muted && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  }
  document.addEventListener("visibilitychange", handleVisibility);

  function update(state) {
    if (!enabled || muted) {
      currentGain = 0;
      return;
    }

    const v = Math.min(state.speedMs / 28, 1);
    const skidNorm = Math.min(state.skid / 10, 1);
    const edgeAbs = Math.abs(state.edge || 0);
    const targetGain = state.grounded
      ? v * 0.065 + skidNorm * 0.16 + Math.min(edgeAbs, 1.1) * v * 0.05
      : v * 0.045;
    const baseFreq = state.isOffPiste ? 560 : 760;
    const targetFreq = state.grounded
      ? baseFreq + skidNorm * 1450 + edgeAbs * 520 + v * 320
      : 340 + v * 280;

    currentGain = targetGain;
    currentFreq = targetFreq;

    if (!ctx || !mainGain || !mainFilter || ctx.state !== "running") return;
    const now = ctx.currentTime;
    mainGain.gain.setTargetAtTime(targetGain, now, 0.04);
    mainFilter.frequency.setTargetAtTime(targetFreq, now, 0.05);

    if (state.justLanded && state.lastLandingImpact > 1.5) {
      playLandingThump(state.lastLandingImpact);
    }
    if (state.justHitTree && state.lastTreeHitSpeed > 1.0) {
      playTreeThud(state.lastTreeHitSpeed);
    }
  }

  function getDiagnostics() {
    return {
      unlocked,
      enabled,
      muted,
      state: ctx ? ctx.state : "idle",
      targetGain: Number(currentGain.toFixed(3)),
      targetFreqHz: Math.round(currentFreq),
    };
  }

  return {
    unlock,
    setEnabled,
    setMuted,
    isMuted: () => muted,
    toggleMute,
    update,
    getDiagnostics,
    dispose() {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
