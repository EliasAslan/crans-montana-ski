/**
 * Centralized Quality Profiles (integrated-GPU-first).
 * Primary development benchmark: Intel Arc 140V (default: "medium").
 * Lower-performance compatibility target: Intel UHD 630 ("integrated").
 *
 * Treat draw-call, triangle, and cache limits as initial provisional budgets —
 * validate with real frame times, memory, and loading stalls.
 */

export const QUALITY_PROFILES = {
  integrated: {
    id: "integrated",
    label: "Integrated (UHD 630)",
    description: "Lowest GPU & memory footprint targeting older integrated graphics (1280×720).",
    pixelRatioMax: 1.0,
    shadowMapSize: 1024,
    shadowIntervalMs: 160,
    shadowExtentSki: 96,
    shadowExtentMapMax: 1800,
    terrain: {
      lodScale: 0.78,
      maxCacheBytes: 96 * 1024 * 1024,
      maxResidentLod0: 14,
      maxResidentLod1: 24,
      maxConcurrentFetches: 2,
      maxUploadsPerFrame: 1,
      uploadBudgetMs: 3.5,
      anisotropy: 2,
      protectedRadiusM: 1200,
    },
    forest: {
      t1Dist: 360,
      t2Dist: 1750,
      maxVisibleDist: 6800,
      shadowDist: 0,
    },
    particles: {
      snowDrawFraction: 0.5, // 900 / 1800 GPU-wrapped snow points
      sprayScale: 0.55,
    },
  },
  medium: {
    id: "medium",
    label: "Medium (Arc 140V)",
    description: "Balanced visual quality and smooth streaming tuned for Intel Arc 140V.",
    pixelRatioMax: 1.25,
    shadowMapSize: 1536,
    shadowIntervalMs: 100,
    shadowExtentSki: 120,
    shadowExtentMapMax: 2600,
    terrain: {
      lodScale: 1.0,
      maxCacheBytes: 144 * 1024 * 1024,
      maxResidentLod0: 24,
      maxResidentLod1: 36,
      maxConcurrentFetches: 3,
      maxUploadsPerFrame: 1,
      uploadBudgetMs: 4.5,
      anisotropy: 4,
      protectedRadiusM: 1500,
    },
    forest: {
      t1Dist: 520,
      t2Dist: 2600,
      maxVisibleDist: 9500,
      shadowDist: 1100,
    },
    particles: {
      snowDrawFraction: 1.0,
      sprayScale: 1.0,
    },
  },
  high: {
    id: "high",
    label: "High",
    description: "Extended LOD distances, crisper shadows, and generous terrain cache.",
    pixelRatioMax: 1.5,
    shadowMapSize: 2048,
    shadowIntervalMs: 80,
    shadowExtentSki: 150,
    shadowExtentMapMax: 3200,
    terrain: {
      lodScale: 1.28,
      maxCacheBytes: 224 * 1024 * 1024,
      maxResidentLod0: 36,
      maxResidentLod1: 54,
      maxConcurrentFetches: 4,
      maxUploadsPerFrame: 2,
      uploadBudgetMs: 6.0,
      anisotropy: 8,
      protectedRadiusM: 1900,
    },
    forest: {
      t1Dist: 720,
      t2Dist: 3400,
      maxVisibleDist: 12000,
      shadowDist: 1400,
    },
    particles: {
      snowDrawFraction: 1.0,
      sprayScale: 1.0,
    },
  },
};

export const QUALITY_PROFILE_ORDER = ["integrated", "medium", "high"];
export const DEFAULT_QUALITY_PROFILE = "medium";

export function detectInitialQualityProfile(urlProfile = null) {
  if (urlProfile && QUALITY_PROFILES[urlProfile]) return urlProfile;
  try {
    const saved = window.localStorage?.getItem("cm_quality_profile");
    if (saved && QUALITY_PROFILES[saved]) return saved;
  } catch {}
  return DEFAULT_QUALITY_PROFILE;
}

export function createQualityProfileManager(initialId = DEFAULT_QUALITY_PROFILE) {
  let activeId = QUALITY_PROFILES[initialId] ? initialId : DEFAULT_QUALITY_PROFILE;
  const listeners = new Set();

  function getProfile() {
    return QUALITY_PROFILES[activeId];
  }

  function setProfile(id) {
    if (!QUALITY_PROFILES[id] || id === activeId) return getProfile();
    activeId = id;
    try {
      window.localStorage?.setItem("cm_quality_profile", activeId);
    } catch {}
    const profile = QUALITY_PROFILES[activeId];
    for (const cb of listeners) {
      try {
        cb(profile);
      } catch (err) {
        console.warn("Quality profile listener failed:", err);
      }
    }
    return profile;
  }

  function onChange(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  return {
    getProfile,
    getActiveId: () => activeId,
    setProfile,
    listProfiles: () => QUALITY_PROFILE_ORDER.map((id) => ({
      id,
      label: QUALITY_PROFILES[id].label,
      description: QUALITY_PROFILES[id].description,
    })),
    onChange,
  };
}
