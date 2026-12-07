import { distanceKm } from "./coordinates";
import { buildSwimForecastUrl, parseSwimForecastResponse } from "./open-meteo-forecast";
import { buildMarineUrl, parseMarineResponse } from "./open-meteo-marine";
import { buildSwimRatingInput, rateSwim, type SwimRatingResult } from "./rating";
import type {
  DaeraBeachSnapshot,
  EpaBeachSnapshot,
  ForecastConditions,
  MarineConditions,
  OpenMeteoMarineResponse,
  OpenMeteoSwimForecastResponse,
  SwimBeach,
} from "./types";

export interface NearbyBeach {
  beach: SwimBeach;
  distanceKm: number;
}

/** The `count` designated beaches closest to a point, nearest first. */
export function nearestBeaches(
  beaches: readonly SwimBeach[],
  lat: number,
  lon: number,
  count = 5,
): NearbyBeach[] {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  return beaches
    .map((beach) => ({ beach, distanceKm: distanceKm(lat, lon, beach.lat, beach.lon) }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.beach.name.localeCompare(b.beach.name))
    .slice(0, count);
}

export interface BeachConditions {
  marine: MarineConditions | null;
  forecast: ForecastConditions | null;
  epa: EpaBeachSnapshot | null;
  daera: DaeraBeachSnapshot | null;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Loads the sources the rating needs for one beach. A source that fails comes
 * back as null, which the rating treats as Unknown (never Green). Tides are not
 * part of the rating, so they are not fetched here.
 */
export async function fetchBeachConditions(
  beach: SwimBeach,
  signal?: AbortSignal,
): Promise<BeachConditions> {
  const fetchedAtIso = new Date().toISOString();
  const [marineRaw, forecastRaw, epa, daera] = await Promise.all([
    beach.marineCoverage
      ? getJson<OpenMeteoMarineResponse>(buildMarineUrl(beach.lat, beach.lon), signal)
      : Promise.resolve(null),
    getJson<OpenMeteoSwimForecastResponse>(buildSwimForecastUrl(beach.lat, beach.lon), signal),
    beach.authority === "EPA"
      ? getJson<EpaBeachSnapshot>(`/api/swim/epa?beachId=${encodeURIComponent(beach.id)}`, signal)
      : Promise.resolve(null),
    beach.authority === "DAERA"
      ? getJson<DaeraBeachSnapshot>(`/api/swim/daera?beachId=${encodeURIComponent(beach.id)}`, signal)
      : Promise.resolve(null),
  ]);

  return {
    marine: marineRaw ? parseMarineResponse(marineRaw, fetchedAtIso) : null,
    forecast: forecastRaw ? parseSwimForecastResponse(forecastRaw, fetchedAtIso) : null,
    epa,
    daera,
  };
}

export function rateBeachConditions(
  beach: SwimBeach,
  conditions: BeachConditions,
  now: Date = new Date(),
): SwimRatingResult {
  return rateSwim(buildSwimRatingInput({ beach, ...conditions, now }));
}
