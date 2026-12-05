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

    const total = clampPercent(hourly.cloud_cover?.[i] ?? 0);
    const low = clampPercent(hourly.cloud_cover_low?.[i] ?? 0);
    const mid = clampPercent(hourly.cloud_cover_mid?.[i] ?? 0);
    const high = clampPercent(hourly.cloud_cover_high?.[i] ?? 0);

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
    };
  });
}
