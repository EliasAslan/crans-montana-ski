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
    altitudeDeg: 12.0,
    sunPos: solarPosition(126, 12.0),
    sunColor: new THREE.Color(0xffd49e),
    sunIntensity: 2.38,
    hemiSky: new THREE.Color(0x88b9f0),
    hemiGround: new THREE.Color(0x3a5480),
    hemiIntensity: 0.48,
    skyZenith: new THREE.Color(0x3063ab),
    skyHorizon: new THREE.Color(0xf0dfd2),
    sunGlow: new THREE.Color(0xffc985),
    fogColor: new THREE.Color(0xd2dde8),
    fogDensity: 0.000040,
    cloudTint: new THREE.Color(0xf9ece0),
    flareOpacity: 0.82,
    exposure: 1.06,
    windowGlow: 0.85,
  },
  noon: {
    azimuthDeg: 148,
    altitudeDeg: 18.8,
    sunPos: solarPosition(148, 18.8),
    sunColor: new THREE.Color(0xfff0d2),
    sunIntensity: 2.32,
    hemiSky: new THREE.Color(0x8ec1f4),
    hemiGround: new THREE.Color(0x3b5882),
    hemiIntensity: 0.46,
    skyZenith: new THREE.Color(0x2d68b5),
    skyHorizon: new THREE.Color(0xd5e6f5),
    sunGlow: new THREE.Color(0xffecc2),
    fogColor: new THREE.Color(0xc5d9ec),
    fogDensity: 0.000034,
    cloudTint: new THREE.Color(0xf6f6f8),
    flareOpacity: 0.54,
    exposure: 1.06,
    windowGlow: 0.34,
  },
  golden: {
    azimuthDeg: 234,
    altitudeDeg: 8.4,
    sunPos: solarPosition(234, 8.4),
    sunColor: new THREE.Color(0xffae60),
    sunIntensity: 2.65,
    hemiSky: new THREE.Color(0x5e86c2),
    hemiGround: new THREE.Color(0x283a62),
    hemiIntensity: 0.42,
    skyZenith: new THREE.Color(0x213d6e),
    skyHorizon: new THREE.Color(0xdcb8a6),
    sunGlow: new THREE.Color(0xff9a4a),
    fogColor: new THREE.Color(0x9eb0c9),
    fogDensity: 0.000042,
    cloudTint: new THREE.Color(0xf4cfbc),
    flareOpacity: 0.98,
    exposure: 1.10,
    windowGlow: 1.95,
  },
};

// Painterly-inspired handcrafted Alpine diorama palette (luminous winter snow, crisp Valais rock, winter canopy shade)
export const TERRAIN_PALETTE = {
  powderHigh: [0.968, 0.972, 0.992],
  powderLow: [0.855, 0.895, 0.945],
  glacierFirn: [0.855, 0.925, 0.975],
  groomedSnow: [0.992, 0.995, 1.00],
  bermShadow: [0.64, 0.76, 0.90],
  villageGround: [0.74, 0.78, 0.83],
  rockCrevice: [0.095, 0.115, 0.165],
  rockSlate: [0.225, 0.255, 0.325],
  rockFace: [0.435, 0.410, 0.385],
  rockHighlight: [0.625, 0.580, 0.525],
  // Winter forest floor: deep spruce needle/tree-well core feathering into cool blue canopy-shaded winter snow
  forestFloor: [0.165, 0.265, 0.245],
  forestFloorEdge: [0.585, 0.695, 0.825],
  scrubFloor: [0.34, 0.41, 0.35],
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
  gridSpacingM: 19,
  treelineBaseM: 2135,
  minElevationM: 760,
  maxSlopeDeg: 36.5,
  windSpeed: 1.35,
  windStrength: 0.28,
};

export const PISTE_POLE_STYLE = {
  spacingM: 64,
  poleHeightM: 2.4,
  poleRadiusM: 0.11,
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
