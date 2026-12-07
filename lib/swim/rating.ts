import { classifyWindRelativeToBeach } from "./coordinates";
import { daeraIndicatorSeverity, isDaeraNoBathing } from "./daera";
import type {
  DaeraBeachSnapshot,
  EpaBeachSnapshot,
  ForecastConditions,
  MarineConditions,
  SwimBeach,
  WindExposure,
} from "./types";

/**
 * Sea Swim rating thresholds.
 *
 * STARTING VALUES ONLY. These come from the lane plan of 4 Dec 2026 and have
 * NOT been approved. Ryan must check them against RNLI guidance and say yes
 * before the Swim pages are indexed or shared. Keep `approved: false` until then.
 *
 * Edge behaviour (each edge has its own unit test):
 * - waves: over 1.5 m is Red; 0.8 m to 1.5 m inclusive is Amber (exactly 1.5 m is Amber).
 * - gusts: over 40 km/h is Red; 25 to 40 km/h inclusive is Amber (exactly 40 km/h is Amber).
 * - offshore wind: over 20 km/h is Red (exactly 20 km/h is not).
 * - water temperature: under 10 C is Amber (exactly 10 C is not).
 * - heavy rain: the spec gives no figure. Starting value is the Met Office
 *   "heavy rain" rate, more than 4 mm in any one hour of the last 48 hours.
 * - water quality freshness: no result in the last 14 days during the bathing
 *   season (1 June to 15 September, Ireland and Northern Ireland). A result
 *   exactly 14 days old still counts.
 */
export const SWIM_THRESHOLDS = {
  approved: false,
  waveRedOverM: 1.5,
  waveAmberFromM: 0.8,
  gustRedOverKmh: 40,
  gustAmberFromKmh: 25,
  offshoreWindRedOverKmh: 20,
  waterTempAmberUnderC: 10,
  heavyRainHourlyOverMm: 4,
  rainWindowHours: 48,
  thunderWindowHours: 3,
  /** WMO weather codes for thunderstorms (95 thunderstorm, 96 and 99 with hail). */
  thunderWeatherCodes: [95, 96, 99] as readonly number[],
  waterQualityMaxAgeDays: 14,
} as const;

export type SwimRating = "red" | "amber" | "green" | "unknown";
export type SwimFactorLevel = "red" | "amber" | "ok" | "unknown" | "not_applicable";
export type SwimFactorKey =
  | "pollution"
  | "waves"
  | "gusts"
  | "offshoreWind"
  | "thunder"
  | "rain"
  | "waterTemp"
  | "waterQualityAge";

export interface SwimRatingFactor {
  key: SwimFactorKey;
  label: string;
  level: SwimFactorLevel;
  detail: string;
}

export interface SwimRatingResult {
  rating: SwimRating;
  /** Every factor in a fixed order, whatever its level. */
  factors: SwimRatingFactor[];
  /** Red, then Amber, then Unknown factors: the reasons behind the rating. */
  reasons: SwimRatingFactor[];
  /** True when at least one factor could not be checked. */
  incomplete: boolean;
  thresholdsApproved: boolean;
}

export interface SwimWaterQualityInput {
  /** Titles of active pollution alerts. Any entry gives Red. */
  activeAlerts: string[];
  /** Non-null when a swim restriction or no-bathing advice is in place. */
  restriction: string | null;
  /** Latest sample result label, such as "Excellent" or "Poor". */
  latestResult: string | null;
  /** Annual classification label, such as "Good Quality" or "Poor". */
  annualClassification: string | null;
  /** ISO time of the latest sample, or null when there is none. */
  latestResultAt: string | null;
}

export interface SwimMarineInput {
  /** False for inland lakes: no wave or sea temperature model covers them. */
  covered: boolean;
  waveHeightM: number | null;
  waterTempC: number | null;
}

export interface SwimWeatherInput {
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  /** Meteorological direction the wind blows from, degrees. */
  windFromDeg: number | null;
  /** Wettest single hour in the last 48 hours, mm. */
  maxHourlyRainLast48hMm: number | null;
  /**
   * True only when every hour in the rain window has a precipitation reading.
   * A single valid hour must not clear the 48-hour history as fine.
   */
  rainHistoryComplete: boolean;
  /** WMO weather codes for now and the next 3 hours. Empty means unknown. */
  next3HoursWeatherCodes: number[];
  /**
   * True only when weather codes cover the full thunder window (one coded hour
   * per hour of the window). A single non-thunder code must not clear the window.
   */
  next3HoursComplete: boolean;
}

export interface SwimRatingInput {
  now: Date;
  facingBearing: number;
  /** null means the water quality source did not respond. */
  waterQuality: SwimWaterQualityInput | null;
  /** null means the marine source did not respond. */
  marine: SwimMarineInput | null;
  /** null means the weather source did not respond. */
  weather: SwimWeatherInput | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isNum(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function fmt(value: number, digits = 1): string {
  return Number(value.toFixed(digits)).toString();
}

/** Ireland and Northern Ireland bathing season: 1 June to 15 September inclusive (UTC). */
export function isInBathingSeason(date: Date): boolean {
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  if (month < 6 || month > 9) return false;
  if (month === 9 && day > 15) return false;
  return true;
}

function isPoor(label: string | null): boolean {
  return Boolean(label && /\bpoor\b/i.test(label));
}

function ratePollution(wq: SwimWaterQualityInput | null): SwimRatingFactor {
  const base = { key: "pollution" as const, label: "Pollution alerts and water quality" };
  if (!wq) {
    return { ...base, level: "unknown", detail: "Unknown. The water quality source did not respond." };
  }
  if (wq.activeAlerts.length > 0) {
    return { ...base, level: "red", detail: `Active pollution alert: ${wq.activeAlerts.join("; ")}.` };
  }
  if (wq.restriction) {
    return { ...base, level: "red", detail: `Swim restriction in place: ${wq.restriction}.` };
  }
  if (isPoor(wq.latestResult)) {
    return { ...base, level: "red", detail: `Latest water quality result is ${wq.latestResult}.` };
  }
  if (isPoor(wq.annualClassification)) {
    return {
      ...base,
      level: "red",
      detail: `Annual water quality classification is ${wq.annualClassification}.`,
    };
  }
  return {
    ...base,
    level: "ok",
    detail: wq.latestResult
      ? `No active alert or restriction. Latest result ${wq.latestResult}.`
      : "No active alert or restriction.",
  };
}

function rateWaterQualityAge(wq: SwimWaterQualityInput | null, now: Date): SwimRatingFactor {
  const base = { key: "waterQualityAge" as const, label: "Recent water quality result" };
  if (!isInBathingSeason(now)) {
    return {
      ...base,
      level: "not_applicable",
      detail: "Outside the bathing season (1 June to 15 September), so no weekly sampling.",
    };
  }
  if (!wq) {
    return { ...base, level: "unknown", detail: "Unknown. The water quality source did not respond." };
  }
  const sampleMs = wq.latestResultAt ? Date.parse(wq.latestResultAt) : NaN;
  if (Number.isNaN(sampleMs)) {
    return { ...base, level: "amber", detail: "No water quality result found this season." };
  }
  const ageMs = now.getTime() - sampleMs;
  if (ageMs > SWIM_THRESHOLDS.waterQualityMaxAgeDays * DAY_MS) {
    return {
      ...base,
      level: "amber",
      detail: `No water quality result in the last ${SWIM_THRESHOLDS.waterQualityMaxAgeDays} days.`,
    };
  }
  return {
    ...base,
    level: "ok",
    detail: `Sampled within the last ${SWIM_THRESHOLDS.waterQualityMaxAgeDays} days.`,
  };
}

function rateWaves(marine: SwimMarineInput | null): SwimRatingFactor {
  const base = { key: "waves" as const, label: "Wave height" };
  if (!marine) {
    return { ...base, level: "unknown", detail: "Unknown. The marine source did not respond." };
  }
  if (!marine.covered) {
    return { ...base, level: "unknown", detail: "Unknown. No wave model covers inland lakes." };
  }
  const h = marine.waveHeightM;
  if (!isNum(h)) {
    return { ...base, level: "unknown", detail: "Unknown. No wave reading for this spot." };
  }
  if (h > SWIM_THRESHOLDS.waveRedOverM) {
    return { ...base, level: "red", detail: `Waves ${fmt(h, 2)} m, over ${SWIM_THRESHOLDS.waveRedOverM} m.` };
  }
  if (h >= SWIM_THRESHOLDS.waveAmberFromM) {
    return {
      ...base,
      level: "amber",
      detail: `Waves ${fmt(h, 2)} m, between ${SWIM_THRESHOLDS.waveAmberFromM} and ${SWIM_THRESHOLDS.waveRedOverM} m.`,
    };
  }
  return { ...base, level: "ok", detail: `Waves ${fmt(h, 2)} m.` };
}

function rateWaterTemp(marine: SwimMarineInput | null): SwimRatingFactor {
  const base = { key: "waterTemp" as const, label: "Water temperature" };
  if (!marine) {
    return { ...base, level: "unknown", detail: "Unknown. The marine source did not respond." };
  }
  if (!marine.covered) {
    return {
      ...base,
      level: "unknown",
      detail: "Unknown. No water temperature model covers inland lakes.",
    };
  }
  const t = marine.waterTempC;
  if (!isNum(t)) {
    return { ...base, level: "unknown", detail: "Unknown. No water temperature reading for this spot." };
  }
  if (t < SWIM_THRESHOLDS.waterTempAmberUnderC) {
    return {
      ...base,
      level: "amber",
      detail: `Water ${fmt(t)} C, under ${SWIM_THRESHOLDS.waterTempAmberUnderC} C.`,
    };
  }
  return { ...base, level: "ok", detail: `Water ${fmt(t)} C.` };
}

function rateGusts(weather: SwimWeatherInput | null): SwimRatingFactor {
  const base = { key: "gusts" as const, label: "Wind gusts" };
  if (!weather) {
    return { ...base, level: "unknown", detail: "Unknown. The weather source did not respond." };
  }
  const g = weather.windGustsKmh;
  if (!isNum(g)) {
    return { ...base, level: "unknown", detail: "Unknown. No gust reading." };
  }
  if (g > SWIM_THRESHOLDS.gustRedOverKmh) {
    return { ...base, level: "red", detail: `Gusts ${fmt(g)} km/h, over ${SWIM_THRESHOLDS.gustRedOverKmh} km/h.` };
  }
  if (g >= SWIM_THRESHOLDS.gustAmberFromKmh) {
    return {
      ...base,
      level: "amber",
      detail: `Gusts ${fmt(g)} km/h, between ${SWIM_THRESHOLDS.gustAmberFromKmh} and ${SWIM_THRESHOLDS.gustRedOverKmh} km/h.`,
    };
  }
  return { ...base, level: "ok", detail: `Gusts ${fmt(g)} km/h.` };
}

function rateOffshoreWind(weather: SwimWeatherInput | null, facingBearing: number): SwimRatingFactor {
  const base = { key: "offshoreWind" as const, label: "Offshore wind" };
  if (!weather) {
    return { ...base, level: "unknown", detail: "Unknown. The weather source did not respond." };
  }
  const speed = weather.windSpeedKmh;
  const dir = weather.windFromDeg;
  if (!isNum(speed) || !isNum(dir)) {
    return { ...base, level: "unknown", detail: "Unknown. No wind speed or direction reading." };
  }
  const { exposure } = classifyWindRelativeToBeach(dir, facingBearing);
  if (exposure === "offshore" && speed > SWIM_THRESHOLDS.offshoreWindRedOverKmh) {
    return {
      ...base,
      level: "red",
      detail: `Offshore wind ${fmt(speed)} km/h, over ${SWIM_THRESHOLDS.offshoreWindRedOverKmh} km/h. It can carry you out to sea.`,
    };
  }
  return {
    ...base,
    level: "ok",
    detail: `${exposureLabel(exposure)} wind ${fmt(speed)} km/h.`,
  };
}

function rateThunder(weather: SwimWeatherInput | null): SwimRatingFactor {
  const base = { key: "thunder" as const, label: "Thunder in the next 3 hours" };
  if (!weather) {
    return { ...base, level: "unknown", detail: "Unknown. The weather source did not respond." };
  }
  if (weather.next3HoursWeatherCodes.some((c) => SWIM_THRESHOLDS.thunderWeatherCodes.includes(c))) {
    return { ...base, level: "red", detail: "Thunder forecast in the next 3 hours." };
  }
  if (weather.next3HoursWeatherCodes.length === 0 || !weather.next3HoursComplete) {
    return {
      ...base,
      level: "unknown",
      detail: "Unknown. Forecast for the next 3 hours is missing or incomplete.",
    };
  }
  return { ...base, level: "ok", detail: "No thunder forecast in the next 3 hours." };
}

function rateRain(weather: SwimWeatherInput | null): SwimRatingFactor {
  const base = { key: "rain" as const, label: "Heavy rain in the last 48 hours" };
  if (!weather) {
    return { ...base, level: "unknown", detail: "Unknown. The weather source did not respond." };
  }
  const r = weather.maxHourlyRainLast48hMm;
  if (isNum(r) && r > SWIM_THRESHOLDS.heavyRainHourlyOverMm) {
    return {
      ...base,
      level: "amber",
      detail: `Heavy rain in the last 48 hours (${fmt(r)} mm in one hour). Run-off can carry pollution into the sea.`,
    };
  }
  if (!isNum(r) || !weather.rainHistoryComplete) {
    return {
      ...base,
      level: "unknown",
      detail: "Unknown. Rainfall history for the last 48 hours is missing or incomplete.",
    };
  }
  return { ...base, level: "ok", detail: "No heavy rain in the last 48 hours." };
}

export function exposureLabel(exposure: WindExposure): string {
  if (exposure === "offshore") return "Offshore";
  if (exposure === "onshore") return "Onshore";
  return "Cross-shore";
}

const LEVEL_ORDER: Record<SwimFactorLevel, number> = {
  red: 0,
  amber: 1,
  unknown: 2,
  ok: 3,
  not_applicable: 4,
};

/**
 * Rates a beach Red, Amber, Green or Unknown.
 *
 * - Red when any Red rule fires. An active pollution alert is Red whatever the weather.
 * - Amber when no Red rule fires and any Amber rule fires.
 * - Unknown when no rule fires but at least one factor could not be checked.
 *   A missing source never produces Green.
 * - Green only when every factor was checked and none fired.
 */
export function rateSwim(input: SwimRatingInput): SwimRatingResult {
  const factors: SwimRatingFactor[] = [
    ratePollution(input.waterQuality),
    rateWaves(input.marine),
    rateGusts(input.weather),
    rateOffshoreWind(input.weather, input.facingBearing),
    rateThunder(input.weather),
    rateRain(input.weather),
    rateWaterTemp(input.marine),
    rateWaterQualityAge(input.waterQuality, input.now),
  ];

  const has = (level: SwimFactorLevel) => factors.some((f) => f.level === level);
  const incomplete = has("unknown");
  const rating: SwimRating = has("red")
    ? "red"
    : has("amber")
      ? "amber"
      : incomplete
        ? "unknown"
        : "green";

  const reasons = factors
    .filter((f) => f.level === "red" || f.level === "amber" || f.level === "unknown")
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

  return {
    rating,
    factors,
    reasons,
    incomplete,
    thresholdsApproved: SWIM_THRESHOLDS.approved,
  };
}

const HOUR_MS = 60 * 60 * 1000;

/** Wettest single hour in the `windowHours` up to and including `forecast.dataAsOf`. */
export function maxHourlyRain(
  forecast: ForecastConditions,
  windowHours: number = SWIM_THRESHOLDS.rainWindowHours,
): number | null {
  return rainHistoryCoverage(forecast, windowHours).maxMm;
}

/**
 * Rainfall coverage for the look-back window. `complete` is true only when every
 * distinct hour in the window has a precipitation reading. Duplicate records for
 * the same hour cannot conceal a missing hour.
 */
export function rainHistoryCoverage(
  forecast: ForecastConditions,
  windowHours: number = SWIM_THRESHOLDS.rainWindowHours,
): { maxMm: number | null; hourCount: number; complete: boolean } {
  const refMs = forecast.dataAsOf ? Date.parse(forecast.dataAsOf) : NaN;
  if (Number.isNaN(refMs)) return { maxMm: null, hourCount: 0, complete: false };
  const startMs = refMs - windowHours * HOUR_MS;
  let maxMm: number | null = null;
  const hours = new Set<number>();
  for (const pt of forecast.hourly) {
    if (pt.timestampMs <= startMs || pt.timestampMs > refMs) continue;
    if (!isNum(pt.precipitationMm)) continue;
    hours.add(Math.floor(pt.timestampMs / HOUR_MS));
    maxMm = maxMm === null ? pt.precipitationMm : Math.max(maxMm, pt.precipitationMm);
  }
  // Required hours are the open-closed window (startMs, refMs] on hour boundaries.
  const firstHour = Math.floor(startMs / HOUR_MS) + 1;
  const lastHour = Math.floor(refMs / HOUR_MS);
  let complete = lastHour >= firstHour;
  for (let h = firstHour; h <= lastHour; h++) {
    if (!hours.has(h)) {
      complete = false;
      break;
    }
  }
  return { maxMm, hourCount: hours.size, complete };
}

/**
 * Distinct hours in `[dataAsOf, dataAsOf + thunderWindow]` that have a weather
 * code. The window is only complete when every hour from the start hour through
 * the end hour is coded with no gaps (so 12:00, 13:00 and 15:00 cannot clear a
 * missing 14:00).
 */
export function next3HoursCoverage(
  forecast: ForecastConditions,
  windowHours: number = SWIM_THRESHOLDS.thunderWindowHours,
): { codedHours: number; complete: boolean } {
  const refMs = forecast.dataAsOf ? Date.parse(forecast.dataAsOf) : NaN;
  if (Number.isNaN(refMs)) return { codedHours: 0, complete: false };
  const endMs = refMs + windowHours * HOUR_MS;
  const hours = new Set<number>();
  if (isNum(forecast.weatherCode)) {
    hours.add(Math.floor(refMs / HOUR_MS));
  }
  for (const pt of forecast.hourly) {
    if (pt.timestampMs < refMs || pt.timestampMs > endMs) continue;
    if (!isNum(pt.weatherCode)) continue;
    hours.add(Math.floor(pt.timestampMs / HOUR_MS));
  }
  const startHour = Math.floor(refMs / HOUR_MS);
  const endHour = Math.floor(endMs / HOUR_MS);
  let complete = endHour >= startHour;
  for (let h = startHour; h <= endHour; h++) {
    if (!hours.has(h)) {
      complete = false;
      break;
    }
  }
  return { codedHours: hours.size, complete };
}

export function weatherInputFromForecast(forecast: ForecastConditions | null): SwimWeatherInput | null {
  if (!forecast || !forecast.available) return null;
  const rain = rainHistoryCoverage(forecast);
  const thunder = next3HoursCoverage(forecast);
  return {
    windSpeedKmh: forecast.windSpeedKmh,
    windGustsKmh: forecast.windGustsKmh,
    windFromDeg: forecast.windDirectionDeg,
    maxHourlyRainLast48hMm: rain.maxMm,
    rainHistoryComplete: rain.complete,
    next3HoursWeatherCodes: forecast.next3HoursWeatherCodes,
    next3HoursComplete: thunder.complete,
  };
}

export function marineInputFromConditions(
  beach: Pick<SwimBeach, "marineCoverage">,
  marine: MarineConditions | null,
): SwimMarineInput | null {
  if (!beach.marineCoverage) {
    return { covered: false, waveHeightM: null, waterTempC: null };
  }
  if (!marine || !marine.available) return null;
  return {
    covered: true,
    waveHeightM: marine.waveHeightM,
    waterTempC: marine.seaSurfaceTemperatureC,
  };
}

export function waterQualityInputFromEpa(epa: EpaBeachSnapshot | null): SwimWaterQualityInput | null {
  if (!epa) return null;
  return {
    activeAlerts: epa.activeAlerts
      .filter((a) => a.active)
      .map((a) => (a.title && a.title !== a.type ? `${a.type}: ${a.title}` : a.type || a.title)),
    restriction: epa.hasAllSeasonRestriction
      ? (epa.restrictionReason?.trim() || "All-season bathing restriction")
      : null,
    latestResult: epa.latestMeasurement?.status ?? null,
    annualClassification: epa.annualClassification,
    latestResultAt: epa.dataAsOf.measurement,
  };
}

export function waterQualityInputFromDaera(
  daera: DaeraBeachSnapshot | null,
): SwimWaterQualityInput | null {
  if (!daera) return null;
  const snapshotIndicator = daera.indicator?.trim() || null;
  const sampleIndicator = daera.latestSample?.indicator?.trim() || null;

  // Use the paired (indicator, dataAsOf.sample) from buildDaeraBeachSnapshot so the
  // rating and the detail page always agree: a Poor/NoBathing override worsens a
  // Good/Excellent sample and keeps the site record's own sample date, and a newer
  // site record replaces an older sample row together with its own date. If an
  // active override snapshot was constructed directly and would mask a worse
  // latestSample or pair an override with another record's date, enforce pairing.
  let effectiveIndicator = snapshotIndicator;
  let effectiveSampleAt = daera.dataAsOf.sample ?? null;

  if (
    daera.overrideActive &&
    sampleIndicator &&
    daeraIndicatorSeverity(sampleIndicator) > daeraIndicatorSeverity(snapshotIndicator)
  ) {
    effectiveIndicator = sampleIndicator;
    effectiveSampleAt = daera.latestSample?.sampledAtIso ?? null;
  } else if (daera.overrideActive && daera.indicatorSource === "override") {
    effectiveSampleAt = daera.siteSampledAtIso ?? null;
  } else if (!effectiveIndicator && sampleIndicator) {
    effectiveIndicator = sampleIndicator;
    effectiveSampleAt = daera.latestSample?.sampledAtIso ?? null;
  }

  const noBathing = isDaeraNoBathing(effectiveIndicator);

  return {
    activeAlerts: [],
    restriction: noBathing ? "DAERA advises no bathing" : null,
    latestResult: noBathing ? null : effectiveIndicator,
    annualClassification: null,
    latestResultAt: effectiveSampleAt,
  };
}

export function buildSwimRatingInput(params: {
  beach: Pick<SwimBeach, "authority" | "facingBearing" | "marineCoverage">;
  marine: MarineConditions | null;
  forecast: ForecastConditions | null;
  epa: EpaBeachSnapshot | null;
  daera: DaeraBeachSnapshot | null;
  now: Date;
}): SwimRatingInput {
  const { beach, marine, forecast, epa, daera, now } = params;
  return {
    now,
    facingBearing: beach.facingBearing,
    waterQuality:
      beach.authority === "EPA" ? waterQualityInputFromEpa(epa) : waterQualityInputFromDaera(daera),
    marine: marineInputFromConditions(beach, marine),
    weather: weatherInputFromForecast(forecast),
  };
}

export function ratingLabel(rating: SwimRating): string {
  if (rating === "red") return "Red";
  if (rating === "amber") return "Amber";
  if (rating === "green") return "Green";
  return "Unknown";
}
