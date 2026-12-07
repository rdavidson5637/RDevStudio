import type {
  DaeraArcGisQueryResponse,
  DaeraBeachSnapshot,
  DaeraMonitoringPointRaw,
  DaeraSampleResult,
  DaeraSampleResultRaw,
  DaeraSiteSummary,
} from "./types";

/**
 * Official public ArcGIS FeatureServer backing the DAERA Northern Ireland
 * Bathing Water Quality Dashboard (UK Open Government Licence v3.0).
 *
 * Layer 0: Bathing Water Monitoring Points Public View (all 33 designated sites)
 * Table 1: Bathing Water Monitoring Points - Sample Results (E. coli, IE, BGA)
 */
export const DAERA_ARCGIS_BASE =
  "https://services-eu1.arcgis.com/kswen6BYexuc1SUk/arcgis/rest/services/Bathing_Water_Monitoring_Points_Public_View_PRD/FeatureServer";

export const DAERA_DASHBOARD_URL =
  "https://daerani.maps.arcgis.com/apps/dashboards/d676449ba9794912aa21ac8904e14cb8";

/**
 * Samples older than 14 days are flagged as stale / out-of-season so the UI
 * never presents an old result as a current water-quality reading.
 */
export const DAERA_STALE_SAMPLE_DAYS = 14;
export const DAERA_STALE_SAMPLE_MS = DAERA_STALE_SAMPLE_DAYS * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function formatDaeraStaleAgeText(sampleAgeDays: number | null): string {
  if (sampleAgeDays === null) return "not recent";
  if (sampleAgeDays <= DAERA_STALE_SAMPLE_DAYS) {
    return `over ${DAERA_STALE_SAMPLE_DAYS} days ago`;
  }
  return `${sampleAgeDays} days ago`;
}

export const DAERA_FALLBACK_POLICY =
  "Primary source is the official public DAERA ArcGIS FeatureServer backing the Bathing Water Quality Dashboard. Samples older than 14 days are flagged as out of season or stale and never shown as current. If the feed becomes unavailable, update weekly by hand during the 1 June to 15 September bathing season or show Unknown.";

function epochMsToIso(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function isInNiBathingSeason(date: Date): boolean {
  const month = date.getUTCMonth() + 1; // 1..12
  const day = date.getUTCDate();
  if (month < 6 || month > 9) return false;
  if (month === 9 && day > 15) return false;
  return true;
}

export function isDaeraNoBathing(indicator: string | null | undefined): boolean {
  const cleaned = indicator?.trim().toLowerCase();
  if (!cleaned) return false;
  return cleaned === "nobathing" || cleaned === "no bathing" || cleaned === "no bathing advised";
}

/**
 * Severity rank for DAERA water quality indicators (higher = worse).
 * Used so an override can worsen a beach's status (for example Poor or
 * NoBathing over a Good/Excellent sample) without masking a worse sample.
 */
export function daeraIndicatorSeverity(indicator: string | null | undefined): number {
  const cleaned = indicator?.trim().toLowerCase();
  if (!cleaned) return -1;
  if (isDaeraNoBathing(cleaned)) return 4;
  if (/\bpoor\b/.test(cleaned)) return 3;
  if (/\b(satisfactory|sufficient)\b/.test(cleaned)) return 2;
  if (/\bgood\b/.test(cleaned)) return 1;
  if (/\bexcellent\b/.test(cleaned)) return 0;
  return 0;
}

export function formatDaeraIndicatorLabel(indicator: string | null | undefined): string {
  const cleaned = indicator?.trim();
  if (!cleaned) return "Unknown";
  if (isDaeraNoBathing(cleaned)) return "No bathing advised";
  return cleaned;
}

export function parseDaeraMonitoringPointsResponse(
  data: DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>,
): DaeraSiteSummary[] {
  if (!Array.isArray(data?.features)) return [];

  return data.features
    .map((feature) => feature?.attributes)
    .filter((attr): attr is DaeraMonitoringPointRaw => Boolean(attr && Number.isFinite(attr.Unique_Site_ID_Code)))
    .map((attr) => ({
      siteId: attr.Unique_Site_ID_Code,
      name: (attr.Bathing_Water_Site ?? attr.Site_name ?? `Site ${attr.Unique_Site_ID_Code}`).trim(),
      region: attr.Region?.trim() || null,
      siteType: attr.Type?.trim() || null,
      status: attr.Status?.trim() || null,
      operator: attr.Bathing_Water_Operator?.trim() || null,
      profileUrl: attr.Profile__URL?.trim() || null,
      indicator: attr.water_quality_indicator?.trim() || null,
      sampledAtIso: epochMsToIso(attr.Sampling_datetime),
      lastEditedAtIso: epochMsToIso(attr.last_edited_date),
      overrideActive: attr.WQI_Override?.trim().toLowerCase() === "yes",
    }));
}

export function parseDaeraSampleResultsResponse(
  data: DaeraArcGisQueryResponse<DaeraSampleResultRaw>,
): DaeraSampleResult[] {
  if (!Array.isArray(data?.features)) return [];

  const results: DaeraSampleResult[] = [];

  for (const feature of data.features) {
    const attr = feature?.attributes;
    if (!attr || !Number.isFinite(attr.wqa_location_id)) continue;

    if (attr.invalid_result?.trim().toLowerCase() === "yes") continue;
    if (attr.Publish_To_Viewer && attr.Publish_To_Viewer.trim().toLowerCase() !== "yes") continue;

    const sampledAtIso = epochMsToIso(attr.sampling_datetime);
    if (!sampledAtIso) continue;

    results.push({
      objectId: attr.OBJECTID,
      siteId: attr.wqa_location_id,
      sampledAtIso,
      indicator: attr.water_quality_indicator?.trim() || null,
      eColiCfuPer100ml:
        typeof attr.result_numeric_value_ec === "number" && Number.isFinite(attr.result_numeric_value_ec)
          ? attr.result_numeric_value_ec
          : null,
      intestinalEnterococciCfuPer100ml:
        typeof attr.result_numeric_value_ie === "number" && Number.isFinite(attr.result_numeric_value_ie)
          ? attr.result_numeric_value_ie
          : null,
      blueGreenAlgaePresent: attr.bga_present?.trim().toLowerCase() === "yes",
    });
  }

  return results.sort((a, b) => Date.parse(b.sampledAtIso) - Date.parse(a.sampledAtIso));
}

function latestIso(values: ReadonlyArray<string | null>): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const ms = Date.parse(v);
    if (!Number.isNaN(ms) && ms > bestMs) {
      best = v;
      bestMs = ms;
    }
  }
  return best;
}

export function buildDaeraBeachSnapshot(params: {
  beachId: string;
  site: DaeraSiteSummary;
  samples: readonly DaeraSampleResult[];
  fetchedAtIso: string;
  now?: Date;
}): DaeraBeachSnapshot {
  const { beachId, site, samples, fetchedAtIso } = params;
  const now = params.now ?? new Date(fetchedAtIso);

  const siteSamples = samples
    .filter((s) => s.siteId === site.siteId)
    .sort((a, b) => Date.parse(b.sampledAtIso) - Date.parse(a.sampledAtIso));
  const latestSample = siteSamples[0] ?? null;

  // Pair indicator and timestamp strictly from the same record so a site-level
  // indicator is never stamped with an unrelated sample's date (or vice versa).
  let indicator: string | null = null;
  let indicatorSource: "override" | "sample" | "site" | null = null;
  let effectiveSampleIso: string | null = null;

  // An override can worsen the displayed status (for example Poor or NoBathing over a
  // Good/Excellent sample), but never improves a worse latest sample. Its edit time is
  // when someone changed the site record, not when water was sampled, so it is never
  // used as the sample time or for the stale check. When a worse latest sample is kept
  // over an override, its own sampling timestamp stays paired with it rather than a
  // newer site sample date.
  const overrideApplied = Boolean(site.overrideActive && site.indicator);

  if (overrideApplied) {
    const sampleInd = latestSample?.indicator ?? null;
    const overrideInd = site.indicator;
    const keepSample =
      Boolean(sampleInd) &&
      daeraIndicatorSeverity(sampleInd) > daeraIndicatorSeverity(overrideInd);
    if (keepSample && latestSample) {
      indicator = sampleInd;
      indicatorSource = "sample";
      effectiveSampleIso = latestSample.sampledAtIso;
    } else {
      indicator = overrideInd;
      indicatorSource = "override";
      effectiveSampleIso = latestIso([latestSample?.sampledAtIso ?? null, site.sampledAtIso]);
    }
  } else if (latestSample?.indicator && site.indicator) {
    const latestSampleMs = Date.parse(latestSample.sampledAtIso);
    const siteSampleMs = site.sampledAtIso ? Date.parse(site.sampledAtIso) : NaN;

    if (!Number.isNaN(siteSampleMs) && (Number.isNaN(latestSampleMs) || siteSampleMs > latestSampleMs)) {
      indicator = site.indicator;
      indicatorSource = "site";
      effectiveSampleIso = site.sampledAtIso;
    } else {
      indicator = latestSample.indicator;
      indicatorSource = "sample";
      effectiveSampleIso = latestSample.sampledAtIso;
    }
  } else if (latestSample?.indicator) {
    indicator = latestSample.indicator;
    indicatorSource = "sample";
    effectiveSampleIso = latestSample.sampledAtIso;
  } else if (site.indicator) {
    indicator = site.indicator;
    indicatorSource = "site";
    effectiveSampleIso = site.sampledAtIso;
  } else {
    indicator = null;
    indicatorSource = null;
    effectiveSampleIso = latestSample?.sampledAtIso ?? site.sampledAtIso;
  }

  const sampleMs = effectiveSampleIso ? Date.parse(effectiveSampleIso) : NaN;
  const ageMs = !Number.isNaN(sampleMs) ? now.getTime() - sampleMs : null;
  const sampleAgeDays = ageMs !== null ? Math.max(0, Math.floor(ageMs / DAY_MS)) : null;
  // Check exact elapsed milliseconds before flooring so a sample older than
  // 14 days (e.g. 14 days + 1 hour) is immediately marked stale.
  const isStale = ageMs === null || ageMs > DAERA_STALE_SAMPLE_MS;

  return {
    beachId,
    siteId: site.siteId,
    siteName: site.name,
    operator: site.operator,
    designationStatus: site.status,
    profileUrl: site.profileUrl,
    indicator,
    indicatorLabel: formatDaeraIndicatorLabel(indicator),
    indicatorSource,
    overrideActive: overrideApplied,
    blueGreenAlgaePresent: latestSample?.blueGreenAlgaePresent ?? false,
    latestSample,
    siteSampledAtIso: site.sampledAtIso,
    sampleAgeDays,
    isStale,
    inBathingSeason: isInNiBathingSeason(now),
    dataAsOf: {
      site: site.lastEditedAtIso ?? site.sampledAtIso,
      sample: effectiveSampleIso,
      overrideEditedAt: overrideApplied ? site.lastEditedAtIso : null,
      fetchedAt: fetchedAtIso,
    },
    fallbackPolicy: DAERA_FALLBACK_POLICY,
  };
}

async function fetchDaeraJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json" },
    next: { revalidate: 900 },
  });
  if (!res.ok) {
    throw new Error(`DAERA ArcGIS feed returned HTTP ${res.status}.`);
  }
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (json.error) {
    throw new Error(json.error.message || "DAERA ArcGIS feed returned an error payload.");
  }
  return json;
}

export async function fetchDaeraBeachSnapshot(
  daeraSiteId: number,
  beachId: string,
): Promise<DaeraBeachSnapshot> {
  if (!Number.isInteger(daeraSiteId) || daeraSiteId <= 0) {
    throw new Error("Invalid DAERA site ID.");
  }

  const fetchedAtIso = new Date().toISOString();
  const siteUrl =
    `${DAERA_ARCGIS_BASE}/0/query?where=Unique_Site_ID_Code%3D${daeraSiteId}` +
    `&outFields=*&returnGeometry=false&f=json`;
  const samplesUrl =
    `${DAERA_ARCGIS_BASE}/1/query?where=wqa_location_id%3D${daeraSiteId}` +
    `&outFields=*&orderByFields=sampling_datetime+DESC&resultRecordCount=10&f=json`;

  const [siteRaw, samplesRaw] = await Promise.all([
    fetchDaeraJson<DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>>(siteUrl),
    fetchDaeraJson<DaeraArcGisQueryResponse<DaeraSampleResultRaw>>(samplesUrl),
  ]);

  const sites = parseDaeraMonitoringPointsResponse(siteRaw);
  const site = sites.find((s) => s.siteId === daeraSiteId);
  if (!site) {
    throw new Error(`DAERA site ${daeraSiteId} was not found in the public feed.`);
  }

  const samples = parseDaeraSampleResultsResponse(samplesRaw);
  return buildDaeraBeachSnapshot({
    beachId,
    site,
    samples,
    fetchedAtIso,
  });
}
