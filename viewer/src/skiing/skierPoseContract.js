/**
 * Skier Pose Contract (Phase 1 Foundation).
 *
 * Defines the small, renderer-independent pose snapshot bridging skiing
 * simulation (`skiPhysics.js`) and any character presentation (`skierModel.js`
 * today, Blender-authored rigged `SkinnedMesh` freestyle skier in Phase 3).
 *
 * No freestyle physics or new character model are implemented here yet;
 * future fields (`isSwitch`, `tricks`, `lift`) carry clean default values so
 * upcoming rig/animation work plugs in without refactoring physics consumers.
 */

export const SKIER_POSE_SCHEMA_VERSION = "1.0.0";

export function createSkierPoseSnapshot() {
  return {
    schemaVersion: SKIER_POSE_SCHEMA_VERSION,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    speedMs: 0,
    horizSpeedMs: 0,

    // Heading & stance orientation (radians, world Y-up right-handed: 0 = +Z)
    travelYaw: 0,
    bodyYaw: 0,
    isSwitch: false,

    // Terrain contact frame
    normal: { x: 0, y: 1, z: 0 },
    slopeDeg: 0,
    groundClearance: 0,
    grounded: true,
    airTime: 0,
    mode: "idle",

    // Core posture & carving drivers
    crouch: 0.14,
    leanAngle: 0,
    edgeAngle: 0,
    edgeRate: 0,
    skid: 0,
    brakeFactor: 0,
    snowploughFactor: 0,

    // Independent left/right ski articulation & flex
    skis: {
      left: { roll: 0, pitch: 0, yaw: 0, flex: 0 },
      right: { roll: 0, pitch: 0, yaw: 0, flex: 0 },
    },

    // Jump, landing & stumble/recovery states
    jump: {
      load: 0,
      pitch: 0,
      justJumped: false,
    },
    landing: {
      timer: 0,
      impact: 0,
      quality: "clean", // "clean" | "heavy" | "rough"
      justLanded: false,
    },
    stumble: {
      timer: 0,
      justHitTree: false,
      hitSpeed: 0,
    },

    // Reserved for Phase 3/4/5 freestyle & park integration
    tricks: {
      activeGrab: null,
      grabBlend: 0,
      spinDeg: 0,
      flipDeg: 0,
      butterPitch: 0,
      lastTrickLabel: "",
      grindSplineId: null,
      grindBalance: 0,
    },

    // Reserved for Phase 6 rideable lifts
    lift: {
      riding: false,
      type: null, // "chair" | "gondola" | "platter" | null
      sway: 0,
    },

    // Feedback helpers
    spray: { intensity: 0, side: 0 },
    surface: { type: "groomed_red", isOffPiste: false },
  };
}

/**
 * Populate a preallocated pose snapshot from `skiPhysics.state` (zero allocations).
 */
export function fillSkierPoseFromState(state, out) {
  const srcPos = state.renderPos || state.pos;
  out.position.x = srcPos.x;
  out.position.y = srcPos.y;
  out.position.z = srcPos.z;

  out.velocity.x = state.vel.x;
  out.velocity.y = state.vel.y;
  out.velocity.z = state.vel.z;
  out.speedMs = state.speedMs;
  out.horizSpeedMs = state.horizSpeedMs;

  const heading = state.renderHeading ?? state.heading;
  out.bodyYaw = heading + (state.switchBlend || 0) * Math.PI;
  out.travelYaw = state.horizSpeedMs > 0.25 ? Math.atan2(state.vel.x, state.vel.z) : heading;
  out.isSwitch = Boolean(state.isSwitch);

  out.normal.x = state.normal.x;
  out.normal.y = state.normal.y;
  out.normal.z = state.normal.z;
  out.slopeDeg = state.slopeDeg;
  out.groundClearance = state.groundClearance;
  out.grounded = state.grounded;
  out.airTime = state.airTime;
  out.mode = state.mode;

  out.crouch = state.crouchAmount;
  out.leanAngle = state.leanAngle;
  out.edgeAngle = state.edge;
  out.edgeRate = state.edgeRate;
  out.skid = state.skid;
  out.brakeFactor = state.brakeFactor;
  out.snowploughFactor = state.snowploughFactor;

  const ploughYaw = state.snowploughFactor * 0.28;
  const carveFlex = Math.min(Math.abs(state.edge) * (state.speedMs / 24), 1.0);
  const landFlex = state.landingTimer > 0 ? Math.min(state.lastLandingImpact / 14, 1.0) : 0;
  const flexAmt = Math.min(carveFlex * 0.7 + landFlex * 0.6 + state.jumpLoad * 0.35, 1.0);

  out.skis.left.roll = state.edge;
  out.skis.left.pitch = state.grounded ? 0 : state.airPitch;
  out.skis.left.yaw = ploughYaw;
  out.skis.left.flex = flexAmt;

  out.skis.right.roll = state.edge;
  out.skis.right.pitch = state.grounded ? 0 : state.airPitch;
  out.skis.right.yaw = -ploughYaw;
  out.skis.right.flex = flexAmt;

  out.jump.load = state.jumpLoad;
  out.jump.pitch = state.airPitch;
  out.jump.justJumped = Boolean(state.justJumped);

  out.landing.timer = state.landingTimer;
  out.landing.impact = state.lastLandingImpact;
  out.landing.quality = state.landingQuality;
  out.landing.justLanded = Boolean(state.justLanded);

  out.stumble.timer = state.stunTimer;
  out.stumble.justHitTree = Boolean(state.justHitTree);
  out.stumble.hitSpeed = state.lastTreeHitSpeed;

  out.tricks.activeGrab = state.activeGrab || null;
  out.tricks.grabBlend = state.grabBlend || 0;
  out.tricks.spinDeg = state.airSpinDeg || 0;
  out.tricks.flipDeg = state.airFlipDeg || 0;
  out.tricks.butterPitch = state.butterPitch || 0;
  out.tricks.lastTrickLabel = state.lastTrickLabel || "";
  out.tricks.grindSplineId = state.grindSplineId || null;
  out.tricks.grindBalance = state.grindBalance || 0;

  out.spray.intensity = state.sprayIntensity;
  out.spray.side = state.spraySide;

  out.surface.type = state.surfaceType;
  out.surface.isOffPiste = Boolean(state.isOffPiste);

  return out;
}

export function cloneSkierPose(pose) {
  return {
    ...pose,
    position: { ...pose.position },
    velocity: { ...pose.velocity },
    normal: { ...pose.normal },
    skis: {
      left: { ...pose.skis.left },
      right: { ...pose.skis.right },
    },
    jump: { ...pose.jump },
    landing: { ...pose.landing },
    stumble: { ...pose.stumble },
    tricks: { ...pose.tricks },
    lift: { ...pose.lift },
    spray: { ...pose.spray },
    surface: { ...pose.surface },
  };
}
