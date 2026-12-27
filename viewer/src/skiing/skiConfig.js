/**
 * Centralized Skiing Configuration — Spawn presets, keybindings, physics, and camera tuning.
 * All tuning parameters live here rather than scattered magic numbers.
 */

export const SKI_SPAWNS = {
  nationale_start: {
    id: "nationale_start",
    label: "Piste Nationale (Start Bench)",
    description: "2,023 m flat launch bench rolling into wide carving pitches, off-piste flanks & chunk border",
    x: -327.4,
    z: -381.2,
    heading: 1.26, // ~72 deg (ENE, aligned down Piste Nationale)
  },
  nationale_steep: {
    id: "nationale_steep",
    label: "Piste Nationale (Mid Pitch)",
    description: "1,964 m immediate 17.7° fall-line pitch, 287 m north of z=0 chunk boundary",
    x: -148.7,
    z: -287.5,
    heading: 0.26, // ~15 deg (SSE down fall line)
  },
  cry_der_top: {
    id: "cry_der_top",
    label: "Cry d'Er Summit",
    description: "2,258 m high-altitude start pad above Upper Piste Nationale",
    x: -972.5,
    z: -566.1,
    heading: 1.38, // ~79 deg (E toward Upper Nationale)
  },
  forest_offpiste: {
    id: "forest_offpiste",
    label: "Off-Piste Forest Glade",
    description: "1,888 m open off-piste glade (19.1° slope) entering 26 nearby alpine conifers",
    x: -225.0,
    z: 570.0,
    heading: 0.96, // ~55 deg (NE/E along fall line into forest)
  },
  nationale_base: {
    id: "nationale_base",
    label: "Nationale Express (Base Lift)",
    description: "Base boarding zone for Nationale Express 6-pack chairlift (press F to board)",
    x: 432.0,
    z: 556.0,
    heading: -2.35, // facing NW toward base station terminal
  },
  snowpark_7c: {
    id: "snowpark_7c",
    label: "7c Snowpark (Cry d'Er)",
    description: "Verified 7c corridor served by Snowpark platter (F) — boxes, kickers & rails",
    x: -951.0,
    z: -414.0,
    heading: -0.02, // South (+Z) straight into the park line
  },
};

export const DEFAULT_SPAWN_ID = "nationale_start";

export const SKI_KEYBINDINGS = {
  accelerate: ["KeyW", "ArrowUp"],
  brake: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space"],
  reset: ["KeyR"],
  toggleDebug: ["F3", "Backquote"],
  toggleMute: ["KeyM"],
  cycleCamera: ["KeyV"],
  toggleSwitch: ["KeyQ"],
  grab: ["KeyE"],
  butter: ["ShiftLeft", "ShiftRight"],
  interact: ["KeyF"],
};

export const DEFAULT_SKI_PHYSICS = {
  // Simulation timing
  fixedDt: 1 / 120,
  maxFrameDt: 0.05,
  maxSubsteps: 8,

  // Slope gravity & longitudinal friction
  gravity: 11.8,
  staticFrictionAngleDeg: 3.5,
  baseGlideFriction: 0.036,
  offPisteDragMultiplier: 1.32,
  airDragCoeff: 0.0068,
  tuckDragMultiplier: 0.62,
  pushAccel: 8.6,
  pushFadeSpeed: 12.0,
  tuckBonusAccel: 1.18,
  maxSpeed: 28.5,

  // Progressive edge angle & sidecut carving (smooth, flowing carving rhythm)
  edgeBuildRate: 5.2,
  edgeSwitchRate: 8.0,
  edgeReleaseRate: 5.4,
  maxEdgeAngle: 1.08,
  sidecutRadius: 23.0,
  edgeGripMaxLatAccel: 22.5,
  lowSpeedPivotRate: 1.75,
  railGripDecel: 34.0,
  carveEnergyKeepClean: 0.96,
  carveEnergyKeepSkid: 0.68,
  turnRateLow: 2.55,
  turnRateHigh: 1.85,
  turnSpeedRef: 20.0,
  turnInputSmoothing: 11.5,
  carveGripBase: 9.8,
  carveRedirectFactor: 0.68,
  carveSpeedLossCoeff: 0.28,
  autoAlignRate: 1.35,
  airTurnRate: 1.15,

  // Braking, hockey stop & snowplough
  brakeDecel: 8.2,
  brakeSpeedCoeff: 0.22,
  snowploughSpeedThreshold: 7.5,
  brakeTurnPenalty: 0.72,
  hockeyStopAngle: 1.24,
  hockeyStopPivotRate: 5.6,
  hockeyStopSkidDecel: 11.5,

  // Hold-to-load / release-to-pop jumping & natural crest launch
  jumpSpeed: 6.4,
  jumpMinSpeed: 4.4,
  jumpLoadBonus: 3.4,
  jumpLoadRate: 2.8,
  jumpBufferSec: 0.14,
  coyoteTimeSec: 0.10,
  jumpCooldownSec: 0.28,
  crestLaunchMinSpeed: 8.5,
  crestLaunchThreshold: 0.14,
  groundStickDist: 0.45,
  airPitchRate: 4.2,
  heavyLandingImpact: 9.5,
  roughLandingImpact: 14.5,
  landingCompressionScale: 0.11,
  landingSpeedLossCoeff: 0.024,
  landingMisalignPenalty: 0.18,

  // Forest tree collision & recovery
  skierCollisionRadius: 0.42,
  treeStumbleSpeed: 10.5,
  treeStumbleDuration: 0.65,

  // Phase 4 freestyle: switch stance, butters, 3D air spins/flips, grabs & wipeouts
  airSpinSpeedDeg: 340,
  airSpinGrabBoost: 1.26,
  airSpinAccelRate: 10.5,
  airSpinBrakeRate: 14.0,
  airFlipSpeedDeg: 330,
  airFlipGrabBoost: 1.24,
  airSpotAssistDeg: 38,
  butterRate: 5.6,
  butterMaxPitch: 0.36,
  butterSpinRate: 2.6,
  butterDragMultiplier: 1.18,
  switchEdgeMultiplier: 0.92,
  wipeoutSpinErrDeg: 65,
  wipeoutFlipErrDeg: 70,
  wipeoutMinAirTime: 0.25,
  wipeoutDuration: 0.95,

  // Phase 5 Snowpark rail/box grinds
  railFriction: 0.008,
  railPopSpeed: 5.8,
  railSnapCooldownSec: 0.22,
  railBalanceRate: 1.9,
  railMinEntrySpeed: 2.2,
};

export const SKI_CAMERA_PRESETS = [
  {
    id: "default",
    label: "Default Chase",
    baseDist: 5.0,
    speedDistBonus: 2.0,
    baseHeight: 2.15,
    slopeHeightBonus: 0.95,
    lookAheadBase: 10.5,
    lookAheadSpeedFactor: 0.28,
    lookTargetHeight: 0.92,
    baseFov: 58,
    maxFov: 68,
    isFront: false,
  },
  {
    id: "close",
    label: "Close Chase",
    baseDist: 3.35,
    speedDistBonus: 1.35,
    baseHeight: 1.55,
    slopeHeightBonus: 0.65,
    lookAheadBase: 11.5,
    lookAheadSpeedFactor: 0.25,
    lookTargetHeight: 0.96,
    baseFov: 62,
    maxFov: 72,
    isFront: false,
  },
  {
    id: "wide",
    label: "Wide Chase",
    baseDist: 8.6,
    speedDistBonus: 3.0,
    baseHeight: 3.6,
    slopeHeightBonus: 1.35,
    lookAheadBase: 13.0,
    lookAheadSpeedFactor: 0.34,
    lookTargetHeight: 0.85,
    baseFov: 55,
    maxFov: 64,
    isFront: false,
  },
  {
    id: "front",
    label: "Front View",
    baseDist: 5.2,
    speedDistBonus: 1.6,
    baseHeight: 1.85,
    slopeHeightBonus: 0.55,
    lookAheadBase: 0.0,
    lookAheadSpeedFactor: 0.0,
    lookTargetHeight: 1.02,
    baseFov: 56,
    maxFov: 64,
    isFront: true,
    isFirstPerson: false,
  },
  {
    id: "first_person",
    label: "First Person",
    baseDist: 0.0,
    speedDistBonus: 0.0,
    baseHeight: 1.62,
    slopeHeightBonus: 0.0,
    lookAheadBase: 14.0,
    lookAheadSpeedFactor: 0.35,
    lookTargetHeight: 1.42,
    baseFov: 68,
    maxFov: 78,
    isFront: false,
    isFirstPerson: true,
  },
];

export const DEFAULT_SKI_CAMERA = {
  defaultPresetId: "default",
  baseDist: 5.0,
  speedDistBonus: 2.0,
  baseHeight: 2.15,
  slopeHeightBonus: 0.95,
  lookAheadBase: 10.5,
  lookAheadSpeedFactor: 0.28,
  lookTargetHeight: 0.92,
  yawFollowRate: 4.8,
  posFollowRate: 9.5,
  airYFollowRate: 5.8,
  baseFov: 58,
  maxFov: 68,
  minTerrainClearance: 1.15,
  carveRollAmount: 0.045,
  maxRollRad: 0.055,
  landingDipScale: 0.032,
  turnLookLead: 1.35,

  // Free look (hold RMB) & smooth damped return
  freeLookYawSensitivity: 0.0046,
  freeLookPitchSensitivity: 0.0038,
  freeLookMinPitch: -0.22,
  freeLookMaxPitch: 1.08,
  freeLookDefaultPitch: 0.28,
  freeLookPivotHeight: 1.08,
  freeLookReturnDelaySec: 0.14,
  freeLookReturnRate: 3.6,
  freeLookFollowRate: 18.0,

  // Preset transitions & scroll-wheel zoom
  presetTransitionRate: 5.5,
  zoomMinDist: 2.3,
  zoomMaxDist: 16.0,
  zoomWheelStep: 0.0014,
  zoomSmoothingRate: 11.0,
  treeCollisionRadius: 1.25,

  // First-person EyeSocket camera
  fpEyeHeight: 1.66,
  fpForwardOffset: 0.28,
  fpCarveRollAmount: 0.06,
};

export function createSkiConfig() {
  const physics = { ...DEFAULT_SKI_PHYSICS };
  const camera = { ...DEFAULT_SKI_CAMERA };

  return {
    physics,
    camera,
    resetPhysics() {
      Object.assign(physics, DEFAULT_SKI_PHYSICS);
    },
    resetCamera() {
      Object.assign(camera, DEFAULT_SKI_CAMERA);
    },
  };
}
