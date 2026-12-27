/**
 * Lightweight Shared Environment State (Phase 1 Foundation).
 *
 * Single plain-data record for wind, weather, time of day, snow conditions,
 * temperature, and visibility — ready for future weather, VFX, snow, cloth,
 * and hybrid audio systems without introducing an event framework.
 */

const DEFAULT_ENVIRONMENT_STATE = {
  wind: {
    dirX: 0.84,
    dirZ: 0.54,
    speedMs: 4.5,
    gustiness: 0.25,
  },
  weather: "clear",       // "clear" | "overcast" | "snowfall" | "storm"
  timeOfDay: "noon",      // "morning" | "noon" | "golden"
  snowCondition: "packed", // "groomed_firm" | "packed" | "powder" | "icy" | "slush"
  temperatureC: -4,
  visibilityM: 14000,
};

const WEATHER_DEFAULTS = {
  clear: { visibilityM: 14000, windSpeedMs: 4.5, temperatureC: -4 },
  overcast: { visibilityM: 7500, windSpeedMs: 6.5, temperatureC: -5 },
  snowfall: { visibilityM: 2800, windSpeedMs: 8.5, temperatureC: -7 },
  storm: { visibilityM: 1100, windSpeedMs: 16.0, temperatureC: -11 },
};

const TIME_TEMP_OFFSET = {
  morning: -3,
  noon: 0,
  golden: -2,
};

export function createEnvironmentState(initial = {}) {
  const state = {
    wind: { ...DEFAULT_ENVIRONMENT_STATE.wind, ...(initial.wind || {}) },
    weather: initial.weather || DEFAULT_ENVIRONMENT_STATE.weather,
    timeOfDay: initial.timeOfDay || DEFAULT_ENVIRONMENT_STATE.timeOfDay,
    snowCondition: initial.snowCondition || DEFAULT_ENVIRONMENT_STATE.snowCondition,
    temperatureC: initial.temperatureC ?? DEFAULT_ENVIRONMENT_STATE.temperatureC,
    visibilityM: initial.visibilityM ?? DEFAULT_ENVIRONMENT_STATE.visibilityM,
  };

  function getState() {
    return state;
  }

  function getSnapshot() {
    return {
      wind: { ...state.wind },
      weather: state.weather,
      timeOfDay: state.timeOfDay,
      snowCondition: state.snowCondition,
      temperatureC: state.temperatureC,
      visibilityM: state.visibilityM,
    };
  }

  function setTimeOfDay(presetKey) {
    if (!presetKey) return state;
    state.timeOfDay = presetKey;
    const baseTemp = WEATHER_DEFAULTS[state.weather]?.temperatureC ?? DEFAULT_ENVIRONMENT_STATE.temperatureC;
    state.temperatureC = baseTemp + (TIME_TEMP_OFFSET[presetKey] ?? 0);
    return state;
  }

  function setWeather(weatherId) {
    const preset = WEATHER_DEFAULTS[weatherId];
    if (!preset) return state;
    state.weather = weatherId;
    state.visibilityM = preset.visibilityM;
    state.wind.speedMs = preset.windSpeedMs;
    state.temperatureC = preset.temperatureC + (TIME_TEMP_OFFSET[state.timeOfDay] ?? 0);
    return state;
  }

  function update(partial = {}) {
    if (partial.wind) Object.assign(state.wind, partial.wind);
    if (typeof partial.weather === "string") setWeather(partial.weather);
    if (typeof partial.timeOfDay === "string") setTimeOfDay(partial.timeOfDay);
    if (typeof partial.snowCondition === "string") state.snowCondition = partial.snowCondition;
    if (typeof partial.temperatureC === "number") state.temperatureC = partial.temperatureC;
    if (typeof partial.visibilityM === "number") state.visibilityM = partial.visibilityM;
    return state;
  }

  function reset() {
    Object.assign(state.wind, DEFAULT_ENVIRONMENT_STATE.wind);
    state.weather = DEFAULT_ENVIRONMENT_STATE.weather;
    state.timeOfDay = DEFAULT_ENVIRONMENT_STATE.timeOfDay;
    state.snowCondition = DEFAULT_ENVIRONMENT_STATE.snowCondition;
    state.temperatureC = DEFAULT_ENVIRONMENT_STATE.temperatureC;
    state.visibilityM = DEFAULT_ENVIRONMENT_STATE.visibilityM;
    return state;
  }

  return {
    state,
    getState,
    getSnapshot,
    setTimeOfDay,
    setWeather,
    update,
    reset,
  };
}
