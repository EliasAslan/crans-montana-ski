import * as THREE from "three";

/**
 * Centralized visual & architectural tuning config for Crans-Montana 3D Ski World.
 * Stylized game-world palette inspired by Lonely Mountains: Snow Riders + real Crans-Montana
 * alpine architecture (Cry d'Er & Les Violettes).
 */

export function solarPosition(azimuthDeg, altitudeDeg, distance = 9000) {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const alt = THREE.MathUtils.degToRad(altitudeDeg);
  const cosAlt = Math.cos(alt);
  return new THREE.Vector3(
    Math.sin(az) * cosAlt * distance,
    Math.sin(alt) * distance,
    -Math.cos(az) * cosAlt * distance
  );
}

// Mid-January Crans-Montana solar presets (46.31 deg N, 7.48 deg E)
// Slightly richer atmospheric fog & sun flare to hide distant world edges cleanly
export const LIGHTING_PRESETS = {
  morning: {
    azimuthDeg: 126,
    altitudeDeg: 12.5,
    sunPos: solarPosition(126, 12.5),
    sunColor: new THREE.Color(0xffd296),
    sunIntensity: 2.52,
    hemiSky: new THREE.Color(0x84b6f0),
    hemiGround: new THREE.Color(0x334d7a),
    hemiIntensity: 0.46,
    skyZenith: new THREE.Color(0x285ba6),
    skyHorizon: new THREE.Color(0xf2dfd0),
    sunGlow: new THREE.Color(0xffc77d),
    fogColor: new THREE.Color(0xd5dfea),
    fogDensity: 0.000036,
    cloudTint: new THREE.Color(0xfaece0),
    flareOpacity: 0.72,
    exposure: 1.04,
    windowGlow: 0.58,
  },
  noon: {
    azimuthDeg: 148,
    altitudeDeg: 18.8,
    sunPos: solarPosition(148, 18.8),
    sunColor: new THREE.Color(0xffeed0),
    sunIntensity: 2.48,
    hemiSky: new THREE.Color(0x85b9f2),
    hemiGround: new THREE.Color(0x33507d),
    hemiIntensity: 0.44,
    skyZenith: new THREE.Color(0x2561b2),
    skyHorizon: new THREE.Color(0xd6e7f7),
    sunGlow: new THREE.Color(0xffe8b8),
    fogColor: new THREE.Color(0xcadced),
    fogDensity: 0.000030,
    cloudTint: new THREE.Color(0xf7f8fa),
    flareOpacity: 0.42,
    exposure: 1.04,
    windowGlow: 0.22,
  },
  golden: {
    azimuthDeg: 234,
    altitudeDeg: 8.6,
    sunPos: solarPosition(234, 8.6),
    sunColor: new THREE.Color(0xffa954),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color(0x5882c2),
    hemiGround: new THREE.Color(0x24365e),
    hemiIntensity: 0.40,
    skyZenith: new THREE.Color(0x1d3869),
    skyHorizon: new THREE.Color(0xe5ba9e),
    sunGlow: new THREE.Color(0xff9642),
    fogColor: new THREE.Color(0x9fb0cb),
    fogDensity: 0.000038,
    cloudTint: new THREE.Color(0xf6cfb8),
    flareOpacity: 0.86,
    exposure: 1.07,
    windowGlow: 1.38,
  },
};

// Painterly-inspired handcrafted Alpine diorama palette (luminous ivory snow, cool cerulean shadow contrast, slate-blue Valais gneiss)
export const TERRAIN_PALETTE = {
  powderHigh: [0.962, 0.968, 0.986],
  powderLow: [0.805, 0.858, 0.928],
  glacierFirn: [0.822, 0.902, 0.968],
  groomedSnow: [0.992, 0.995, 1.00],
  bermShadow: [0.58, 0.72, 0.89],
  villageGround: [0.73, 0.78, 0.84],
  rockCrevice: [0.185, 0.215, 0.278],
  rockSlate: [0.315, 0.345, 0.415],
  rockFace: [0.495, 0.468, 0.440],
  rockHighlight: [0.662, 0.625, 0.578],
  // Winter forest floor: cool blue-emerald tree-well core unifying stands seamlessly under botanical pines
  forestFloor: [0.125, 0.228, 0.210],
  forestFloorEdge: [0.495, 0.618, 0.742],
  scrubFloor: [0.28, 0.36, 0.32],
};

export const LIFT_STYLE = {
  aerialCableColor: 0x222831,
  surfaceCableColor: 0x374151,
  aerialCableRadius: 0.22,
  surfaceCableRadius: 0.16,
  twinGaugeHalfM: {
    funitel: 3.1,
    gondola: 2.35,
    cable_car: 2.8,
    chairlift: 2.0,
    surface: 0.0,
  },
  catenarySagRatio: 0.024,
  maxSagM: 9.5,
  pylonSteelColor: 0x4b5563,
  heroKeywords: ["arnouva", "cry d'er", "violettes", "plaine morte", "bellalui", "crans-merb", "montana"],
};

export const BUILDING_STYLE = {
  windowEmissiveHex: 0xffc466,
  timberPalette: [0xa66f44, 0x8a5634, 0xb88154, 0x99623b],
  plasterPalette: [0xeadbc5, 0xdecbb2, 0xf2e6d5, 0xd8c3a8],
  slatePalette: [0x454e5d, 0x525c6c, 0x6b4f45],
};

export const FOREST_STYLE = {
  gridSpacingM: 14,
  treelineBaseM: 2135,
  minElevationM: 760,
  maxSlopeDeg: 36.5,
  windSpeed: 1.35,
  windStrength: 0.28,
};

export const PISTE_POLE_STYLE = {
  spacingM: 64,
  poleHeightM: 2.14,
  poleRadiusM: 0.046,
  colors: {
    blue: 0x1e88e5,
    red: 0xe53935,
    black: 0x1c2128,
    yellow_itinerary: 0xfbc02d,
  },
};

export const SKIER_STYLE = {
  targetCount: 44,
  heightM: 1.75,
};
