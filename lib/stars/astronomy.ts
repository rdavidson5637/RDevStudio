import * as SunCalc from "suncalc";
import type { MoonInfo, TwilightInfo } from "./types";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const DARK_ALTITUDE_DEG = -12;
const MIN_DARK_HOURS_FOR_STARGAZING = 0.5;
const SAMPLE_STEP_MINUTES = 2;

const MOON_PHASE_NAMES = [
  "New Moon",
  "Waxing Crescent",
  "First Quarter",
  "Waxing Gibbous",
  "Full Moon",
  "Waning Gibbous",
  "Last Quarter",
  "Waning Crescent",
] as const;

export function getMoonPhaseName(phase: number): string {
  const normalized = ((phase % 1) + 1) % 1;
  const index = Math.round(normalized * 8) % 8;
  return MOON_PHASE_NAMES[index];
}

/**
 * Returns the [solarNoon, nextSolarNoon] window covering "tonight" for the
 * given instant. If it is currently after midnight and before sunrise, this
 * keeps the user on the night currently in progress.
 */
export function getNightWindow(
  referenceDate: Date,
  lat: number,
  lon: number,
): { windowStart: Date; windowEnd: Date; eveningDay: Date; morningDay: Date } {
  const todayTimes = SunCalc.getTimes(referenceDate, lat, lon);
  const yesterdayDate = new Date(referenceDate.getTime() - MS_PER_DAY);
  const tomorrowDate = new Date(referenceDate.getTime() + MS_PER_DAY);

  const sunAltNow = SunCalc.getPosition(referenceDate, lat, lon).altitude;
  const beforeNoon = referenceDate.getTime() < todayTimes.solarNoon.getTime();
  const beforeSunrise =
    todayTimes.sunrise !== null
      ? referenceDate.getTime() < todayTimes.sunrise.getTime()
      : sunAltNow < 0;

  if (beforeNoon && (beforeSunrise || sunAltNow < 0)) {
    const yesterdayTimes = SunCalc.getTimes(yesterdayDate, lat, lon);
    return {
      windowStart: yesterdayTimes.solarNoon,
      windowEnd: todayTimes.solarNoon,
      eveningDay: yesterdayTimes.solarNoon,
      morningDay: todayTimes.solarNoon,
    };
  }

  const tomorrowTimes = SunCalc.getTimes(tomorrowDate, lat, lon);
  return {
    windowStart: todayTimes.solarNoon,
    windowEnd: tomorrowTimes.solarNoon,
    eveningDay: todayTimes.solarNoon,
    morningDay: tomorrowTimes.solarNoon,
  };
}

export function getTwilightInfo(referenceDate: Date, lat: number, lon: number): TwilightInfo {
  const { windowStart, windowEnd, eveningDay, morningDay } = getNightWindow(
    referenceDate,
    lat,
    lon,
  );
  const eveningTimes = SunCalc.getTimes(eveningDay, lat, lon);
  const morningTimes = SunCalc.getTimes(morningDay, lat, lon);

  const startMs = windowStart.getTime();
  const endMs = windowEnd.getTime();
  const stepMs = SAMPLE_STEP_MINUTES * MS_PER_MINUTE;

  let minSunAltitudeDeg = Infinity;
  let firstDarkMs: number | null = null;
  let lastDarkMs: number | null = null;
  let darkSampleCount = 0;

  for (let ms = startMs; ms <= endMs; ms += stepMs) {
    const altDeg = SunCalc.getPosition(new Date(ms), lat, lon).altitude;
    if (altDeg < minSunAltitudeDeg) {
      minSunAltitudeDeg = altDeg;
    }
    if (altDeg <= DARK_ALTITUDE_DEG) {
      if (firstDarkMs === null) {
        firstDarkMs = ms;
      }
      lastDarkMs = ms;
      darkSampleCount += 1;
    }
  }

  const darkHours =
    darkSampleCount > 0 ? (darkSampleCount * SAMPLE_STEP_MINUTES) / 60 : 0;
  const isTooLight = darkHours < MIN_DARK_HOURS_FOR_STARGAZING;

  return {
    windowStart,
    windowEnd,
    sunset: eveningTimes.sunset,
    civilDusk: eveningTimes.dusk,
    nauticalDusk: eveningTimes.nauticalDusk,
    astronomicalDusk: eveningTimes.night,
    astronomicalDawn: morningTimes.nightEnd,
    nauticalDawn: morningTimes.nauticalDawn,
    civilDawn: morningTimes.dawn,
    sunrise: morningTimes.sunrise,
    darkStart: firstDarkMs !== null ? new Date(firstDarkMs) : null,
    darkEnd: lastDarkMs !== null ? new Date(lastDarkMs) : null,
    darkHours,
    minSunAltitudeDeg,
    isTooLight,
  };
}

function pickTimeInWindow(
  candidates: Array<Date | undefined>,
  windowStartMs: number,
  windowEndMs: number,
): Date | null {
  const inWindow = candidates
    .filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()))
    .filter((d) => d.getTime() >= windowStartMs && d.getTime() <= windowEndMs)
    .sort((a, b) => a.getTime() - b.getTime());
  return inWindow[0] ?? null;
}

export function getMoonInfo(
  date: Date,
  lat: number,
  lon: number,
  window?: { start: Date; end: Date },
): MoonInfo {
  const illum = SunCalc.getMoonIllumination(date);
  const phaseName = getMoonPhaseName(illum.phase);

  if (window) {
    const startMs = window.start.getTime();
    const endMs = window.end.getTime();
    const dayBefore = SunCalc.getMoonTimes(new Date(startMs - MS_PER_DAY), lat, lon, 0);
    const dayStart = SunCalc.getMoonTimes(window.start, lat, lon, 0);
    const dayEnd = SunCalc.getMoonTimes(window.end, lat, lon, 0);

    const rise = pickTimeInWindow([dayBefore.rise, dayStart.rise, dayEnd.rise], startMs, endMs);
    const set = pickTimeInWindow([dayBefore.set, dayStart.set, dayEnd.set], startMs, endMs);

    const midAlt = SunCalc.getMoonPosition(date, lat, lon).altitude;
    const alwaysUp = rise === null && set === null && midAlt > 0;
    const alwaysDown = rise === null && set === null && midAlt <= 0;

    return {
      phase: illum.phase,
      phaseName,
      illuminationFraction: illum.fraction,
      illuminationPercent: Math.round(illum.fraction * 100),
      waxing: illum.waxing,
      rise,
      set,
      alwaysUp,
      alwaysDown,
    };
  }

  const times = SunCalc.getMoonTimes(date, lat, lon, 0);
  return {
    phase: illum.phase,
    phaseName,
    illuminationFraction: illum.fraction,
    illuminationPercent: Math.round(illum.fraction * 100),
    waxing: illum.waxing,
    rise: times.rise ?? null,
    set: times.set ?? null,
    alwaysUp: Boolean(times.alwaysUp),
    alwaysDown: Boolean(times.alwaysDown),
  };
}
