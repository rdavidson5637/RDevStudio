import { distanceKm } from "./coordinates";
import { selectNextHighAndLow } from "./tides-erddap";
import type {
  AdmiraltyStationsGeoJson,
  AdmiraltyTidalEventRaw,
  SwimBeach,
  TideEvent,
  TideEventType,
  TideSnapshot,
} from "./types";

/**
 * ADMIRALTY UK Tidal API - Discovery (free tier: today plus 6 days).
 *
 * STRICT NO-CACHE POLICY:
 * Caching is forbidden on the ADMIRALTY Discovery free tier. This module MUST
 * NEVER cache responses in memory, files, databases, Next.js fetch cache, or
 * HTTP cache headers. Every upstream fetch explicitly uses `cache: "no-store"`.
 */
export const ADMIRALTY_API_BASE = "https://admiraltyapi.azure-api.net/uktidalapi/api/V1";
export const ADMIRALTY_DISCOVERY_DURATION_DAYS = 7;

/** What visitors see when no tide source is set up for a beach. */
export const TIDES_NOT_AVAILABLE_TEXT = "Tide times aren't available here yet";

function normalizeAdmiraltyUtcIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const ms = Date.parse(candidate);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function findNearestAdmiraltyStation(
  stations: AdmiraltyStationsGeoJson,
  lat: number,
  lon: number,
): { id: string; name: string; distanceKm: number } | null {
  if (!Array.isArray(stations?.features) || stations.features.length === 0) {
    return null;
  }

  let best: { id: string; name: string; distanceKm: number } | null = null;

  for (const feature of stations.features) {
    const coords = feature?.geometry?.coordinates;
    const props = feature?.properties;
    if (!Array.isArray(coords) || coords.length < 2 || !props?.Id) continue;

    const stationLon = Number(coords[0]);
    const stationLat = Number(coords[1]);
    if (!Number.isFinite(stationLat) || !Number.isFinite(stationLon)) continue;

    const dist = Number(distanceKm(lat, lon, stationLat, stationLon).toFixed(2));
    if (!best || dist < best.distanceKm) {
      best = {
        id: String(props.Id),
        name: String(props.Name || props.Id),
        distanceKm: dist,
      };
    }
  }

  return best;
}

export function parseAdmiraltyTidalEvents(
  rawEvents: readonly AdmiraltyTidalEventRaw[],
  params: {
    beachId: string;
    stationId: string;
    stationName: string;
    stationDistanceKm: number | null;
    now?: Date;
  },
): TideSnapshot {
  const now = params.now ?? new Date();

  const events: TideEvent[] = [];
  if (Array.isArray(rawEvents)) {
    for (const item of rawEvents) {
      const eventType = String(item?.EventType ?? "").trim();
      const type: TideEventType | null =
        eventType === "HighWater" ? "HIGH" : eventType === "LowWater" ? "LOW" : null;
      if (!type || typeof item?.DateTime !== "string") continue;

      const timeIso = normalizeAdmiraltyUtcIso(item.DateTime);
      if (!timeIso) continue;

      const heightNum =
        item.Height === null || item.Height === undefined ? null : Number(item.Height);

      events.push({
        type,
        timeIso,
        heightM:
          heightNum !== null && Number.isFinite(heightNum) ? Number(heightNum.toFixed(2)) : null,
        approximate: Boolean(item.IsApproximateTime || item.IsApproximateHeight),
      });
    }
  }

  const { nextHigh, nextLow, upcomingEvents } = selectNextHighAndLow(events, now.getTime());
  const available = nextHigh !== null || nextLow !== null;

  return {
    beachId: params.beachId,
    available,
    status: available ? "ok" : "unavailable",
    provider: "admiralty-discovery",
    dataset: "ADMIRALTY UK Tidal API - Discovery",
    stationId: params.stationId,
    stationName: params.stationName,
    stationDistanceKm: params.stationDistanceKm,
    datum: "Chart Datum",
    nextHigh,
    nextLow,
    upcomingEvents: upcomingEvents.slice(0, 8),
    dataAsOf: available ? now.toISOString() : null,
    cacheable: false,
  };
}

export interface FetchAdmiraltyTidesOptions {
  apiKey?: string;
  now?: Date;
  fetchImpl?: typeof fetch;
}

/**
 * Fetches live NI tide events directly from ADMIRALTY UK Tidal API - Discovery
 * with `cache: "no-store"` on every request and zero persistence anywhere.
 */
export async function fetchAdmiraltyTidesForBeach(
  beach: SwimBeach,
  options: FetchAdmiraltyTidesOptions = {},
): Promise<TideSnapshot> {
  const apiKey = (options.apiKey ?? process.env.ADMIRALTY_API_KEY ?? "").trim();
  const now = options.now ?? new Date();
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!apiKey) {
    return {
      beachId: beach.id,
      available: false,
      status: "unconfigured",
      provider: "admiralty-discovery",
      dataset: "ADMIRALTY UK Tidal API - Discovery",
      stationId: null,
      stationName: null,
      stationDistanceKm: null,
      datum: null,
      nextHigh: null,
      nextLow: null,
      upcomingEvents: [],
      dataAsOf: null,
      cacheable: false,
      note: TIDES_NOT_AVAILABLE_TEXT,
    };
  }

  const authHeaders: HeadersInit = {
    Accept: "application/json",
    "Ocp-Apim-Subscription-Key": apiKey,
  };

  // Live uncached lookup of ADMIRALTY stations (never stored in memory, file or DB).
  const stationsRes = await fetchImpl(`${ADMIRALTY_API_BASE}/Stations`, {
    method: "GET",
    headers: authHeaders,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!stationsRes.ok) {
    throw new Error(`ADMIRALTY Tidal API stations request failed (HTTP ${stationsRes.status}).`);
  }

  const stations = (await stationsRes.json()) as AdmiraltyStationsGeoJson;
  const nearest = findNearestAdmiraltyStation(stations, beach.lat, beach.lon);
  if (!nearest) {
    return {
      beachId: beach.id,
      available: false,
      status: "unavailable",
      provider: "admiralty-discovery",
      dataset: "ADMIRALTY UK Tidal API - Discovery",
      stationId: null,
      stationName: null,
      stationDistanceKm: null,
      datum: null,
      nextHigh: null,
      nextLow: null,
      upcomingEvents: [],
      dataAsOf: null,
      cacheable: false,
      note: "No ADMIRALTY tidal station matched this Northern Ireland beach.",
    };
  }

  const eventsUrl = `${ADMIRALTY_API_BASE}/Stations/${encodeURIComponent(
    nearest.id,
  )}/TidalEvents?duration=${ADMIRALTY_DISCOVERY_DURATION_DAYS}`;
  const eventsRes = await fetchImpl(eventsUrl, {
    method: "GET",
    headers: authHeaders,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!eventsRes.ok) {
    throw new Error(`ADMIRALTY Tidal API events request failed (HTTP ${eventsRes.status}).`);
  }

  const rawEvents = (await eventsRes.json()) as AdmiraltyTidalEventRaw[];
  return parseAdmiraltyTidalEvents(rawEvents, {
    beachId: beach.id,
    stationId: nearest.id,
    stationName: nearest.name,
    stationDistanceKm: nearest.distanceKm,
    now,
  });
}
