import type {
  EpaAlert,
  EpaAlertsResponse,
  EpaBeachSnapshot,
  EpaLocationRaw,
  EpaMeasurement,
  EpaMeasurementsResponse,
  SwimBeach,
} from "./types";
import { SITE_URL } from "@/lib/site";

/** Says plainly who is asking, so EPA can contact us or allow the site. */
export const EPA_USER_AGENT = `RDevStudio-Swim/1.0 (+${SITE_URL}/swim; ryan@rdevstudio.co.uk)`;

export const EPA_BW_API_BASE = "https://data.epa.ie/bw/api/v1";

function normalizeEpaTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  const isoCandidate = /[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const ms = Date.parse(isoCandidate);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function parseEpaMeasurementsResponse(data: EpaMeasurementsResponse): EpaMeasurement[] {
  if (!Array.isArray(data.list)) return [];
  return data.list.map((item) => ({
    id: item.monitoring_result_id,
    beachId: item.beach_id,
    resultDate: item.result_date,
    eColi: item.e_coli_result.trim(),
    intestinalEnterococci: item.intestinal_enterococci_result.trim(),
    status: item.sample_water_quality_status.trim(),
  }));
}

export function extractLatestMeasurementForBeach(
  measurements: readonly EpaMeasurement[],
  beachId: string,
): EpaMeasurement | null {
  const matches = measurements.filter((m) => m.beachId === beachId);
  if (matches.length === 0) return null;
  return matches.reduce((latest, current) => {
    if (current.resultDate > latest.resultDate) return current;
    if (current.resultDate === latest.resultDate && current.id > latest.id) return current;
    return latest;
  });
}

export function parseEpaAlertsResponse(
  data: EpaAlertsResponse,
  now: Date = new Date(),
): EpaAlert[] {
  if (!Array.isArray(data.list)) return [];
  const nowMs = now.getTime();

  return data.list
    .filter((item) => Boolean(item.beach_id))
    .map((item) => {
      const issuedAt = normalizeEpaTimestamp(
        item.date_issued ?? item.start_date ?? item.last_updated ?? null,
      );
      const endDate = normalizeEpaTimestamp(item.end_date ?? null);
      const statusLower = (item.status ?? "").toLowerCase();
      const closedByStatus =
        statusLower === "closed" || statusLower === "lifted" || statusLower === "expired";
      const expiredByDate = endDate !== null && Date.parse(endDate) < nowMs;
      const active = !closedByStatus && !expiredByDate;

      return {
        id: item.alert_id ?? item.id ?? null,
        beachId: String(item.beach_id),
        type: (item.alert_type ?? item.restriction_type ?? item.alert_category ?? "Alert").trim(),
        title: (item.title ?? item.alert_type ?? "Bathing water alert").trim(),
        description: (item.description ?? item.message ?? null)?.trim() || null,
        issuedAt,
        endDate,
        active,
      };
    });
}

export function extractActiveAlertsForBeach(
  alerts: readonly EpaAlert[],
  beachId: string,
): EpaAlert[] {
  return alerts.filter((alert) => alert.beachId === beachId && alert.active);
}

export function buildEpaBeachSnapshot(params: {
  location: EpaLocationRaw;
  measurements: readonly EpaMeasurement[];
  alerts: readonly EpaAlert[];
  /**
   * When EPA produced the alerts response (its HTTP Date header). This survives the
   * Next.js fetch cache, so a cached response keeps its original time. Null if unknown.
   */
  alertsAsOfIso: string | null;
}): EpaBeachSnapshot {
  const { location, measurements, alerts, alertsAsOfIso } = params;
  const latestMeasurement = extractLatestMeasurementForBeach(measurements, location.beach_id);
  const activeAlerts = extractActiveAlertsForBeach(alerts, location.beach_id);

  return {
    beachId: location.beach_id,
    annualClassification: location.current_annual_water_quality_classification ?? null,
    annualClassificationYear: location.current_annual_classification_year ?? null,
    hasAllSeasonRestriction: location.has_all_season_bathing_restriction_in_place === "Yes",
    restrictionReason: location.reason_for_all_season_bathing_restriction ?? null,
    latestMeasurement,
    activeAlerts,
    dataAsOf: {
      location: normalizeEpaTimestamp(location.last_updated),
      measurement: latestMeasurement ? normalizeEpaTimestamp(latestMeasurement.resultDate) : null,
      alerts: alertsAsOfIso,
    },
  };
}

/**
 * Resolves any EPA all-season bathing restriction for a beach, independent of recent
 * sample results or short-term alerts. Uses the live EPA snapshot once loaded and
 * falls back to the committed seed record before live data arrives or if EPA fails.
 */
export function resolveEpaAllSeasonRestriction(
  beach: Pick<SwimBeach, "authority" | "hasAllSeasonRestriction" | "restrictionReason">,
  epa: Pick<EpaBeachSnapshot, "hasAllSeasonRestriction" | "restrictionReason"> | null,
): { reason: string | null } | null {
  if (beach.authority !== "EPA") return null;
  const active = epa !== null ? epa.hasAllSeasonRestriction : beach.hasAllSeasonRestriction;
  if (!active) return null;
  const reason = epa?.restrictionReason?.trim() || beach.restrictionReason?.trim() || null;
  return { reason };
}

/** Parses an HTTP Date header into ISO UTC, or null when missing or invalid. */
export function httpDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

async function fetchJsonWithDate<T>(
  url: string,
  timeoutMs = 8000,
): Promise<{ data: T; sourceDateIso: string | null }> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json", "User-Agent": EPA_USER_AGENT },
    next: { revalidate: 900 },
  });
  if (!res.ok) {
    throw new Error(`EPA API returned HTTP ${res.status} for ${url}`);
  }
  return { data: (await res.json()) as T, sourceDateIso: httpDateToIso(res.headers.get("date")) };
}

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  return (await fetchJsonWithDate<T>(url, timeoutMs)).data;
}

/**
 * Fetches latest in-season and out-season EPA measurements by jumping directly to
 * the tail pages (EPA returns records in ascending chronological order).
 */
async function fetchRecentEpaMeasurements(): Promise<EpaMeasurement[]> {
  const perPage = 250;
  const [inSeasonHead, outSeasonHead] = await Promise.all([
    fetchJson<EpaMeasurementsResponse>(`${EPA_BW_API_BASE}/Measurements/in-season?page=1&per_page=1`),
    fetchJson<EpaMeasurementsResponse>(
      `${EPA_BW_API_BASE}/Measurements/out-season?page=1&per_page=1`,
    ),
  ]);

  const inLastPage = Math.max(1, Math.ceil((inSeasonHead.count || 1) / perPage));
  const inPrevPage = Math.max(1, inLastPage - 1);
  const outLastPage = Math.max(1, Math.ceil((outSeasonHead.count || 1) / perPage));

  const requests: Array<Promise<EpaMeasurementsResponse>> = [
    fetchJson<EpaMeasurementsResponse>(
      `${EPA_BW_API_BASE}/Measurements/in-season?page=${inLastPage}&per_page=${perPage}`,
    ),
    fetchJson<EpaMeasurementsResponse>(
      `${EPA_BW_API_BASE}/Measurements/out-season?page=${outLastPage}&per_page=${perPage}`,
    ),
  ];
  if (inPrevPage !== inLastPage) {
    requests.push(
      fetchJson<EpaMeasurementsResponse>(
        `${EPA_BW_API_BASE}/Measurements/in-season?page=${inPrevPage}&per_page=${perPage}`,
      ),
    );
  }

  const pages = await Promise.all(requests);
  return pages.flatMap((page) => parseEpaMeasurementsResponse(page));
}

const EPA_ALERTS_PER_PAGE = 100;

/**
 * Fetches every page of EPA alerts. A single `page=1&per_page=100` call can miss
 * an active alert that sits on a later page when `count` is over 100.
 */
export async function fetchAllEpaAlerts(
  now: Date = new Date(),
): Promise<{ alerts: EpaAlert[]; alertsAsOfIso: string | null }> {
  const first = await fetchJsonWithDate<EpaAlertsResponse>(
    `${EPA_BW_API_BASE}/Alerts?page=1&per_page=${EPA_ALERTS_PER_PAGE}`,
  );
  const total = Number.isFinite(first.data.count) ? first.data.count : first.data.list?.length ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / EPA_ALERTS_PER_PAGE));
  const pages: EpaAlertsResponse[] = [first.data];

  if (lastPage > 1) {
    const rest = await Promise.all(
      Array.from({ length: lastPage - 1 }, (_, index) =>
        fetchJson<EpaAlertsResponse>(
          `${EPA_BW_API_BASE}/Alerts?page=${index + 2}&per_page=${EPA_ALERTS_PER_PAGE}`,
        ),
      ),
    );
    pages.push(...rest);
  }

  const alerts = pages.flatMap((page) => parseEpaAlertsResponse(page, now));
  return { alerts, alertsAsOfIso: first.sourceDateIso };
}

/**
 * Server-side fetch for a single EPA designated beach (data.epa.ie does not emit
 * CORS headers for browser fetches).
 */
export async function fetchEpaBeachSnapshot(beachId: string): Promise<EpaBeachSnapshot> {
  const [location, alertsPack, measurements] = await Promise.all([
    fetchJson<EpaLocationRaw>(`${EPA_BW_API_BASE}/Locations/${encodeURIComponent(beachId)}`),
    fetchAllEpaAlerts(),
    fetchRecentEpaMeasurements(),
  ]);

  return buildEpaBeachSnapshot({
    location,
    measurements,
    alerts: alertsPack.alerts,
    alertsAsOfIso: alertsPack.alertsAsOfIso,
  });
}
