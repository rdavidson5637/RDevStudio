import { distanceKm } from "./coordinates";
import type {
  ErddapTableResponse,
  SwimBeach,
  TideEvent,
  TideEventType,
  TideSnapshot,
} from "./types";

export const MARINE_INSTITUTE_ERDDAP_BASE = "https://erddap.marine.ie/erddap/tabledap";
export const ERDDAP_EPA_TIDES_DATASET = "imiTidePredictionEpa";
export const ERDDAP_HIGHLOW_DATASET = "IMI_TidePrediction_HighLow";
export const IE_TIDE_MAX_CACHE_SECONDS = 3600;
export const IE_TIDE_EXPIRY_BUFFER_SECONDS = 30;

export const NO_STORE_TIDE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
} as const;

/**
 * Computes HTTP cache headers for an EPA (Marine Institute ERDDAP) tide snapshot
 * so CDN caches expire before the earliest upcoming high or low tide and never
 * serve a passed event as "next" (no stale-while-revalidate).
 */
export function buildEpaTideCacheHeaders(
  snapshot: TideSnapshot,
  now: Date,
): Record<string, string> {
  if (!snapshot.available || !snapshot.cacheable) {
    return { ...NO_STORE_TIDE_HEADERS };
  }

  const upcomingTimesMs = [snapshot.nextHigh?.timeIso, snapshot.nextLow?.timeIso]
    .filter((iso): iso is string => Boolean(iso))
    .map((iso) => Date.parse(iso))
    .filter((ms) => Number.isFinite(ms));

  if (upcomingTimesMs.length === 0) {
    return { ...NO_STORE_TIDE_HEADERS };
  }

  const earliestEventMs = Math.min(...upcomingTimesMs);
  const secondsUntilEarliest = Math.floor((earliestEventMs - now.getTime()) / 1000);
  const sMaxAge = Math.min(
    IE_TIDE_MAX_CACHE_SECONDS,
    secondsUntilEarliest - IE_TIDE_EXPIRY_BUFFER_SECONDS,
  );

  if (sMaxAge <= 0) {
    return { ...NO_STORE_TIDE_HEADERS };
  }

  return {
    "Cache-Control": `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`,
  };
}

export function buildErddapEpaTidesUrl(
  stationId: string,
  startIso: string,
  endIso: string,
): string {
  const params = new URLSearchParams();
  // ERDDAP tabledap uses variable list followed by constraint clauses in query string.
  const query =
    `time,stationID,latitude,longitude,sea_surface_height` +
    `&stationID=${encodeURIComponent(`"${stationId}"`)}` +
    `&time>=${encodeURIComponent(startIso)}` +
    `&time<=${encodeURIComponent(endIso)}`;
  void params;
  return `${MARINE_INSTITUTE_ERDDAP_BASE}/${ERDDAP_EPA_TIDES_DATASET}.json?${query}`;
}

export function buildErddapHighLowTidesUrl(
  stationId: string,
  startIso: string,
  endIso: string,
): string {
  const query =
    `stationID,time,latitude,longitude,tide_time_category,Water_Level_ODMalin` +
    `&stationID=${encodeURIComponent(`"${stationId}"`)}` +
    `&time>=${encodeURIComponent(startIso)}` +
    `&time<=${encodeURIComponent(endIso)}`;
  return `${MARINE_INSTITUTE_ERDDAP_BASE}/${ERDDAP_HIGHLOW_DATASET}.json?${query}`;
}

function normalizeUtcIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const ms = Date.parse(candidate);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function selectNextHighAndLow(
  events: readonly TideEvent[],
  nowMs: number,
): {
  nextHigh: TideEvent | null;
  nextLow: TideEvent | null;
  upcomingEvents: TideEvent[];
} {
  const upcomingEvents = [...events]
    .filter((evt) => {
      const ms = Date.parse(evt.timeIso);
      return !Number.isNaN(ms) && ms >= nowMs;
    })
    .sort((a, b) => Date.parse(a.timeIso) - Date.parse(b.timeIso));

  const nextHigh = upcomingEvents.find((evt) => evt.type === "HIGH") ?? null;
  const nextLow = upcomingEvents.find((evt) => evt.type === "LOW") ?? null;

  return { nextHigh, nextLow, upcomingEvents };
}

/**
 * Extracts HIGH and LOW turning points from an evenly spaced sea-surface-height
 * time series (such as Marine Institute imiTidePredictionEpa 10-minute rows),
 * collapsing flat height plateaus so peaks and troughs are never missed or duplicated.
 */
export function extractTurningPointsFromSeries(
  points: ReadonlyArray<{ timeIso: string; heightM: number }>,
): TideEvent[] {
  const valid = points
    .map((p) => {
      const iso = normalizeUtcIso(p.timeIso);
      if (!iso || !Number.isFinite(p.heightM)) return null;
      return { timeIso: iso, ms: Date.parse(iso), heightM: p.heightM };
    })
    .filter((p): p is { timeIso: string; ms: number; heightM: number } => p !== null)
    .sort((a, b) => a.ms - b.ms);

  if (valid.length < 3) return [];

  // Collapse consecutive equal heights into a single plateau point.
  const collapsed: Array<{ timeIso: string; ms: number; heightM: number }> = [];
  let i = 0;
  while (i < valid.length) {
    let j = i;
    while (j + 1 < valid.length && valid[j + 1].heightM === valid[i].heightM) {
      j += 1;
    }
    const midIdx = Math.floor((i + j) / 2);
    collapsed.push(valid[midIdx]);
    i = j + 1;
  }

  const events: TideEvent[] = [];
  for (let k = 1; k < collapsed.length - 1; k++) {
    const prev = collapsed[k - 1];
    const curr = collapsed[k];
    const next = collapsed[k + 1];

    if (curr.heightM > prev.heightM && curr.heightM > next.heightM) {
      events.push({
        type: "HIGH",
        timeIso: curr.timeIso,
        heightM: Number(curr.heightM.toFixed(2)),
      });
    } else if (curr.heightM < prev.heightM && curr.heightM < next.heightM) {
      events.push({
        type: "LOW",
        timeIso: curr.timeIso,
        heightM: Number(curr.heightM.toFixed(2)),
      });
    }
  }

  return events;
}

export function parseErddapEpaTidesResponse(
  data: ErddapTableResponse,
  beach: SwimBeach,
  now: Date = new Date(),
): TideSnapshot {
  const cols = data?.table?.columnNames ?? [];
  const rows = data?.table?.rows ?? [];

  const timeIdx = cols.indexOf("time");
  const stationIdx = cols.indexOf("stationID");
  const latIdx = cols.indexOf("latitude");
  const lonIdx = cols.indexOf("longitude");
  const heightIdx = cols.indexOf("sea_surface_height");

  if (timeIdx < 0 || heightIdx < 0 || rows.length === 0) {
    return {
      beachId: beach.id,
      available: false,
      status: "unavailable",
      provider: "marine-institute-erddap",
      dataset: ERDDAP_EPA_TIDES_DATASET,
      stationId: beach.erddapTideStationId,
      stationName: beach.name,
      stationDistanceKm: null,
      datum: "Mean Sea Level (modelled)",
      nextHigh: null,
      nextLow: null,
      upcomingEvents: [],
      dataAsOf: null,
      cacheable: true,
      note: "Marine Institute ERDDAP returned no tide rows for this beach.",
    };
  }

  const firstRow = rows[0];
  const stationId =
    stationIdx >= 0 && typeof firstRow[stationIdx] === "string"
      ? (firstRow[stationIdx] as string)
      : beach.erddapTideStationId;
  const stationLat = latIdx >= 0 ? Number(firstRow[latIdx]) : NaN;
  const stationLon = lonIdx >= 0 ? Number(firstRow[lonIdx]) : NaN;
  const stationDistanceKm =
    Number.isFinite(stationLat) && Number.isFinite(stationLon)
      ? Number(distanceKm(beach.lat, beach.lon, stationLat, stationLon).toFixed(2))
      : null;

  const series: Array<{ timeIso: string; heightM: number }> = [];
  for (const row of rows) {
    const rawTime = row[timeIdx];
    const rawHeight = row[heightIdx];
    if (typeof rawTime !== "string" || rawHeight === null || rawHeight === undefined) continue;
    const heightM = Number(rawHeight);
    if (!Number.isFinite(heightM)) continue;
    series.push({ timeIso: rawTime, heightM });
  }

  const events = extractTurningPointsFromSeries(series);
  const { nextHigh, nextLow, upcomingEvents } = selectNextHighAndLow(events, now.getTime());
  const available = nextHigh !== null || nextLow !== null;

  return {
    beachId: beach.id,
    available,
    status: available ? "ok" : "unavailable",
    provider: "marine-institute-erddap",
    dataset: ERDDAP_EPA_TIDES_DATASET,
    stationId,
    stationName: `${beach.name} (MI EPA beach model)`,
    stationDistanceKm,
    datum: "model sea surface height",
    nextHigh,
    nextLow,
    upcomingEvents: upcomingEvents.slice(0, 8),
    dataAsOf: available ? now.toISOString() : null,
    cacheable: true,
  };
}

export function parseErddapHighLowResponse(
  data: ErddapTableResponse,
  beach: SwimBeach,
  now: Date = new Date(),
): TideSnapshot {
  const cols = data?.table?.columnNames ?? [];
  const rows = data?.table?.rows ?? [];

  const stationIdx = cols.indexOf("stationID");
  const timeIdx = cols.indexOf("time");
  const latIdx = cols.indexOf("latitude");
  const lonIdx = cols.indexOf("longitude");
  const categoryIdx = cols.indexOf("tide_time_category");
  const levelIdx = cols.indexOf("Water_Level_ODMalin");

  if (timeIdx < 0 || categoryIdx < 0 || rows.length === 0) {
    return {
      beachId: beach.id,
      available: false,
      status: "unavailable",
      provider: "marine-institute-erddap",
      dataset: ERDDAP_HIGHLOW_DATASET,
      stationId: beach.erddapHighLowStationId,
      stationName: beach.erddapHighLowStationId?.replace(/_/g, " ") ?? null,
      stationDistanceKm: null,
      datum: "OD Malin",
      nextHigh: null,
      nextLow: null,
      upcomingEvents: [],
      dataAsOf: null,
      cacheable: true,
      note: "Marine Institute High/Low ERDDAP returned no tide rows for this station.",
    };
  }

  const firstRow = rows[0];
  const stationId =
    stationIdx >= 0 && typeof firstRow[stationIdx] === "string"
      ? (firstRow[stationIdx] as string)
      : beach.erddapHighLowStationId;
  const stationLat = latIdx >= 0 ? Number(firstRow[latIdx]) : NaN;
  const stationLon = lonIdx >= 0 ? Number(firstRow[lonIdx]) : NaN;
  const stationDistanceKm =
    Number.isFinite(stationLat) && Number.isFinite(stationLon)
      ? Number(distanceKm(beach.lat, beach.lon, stationLat, stationLon).toFixed(2))
      : null;

  const events: TideEvent[] = [];
  for (const row of rows) {
    const rawTime = row[timeIdx];
    const rawCat = row[categoryIdx];
    if (typeof rawTime !== "string" || typeof rawCat !== "string") continue;
    const upper = rawCat.trim().toUpperCase();
    const type: TideEventType | null = upper === "HIGH" ? "HIGH" : upper === "LOW" ? "LOW" : null;
    if (!type) continue;
    const timeIso = normalizeUtcIso(rawTime);
    if (!timeIso) continue;
    const rawLevel = levelIdx >= 0 ? row[levelIdx] : null;
    const heightNum = rawLevel === null || rawLevel === undefined ? null : Number(rawLevel);
    events.push({
      type,
      timeIso,
      heightM: heightNum !== null && Number.isFinite(heightNum) ? Number(heightNum.toFixed(2)) : null,
    });
  }

  const { nextHigh, nextLow, upcomingEvents } = selectNextHighAndLow(events, now.getTime());
  const available = nextHigh !== null || nextLow !== null;

  return {
    beachId: beach.id,
    available,
    status: available ? "ok" : "unavailable",
    provider: "marine-institute-erddap",
    dataset: ERDDAP_HIGHLOW_DATASET,
    stationId,
    stationName: stationId ? stationId.replace(/_/g, " ") : null,
    stationDistanceKm,
    datum: "OD Malin",
    nextHigh,
    nextLow,
    upcomingEvents: upcomingEvents.slice(0, 8),
    dataAsOf: available ? now.toISOString() : null,
    cacheable: true,
  };
}

async function fetchErddapJson(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 10000,
): Promise<ErddapTableResponse> {
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json" },
    next: { revalidate: 3600 },
  });
  if (!res.ok) {
    throw new Error(`Marine Institute ERDDAP returned HTTP ${res.status}`);
  }
  return (await res.json()) as ErddapTableResponse;
}

/**
 * Fetches tide predictions for an EPA Ireland coastal/transitional beach from
 * Marine Institute ERDDAP (CC BY 4.0): tries the EPA-beach modelled dataset first
 * (`imiTidePredictionEpa`), then falls back to `IMI_TidePrediction_HighLow`.
 */
export async function fetchErddapTidesForBeach(
  beach: SwimBeach,
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
): Promise<TideSnapshot> {
  const lookbackStartIso = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const endIso = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();

  if (beach.erddapTideStationId) {
    try {
      const url = buildErddapEpaTidesUrl(beach.erddapTideStationId, lookbackStartIso, endIso);
      const data = await fetchErddapJson(url, fetchImpl);
      const parsed = parseErddapEpaTidesResponse(data, beach, now);
      if (parsed.available) return parsed;
    } catch {
      // Fall through to IMI_TidePrediction_HighLow fallback below.
    }
  }

  if (beach.erddapHighLowStationId) {
    const hlUrl = buildErddapHighLowTidesUrl(
      beach.erddapHighLowStationId,
      now.toISOString(),
      endIso,
    );
    const data = await fetchErddapJson(hlUrl, fetchImpl);
    return parseErddapHighLowResponse(data, beach, now);
  }

  throw new Error(`No Marine Institute ERDDAP tide station mapped for beach ${beach.id}.`);
}
