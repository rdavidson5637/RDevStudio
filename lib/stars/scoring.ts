import * as SunCalc from "suncalc";
import { getMoonInfo, getTwilightInfo } from "./astronomy";
import { parseForecastResponse } from "./open-meteo";
import type {
  BestWindow,
  HourlyNightScore,
  LightPollutionLevel,
  OpenMeteoForecastResponse,
  StargazingResult,
  StargazingVerdict,
} from "./types";

export const LIGHT_POLLUTION_POINTS: Record<LightPollutionLevel, number> = {
  city: 4,
  town: 10,
  countryside: 15,
  dark_site: 20,
};

export const LIGHT_POLLUTION_OPTIONS: ReadonlyArray<{
  value: LightPollutionLevel;
  label: string;
  hint: string;
  points: number;
}> = [
  {
    value: "city",
    label: "City",
    hint: "Built-up centre, street lights everywhere",
    points: LIGHT_POLLUTION_POINTS.city,
  },
  {
    value: "town",
    label: "Town",
    hint: "Suburbs or small town with moderate sky glow",
    points: LIGHT_POLLUTION_POINTS.town,
  },
  {
    value: "countryside",
    label: "Countryside",
    hint: "Rural sky away from street lights",
    points: LIGHT_POLLUTION_POINTS.countryside,
  },
  {
    value: "dark_site",
    label: "Dark site",
    hint: "Remote hills, coast or dark sky park",
    points: LIGHT_POLLUTION_POINTS.dark_site,
  },
];

const ALL_NIGHT_CLOUD_OVERRIDE_PERCENT = 80;
const FULL_DARKNESS_HOURS = 6;
const HOUR_MS = 3_600_000;
const TWO_HOURS_MS = 2 * HOUR_MS;

/**
 * Picks the best window from the hourly scores. Only hours that start at or
 * after `nowMs` count, so a page opened (or left open) during the night never
 * suggests a window that has already started. A full 2-hour window must end
 * by `darkEnd`; there is no tolerance past the end of darkness.
 */
export function findBestTwoHourWindow(
  hourly: HourlyNightScore[],
  darkStart: Date | null,
  darkEnd: Date | null,
  nowMs: number | null = null,
): BestWindow | null {
  const sorted = [...hourly]
    .filter((h) => nowMs === null || h.timestampMs >= nowMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);
  if (sorted.length === 0) return null;

  const darkEndMs = darkEnd?.getTime() ?? null;

  type Candidate = {
    startMs: number;
    endMs: number;
    exactScore: number;
    avgEffectiveCloud: number;
    avgTotalCloud: number;
    hours: HourlyNightScore[];
  };

  const fullPairs: Candidate[] = [];
  const allPairs: Candidate[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const first = sorted[i];
    const second = sorted[i + 1];
    if (second.timestampMs - first.timestampMs !== HOUR_MS) continue;

    const startMs = first.timestampMs;
    const rawEndMs = startMs + TWO_HOURS_MS;
    const exactScore = (first.hourScore + second.hourScore) / 2;
    const exactSubPoints =
      (first.cloudPoints + first.moonPoints + second.cloudPoints + second.moonPoints) / 2;
    const avgEffectiveCloud = (first.cloudEffective + second.cloudEffective) / 2;
    const avgTotalCloud = (first.cloudTotal + second.cloudTotal) / 2;

    // Prefer pairs that stay inside the dark window; keep exact sub-point precision in exactScore tie-break.
    const candidate: Candidate = {
      startMs,
      endMs: darkEndMs !== null && rawEndMs > darkEndMs ? darkEndMs : rawEndMs,
      exactScore: exactScore + exactSubPoints * 0.001,
      avgEffectiveCloud,
      avgTotalCloud,
      hours: [first, second],
    };

    allPairs.push(candidate);
    if (darkEndMs === null || rawEndMs <= darkEndMs) {
      fullPairs.push({ ...candidate, endMs: rawEndMs });
    }
  }

  const pool = fullPairs.length > 0 ? fullPairs : allPairs;

  if (pool.length > 0) {
    pool.sort((a, b) => {
      if (Math.abs(b.exactScore - a.exactScore) > 1e-6) {
        return b.exactScore - a.exactScore;
      }
      if (Math.abs(a.avgEffectiveCloud - b.avgEffectiveCloud) > 1e-6) {
        return a.avgEffectiveCloud - b.avgEffectiveCloud;
      }
      return a.startMs - b.startMs;
    });

    const best = pool[0];
    const durationMinutes = Math.max(30, Math.round((best.endMs - best.startMs) / 60_000));
    return {
      startIso: new Date(best.startMs).toISOString(),
      endIso: new Date(best.endMs).toISOString(),
      startMs: best.startMs,
      endMs: best.endMs,
      durationMinutes,
      score: Math.round(average(best.hours.map((h) => h.hourScore))),
      avgTotalCloud: Math.round(best.avgTotalCloud),
      avgEffectiveCloud: Math.round(best.avgEffectiveCloud),
      moonAboveHorizon: best.hours.some((h) => h.moonAboveHorizon),
      hours: best.hours,
    };
  }

  // Fallback for very short dark windows (< 2 consecutive hourly points).
  const bestSingle = [...sorted].sort((a, b) => {
    if (b.hourScore !== a.hourScore) return b.hourScore - a.hourScore;
    if (a.cloudEffective !== b.cloudEffective) return a.cloudEffective - b.cloudEffective;
    return a.timestampMs - b.timestampMs;
  })[0];

  const startMs = darkStart ? Math.max(darkStart.getTime(), bestSingle.timestampMs) : bestSingle.timestampMs;
  const endMs =
    darkEndMs !== null ? Math.min(darkEndMs, startMs + HOUR_MS) : startMs + HOUR_MS;
  const safeEndMs = endMs > startMs ? endMs : startMs + HOUR_MS;

  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(safeEndMs).toISOString(),
    startMs,
    endMs: safeEndMs,
    durationMinutes: Math.max(30, Math.round((safeEndMs - startMs) / 60_000)),
    score: bestSingle.hourScore,
    avgTotalCloud: Math.round(bestSingle.cloudTotal),
    avgEffectiveCloud: Math.round(bestSingle.cloudEffective),
    moonAboveHorizon: bestSingle.moonAboveHorizon,
    hours: [bestSingle],
  };
}

export interface ScoreNightInput {
  lat: number;
  lon: number;
  lightPollution: LightPollutionLevel;
  forecast: OpenMeteoForecastResponse;
  referenceDate?: Date;
  /** Current time. Hours before this are left out of the best window. Defaults to referenceDate. */
  now?: Date;
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

function buildSummary(
  verdict: StargazingVerdict,
  cloudOverride: boolean,
  avgTotalCloud: number | null,
  moonIllumPercent: number,
  lightPollution: LightPollutionLevel,
): string {
  if (verdict === "Too light") {
    return "The sun stays too close to the horizon tonight for proper darkness (never staying 12 degrees below). Wait until mid-July for darker nights.";
  }

  if (cloudOverride) {
    return "Cloud stays above 80% through the dark hours, so it is a No regardless of the other factors.";
  }

  const cloudText = avgTotalCloud !== null ? `${Math.round(avgTotalCloud)}% average cloud` : "clear skies";
  if (verdict === "Yes") {
    return `Good conditions for tonight: ${cloudText}, moon at ${moonIllumPercent}% lit, and a ${lightPollution.replace("_", " ")} sky.`;
  }

  if (verdict === "Maybe") {
    return `Mixed conditions tonight: ${cloudText} with the moon at ${moonIllumPercent}% lit. Worth stepping outside if gaps open up.`;
  }

  return `Poor conditions tonight: ${cloudText} with the moon at ${moonIllumPercent}% lit.`;
}

/** Whole UTC hours (ms) inside [startMs, endMs], matching Open-Meteo's hourly steps. */
function wholeHoursBetween(startMs: number, endMs: number): number[] {
  const hours: number[] = [];
  for (let ms = Math.ceil(startMs / HOUR_MS) * HOUR_MS; ms <= endMs; ms += HOUR_MS) {
    hours.push(ms);
  }
  return hours;
}

function buildIncompleteSummary(missingDarkHours: number, expectedDarkHours: number): string {
  if (expectedDarkHours === 0) {
    return "The forecast has no cloud data for tonight's dark hours, so there is no verdict yet. Try again later.";
  }
  return `The forecast has no cloud data for ${missingDarkHours} of tonight's ${expectedDarkHours} dark hours, so there is no verdict yet. Try again later.`;
}

export function scoreStargazingNight({
  lat,
  lon,
  lightPollution,
  forecast,
  referenceDate = new Date(),
  now = referenceDate,
}: ScoreNightInput): StargazingResult {
  const twilight = getTwilightInfo(referenceDate, lat, lon);
  const nightMidMs =
    twilight.darkStart && twilight.darkEnd
      ? Math.round((twilight.darkStart.getTime() + twilight.darkEnd.getTime()) / 2)
      : Math.round((twilight.windowStart.getTime() + twilight.windowEnd.getTime()) / 2);
  const nightMidDate = new Date(nightMidMs);

  const moon = getMoonInfo(nightMidDate, lat, lon, {
    start: twilight.windowStart,
    end: twilight.windowEnd,
  });

  const lightPollutionPoints = LIGHT_POLLUTION_POINTS[lightPollution];

  if (twilight.isTooLight || !twilight.darkStart || !twilight.darkEnd) {
    return {
      verdict: "Too light",
      score: null,
      headline: "Too light this time of year",
      summary: buildSummary("Too light", false, null, moon.illuminationPercent, lightPollution),
      cloudOverride: false,
      isTooLight: true,
      forecastComplete: true,
      missingDarkHours: 0,
      breakdown: {
        cloud: 0,
        moon: 0,
        lightPollution: lightPollutionPoints,
        darkness: 0,
        total: 0,
      },
      twilight,
      moon,
      avgEffectiveCloud: null,
      avgTotalCloud: null,
      hourly: [],
      bestWindow: null,
      nightAnchorIso: twilight.windowStart.toISOString(),
    };
  }

  const allCloudPoints = parseForecastResponse(forecast);
  const darkStartMs = twilight.darkStart.getTime();
  const darkEndMs = twilight.darkEnd.getTime();
  const expectedDarkHours = wholeHoursBetween(darkStartMs, darkEndMs);

  let darkCloudPoints = allCloudPoints.filter(
    (point) => point.timestampMs >= darkStartMs && point.timestampMs <= darkEndMs,
  );

  // Every whole hour of the dark window must have usable cloud data. Hours the
  // forecast does not cover (e.g. last evening when the request started at
  // midnight) or returned as null are gaps, not clear sky.
  const presentHourMs = new Set(darkCloudPoints.map((point) => point.timestampMs));
  let missingDarkHours = expectedDarkHours.filter((ms) => !presentHourMs.has(ms)).length;

  // If darkness is short (e.g. 40 min between whole hours), match the nearest hour to midpoint.
  if (expectedDarkHours.length === 0 && allCloudPoints.length > 0) {
    let closest = allCloudPoints[0];
    let bestDelta = Math.abs(closest.timestampMs - nightMidMs);
    for (const point of allCloudPoints) {
      const delta = Math.abs(point.timestampMs - nightMidMs);
      if (delta < bestDelta) {
        closest = point;
        bestDelta = delta;
      }
    }
    if (bestDelta <= 3_600_000) {
      darkCloudPoints = [closest];
    }
  }
  if (darkCloudPoints.length === 0) {
    missingDarkHours = Math.max(missingDarkHours, 1);
  }
  const forecastComplete = missingDarkHours === 0;

  const darknessPointsExact = Math.min(10, (twilight.darkHours / FULL_DARKNESS_HOURS) * 10);
  const darknessPoints = Math.round(darknessPointsExact);

  const hourly: HourlyNightScore[] = darkCloudPoints.map((point) => {
    const dt = new Date(point.timestampMs);
    const sunAltitudeDeg = SunCalc.getPosition(dt, lat, lon).altitude;
    const moonAltitudeDeg = SunCalc.getMoonPosition(dt, lat, lon).altitude;
    const moonIllum = SunCalc.getMoonIllumination(dt);
    const moonAboveHorizon = moonAltitudeDeg > 0;

    const cloudPoints = 50 * (1 - point.effective / 100);
    const moonPoints = moonAboveHorizon ? 20 * (1 - moonIllum.fraction) : 20;
    const hourScore = Math.max(
      0,
      Math.min(100, Math.round(cloudPoints + moonPoints + lightPollutionPoints + darknessPointsExact)),
    );

    return {
      timeIso: point.timeIso,
      timestampMs: point.timestampMs,
      cloudTotal: point.total,
      cloudLow: point.low,
      cloudMid: point.mid,
      cloudHigh: point.high,
      cloudEffective: point.effective,
      sunAltitudeDeg,
      moonAltitudeDeg,
      moonAboveHorizon,
      cloudPoints,
      moonPoints,
      hourScore,
    };
  });

  if (!forecastComplete) {
    return {
      verdict: "Not enough data",
      score: null,
      headline: "Not enough data",
      summary: buildIncompleteSummary(missingDarkHours, expectedDarkHours.length),
      cloudOverride: false,
      isTooLight: false,
      forecastComplete: false,
      missingDarkHours,
      breakdown: {
        cloud: 0,
        moon: 0,
        lightPollution: lightPollutionPoints,
        darkness: darknessPoints,
        total: 0,
      },
      twilight,
      moon,
      avgEffectiveCloud: null,
      avgTotalCloud: null,
      hourly,
      bestWindow: null,
      nightAnchorIso: twilight.windowStart.toISOString(),
    };
  }

  const cloudScore = hourly.length > 0 ? Math.round(average(hourly.map((h) => h.cloudPoints))) : 0;
  const moonScore =
    hourly.length > 0
      ? Math.round(average(hourly.map((h) => h.moonPoints)))
      : Math.round(20 * (1 - moon.illuminationFraction));

  const total = Math.max(
    0,
    Math.min(100, cloudScore + moonScore + lightPollutionPoints + darknessPoints),
  );

  const avgEffectiveCloud =
    hourly.length > 0 ? Math.round(average(hourly.map((h) => h.cloudEffective))) : null;
  const avgTotalCloud =
    hourly.length > 0 ? Math.round(average(hourly.map((h) => h.cloudTotal))) : null;

  const cloudOverride =
    hourly.length > 0 &&
    hourly.every(
      (h) =>
        h.cloudTotal > ALL_NIGHT_CLOUD_OVERRIDE_PERCENT ||
        h.cloudEffective > ALL_NIGHT_CLOUD_OVERRIDE_PERCENT,
    );

  let verdict: StargazingVerdict;
  if (cloudOverride) {
    verdict = "No";
  } else if (total >= 70) {
    verdict = "Yes";
  } else if (total >= 45) {
    verdict = "Maybe";
  } else {
    verdict = "No";
  }

  const bestWindow = findBestTwoHourWindow(
    hourly,
    twilight.darkStart,
    twilight.darkEnd,
    now.getTime(),
  );

  return {
    verdict,
    score: total,
    headline: verdict,
    summary: buildSummary(verdict, cloudOverride, avgTotalCloud, moon.illuminationPercent, lightPollution),
    cloudOverride,
    isTooLight: false,
    forecastComplete: true,
    missingDarkHours: 0,
    breakdown: {
      cloud: cloudScore,
      moon: moonScore,
      lightPollution: lightPollutionPoints,
      darkness: darknessPoints,
      total,
    },
    twilight,
    moon,
    avgEffectiveCloud,
    avgTotalCloud,
    hourly,
    bestWindow,
    nightAnchorIso: twilight.windowStart.toISOString(),
  };
}
