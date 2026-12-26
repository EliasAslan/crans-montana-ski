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
    azimuthDeg: 137,
    altitudeDeg: 11.5,
    sunPos: solarPosition(137, 11.5),
    sunColor: new THREE.Color(0xffe6c2),
    sunIntensity: 1.50,
    hemiSky: new THREE.Color(0xc2dcf8),
    hemiGround: new THREE.Color(0x4b6380),
    hemiIntensity: 0.72,
    skyZenith: new THREE.Color(0x4e84c4),
    skyHorizon: new THREE.Color(0xdbe8f5),
    sunGlow: new THREE.Color(0xffdfa8),
    fogColor: new THREE.Color(0xd2e2f2),
    fogDensity: 0.000048,
    cloudTint: new THREE.Color(0xf6efe6),
    flareOpacity: 0.78,
    exposure: 1.05,
    windowGlow: 0.58,
  },
  noon: {
    azimuthDeg: 177,
    altitudeDeg: 22.6,
    sunPos: solarPosition(177, 22.6),
    sunColor: new THREE.Color(0xfff9f0),
    sunIntensity: 1.54,
    hemiSky: new THREE.Color(0xe0efff),
    hemiGround: new THREE.Color(0x5a708c),
    hemiIntensity: 0.76,
    skyZenith: new THREE.Color(0x4580c7),
    skyHorizon: new THREE.Color(0xd4e5f5),
    sunGlow: new THREE.Color(0xfff3d4),
    fogColor: new THREE.Color(0xcfe0f2),
    fogDensity: 0.000040,
    cloudTint: new THREE.Color(0xf2f6fc),
    flareOpacity: 0.52,
    exposure: 1.06,
    windowGlow: 0.22,
  },
  golden: {
    azimuthDeg: 230,
    altitudeDeg: 7.8,
    sunPos: solarPosition(230, 7.8),
    sunColor: new THREE.Color(0xffd29d),
    sunIntensity: 1.65,
    hemiSky: new THREE.Color(0x9abbe6),
    hemiGround: new THREE.Color(0x37496b),
    hemiIntensity: 0.74,
    skyZenith: new THREE.Color(0x233e70),
    skyHorizon: new THREE.Color(0x9fb5d2),
    sunGlow: new THREE.Color(0xffb566),
    fogColor: new THREE.Color(0x9ab0ce),
    fogDensity: 0.000050,
    cloudTint: new THREE.Color(0xebd2c5),
    flareOpacity: 0.95,
    exposure: 1.08,
    windowGlow: 1.65,
  },
};

// Crisp Lonely Mountains-inspired winter snow & alpine slate palette
export const TERRAIN_PALETTE = {
  powderHigh: [0.88, 0.915, 0.96],
  powderLow: [0.76, 0.805, 0.85],
  groomedSnow: [0.99, 0.995, 1.00],
  bermShadow: [0.76, 0.83, 0.92],
  villageGround: [0.72, 0.75, 0.78],
  rockCrevice: [0.13, 0.15, 0.20],
  rockSlate: [0.31, 0.35, 0.42],
  rockFace: [0.46, 0.50, 0.55],
  rockHighlight: [0.63, 0.66, 0.71],
  valleyForest: [0.24, 0.36, 0.36],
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
  timberPalette: [0x926847, 0x7d563a, 0xa37854],
  plasterPalette: [0xe3ddd2, 0xd7d0c3, 0xebe6dc],
  slatePalette: [0x586270, 0x67717f],
};

export const FOREST_STYLE = {
  gridSpacingM: 28,
  treelineBaseM: 2095,
  minElevationM: 760,
  maxSlopeDeg: 33.5,
  windSpeed: 1.45,
  windStrength: 0.34,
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
