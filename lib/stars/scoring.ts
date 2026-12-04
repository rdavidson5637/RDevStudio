import * as SunCalc from "suncalc";
import { getMoonInfo, getTwilightInfo } from "./astronomy";
import { parseForecastResponse } from "./open-meteo";
import type {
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

export interface ScoreNightInput {
  lat: number;
  lon: number;
  lightPollution: LightPollutionLevel;
  forecast: OpenMeteoForecastResponse;
  referenceDate?: Date;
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

export function scoreStargazingNight({
  lat,
  lon,
  lightPollution,
  forecast,
  referenceDate = new Date(),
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
      nightAnchorIso: twilight.windowStart.toISOString(),
    };
  }

  const allCloudPoints = parseForecastResponse(forecast);
  const darkStartMs = twilight.darkStart.getTime();
  const darkEndMs = twilight.darkEnd.getTime();

  let darkCloudPoints = allCloudPoints.filter(
    (point) => point.timestampMs >= darkStartMs && point.timestampMs <= darkEndMs,
  );

  // If darkness is short (e.g. 40 min between whole hours), match the nearest hour to midpoint.
  if (darkCloudPoints.length === 0 && allCloudPoints.length > 0) {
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

  return {
    verdict,
    score: total,
    headline: verdict,
    summary: buildSummary(verdict, cloudOverride, avgTotalCloud, moon.illuminationPercent, lightPollution),
    cloudOverride,
    isTooLight: false,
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
    nightAnchorIso: twilight.windowStart.toISOString(),
  };
}
