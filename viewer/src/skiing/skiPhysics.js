/**
 * Fixed-Timestep Skiing Physics Engine (zero Three.js rendering dependencies).
 *
 * Upgraded in-place with strongest dynamics from the Crans-Montana Descent reference:
 * - Progressive asymmetric edge-angle build / switch / release
 * - Sidecut-radius carving limited by lateral snow edge grip
 * - Energy-conserving rail carve redirection + skid tracking
 * - High-speed hockey stop pivoting sideways vs. low-speed snowplough
 * - Hold-to-load / release-to-pop jumping + ballistic crest launch + air pitch control
 * - Spatial-hash forest tree trunk collision & smooth recovery
 *
 * World coordinate conventions (config/world_coords.json):
 * - Right-handed Y-up: +X = East, +Y = Up, +Z = South
 * - heading = 0 faces +Z (South); Left (steer=-1) increases heading toward +X (East);
 *   Right (steer=+1) decreases heading toward -X (West).
 */

const TWO_PI = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function toward(v, target, maxDelta) {
  return v < target ? Math.min(target, v + maxDelta) : Math.max(target, v - maxDelta);
}

function wrapAngle(a) {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

function normalize3(x, y, z, out) {
  const len = Math.hypot(x, y, z);
  if (len > 1e-6) {
    out.x = x / len;
    out.y = y / len;
    out.z = z / len;
  } else {
    out.x = 0;
    out.y = 1;
    out.z = 0;
  }
  return out;
}

export function createSkiPhysics({ config, sampleTerrain, sampleSurface, queryTreeCollision = null, snowpark = null }) {
  const cfg = config.physics;

  let accumulator = 0;
  let lastSpawn = { x: 0, z: 0, heading: 0 };
  let boundaryBlockTimer = 0;
  let railCooldownTimer = 0;
  let lastRail = null;
  let wasOnKickerLip = false;
  let lastLipVy = 0;

  // Preallocated scratch objects (zero per-step allocations)
  const sampleTmp = {
    y: 0, absElev: 1500, slopeDeg: 0,
    nx: 0, ny: 1, nz: 0,
    chunkId: "", lod: 0, zone: "playable", collisionEnabled: true,
  };
  const nextSampleTmp = { ...sampleTmp };
  const slideXTmp = { ...sampleTmp };
  const slideZTmp = { ...sampleTmp };
  const treeHitTmp = { hit: false, x: 0, y: 0, z: 0, radius: 0, dx: 0, dz: 0, dist: 0, overlap: 0 };
  const railHitTmp = {
    hit: false, id: "", label: "", kind: "rail", t: 0, length: 0,
    x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0,
    rx: 0, ry: 0, rz: 0, dirX: 0, dirY: 0, dirZ: 1, width: 0.14,
  };
  const activeRailTmp = { ...railHitTmp };
  const skiFwd = { x: 0, y: 0, z: 1 };
  const skiRight = { x: -1, y: 0, z: 0 };
  const launchDir = { x: 0, y: 1, z: 0 };

  function sampleCombinedTerrain(x, z, out) {
    const s = sampleTerrain(x, z, out);
    if (!s || !snowpark) return s;
    const pk = snowpark.sampleParkHeight(x, z, s);
    if (pk) {
      s.y = pk.y;
      s.nx = pk.nx;
      s.ny = pk.ny;
      s.nz = pk.nz;
      s.slopeDeg = Math.acos(clamp(pk.ny, -1, 1)) * RAD_TO_DEG;
      s.isParkKicker = true;
      s.isLipZone = Boolean(pk.isLipZone);
      s.parkFeatureId = pk.featureId;
    } else {
      s.isParkKicker = false;
      s.isLipZone = false;
      s.parkFeatureId = null;
    }
    return s;
  }

  const state = {
    pos: { x: 0, y: 0, z: 0 },
    prevPos: { x: 0, y: 0, z: 0 },
    renderPos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },

    heading: 0,
    prevHeading: 0,
    renderHeading: 0,

    steerSmoothed: 0,
    edge: 0,           // -maxEdgeAngle (Left) .. +maxEdgeAngle (Right)
    edgeRate: 0,       // |d(edge)/dt| for unweighting rise animation
    skid: 0,           // lateral skid speed m/s
    brakeFactor: 0,    // smooth 0..1 brake engagement
    brakeSide: 1,      // +/-1 hockey stop yaw direction
    leanAngle: 0,      // compatibility mirror for lean telemetry
    crouchAmount: 0.14,
    snowploughFactor: 0,

    grounded: true,
    airTime: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    jumpCooldownTimer: 0,
    jumpLoad: 0,       // 0..1 hold-to-load leg compression
    jumpArmed: false,
    airPitch: 0,
    airPitchVel: 0,
    landingTimer: 0,
    lastLandingImpact: 0,
    landingQuality: "clean", // "clean" | "heavy" | "rough"
    justLanded: false,
    justJumped: false,
    lastFrameLanded: false,
    lastFrameJumped: false,

    stunTimer: 0,
    treeHitCount: 0,
    justHitTree: false,
    lastFrameHitTree: false,
    lastTreeHitSpeed: 0,

    // Phase 4 freestyle state
    isSwitch: false,
    switchBlend: 0,
    butterPitch: 0,
    airSpinDeg: 0,
    airSpinVel: 0,
    airFlipDeg: 0,
    airFlipVel: 0,
    activeGrab: null,
    grabBlend: 0,
    lastTrickLabel: "",
    trickLabelTimer: 0,
    lastAirGrab: null,
    justWipedOut: false,
    lastFrameWipedOut: false,

    // Phase 5 Snowpark rail/box grind state
    grindSplineId: null,
    grindLabel: "",
    grindBalance: 0,
    grindDistM: 0,
    lastGrindSpeed: 0,
    trickToastText: "",
    trickToastKind: "clean",
    trickToastTimer: 0,

    mode: "idle",
    gripLabel: "Idle",
    slopeDeg: 0,
    absElev: 1500,
    normal: { x: 0, y: 1, z: 0 },
    groundY: 0,
    groundClearance: 0,
    chunkId: "",
    lod: 0,
    zone: "playable",
    collisionEnabled: true,
    boundaryBlocked: false,

    surfaceType: "groomed_red",
    surfaceLabel: "Groomed corduroy (Red)",
    surfaceEdgeGrip: 0.9,
    surfaceGlideFriction: 0.032,
    isOffPiste: false,

    speedMs: 0,
    speedKmh: 0,
    horizSpeedMs: 0,
    moveDirDeg: 0,
    headingDeg: 0,
    slipDeg: 0,
    sprayIntensity: 0,
    spraySide: 0,
    lastSubsteps: 0,
  };

  function applySurfaceFromSample(x, z, s) {
    state.groundY = s.y;
    state.absElev = s.absElev;
    state.slopeDeg = s.slopeDeg;
    state.normal.x = s.nx;
    state.normal.y = s.ny;
    state.normal.z = s.nz;
    state.chunkId = s.chunkId;
    state.lod = s.lod;
    state.zone = s.zone;
    state.collisionEnabled = s.collisionEnabled;

    if (sampleSurface) {
      const surf = sampleSurface(x, z, s);
      if (surf) {
        state.surfaceType = surf.surfaceType;
        state.surfaceLabel = surf.label;
        state.surfaceEdgeGrip = surf.edgeGrip;
        state.surfaceGlideFriction = surf.glideFriction;
        state.isOffPiste =
          !surf.surfaceType.startsWith("groomed_") && surf.surfaceType !== "lift_plaza";
        return;
      }
    }
    state.surfaceType = "offpiste_snow";
    state.surfaceLabel = "Snow";
    state.surfaceEdgeGrip = 0.8;
    state.surfaceGlideFriction = 0.045;
    state.isOffPiste = true;
  }

  function updateDerivedTelemetry(input) {
    const vx = state.vel.x;
    const vy = state.vel.y;
    const vz = state.vel.z;
    const horizSpeed = Math.hypot(vx, vz);
    const speed = Math.hypot(vx, vy, vz);

    state.speedMs = speed;
    state.speedKmh = speed * 3.6;
    state.horizSpeedMs = horizSpeed;
    state.groundClearance = state.pos.y - state.groundY;

    const hDeg = ((state.heading * RAD_TO_DEG) % 360 + 360) % 360;
    state.headingDeg = hDeg;
    if (horizSpeed > 0.25) {
      const moveYaw = Math.atan2(vx, vz);
      state.moveDirDeg = ((moveYaw * RAD_TO_DEG) % 360 + 360) % 360;
      state.slipDeg = wrapAngle(moveYaw - state.heading) * RAD_TO_DEG;
    } else {
      state.moveDirDeg = hDeg;
      state.slipDeg = 0;
    }

    // Snow spray feedback intensity & outward side
    if (!state.grounded) {
      state.sprayIntensity = 0;
      state.spraySide = 0;
    } else if (state.brakeFactor > 0.25 && horizSpeed > 1.8) {
      state.sprayIntensity = clamp((horizSpeed - 1.2) / 12.0 + state.skid * 0.06, 0.35, 1.0);
      state.spraySide = state.brakeSide;
    } else if (Math.abs(state.edge) > 0.14 && horizSpeed > 3.5) {
      const carveAmt = clamp(Math.abs(state.edge) / cfg.maxEdgeAngle, 0, 1);
      state.sprayIntensity = clamp(carveAmt * (horizSpeed / 19.0) + state.skid * 0.04, 0.2, 0.95);
      state.spraySide = state.edge > 0 ? 1 : -1;
    } else if (state.isOffPiste && horizSpeed > 5.0) {
      state.sprayIntensity = clamp((horizSpeed - 4.0) / 22.0, 0.16, 0.55);
      state.spraySide = 0;
    } else {
      state.sprayIntensity = 0;
      state.spraySide = 0;
    }

    // Readable movement mode & concise HUD grip state
    const loadPct = clamp(Math.abs(state.edge) * speed / 26.0, 0, 1);
    if (state.grindSplineId) {
      state.mode = "grinding";
      state.gripLabel = `${state.grindLabel || "Rail"} · ${state.grindDistM.toFixed(0)} m`;
    } else if (state.stunTimer > 0.12) {
      state.mode = state.landingQuality === "wipeout" ? "wipeout" : "stumble";
      state.gripLabel = state.landingQuality === "wipeout" ? "Wipeout!" : "Off balance";
    } else if (!state.grounded) {
      state.mode = state.activeGrab ? "grab" : "airborne";
      if (state.activeGrab) {
        state.gripLabel = `Grab (${state.activeGrab})`;
      } else if (Math.abs(state.airFlipDeg) >= 60) {
        state.gripLabel = state.airFlipDeg > 0 ? "Backflip" : "Frontflip";
      } else if (Math.abs(state.airSpinDeg) >= 60) {
        state.gripLabel = `Spin ${Math.round(Math.abs(state.airSpinDeg))}°`;
      } else {
        state.gripLabel = "In the air";
      }
    } else if (state.landingTimer > 0.08) {
      state.mode = "landing";
      const suffix = state.lastTrickLabel ? ` · ${state.lastTrickLabel}` : "";
      state.gripLabel =
        state.landingQuality === "clean"
          ? `${state.isSwitch ? "Clean (Switch)" : "Clean landing"}${suffix}`
          : state.landingQuality === "wipeout"
          ? "Wipeout recovery"
          : `Sketchy${suffix}`;
    } else if (state.trickLabelTimer > 0 && state.lastTrickLabel && !state.grounded) {
      state.mode = state.activeGrab ? "grab" : "airborne";
      state.gripLabel = state.lastTrickLabel;
    } else if (Math.abs(state.butterPitch) > 0.10 && speed > 0.4) {
      state.mode = state.butterPitch < 0 ? "nose_butter" : "tail_butter";
      state.gripLabel = state.butterPitch < 0 ? "Nose butter" : "Tail butter";
    } else if (state.trickLabelTimer > 0 && state.lastTrickLabel) {
      state.mode = Math.abs(state.edge) > 0.18 && horizSpeed > 3.0 ? (state.edge < 0 ? "carving_left" : "carving_right") : "gliding";
      state.gripLabel = state.lastTrickLabel;
    } else if (input.brake && !input.butterHeld && speed >= cfg.snowploughSpeedThreshold) {
      state.mode = "hockey_stop";
      state.gripLabel = "Hockey stop";
    } else if (input.brake && speed > 0.2) {
      state.mode = "snowplough";
      state.gripLabel = "Snowplough";
    } else if (state.jumpLoad > 0.16 && speed > 0.3) {
      state.mode = "jump_load";
      state.gripLabel = "Loading jump";
    } else if (speed < 0.35 && !input.accelerate) {
      state.mode = "idle";
      state.gripLabel = "Idle";
    } else if (Math.abs(state.edge) > 0.18 && horizSpeed > 3.0) {
      state.mode = state.edge < 0 ? "carving_left" : "carving_right";
      state.gripLabel = loadPct > 0.52 ? "Carving hard" : "Carving";
    } else if (input.accelerate && horizSpeed > 10.0) {
      state.mode = "tucking";
      state.gripLabel = state.isOffPiste ? "Off-piste tuck" : "Tucking";
    } else if (input.accelerate) {
      state.mode = "accelerating";
      state.gripLabel = state.isOffPiste ? "Off-piste push" : "Pushing";
    } else {
      state.mode = "gliding";
      state.gripLabel = state.isOffPiste ? "Off-piste" : "Gliding";
    }
  }

  function spawn(x, z, heading = 0) {
    lastSpawn = { x, z, heading };
    const s = sampleCombinedTerrain(x, z, sampleTmp);
    const groundY = s ? s.y : 0;

    state.pos.x = x;
    state.pos.y = groundY;
    state.pos.z = z;
    state.prevPos.x = x;
    state.prevPos.y = groundY;
    state.prevPos.z = z;
    state.renderPos.x = x;
    state.renderPos.y = groundY;
    state.renderPos.z = z;

    state.vel.x = 0;
    state.vel.y = 0;
    state.vel.z = 0;

    state.heading = heading;
    state.prevHeading = heading;
    state.renderHeading = heading;

    state.steerSmoothed = 0;
    state.edge = 0;
    state.edgeRate = 0;
    state.skid = 0;
    state.brakeFactor = 0;
    state.brakeSide = 1;
    state.leanAngle = 0;
    state.crouchAmount = 0.14;
    state.snowploughFactor = 0;

    state.grounded = true;
    state.airTime = 0;
    state.coyoteTimer = cfg.coyoteTimeSec;
    state.jumpBufferTimer = 0;
    state.jumpCooldownTimer = 0;
    state.jumpLoad = 0;
    state.jumpArmed = false;
    state.airPitch = 0;
    state.airPitchVel = 0;
    state.landingTimer = 0;
    state.lastLandingImpact = 0;
    state.landingQuality = "clean";
    state.justLanded = false;
    state.justJumped = false;
    state.lastFrameLanded = false;
    state.lastFrameJumped = false;

    state.stunTimer = 0;
    state.treeHitCount = 0;
    state.justHitTree = false;
    state.lastFrameHitTree = false;
    state.lastTreeHitSpeed = 0;

    state.isSwitch = false;
    state.switchBlend = 0;
    state.butterPitch = 0;
    state.airSpinDeg = 0;
    state.airSpinVel = 0;
    state.airFlipDeg = 0;
    state.airFlipVel = 0;
    state.activeGrab = null;
    state.grabBlend = 0;
    state.lastTrickLabel = "";
    state.trickLabelTimer = 0;
    state.lastAirGrab = null;
    state.justWipedOut = false;
    state.lastFrameWipedOut = false;

    state.grindSplineId = null;
    state.grindLabel = "";
    state.grindBalance = 0;
    state.grindDistM = 0;
    state.lastGrindSpeed = 0;
    state.trickToastText = "";
    state.trickToastKind = "clean";
    state.trickToastTimer = 0;
    railCooldownTimer = 0;
    lastRail = null;
    wasOnKickerLip = false;
    lastLipVy = 0;

    state.boundaryBlocked = false;
    boundaryBlockTimer = 0;
    accumulator = 0;

    if (s) applySurfaceFromSample(x, z, s);
    updateDerivedTelemetry({ accelerate: false, brake: false, steer: 0 });
    return state;
  }

  function stepPhysics(dt, input, jumpReleaseSignal) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    state.jumpCooldownTimer = Math.max(0, state.jumpCooldownTimer - dt);
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    state.landingTimer = Math.max(0, state.landingTimer - dt);
    state.stunTimer = Math.max(0, state.stunTimer - dt);
    state.trickLabelTimer = Math.max(0, state.trickLabelTimer - dt);
    state.trickToastTimer = Math.max(0, state.trickToastTimer - dt);
    railCooldownTimer = Math.max(0, railCooldownTimer - dt);
    boundaryBlockTimer = Math.max(0, boundaryBlockTimer - dt);

    const effSteer = state.stunTimer > 0 ? 0 : input.steer;
    const isButter = Boolean(state.grounded && input.butterHeld && state.stunTimer <= 0);
    // CRITICAL: suppress brake/hockey stop during Shift+S ground Tail Butter!
    const effBrake = state.stunTimer > 0 || isButter ? false : input.brake;
    const effAccel = state.stunTimer > 0 || isButter ? false : input.accelerate;

    const steerAlpha = 1 - Math.exp(-cfg.turnInputSmoothing * dt);
    state.steerSmoothed += (effSteer - state.steerSmoothed) * steerAlpha;
    const g = cfg.gravity;

    // Phase 5 Snowpark active rail/box grind step (pure-JS spline lock)
    if (state.grindSplineId && lastRail) {
      const r = lastRail;
      const gSpeed = Math.max(4.5, Math.hypot(state.vel.x, state.vel.z) + (-r.dirY * g - cfg.railFriction * g) * dt);
      const stepDist = gSpeed * dt;
      state.grindDistM += stepDist;
      state.lastGrindSpeed = gSpeed;

      const tNow = ((state.pos.x - r.x0) * (r.x1 - r.x0) + (state.pos.z - r.z0) * (r.z1 - r.z0))
        / ((r.x1 - r.x0) ** 2 + (r.z1 - r.z0) ** 2);
      const tNext = tNow + stepDist / Math.max(0.5, r.length);

      // Gentle player balance feedback on A/D
      state.grindBalance = clamp(state.grindBalance + effSteer * cfg.railBalanceRate * dt * 0.45, -0.85, 0.85);
      state.grindBalance *= Math.exp(-2.8 * dt);

      state.edge = 0;
      state.skid = 0;
      state.brakeFactor = 0;
      state.grounded = true;
      state.airTime = 0;
      state.airSpinDeg = 0;
      state.airFlipDeg = 0;
      state.airPitch = 0;
      state.heading = Math.atan2(r.dirX, r.dirZ);

      const popOff = Boolean(input.jumpHeld && state.jumpCooldownTimer <= 0) || Boolean(state.jumpBufferTimer > 0);
      if (popOff || tNext >= 1.01) {
        const label = state.grindLabel || "Rail";
        const distTxt = `${Math.max(1, Math.round(state.grindDistM))} m`;
        state.lastTrickLabel = `${label} · ${distTxt}`;
        state.trickLabelTimer = 1.8;
        state.trickToastText = state.lastTrickLabel;
        state.trickToastKind = "rail";
        state.trickToastTimer = 2.0;

        state.grindSplineId = null;
        state.grindBalance = 0;
        lastRail = null;
        railCooldownTimer = cfg.railSnapCooldownSec;
        state.grounded = false;
        state.jumpBufferTimer = 0;
        state.jumpCooldownTimer = cfg.jumpCooldownSec;
        state.vel.x = r.dirX * gSpeed;
        state.vel.z = r.dirZ * gSpeed;
        state.vel.y = popOff ? cfg.railPopSpeed : Math.max(1.2, r.dirY * gSpeed + 0.8);
        if (popOff) state.lastFrameJumped = true;
        updateDerivedTelemetry(input);
        return;
      }

      const tx = r.x0 + (r.x1 - r.x0) * tNext;
      const ty = r.y0 + (r.y1 - r.y0) * tNext;
      const tz = r.z0 + (r.z1 - r.z0) * tNext;
      state.pos.x = tx;
      state.pos.y = ty + 0.02;
      state.pos.z = tz;
      state.vel.x = r.dirX * gSpeed;
      state.vel.y = r.dirY * gSpeed;
      state.vel.z = r.dirZ * gSpeed;
      state.groundY = ty;
      state.normal.x = 0;
      state.normal.y = 1;
      state.normal.z = 0;
      return;
    }

    const curSample = sampleCombinedTerrain(state.pos.x, state.pos.z, sampleTmp);
    if (curSample) {
      applySurfaceFromSample(state.pos.x, state.pos.z, curSample);
    }
    const nx = state.normal.x;
    const ny = state.normal.y;
    const nz = state.normal.z;
    const prevY = state.pos.y;

    let popped = false;
    let popSpeed = 0;

    if (state.grounded) {
      state.coyoteTimer = cfg.coyoteTimeSec;
      state.airTime = 0;
      state.airPitch = 0;
      state.airPitchVel = 0;

      // 1. Hold-to-load / release-to-pop jump (also supports instant quick-tap jump!)
      if (state.jumpCooldownTimer <= 0 && state.stunTimer <= 0) {
        if (input.jumpHeld) {
          state.jumpArmed = true;
          state.jumpLoad = Math.min(1, state.jumpLoad + dt * cfg.jumpLoadRate);
        } else if (state.jumpArmed && (jumpReleaseSignal || !input.jumpHeld)) {
          popSpeed = cfg.jumpMinSpeed + cfg.jumpLoadBonus * state.jumpLoad;
          popped = true;
        } else if (state.jumpBufferTimer > 0 && !input.jumpHeld) {
          popSpeed = cfg.jumpMinSpeed + cfg.jumpLoadBonus * Math.max(state.jumpLoad, 0.18);
          popped = true;
        } else {
          state.jumpLoad = Math.max(0, state.jumpLoad - dt * 3.0);
        }
      } else {
        state.jumpLoad = Math.max(0, state.jumpLoad - dt * 3.0);
        state.jumpArmed = false;
      }

      if (popped) {
        normalize3(nx * 0.32, 0.68 + ny * 0.32, nz * 0.32, launchDir);
        state.vel.x += launchDir.x * popSpeed;
        state.vel.y += launchDir.y * popSpeed;
        state.vel.z += launchDir.z * popSpeed;
        if (state.vel.y < popSpeed * 0.85) {
          state.vel.y = popSpeed * 0.85;
        }
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.jumpCooldownTimer = cfg.jumpCooldownSec;
        state.jumpLoad = 0;
        state.jumpArmed = false;
        state.airTime = 0;
        state.airPitch = clamp(Math.atan2(state.vel.y, Math.max(Math.hypot(state.vel.x, state.vel.z), 4.0)), -0.35, 0.35);
        state.lastFrameJumped = true;
      }
    }

    if (state.grounded) {
      const curSpeed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
      const curHoriz = Math.hypot(state.vel.x, state.vel.z);
      const velYaw = curHoriz > 1.2 ? Math.atan2(state.vel.x, state.vel.z) : state.heading;

      // 2. Smooth brake engagement & asymmetric progressive edge angle
      state.brakeFactor = toward(state.brakeFactor, effBrake ? 1 : 0, dt * (effBrake ? 3.8 : 6.2));
      if (Math.abs(effSteer) > 0.1) state.brakeSide = effSteer > 0 ? 1 : -1;

      const edgeTarget = effBrake ? 0 : effSteer * cfg.maxEdgeAngle;
      const edgeRateMax = effSteer && effSteer * state.edge < 0
        ? cfg.edgeSwitchRate
        : effSteer ? cfg.edgeBuildRate : cfg.edgeReleaseRate;
      const nextEdge = toward(state.edge, edgeTarget, dt * edgeRateMax);
      state.edgeRate = dt > 1e-6 ? Math.abs(nextEdge - state.edge) / dt : 0;
      state.edge = nextEdge;

      // 3. Turning: Butter pivot vs Hockey stop vs Snowplough vs Sidecut carving
      if (isButter) {
        // Ground nose/tail butter: smooth flat-spin revert steering while gliding
        state.heading = wrapAngle(state.heading - state.steerSmoothed * cfg.butterSpinRate * dt);
      } else if (effBrake && curSpeed >= cfg.snowploughSpeedThreshold) {
        // Hockey stop: pivot skis across direction of travel
        const stopTargetYaw = wrapAngle(velYaw - state.brakeSide * cfg.hockeyStopAngle);
        const yawStep = clamp(wrapAngle(stopTargetYaw - state.heading), -cfg.hockeyStopPivotRate * dt, cfg.hockeyStopPivotRate * dt);
        state.heading = wrapAngle(state.heading + yawStep);
      } else if (effBrake) {
        // Beginner-friendly snowplough steering
        state.heading = wrapAngle(state.heading - state.steerSmoothed * cfg.turnRateLow * cfg.brakeTurnPenalty * dt);
        if (curHoriz > 1.8 && Math.abs(effSteer) < 0.05) {
          const slip = wrapAngle(velYaw - state.heading);
          state.heading = wrapAngle(state.heading + clamp(slip, -2.5 * dt, 2.5 * dt));
        }
      } else {
        // Sidecut carving limited by available lateral snow grip
        const effGripNorm = Math.max(0.45, state.surfaceEdgeGrip);
        const wantCurve = Math.tan(state.edge) / cfg.sidecutRadius;
        const holdCurve = (cfg.edgeGripMaxLatAccel * effGripNorm) / Math.max(curHoriz * curHoriz, 1.0);
        const curve = clamp(wantCurve, -holdCurve, holdCurve);
        let turnOmega = curHoriz * curve;
        // Low-speed pivot steering
        turnOmega += state.steerSmoothed * cfg.lowSpeedPivotRate * clamp(1 - curHoriz / 14.0, 0, 1);
        state.heading = wrapAngle(state.heading - turnOmega * dt);

        // Auto-align skis gently with travel direction when straight or recovering from a skid
        if (Math.abs(effSteer) < 0.05 && curHoriz > 2.5) {
          const dYaw = wrapAngle(velYaw - state.heading);
          if (Math.abs(dYaw) > 0.45) {
            state.heading = wrapAngle(state.heading + clamp(dYaw, -3.5 * dt, 3.5 * dt));
          } else {
            state.heading = wrapAngle(state.heading + clamp(dYaw, -1, 1) * cfg.autoAlignRate * dt);
          }
        }
      }

      // 4. Build slope tangent basis aligned with heading
      const fhx = Math.sin(state.heading);
      const fhz = Math.cos(state.heading);
      const fDotN = fhx * nx + fhz * nz;
      normalize3(fhx - nx * fDotN, -ny * fDotN, fhz - nz * fDotN, skiFwd);

      // skiRight = skiFwd x normal
      normalize3(
        skiFwd.y * nz - skiFwd.z * ny,
        skiFwd.z * nx - skiFwd.x * nz,
        skiFwd.x * ny - skiFwd.y * nx,
        skiRight
      );

      // 5. Gravity projected onto slope tangent plane
      state.vel.x += g * ny * nx * dt;
      state.vel.y += (-g + g * ny * ny) * dt;
      state.vel.z += g * ny * nz * dt;

      let vFwd = state.vel.x * skiFwd.x + state.vel.y * skiFwd.y + state.vel.z * skiFwd.z;
      let vLat = state.vel.x * skiRight.x + state.vel.y * skiRight.y + state.vel.z * skiRight.z;

      // 6. Skate push / tuck bonus
      if (effAccel && !effBrake) {
        const pushScale = clamp(1 - Math.max(0, vFwd) / cfg.pushFadeSpeed, 0, 1);
        vFwd += (cfg.pushAccel * pushScale + cfg.tuckBonusAccel) * dt;
      }

      // 7. Static friction hold on flat benches
      const preSpeed = Math.hypot(vFwd, vLat);
      state.skid = 0;
      if (
        state.slopeDeg < cfg.staticFrictionAngleDeg &&
        !effAccel &&
        !effBrake &&
        preSpeed < 0.35
      ) {
        vFwd = 0;
        vLat = 0;
      } else {
        // 8. Rail carving edge redirect vs. braking skid
        if (effBrake) {
          state.skid = Math.abs(vLat);
          const latStop = (cfg.hockeyStopSkidDecel * (0.45 + 0.55 * state.brakeFactor)) * dt;
          vLat -= Math.sign(vLat) * Math.min(Math.abs(vLat), latStop);
        } else {
          const effRail = cfg.railGripDecel * state.surfaceEdgeGrip * dt;
          const prevAbsLat = Math.abs(vLat);
          const newAbsLat = Math.max(0, prevAbsLat - effRail);
          const latRemoved = prevAbsLat - newAbsLat;
          const newLat = Math.sign(vLat) * newAbsLat;

          if (vFwd >= -0.5) {
            const latEnergy = vLat * vLat - newLat * newLat;
            const keepEff = prevAbsLat < 5.5 ? cfg.carveEnergyKeepClean : cfg.carveEnergyKeepSkid;
            vFwd = Math.sqrt(Math.max(0, vFwd * vFwd + Math.max(0, latEnergy) * keepEff));

            // Realistic high-speed carve edge-scrub drag proportional to tight turns
            const edgeFrac = Math.abs(state.edge) / cfg.maxEdgeAngle;
            const carveDrag =
              cfg.carveSpeedLossCoeff *
              edgeFrac *
              Math.min(preSpeed, 28) *
              (0.28 + 0.72 * Math.min(1, prevAbsLat / (preSpeed + 1.0))) *
              dt;
            vFwd = Math.max(0, vFwd - carveDrag);
          }

          vLat = newLat;
          state.skid = newAbsLat + latRemoved * 0.35;
        }

        // 9. Snow glide friction (groomed vs off-piste + butter press drag)
        let speed = Math.hypot(vFwd, vLat);
        if (speed > 1e-4) {
          let mu = clamp(cfg.baseGlideFriction * (state.surfaceGlideFriction / 0.032), 0.02, 0.25);
          if (state.isOffPiste) mu *= cfg.offPisteDragMultiplier;
          if (Math.abs(state.butterPitch) > 0.06) mu *= cfg.butterDragMultiplier;
          const fricDecel = mu * g * ny * dt;
          const scale = Math.max(0, speed - fricDecel) / speed;
          vFwd *= scale;
          vLat *= scale;
          speed = Math.hypot(vFwd, vLat);
        }

        // 10. Aerodynamic drag (reduced while tucking with W)
        if (speed > 1e-4) {
          const dragK = cfg.airDragCoeff * (effAccel && !effBrake ? cfg.tuckDragMultiplier : 1.0);
          const dragDecel = dragK * speed * speed * dt;
          const scale = Math.max(0, speed - dragDecel) / speed;
          vFwd *= scale;
          vLat *= scale;
          speed = Math.hypot(vFwd, vLat);
        }

        // 11. Progressive braking deceleration (hockey stop -> snowplough -> idle)
        if (effBrake) {
          const isPlough = speed < cfg.snowploughSpeedThreshold;
          const bDecel = (cfg.brakeDecel + cfg.brakeSpeedCoeff * speed) * (isPlough ? 0.92 : 1.05) * dt;
          if (speed <= bDecel) {
            vFwd = 0;
            vLat = 0;
            state.skid = 0;
          } else {
            const scale = (speed - bDecel) / speed;
            vFwd *= scale;
            vLat *= scale;
          }
        }
      }

      state.vel.x = skiFwd.x * vFwd + skiRight.x * vLat;
      state.vel.y = skiFwd.y * vFwd + skiRight.y * vLat;
      state.vel.z = skiFwd.z * vFwd + skiRight.z * vLat;

      const finalSpeed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
      if (finalSpeed > cfg.maxSpeed) {
        const s = cfg.maxSpeed / finalSpeed;
        state.vel.x *= s;
        state.vel.y *= s;
        state.vel.z *= s;
      }
    } else {
      // Airborne ballistics + responsive player-controlled 3D spins, flips & 5 grabs
      state.airTime += dt;
      state.skid = 0;
      state.edge = toward(state.edge, 0, dt * 4.5);
      state.brakeFactor = toward(state.brakeFactor, 0, dt * 5.0);
      state.butterPitch = toward(state.butterPitch, 0, dt * 7.0);

      // Freestyle grab (hold E while airborne) — 5 distinct grabs!
      if (input.grabHeld && state.stunTimer <= 0) {
        if (input.steer > 0.25) state.activeGrab = "indy";
        else if (input.steer < -0.25) state.activeGrab = "japan";
        else if (input.accelerate) state.activeGrab = "nose";
        else if (input.brake) state.activeGrab = "tail";
        else state.activeGrab = "mute";
        state.lastAirGrab = state.activeGrab;
        state.grabBlend = Math.min(1, state.grabBlend + dt * 10.5);
      } else {
        state.activeGrab = null;
        state.grabBlend = Math.max(0, state.grabBlend - dt * 9.0);
      }

      const grabSpinMult = state.activeGrab ? cfg.airSpinGrabBoost : 1.0;
      const grabFlipMult = state.activeGrab ? cfg.airFlipGrabBoost : 1.0;

      // Responsive target-angular-velocity Spin (A/D in air)
      if (Math.abs(effSteer) > 0.05) {
        const targetSpinVel = -effSteer * cfg.airSpinSpeedDeg * grabSpinMult;
        state.airSpinVel += (targetSpinVel - state.airSpinVel) * (1 - Math.exp(-cfg.airSpinAccelRate * dt));
      } else {
        state.airSpinVel *= Math.exp(-cfg.airSpinBrakeRate * dt);
        // Gentle spot-assist toward nearest 180 deg multiple so players can stomp 180/360/540 cleanly
        const nearest180 = Math.round(state.airSpinDeg / 180) * 180;
        const err180 = nearest180 - state.airSpinDeg;
        if (Math.abs(err180) < cfg.airSpotAssistDeg && Math.abs(state.airSpinVel) < 110) {
          state.airSpinDeg += err180 * (1 - Math.exp(-6.5 * dt));
        }
      }
      state.airSpinDeg += state.airSpinVel * dt;

      // CRITICAL: Intentional Flips ONLY on Shift + W/S! Plain W/S only adjusts landing pitch safely.
      const flipInput = input.butterHeld && state.stunTimer <= 0
        ? (input.brake ? 1 : 0) - (input.accelerate ? 1 : 0)
        : 0;
      if (flipInput !== 0) {
        const targetFlipVel = flipInput * cfg.airFlipSpeedDeg * grabFlipMult;
        state.airFlipVel += (targetFlipVel - state.airFlipVel) * (1 - Math.exp(-cfg.airSpinAccelRate * dt));
      } else {
        state.airFlipVel *= Math.exp(-cfg.airSpinBrakeRate * dt);
        const nearest360 = Math.round(state.airFlipDeg / 360) * 360;
        const err360 = nearest360 - state.airFlipDeg;
        if (Math.abs(err360) < cfg.airSpotAssistDeg && Math.abs(state.airFlipVel) < 110) {
          state.airFlipDeg += err360 * (1 - Math.exp(-6.5 * dt));
        }
      }
      state.airFlipDeg += state.airFlipVel * dt;

      // Subtle safe landing pitch trim on plain W/S (cannot cause accidental wipeout)
      const pitchInput = flipInput === 0 ? (input.brake ? 1 : 0) - (input.accelerate ? 1 : 0) : 0;
      state.airPitchVel += pitchInput * (cfg.airPitchRate * 0.55) * dt;
      state.airPitchVel *= Math.pow(0.18, dt);
      state.airPitch = clamp(state.airPitch + state.airPitchVel * dt, -0.38, 0.38);
      if (pitchInput === 0) {
        const targetPitch = clamp(Math.atan2(state.vel.y, Math.max(Math.hypot(state.vel.x, state.vel.z), 5.0)), -0.34, 0.24);
        state.airPitch += (targetPitch - state.airPitch) * Math.min(1, dt * 2.2);
      }

      // Coyote-time jump pop if player tapped Space right after rolling off a crest
      if (state.coyoteTimer > 0 && state.jumpBufferTimer > 0 && state.jumpCooldownTimer <= 0) {
        const cPop = cfg.jumpMinSpeed + cfg.jumpLoadBonus * Math.max(state.jumpLoad, 0.15);
        state.vel.y = Math.max(state.vel.y + cPop * 0.85, cPop * 0.85);
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.jumpCooldownTimer = cfg.jumpCooldownSec;
        state.jumpLoad = 0;
        state.jumpArmed = false;
        state.lastFrameJumped = true;
      }

      state.vel.y -= g * dt;
      const speed3d = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
      if (speed3d > 1e-4) {
        const dragDecel = cfg.airDragCoeff * 0.65 * speed3d * speed3d * dt;
        const scale = Math.max(0, speed3d - dragDecel) / speed3d;
        state.vel.x *= scale;
        state.vel.y *= scale;
        state.vel.z *= scale;
      }
    }

    // 12. Integrate candidate position & enforce gameplay collision zones
    const candX = state.pos.x + state.vel.x * dt;
    const candY = state.pos.y + state.vel.y * dt;
    const candZ = state.pos.z + state.vel.z * dt;

    let nextSample = sampleCombinedTerrain(candX, candZ, nextSampleTmp);
    if (!nextSample || !nextSample.collisionEnabled) {
      boundaryBlockTimer = 0.35;
      state.boundaryBlocked = true;
      const sx = sampleCombinedTerrain(candX, state.pos.z, slideXTmp);
      const sz = sampleCombinedTerrain(state.pos.x, candZ, slideZTmp);
      const xOk = Boolean(sx && sx.collisionEnabled);
      const zOk = Boolean(sz && sz.collisionEnabled);

      if (xOk && !zOk) {
        state.pos.x = candX;
        state.vel.z = 0;
        nextSample = sx;
      } else if (zOk && !xOk) {
        state.pos.z = candZ;
        state.vel.x = 0;
        nextSample = sz;
      } else {
        state.vel.x = 0;
        state.vel.z = 0;
        nextSample = curSample;
      }
    } else {
      state.boundaryBlocked = boundaryBlockTimer > 0;
      state.pos.x = candX;
      state.pos.z = candZ;
    }

    // 13. Forest tree trunk collision & controlled recovery
    if (queryTreeCollision && (state.pos.y - state.groundY) < 3.2) {
      const hit = queryTreeCollision(state.pos.x, state.pos.z, cfg.skierCollisionRadius, treeHitTmp);
      if (hit) {
        let nxT = hit.dx;
        let nzT = hit.dz;
        const dLen = Math.hypot(nxT, nzT);
        if (dLen > 1e-4) {
          nxT /= dLen;
          nzT /= dLen;
        } else {
          nxT = Math.sin(state.heading + Math.PI);
          nzT = Math.cos(state.heading + Math.PI);
        }
        state.pos.x += nxT * (hit.overlap + 0.06);
        state.pos.z += nzT * (hit.overlap + 0.06);

        const vn = -(state.vel.x * nxT + state.vel.z * nzT);
        if (vn > 0) {
          state.vel.x += nxT * vn * 1.15;
          state.vel.z += nzT * vn * 1.15;
          const keep = vn > cfg.treeStumbleSpeed ? 0.35 : 0.65;
          state.vel.x *= keep;
          state.vel.z *= keep;
          state.lastFrameHitTree = true;
          state.treeHitCount++;
          state.lastTreeHitSpeed = vn;
          if (vn > cfg.treeStumbleSpeed) {
            state.stunTimer = cfg.treeStumbleDuration;
            state.edge = 0;
          }
        }
        nextSample = sampleCombinedTerrain(state.pos.x, state.pos.z, nextSampleTmp) || nextSample;
      }
    }

    // 13b. Phase 5 Snowpark rail/box snap check (both ride-on boxes & air landings on rails)
    if (snowpark && railCooldownTimer <= 0 && !state.grindSplineId && state.stunTimer <= 0) {
      const horizSpdR = Math.hypot(state.vel.x, state.vel.z);
      if (horizSpdR >= cfg.railMinEntrySpeed) {
        const hitR = snowpark.queryRail(state.pos.x, state.pos.y, state.pos.z, railHitTmp);
        if (hitR && hitR.t < 0.88 && state.vel.y <= 3.8) {
          state.grindSplineId = hitR.id;
          state.grindLabel = hitR.label;
          state.grindDistM = 0;
          state.grindBalance = 0;
          state.grounded = true;
          state.airTime = 0;
          state.activeGrab = null;
          state.grabBlend = 0;
          state.pos.x = hitR.rx;
          state.pos.y = hitR.ry + 0.02;
          state.pos.z = hitR.rz;
          activeRailTmp.id = hitR.id;
          activeRailTmp.label = hitR.label;
          activeRailTmp.kind = hitR.kind;
          activeRailTmp.length = hitR.length;
          activeRailTmp.x0 = hitR.x0; activeRailTmp.y0 = hitR.y0; activeRailTmp.z0 = hitR.z0;
          activeRailTmp.x1 = hitR.x1; activeRailTmp.y1 = hitR.y1; activeRailTmp.z1 = hitR.z1;
          activeRailTmp.dirX = hitR.dirX; activeRailTmp.dirY = hitR.dirY; activeRailTmp.dirZ = hitR.dirZ;
          lastRail = activeRailTmp;
          return;
        }
      }
    }

    // 14. Ground contact, ballistic crest launch & landing quality
    if (nextSample) {
      applySurfaceFromSample(state.pos.x, state.pos.z, nextSample);
      const gY = nextSample.y;
      const nnx = nextSample.nx;
      const nny = nextSample.ny;
      const nnz = nextSample.nz;

      if (state.grounded) {
        const horizSpd = Math.hypot(state.vel.x, state.vel.z);
        const ballisticY = prevY + state.vel.y * dt - g * dt * dt;
        const vDotN = state.vel.x * nnx + state.vel.y * nny + state.vel.z * nnz;
        const crestLaunch = horizSpd > cfg.crestLaunchMinSpeed && ballisticY > gY + cfg.crestLaunchThreshold;
        const kickerLipLaunch = wasOnKickerLip && !nextSample.isLipZone && horizSpd > 5.2 && state.vel.z > 0.5;

        if (nextSample.isParkKicker && nextSample.isLipZone && horizSpd > 4.0) {
          wasOnKickerLip = true;
          lastLipVy = Math.max(lastLipVy, state.vel.y, horizSpd * 0.36);
        } else if (!kickerLipLaunch) {
          wasOnKickerLip = false;
          lastLipVy = 0;
        }

        if ((candY > gY + cfg.groundStickDist && vDotN > 1.2) || crestLaunch || kickerLipLaunch) {
          state.grounded = false;
          if (kickerLipLaunch) {
            state.vel.y = Math.max(state.vel.y, lastLipVy, horizSpd * 0.38);
            wasOnKickerLip = false;
            lastLipVy = 0;
            state.lastFrameJumped = true;
          }
          if ((crestLaunch || kickerLipLaunch) && state.jumpLoad > 0.1) {
            const autoPop = cfg.jumpLoadBonus * state.jumpLoad;
            state.vel.y += autoPop;
            state.jumpLoad = 0;
            state.jumpArmed = false;
          }
          state.pos.y = Math.max(gY + (kickerLipLaunch ? 0.08 : 0), candY);
          state.airPitch = clamp(Math.atan2(state.vel.y, Math.max(horizSpd, 4.0)), -0.35, 0.32);
        } else {
          state.pos.y = gY;
          state.vel.x -= nnx * vDotN;
          state.vel.y -= nny * vDotN;
          state.vel.z -= nnz * vDotN;
        }
      } else {
        if (candY <= gY + 0.04 && state.vel.y <= 0.5) {
          const vDotN = state.vel.x * nnx + state.vel.y * nny + state.vel.z * nnz;
          const impact = Math.max(0, -vDotN);

          state.pos.y = gY;
          state.grounded = true;
          state.lastFrameLanded = true;
          state.lastLandingImpact = impact;
          state.landingTimer = Math.min(0.45, 0.14 + impact * 0.03);

          state.vel.x -= nnx * vDotN;
          state.vel.y -= nny * vDotN;
          state.vel.z -= nnz * vDotN;

          // Evaluate landing alignment modulo 180 deg (switch landings count as clean!)
          const spinRad = (state.airSpinDeg * Math.PI) / 180;
          const flipRad = (state.airFlipDeg * Math.PI) / 180;
          const spinMod180Deg = Math.abs(wrapAngle(spinRad * 2) * 0.5) * RAD_TO_DEG;
          const flipErrDeg = Math.abs(wrapAngle(flipRad)) * RAD_TO_DEG;
          const spinTurns180 = Math.round(state.airSpinDeg / 180);
          const flipTurns360 = Math.round(state.airFlipDeg / 360);

          const badAirAlign = state.airTime > cfg.wipeoutMinAirTime &&
            (flipErrDeg > cfg.wipeoutFlipErrDeg || spinMod180Deg > cfg.wipeoutSpinErrDeg);

          // Auto-toggle switch stance if the skier landed cleanly close to an odd 180° multiple
          const landedSwitchToggle = !badAirAlign && Math.abs(spinTurns180) % 2 === 1;
          if (landedSwitchToggle) {
            state.isSwitch = !state.isSwitch;
            state.switchBlend = state.isSwitch ? 1.0 : 0.0;
          }

          if (badAirAlign) {
            state.landingQuality = "wipeout";
            state.stunTimer = cfg.wipeoutDuration;
            state.lastFrameWipedOut = true;
            state.edge = 0;
            state.lastTrickLabel = "";
            state.trickToastText = "Wipeout";
            state.trickToastKind = "wipeout";
            state.trickToastTimer = 1.6;
          } else if (impact > cfg.roughLandingImpact) {
            state.landingQuality = "rough";
          } else if (impact > cfg.heavyLandingImpact || spinMod180Deg > 36 || flipErrDeg > 36) {
            state.landingQuality = "heavy";
          } else {
            state.landingQuality = "clean";
          }

          if (!badAirAlign) {
            const parts = [];
            if (Math.abs(flipTurns360) >= 1) {
              const fPrefix = flipTurns360 > 0 ? "Backflip" : "Frontflip";
              parts.push(Math.abs(flipTurns360) > 1 ? `${Math.abs(flipTurns360)}× ${fPrefix}` : fPrefix);
            }
            if (Math.abs(spinTurns180) >= 1) {
              parts.push(`${Math.abs(spinTurns180) * 180}°`);
            }
            if (state.lastAirGrab) {
              parts.push(state.lastAirGrab[0].toUpperCase() + state.lastAirGrab.slice(1));
            }
            if (parts.length > 0) {
              state.lastTrickLabel = parts.join(" ");
              state.trickLabelTimer = 1.6;
              state.trickToastText = `${state.lastTrickLabel} · ${state.landingQuality === "clean" ? "Clean" : "Sketchy"}`;
              state.trickToastKind = state.landingQuality === "clean" ? "clean" : "heavy";
              state.trickToastTimer = 2.1;
            }
          }

          const spdAfter = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
          if (spdAfter > 0.5) {
            let lossFrac = 0;
            if (state.landingQuality === "wipeout") lossFrac = 0.48;
            else {
              if (impact > 4.0) lossFrac += (impact - 4.0) * cfg.landingSpeedLossCoeff;
              if (spinMod180Deg > 36) {
                lossFrac += cfg.landingMisalignPenalty * clamp((spinMod180Deg - 36) / 45, 0, 1);
              }
            }
            const keep = clamp(1 - lossFrac, 0.46, 1.0);
            state.vel.x *= keep;
            state.vel.y *= keep;
            state.vel.z *= keep;
          }
          state.airPitch = 0;
          state.airPitchVel = 0;
          state.airSpinDeg = 0;
          state.airSpinVel = 0;
          state.airFlipDeg = 0;
          state.airFlipVel = 0;
          state.activeGrab = null;
          state.grabBlend = 0;
          state.lastAirGrab = null;
        } else {
          state.pos.y = candY;
        }
      }
    } else {
      state.pos.y = candY;
    }

    // 15. Smooth visual posture telemetry + switch blend & ground butter press
    const targetSwitch = state.isSwitch ? 1.0 : 0.0;
    state.switchBlend += (targetSwitch - state.switchBlend) * (1 - Math.exp(-10.0 * dt));

    if (state.grounded && input.butterHeld && state.stunTimer <= 0) {
      const bTarget = ((input.brake ? 1 : 0) - (input.accelerate ? 1 : 0)) * cfg.butterMaxPitch;
      state.butterPitch += (bTarget - state.butterPitch) * (1 - Math.exp(-cfg.butterRate * dt));
    } else if (state.grounded) {
      state.butterPitch += (0 - state.butterPitch) * (1 - Math.exp(-8.0 * dt));
    }

    const postSpeed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
    const leanTarget = state.grounded
      ? clamp((state.edge / cfg.maxEdgeAngle) * (0.2 + 0.42 * clamp(postSpeed / 18.0, 0, 1)), -0.62, 0.62)
      : state.steerSmoothed * 0.14;
    state.leanAngle += (leanTarget - state.leanAngle) * (1 - Math.exp(-12.0 * dt));

    const ploughTarget =
      state.grounded && effBrake && postSpeed < cfg.snowploughSpeedThreshold ? 1.0 : 0.0;
    state.snowploughFactor += (ploughTarget - state.snowploughFactor) * (1 - Math.exp(-10.0 * dt));

    let crouchTarget = 0.14;
    if (!state.grounded) {
      crouchTarget = 0.36;
    } else if (state.jumpLoad > 0.05) {
      crouchTarget = 0.2 + state.jumpLoad * 0.62;
    } else if (state.landingTimer > 0.05) {
      crouchTarget = Math.min(0.88, state.lastLandingImpact * cfg.landingCompressionScale);
    } else if (effAccel && !effBrake && postSpeed > 8.0) {
      crouchTarget = 0.62;
    } else if (Math.abs(state.edge) > 0.25 && postSpeed > 4.0) {
      crouchTarget = 0.3;
    }
    state.crouchAmount += (crouchTarget - state.crouchAmount) * (1 - Math.exp(-11.0 * dt));
  }

  function update(frameDt, input) {
    const dt = clamp(frameDt, 0, cfg.maxFrameDt);
    const fixedDt = cfg.fixedDt;

    state.justLanded = false;
    state.justJumped = false;
    state.justHitTree = false;
    state.justWipedOut = false;
    state.lastFrameLanded = false;
    state.lastFrameJumped = false;
    state.lastFrameHitTree = false;
    state.lastFrameWipedOut = false;

    if (input.consumeSwitch && input.consumeSwitch() && state.grounded && state.stunTimer <= 0) {
      state.isSwitch = !state.isSwitch;
    }
    if (input.consumeJump && input.consumeJump()) {
      state.jumpBufferTimer = cfg.jumpBufferSec;
    }
    let jumpReleaseSignal = Boolean(input.consumeJumpRelease && input.consumeJumpRelease());

    accumulator += dt;
    let substeps = 0;
    while (accumulator >= fixedDt && substeps < cfg.maxSubsteps) {
      state.prevPos.x = state.pos.x;
      state.prevPos.y = state.pos.y;
      state.prevPos.z = state.pos.z;
      state.prevHeading = state.heading;

      stepPhysics(fixedDt, input, jumpReleaseSignal);
      jumpReleaseSignal = false;
      accumulator -= fixedDt;
      substeps++;
    }
    if (substeps === cfg.maxSubsteps && accumulator > fixedDt) {
      accumulator = 0;
    }

    state.justLanded = state.lastFrameLanded;
    state.justJumped = state.lastFrameJumped;
    state.justHitTree = state.lastFrameHitTree;
    state.justWipedOut = state.lastFrameWipedOut;
    state.lastSubsteps = substeps;

    const alpha = clamp(accumulator / fixedDt, 0, 1);
    state.renderPos.x = state.prevPos.x + (state.pos.x - state.prevPos.x) * alpha;
    state.renderPos.y = state.prevPos.y + (state.pos.y - state.prevPos.y) * alpha;
    state.renderPos.z = state.prevPos.z + (state.pos.z - state.prevPos.z) * alpha;
    state.renderHeading = lerpAngle(state.prevHeading, state.heading, alpha);

    updateDerivedTelemetry(input);
    return state;
  }

  function resetToLastSpawn() {
    return spawn(lastSpawn.x, lastSpawn.z, lastSpawn.heading);
  }

  return {
    state,
    spawn,
    resetToLastSpawn,
    update,
  };
}
