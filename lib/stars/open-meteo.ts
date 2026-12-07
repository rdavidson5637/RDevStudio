import { isValidTimeZone } from "./time";
import type {
  HourlyCloudPoint,
  LightPollutionLevel,
  OpenMeteoForecastResponse,
  OpenMeteoGeocodingResponse,
  PlaceSuggestion,
} from "./types";

export const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const OPEN_METEO_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/**
 * Combines low, mid and high cloud layers into an optical blocking percentage.
 * Low stratus/fog blocks stars almost completely (1.0), mid cloud mostly blocks
 * them (0.85), and thin high cirrus is semi-transparent (0.55).
 */
export function computeEffectiveCloud(
  low: number,
  mid: number,
  high: number,
  total?: number,
): number {
  const l = clampPercent(low);
  const m = clampPercent(mid);
  const h = clampPercent(high);

  if (l === 0 && m === 0 && h === 0 && typeof total === "number" && total > 0) {
    return Math.round(clampPercent(total));
  }

  const clearFraction = (1 - l / 100) * (1 - 0.85 * (m / 100)) * (1 - 0.55 * (h / 100));
  return Math.round((1 - clearFraction) * 100);
}

export function buildForecastUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(5),
    longitude: lon.toFixed(5),
    hourly: "cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high",
    timezone: "UTC",
    // After midnight the night in progress began yesterday evening (UTC), so
    // ask for the previous day too. Without it the evening hours are missing.
    past_days: "1",
    forecast_days: "3",
  });
  return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
}

export function buildGeocodingUrl(query: string): string {
  const params = new URLSearchParams({
    name: query.trim(),
    count: "5",
    language: "en",
    format: "json",
  });
  return `${OPEN_METEO_GEOCODING_URL}?${params.toString()}`;
}

function parseOpenMeteoTimeMs(raw: string, utcOffsetSeconds: number): number {
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(raw)) {
    return Date.parse(raw);
  }
  const asUtcMs = Date.parse(`${raw}:00Z`.replace(/:00:00Z$/, ":00Z"));
  return asUtcMs - utcOffsetSeconds * 1000;
}

function readPercent(values: ReadonlyArray<number | null> | undefined, index: number): number | null {
  const value = values?.[index];
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return clampPercent(value);
}

/**
 * Parses hourly cloud data. An hour is only kept when all four cloud values are
 * present numbers: missing or null values mean the forecast has no data for that
 * hour, which must not be read as clear sky. Scoring treats dropped hours as gaps.
 */
export function parseForecastResponse(data: OpenMeteoForecastResponse): HourlyCloudPoint[] {
  const hourly = data.hourly;
  if (!hourly || !Array.isArray(hourly.time)) {
    return [];
  }

  const offset = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 0;
  const points: HourlyCloudPoint[] = [];

  for (let i = 0; i < hourly.time.length; i++) {
    const rawTime = hourly.time[i];
    const timestampMs = parseOpenMeteoTimeMs(rawTime, offset);
    if (Number.isNaN(timestampMs)) continue;

    const total = readPercent(hourly.cloud_cover, i);
    const low = readPercent(hourly.cloud_cover_low, i);
    const mid = readPercent(hourly.cloud_cover_mid, i);
    const high = readPercent(hourly.cloud_cover_high, i);
    if (total === null || low === null || mid === null || high === null) continue;

    points.push({
      timeIso: new Date(timestampMs).toISOString(),
      timestampMs,
      total,
      low,
      mid,
      high,
      effective: computeEffectiveCloud(low, mid, high, total),
    });
  }

  return points;
}

export interface LoadedForecast {
  data: OpenMeteoForecastResponse;
  lat: number;
  lon: number;
  fetchedAt: Date;
}

/**
 * Returns the loaded forecast only if it was fetched for these coordinates.
 * While a new place is loading, the previous place's forecast is not shown.
 */
export function forecastForLocation(
  loaded: LoadedForecast | null,
  lat: number,
  lon: number,
): LoadedForecast | null {
  if (!loaded) return null;
  return loaded.lat === lat && loaded.lon === lon ? loaded : null;
}

function suggestLightPollution(population?: number): LightPollutionLevel {
  if (typeof population !== "number") return "town";
  if (population >= 100_000) return "city";
  if (population >= 5_000) return "town";
  return "countryside";
}

export function parseGeocodingResponse(data: OpenMeteoGeocodingResponse): PlaceSuggestion[] {
  if (!Array.isArray(data.results)) {
    return [];
  }

  return data.results.map((item) => {
    const regionParts = [item.admin1, item.country].filter(
      (part): part is string => Boolean(part && part.trim()),
    );
    return {
      id: item.id,
      name: item.name,
      region: regionParts.join(", "),
      lat: item.latitude,
      lon: item.longitude,
      suggestedLightPollution: suggestLightPollution(item.population),
      ...(isValidTimeZone(item.timezone) ? { timeZone: item.timezone.trim() } : {}),
    };
  });
}
