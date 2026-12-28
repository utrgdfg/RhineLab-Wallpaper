const clampHour = (value, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(23, Math.round(n)));
};

/**
 * Compute whether the local wall clock falls in the dark period.
 * Returns null when dayStart === nightStart (ambiguous; keep manual theme).
 */
export function scheduledDark(date, dayStart = 7, nightStart = 19) {
  const day = clampHour(dayStart, 7);
  const night = clampHour(nightStart, 19);
  if (day === night) return null;
  const hour = date.getHours();
  if (day < night) return hour < day || hour >= night;
  // Reversed overnight window (e.g. dayStart 22, nightStart 6)
  return hour >= night && hour < day;
}

/**
 * Stateful resolver that honours a temporary manual flip within the current
 * day/night window and automatically resumes scheduling once the next window arrives.
 */
export function createThemeSchedule() {
  /** @type {{ slot: boolean, dark: boolean } | null} */
  let override = null;

  const clearOverride = () => {
    override = null;
  };

  const resolve = (prefs, date = new Date()) => {
    if (!prefs?.autothemebytime) {
      override = null;
      return Boolean(prefs?.dark);
    }
    const auto = scheduledDark(date, prefs.daystart, prefs.nightstart);
    if (auto === null) return Boolean(prefs?.dark);
    if (override && override.slot === auto) return override.dark;
    override = null;
    return auto;
  };

  const setManualOverride = (targetDark, prefs, date = new Date()) => {
    const next = Boolean(targetDark);
    if (prefs?.autothemebytime) {
      const auto = scheduledDark(date, prefs.daystart, prefs.nightstart);
      if (auto !== null) override = { slot: auto, dark: next };
    } else {
      override = null;
    }
    return next;
  };

  return { resolve, setManualOverride, clearOverride };
}
