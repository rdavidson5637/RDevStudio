import type {
  ForecastConditions,
  HourlySwimForecastPoint,
  OpenMeteoSwimForecastResponse,
} from "./types";

export const OPEN_METEO_SWIM_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const FORECAST_VARIABLES = [
  "temperature_2m",
  "precipitation",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "weather_code",
].join(",");

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseOpenMeteoTimeMs(raw: string, utcOffsetSeconds: number): number {
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(raw)) {
    return Date.parse(raw);
  }
  const normalized = raw.length === 16 ? `${raw}:00Z` : `${raw}Z`;
  const asUtcMs = Date.parse(normalized);
  return asUtcMs - utcOffsetSeconds * 1000;
}

/**
 * Builds an Open-Meteo Forecast API URL for Sea Swim wind, gusts, direction,
 * air temperature, weather code and the last 48 hours of rainfall (`past_days=2`).
 */
export function buildSwimForecastUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(5),
    longitude: lon.toFixed(5),
    hourly: FORECAST_VARIABLES,
    current: FORECAST_VARIABLES,
    past_days: "2",
    forecast_days: "2",
    timezone: "UTC",
  });
  return `${OPEN_METEO_SWIM_FORECAST_URL}?${params.toString()}`;
}

export function parseSwimForecastResponse(
  data: OpenMeteoSwimForecastResponse,
  fetchedAtIso?: string,
): ForecastConditions {
  const offset = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 0;
  const hourly: HourlySwimForecastPoint[] = [];

  if (data.hourly && Array.isArray(data.hourly.time)) {
    for (let i = 0; i < data.hourly.time.length; i++) {
      const timestampMs = parseOpenMeteoTimeMs(data.hourly.time[i], offset);
      if (Number.isNaN(timestampMs)) continue;
      hourly.push({
        timeIso: new Date(timestampMs).toISOString(),
        timestampMs,
        airTempC: finiteOrNull(data.hourly.temperature_2m?.[i]),
        precipitationMm: finiteOrNull(data.hourly.precipitation?.[i]),
        windSpeedKmh: finiteOrNull(data.hourly.wind_speed_10m?.[i]),
        windGustsKmh: finiteOrNull(data.hourly.wind_gusts_10m?.[i]),
        windDirectionDeg: finiteOrNull(data.hourly.wind_direction_10m?.[i]),
        weatherCode: finiteOrNull(data.hourly.weather_code?.[i]),
      });
    }
  }

  let referenceMs: number | null = null;
  let dataAsOf: string | null = null;
  if (data.current?.time) {
    const ms = parseOpenMeteoTimeMs(data.current.time, offset);
    if (!Number.isNaN(ms)) {
      referenceMs = ms;
      dataAsOf = new Date(ms).toISOString();
    }
  }

  if (referenceMs === null && hourly.length > 0) {
    const fallbackMs = fetchedAtIso ? Date.parse(fetchedAtIso) : NaN;
    if (!Number.isNaN(fallbackMs)) {
      referenceMs = fallbackMs;
      dataAsOf = new Date(fallbackMs).toISOString();
    } else {
      const last = hourly[hourly.length - 1];
      referenceMs = last.timestampMs;
      dataAsOf = last.timeIso;
    }
  }

  // Sum hourly precipitation over the 48 hours up to and including referenceMs
  let rainLast48hMm: number | null = null;
  if (referenceMs !== null && hourly.length > 0) {
    const windowStart = referenceMs - FORTY_EIGHT_HOURS_MS;
    const pastPoints = hourly.filter(
      (pt) =>
        pt.timestampMs > windowStart &&
        pt.timestampMs <= referenceMs &&
        pt.precipitationMm !== null,
    );
    if (pastPoints.length > 0) {
      const sum = pastPoints.reduce((acc, pt) => acc + (pt.precipitationMm ?? 0), 0);
      rainLast48hMm = Number(sum.toFixed(1));
    }
  }

  // Collect WMO weather codes for the next 3 hours for thunder checks (95, 96, 99)
  const next3HoursWeatherCodes: number[] = [];
  if (referenceMs !== null) {
    const currentCode = finiteOrNull(data.current?.weather_code);
    if (currentCode !== null) {
      next3HoursWeatherCodes.push(currentCode);
    }
    const windowEnd = referenceMs + THREE_HOURS_MS;
    for (const pt of hourly) {
      if (pt.timestampMs >= referenceMs && pt.timestampMs <= windowEnd && pt.weatherCode !== null) {
        if (!next3HoursWeatherCodes.includes(pt.weatherCode)) {
          next3HoursWeatherCodes.push(pt.weatherCode);
        }
      }
    }
  }

  const nearestHour =
    referenceMs !== null && hourly.length > 0
      ? hourly.reduce((best, pt) =>
          Math.abs(pt.timestampMs - referenceMs) < Math.abs(best.timestampMs - referenceMs)
            ? pt
            : best,
        )
      : null;

  const airTempC = finiteOrNull(data.current?.temperature_2m) ?? nearestHour?.airTempC ?? null;
  const windSpeedKmh =
    finiteOrNull(data.current?.wind_speed_10m) ?? nearestHour?.windSpeedKmh ?? null;
  const windGustsKmh =
    finiteOrNull(data.current?.wind_gusts_10m) ?? nearestHour?.windGustsKmh ?? null;
  const windDirectionDeg =
    finiteOrNull(data.current?.wind_direction_10m) ?? nearestHour?.windDirectionDeg ?? null;
  const weatherCode = finiteOrNull(data.current?.weather_code) ?? nearestHour?.weatherCode ?? null;

  const available =
    windSpeedKmh !== null || windGustsKmh !== null || airTempC !== null || rainLast48hMm !== null;

  return {
    available,
    dataAsOf: available ? (dataAsOf ?? fetchedAtIso ?? null) : null,
    airTempC,
    windSpeedKmh,
    windGustsKmh,
    windDirectionDeg,
    weatherCode,
    rainLast48hMm,
    next3HoursWeatherCodes,
    hourly,
  };
}
