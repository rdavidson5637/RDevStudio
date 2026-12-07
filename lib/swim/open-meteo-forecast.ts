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

  let currentAsOfMs: number | null = null;
  if (data.current?.time) {
    const ms = parseOpenMeteoTimeMs(data.current.time, offset);
    if (!Number.isNaN(ms)) {
      currentAsOfMs = ms;
    }
  }

  const fromCurrent = {
    airTempC: finiteOrNull(data.current?.temperature_2m),
    windSpeedKmh: finiteOrNull(data.current?.wind_speed_10m),
    windGustsKmh: finiteOrNull(data.current?.wind_gusts_10m),
    windDirectionDeg: finiteOrNull(data.current?.wind_direction_10m),
    weatherCode: finiteOrNull(data.current?.weather_code),
  };
  const isPopulated = (pt: typeof fromCurrent) =>
    pt.windSpeedKmh !== null ||
    pt.windGustsKmh !== null ||
    pt.airTempC !== null ||
    pt.weatherCode !== null;

  // Every value shown comes from one reading, and dataAsOf is that reading's own time.
  // Never label an hourly fallback point with current.time or fetchedAtIso.
  let reading: typeof fromCurrent | null = null;
  let referenceMs: number | null = null;
  let dataAsOf: string | null = null;

  if (currentAsOfMs !== null && isPopulated(fromCurrent)) {
    reading = fromCurrent;
    referenceMs = currentAsOfMs;
    dataAsOf = new Date(currentAsOfMs).toISOString();
  } else {
    const fetchedMs = fetchedAtIso ? Date.parse(fetchedAtIso) : NaN;
    const targetMs = currentAsOfMs ?? (Number.isNaN(fetchedMs) ? null : fetchedMs);
    const populated = hourly.filter((pt) => isPopulated(pt));
    const chosen =
      targetMs === null
        ? (populated[populated.length - 1] ?? null)
        : populated.reduce<HourlySwimForecastPoint | null>(
            (best, pt) =>
              best === null ||
              Math.abs(pt.timestampMs - targetMs) < Math.abs(best.timestampMs - targetMs)
                ? pt
                : best,
            null,
          );
    if (chosen) {
      reading = chosen;
      referenceMs = chosen.timestampMs;
      dataAsOf = chosen.timeIso;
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
    if (reading?.weatherCode !== null && reading?.weatherCode !== undefined) {
      next3HoursWeatherCodes.push(reading.weatherCode);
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

  const airTempC = reading?.airTempC ?? null;
  const windSpeedKmh = reading?.windSpeedKmh ?? null;
  const windGustsKmh = reading?.windGustsKmh ?? null;
  const windDirectionDeg = reading?.windDirectionDeg ?? null;
  const weatherCode = reading?.weatherCode ?? null;

  const available = reading !== null;

  return {
    available,
    dataAsOf,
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
