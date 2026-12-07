import * as SunCalc from "suncalc";
import climatologyJson from "@/data/stars/ni-cloud-climatology.json";
import omEventsJson from "@/data/stars/om-dark-sky-events.json";
import { getMoonPhaseName, getTwilightInfo } from "./astronomy";
import { METEOR_SHOWER_CATALOG, METEOR_SHOWER_CATALOG_META, getShowerBestNightEveningDate } from "./meteor-showers";
import { parseForecastResponse } from "./open-meteo";
import { scoreStargazingNight } from "./scoring";
import type {
  CalendarMeteorPeak,
  CalendarNightForecast,
  DarkSkyCalendarDay,
  DarkSkyMonthCalendar,
  DarkSkyNightTier,
  LightPollutionLevel,
  MoonKeyPhase,
  MoonPhaseDateEntry,
  MonthlyCloudClimatology,
  NiCloudClimatologyFile,
  OmDarkSkyEvent,
  OmDarkSkyEventsCatalogFile,
  OpenMeteoForecastResponse,
} from "./types";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MOON_SAMPLE_STEP_MINUTES = 20;
const FULL_DARKNESS_HOURS = 6;
/**
 * A night gets a cloud forecast only when every dark-hour sample is inside the
 * loaded Open-Meteo response. Partial nights are left without a forecast rather
 * than presented as that night's full forecast. Was 0.75; raised to 1 so a night
 * with uncovered hours is never labelled as that night's forecast.
 */
export const FORECAST_COVERAGE_MIN = 1;
/** Darkest nights: the moon is up for no more than this share of the dark hours... */
const BEST_MAX_MOON_UP_PERCENT = 10;
/** ...or is no more than this percent lit. */
const BEST_MAX_ILLUMINATION_PERCENT = 15;
/** Moon points below this mean a bright moon is up for most of the dark hours. */
const BRIGHT_MOON_POINTS = 10;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const rawClimatology = climatologyJson as NiCloudClimatologyFile;
const rawOmEvents = omEventsJson as OmDarkSkyEventsCatalogFile;

export const NI_CLOUD_CLIMATOLOGY_META = {
  source: rawClimatology.source,
  sourceUrl: rawClimatology.sourceUrl,
  apiQueryUrl: rawClimatology.apiQueryUrl,
  model: rawClimatology.model,
  referenceSite: rawClimatology.referenceSite,
  period: rawClimatology.period,
  nightHoursUtc: rawClimatology.nightHoursUtc,
  lowCloudThresholdPercent: rawClimatology.lowCloudThresholdPercent,
  isForecast: rawClimatology.isForecast,
  verifiedAtIso: rawClimatology.verifiedAtIso,
} as const;

export const NI_CLOUD_CLIMATOLOGY: readonly MonthlyCloudClimatology[] = rawClimatology.months;

export const OM_DARK_SKY_EVENTS_META = {
  source: rawOmEvents.source,
  sourceUrl: rawOmEvents.sourceUrl,
  verifiedAtIso: rawOmEvents.verifiedAtIso,
  publishedFrom: rawOmEvents.publishedFrom,
  publishedThrough: rawOmEvents.publishedThrough,
  count: rawOmEvents.count,
} as const;

export const OM_DARK_SKY_EVENTS: readonly OmDarkSkyEvent[] = [...rawOmEvents.events].sort((a, b) =>
  a.date.localeCompare(b.date),
);

export const CLIMATOLOGY_DISCLAIMER =
  "This is a 10-year average for the time of year, not a forecast for any night.";

export const FORECAST_DISCLAIMER =
  "Cloud is shown only for nights where the Open-Meteo forecast covers the whole dark window. Every other night is rated on moon and darkness alone and is not a weather forecast.";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Calendar date for "now" in the UK (Europe/London), used for today/past markers. */
export function londonDateString(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Aggregates a raw Open-Meteo Historical (ERA5) hourly cloud_cover response into
 * night statistics. A night is 21:00 UTC on the evening date through 04:00 UTC the
 * next morning (8 hourly values). Nights with any missing hour are skipped.
 */
export function computeEra5NighttimeCloudStats(
  raw: { hourly: { time: string[]; cloud_cover: Array<number | null> } },
  lowCloudThresholdPercent: number,
): { meanNightCloudPercent: number; lowCloudNightsPercent: number; sampleNights: number } {
  const { time, cloud_cover: cloud } = raw.hourly;
  const nightMeans: number[] = [];

  for (let i = 0; i < time.length; i++) {
    if (!time[i].endsWith("T21:00")) continue;
    const values: number[] = [];
    for (let k = 0; k < 8; k++) {
      const v = cloud[i + k];
      if (typeof v !== "number" || !Number.isFinite(v)) {
        values.length = 0;
        break;
      }
      values.push(v);
    }
    if (values.length !== 8) continue;
    nightMeans.push(values.reduce((sum, v) => sum + v, 0) / values.length);
  }

  if (nightMeans.length === 0) {
    return { meanNightCloudPercent: 0, lowCloudNightsPercent: 0, sampleNights: 0 };
  }

  const mean = nightMeans.reduce((sum, v) => sum + v, 0) / nightMeans.length;
  const low = nightMeans.filter((v) => v < lowCloudThresholdPercent).length;
  return {
    meanNightCloudPercent: Math.round(mean),
    lowCloudNightsPercent: Math.round((100 * low) / nightMeans.length),
    sampleNights: nightMeans.length,
  };
}

const KEY_PHASES: ReadonlyArray<{ phase: MoonKeyPhase; target: number; label: string }> = [
  { phase: "new", target: 0, label: "New moon" },
  { phase: "first-quarter", target: 0.25, label: "First quarter" },
  { phase: "full", target: 0.5, label: "Full moon" },
  { phase: "last-quarter", target: 0.75, label: "Last quarter" },
];

/** Signed distance from phase to target on the 0..1 cycle, in the range (-0.5, 0.5]. */
function phaseOffset(ms: number, target: number): number {
  const phase = SunCalc.getMoonIllumination(new Date(ms)).phase;
  let diff = phase - target;
  diff -= Math.round(diff);
  return diff;
}

/**
 * Finds new moon, first quarter, full moon and last quarter instants whose
 * Europe/London calendar date falls in the given month. The date field is the
 * UK civil date (matching the clock shown on the page), not the UTC date.
 * Instants are checked against USNO in tests.
 */
export function findMonthKeyMoonPhases(year: number, month: number): MoonPhaseDateEntry[] {
  // Pad the UTC search window so a UK-date phase near a month edge is still found.
  const startMs = Date.UTC(year, month - 1, 1) - 2 * MS_PER_DAY;
  const endMs = Date.UTC(year, month, 1) + 2 * MS_PER_DAY;
  const stepMs = 6 * MS_PER_HOUR;
  const results: MoonPhaseDateEntry[] = [];
  const monthPrefix = `${year}-${pad2(month)}-`;

  for (const key of KEY_PHASES) {
    let prevMs = startMs - stepMs;
    let prev = phaseOffset(prevMs, key.target);
    for (let ms = startMs; ms <= endMs + stepMs; ms += stepMs) {
      const cur = phaseOffset(ms, key.target);
      // Crossing from behind the target to past it (phase always increases).
      if (prev < 0 && cur >= 0 && cur - prev < 0.25) {
        let lo = prevMs;
        let hi = ms;
        for (let i = 0; i < 30; i++) {
          const mid = (lo + hi) / 2;
          if (phaseOffset(mid, key.target) < 0) lo = mid;
          else hi = mid;
        }
        const hitMs = Math.round((lo + hi) / 2 / MS_PER_MINUTE) * MS_PER_MINUTE;
        const londonDate = londonDateString(new Date(hitMs));
        if (londonDate.startsWith(monthPrefix)) {
          results.push({
            phase: key.phase,
            label: key.label,
            date: londonDate,
            utcIso: new Date(hitMs).toISOString(),
          });
        }
      }
      prevMs = ms;
      prev = cur;
    }
  }

  return results.sort((a, b) => a.utcIso.localeCompare(b.utcIso));
}

interface NightAstronomy {
  darkHours: number;
  darkStartMs: number | null;
  darkEndMs: number | null;
  isTooLight: boolean;
  moonPhase: number;
  moonIlluminationPercent: number;
  moonUpPercent: number;
  moonRiseIso: string | null;
  moonSetIso: string | null;
  moonPoints: number;
  darknessPoints: number;
  anchor: Date;
}

function evaluateNight(eveningDate: string, lat: number, lon: number): NightAstronomy {
  const [y, m, d] = eveningDate.split("-").map(Number);
  // Two hours after approximate local solar noon on the evening date, so the night
  // window always runs from this evening to the next morning.
  const anchorMs = Date.UTC(y, m - 1, d, 14, 0, 0) - (lon / 15) * MS_PER_HOUR;
  const anchor = new Date(anchorMs);
  const twilight = getTwilightInfo(anchor, lat, lon);

  const hasDark = !twilight.isTooLight && twilight.darkStart !== null && twilight.darkEnd !== null;
  const darkStartMs = hasDark ? twilight.darkStart!.getTime() : null;
  const darkEndMs = hasDark ? twilight.darkEnd!.getTime() : null;

  const midMs =
    darkStartMs !== null && darkEndMs !== null
      ? (darkStartMs + darkEndMs) / 2
      : (twilight.windowStart.getTime() + twilight.windowEnd.getTime()) / 2;
  const illum = SunCalc.getMoonIllumination(new Date(midMs));

  let moonPoints = 20;
  let moonUpPercent = 0;
  let moonRiseIso: string | null = null;
  let moonSetIso: string | null = null;

  if (darkStartMs !== null && darkEndMs !== null) {
    let samples = 0;
    let upSamples = 0;
    let pointsSum = 0;
    let prevUp: boolean | null = null;
    for (let ms = darkStartMs; ms <= darkEndMs; ms += MOON_SAMPLE_STEP_MINUTES * MS_PER_MINUTE) {
      const date = new Date(ms);
      const up = SunCalc.getMoonPosition(date, lat, lon).altitude > 0;
      const fraction = SunCalc.getMoonIllumination(date).fraction;
      samples += 1;
      if (up) upSamples += 1;
      pointsSum += up ? 20 * (1 - fraction) : 20;
      if (prevUp !== null && up !== prevUp) {
        if (up && moonRiseIso === null) moonRiseIso = date.toISOString();
        if (!up && moonSetIso === null) moonSetIso = date.toISOString();
      }
      prevUp = up;
    }
    moonPoints = samples > 0 ? pointsSum / samples : 20;
    moonUpPercent = samples > 0 ? Math.round((100 * upSamples) / samples) : 0;
  }

  const darknessPoints = hasDark ? Math.min(10, (twilight.darkHours / FULL_DARKNESS_HOURS) * 10) : 0;

  return {
    darkHours: hasDark ? twilight.darkHours : 0,
    darkStartMs,
    darkEndMs,
    isTooLight: !hasDark,
    moonPhase: illum.phase,
    moonIlluminationPercent: Math.round(illum.fraction * 100),
    moonUpPercent,
    moonRiseIso,
    moonSetIso,
    moonPoints,
    darknessPoints,
    anchor,
  };
}

function tierFor(night: NightAstronomy): DarkSkyNightTier {
  if (night.isTooLight) return "too-light";
  if (
    night.moonUpPercent <= BEST_MAX_MOON_UP_PERCENT ||
    night.moonIlluminationPercent <= BEST_MAX_ILLUMINATION_PERCENT
  ) {
    return "best";
  }
  if (night.moonPoints < BRIGHT_MOON_POINTS) return "bright-moon";
  return "good";
}

function buildForecastIndex(forecast: OpenMeteoForecastResponse | undefined): Set<number> {
  if (!forecast) return new Set();
  return new Set(parseForecastResponse(forecast).map((p) => p.timestampMs));
}

function forecastCoverage(index: Set<number>, darkStartMs: number, darkEndMs: number): number {
  const firstHour = Math.ceil(darkStartMs / MS_PER_HOUR) * MS_PER_HOUR;
  let total = 0;
  let covered = 0;
  for (let ms = firstHour; ms <= darkEndMs; ms += MS_PER_HOUR) {
    total += 1;
    if (index.has(ms)) covered += 1;
  }
  return total > 0 ? covered / total : 0;
}

function meteorPeaksForMonth(
  year: number,
  month: number,
  lat: number,
  lon: number,
): Array<{ date: string; peak: CalendarMeteorPeak }> {
  if (!METEOR_SHOWER_CATALOG_META.verifiedYears.includes(year)) return [];
  const prefix = `${year}-${pad2(month)}-`;
  const results: Array<{ date: string; peak: CalendarMeteorPeak }> = [];

  for (const shower of METEOR_SHOWER_CATALOG) {
    // Peaks from this year and the neighbouring years can put a best night in this month.
    for (const peakYear of [year - 1, year, year + 1]) {
      const peak = shower.peaksByYear[String(peakYear)];
      if (!peak) continue;
      const base = {
        showerId: shower.id,
        iauCode: shower.iauCode,
        name: shower.name,
        peakDate: peak.peakDate,
        peakTimeLabel: peak.peakTimeLabel,
        zhr: peak.zhr,
        zhrLabel: peak.zhrLabel,
      };
      const bestEvening = getShowerBestNightEveningDate(shower, peak, lat, lon);
      if (peak.peakDate.startsWith(prefix)) {
        results.push({
          date: peak.peakDate,
          peak: { ...base, isPeakDate: true, isBestNight: bestEvening === peak.peakDate },
        });
      }
      if (bestEvening !== peak.peakDate && bestEvening.startsWith(prefix)) {
        results.push({ date: bestEvening, peak: { ...base, isPeakDate: false, isBestNight: true } });
      }
    }
  }

  return results.sort((a, b) => a.date.localeCompare(b.date) || b.peak.zhr - a.peak.zhr);
}

function formatRangeLabel(firstDay: number, lastDay: number, monthName: string): string {
  return firstDay === lastDay
    ? `${firstDay} ${monthName}`
    : `${firstDay} to ${lastDay} ${monthName}`;
}

export interface BuildDarkSkyMonthInput {
  year: number;
  /** 1-12 */
  month: number;
  lat: number;
  lon: number;
  lightPollution: LightPollutionLevel;
  referenceDate?: Date;
  forecast?: OpenMeteoForecastResponse | null;
}

/**
 * Builds one month of nights (each date is the evening the night starts). Moon and
 * darkness are calculated for any date; cloud is attached only where the loaded
 * Open-Meteo forecast actually covers the night; meteor peaks come only from the
 * verified IMO years; OM Dark Sky Park events only from the published programme.
 */
export function buildDarkSkyMonthCalendar(input: BuildDarkSkyMonthInput): DarkSkyMonthCalendar {
  const { year, month, lat, lon, lightPollution, forecast } = input;
  const referenceDate = input.referenceDate ?? new Date();
  const todayDate = londonDateString(referenceDate);
  const monthName = MONTH_NAMES[month - 1];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekdayIndex = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;

  const forecastIndex = buildForecastIndex(forecast ?? undefined);
  const keyMoonPhases = findMonthKeyMoonPhases(year, month);
  const keyPhaseByDate = new Map(keyMoonPhases.map((p) => [p.date, p.phase]));
  const meteorPeaks = meteorPeaksForMonth(year, month, lat, lon);

  const monthStart = isoDate(year, month, 1);
  const monthEnd = isoDate(year, month, daysInMonth);
  const omEvents = OM_DARK_SKY_EVENTS.filter((e) => e.date >= monthStart && e.date <= monthEnd);
  const omPublished =
    monthEnd >= OM_DARK_SKY_EVENTS_META.publishedFrom &&
    monthStart <= OM_DARK_SKY_EVENTS_META.publishedThrough;

  const days: DarkSkyCalendarDay[] = [];
  let forecastHorizonDate: string | null = null;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = isoDate(year, month, day);
    const night = evaluateNight(date, lat, lon);
    const tier = tierFor(night);
    const isPast = date < todayDate;

    let nightForecast: CalendarNightForecast | null = null;
    if (
      forecast &&
      !isPast &&
      !night.isTooLight &&
      night.darkStartMs !== null &&
      night.darkEndMs !== null &&
      forecastCoverage(forecastIndex, night.darkStartMs, night.darkEndMs) >= FORECAST_COVERAGE_MIN
    ) {
      const scored = scoreStargazingNight({
        lat,
        lon,
        lightPollution,
        forecast,
        referenceDate: night.anchor,
      });
      nightForecast = {
        verdict: scored.verdict,
        score: scored.score,
        avgTotalCloud: scored.avgTotalCloud,
        cloudOverride: scored.cloudOverride,
        sourceLabel: "Open-Meteo forecast",
      };
      if (forecastHorizonDate === null || date > forecastHorizonDate) forecastHorizonDate = date;
    }

    days.push({
      date,
      dayOfMonth: day,
      weekdayIndex: (firstWeekdayIndex + day - 1) % 7,
      isToday: date === todayDate,
      isPast,
      darkHours: Math.round(night.darkHours * 10) / 10,
      darkStartIso: night.darkStartMs !== null ? new Date(night.darkStartMs).toISOString() : null,
      darkEndIso: night.darkEndMs !== null ? new Date(night.darkEndMs).toISOString() : null,
      isTooLight: night.isTooLight,
      moonPhase: night.moonPhase,
      moonPhaseName: getMoonPhaseName(night.moonPhase),
      moonIlluminationPercent: night.moonIlluminationPercent,
      moonUpPercent: night.moonUpPercent,
      moonRiseIso: night.moonRiseIso,
      moonSetIso: night.moonSetIso,
      moonKeyPhase: keyPhaseByDate.get(date) ?? null,
      moonPoints: Math.round(night.moonPoints),
      darknessPoints: Math.round(night.darknessPoints),
      astronomyScore: Math.round(night.moonPoints + night.darknessPoints),
      tier,
      isBestDarkNight: tier === "best",
      forecast: nightForecast,
      meteorPeaks: meteorPeaks.filter((m) => m.date === date).map((m) => m.peak),
      omEvents: omEvents.filter((e) => e.date === date),
    });
  }

  const bestDarkNights = days.filter((d) => d.isBestDarkNight);
  const bestWindowLabels: string[] = [];
  let runStart: number | null = null;
  // Summary ranges cover tonight onwards only.
  for (let i = 0; i <= days.length; i++) {
    const isBest = i < days.length && days[i].isBestDarkNight && !days[i].isPast;
    if (isBest && runStart === null) runStart = days[i].dayOfMonth;
    if (!isBest && runStart !== null) {
      bestWindowLabels.push(formatRangeLabel(runStart, days[i - 1].dayOfMonth, monthName));
      runStart = null;
    }
  }

  const climatologyRow = NI_CLOUD_CLIMATOLOGY.find((row) => row.month === month)!;
  const midsummerTooLightDays = days.filter((d) => d.isTooLight).length;

  return {
    year,
    month,
    monthLabel: `${monthName} ${year}`,
    firstWeekdayIndex,
    daysInMonth,
    days,
    bestDarkNights,
    bestWindowLabels,
    keyMoonPhases,
    meteorPeaks,
    meteorCalendarVerified: METEOR_SHOWER_CATALOG_META.verifiedYears.includes(year),
    omEvents,
    omEventsScheduleStatus: omPublished ? "published" : "not-yet-published",
    omEventsVerifiedAtIso: OM_DARK_SKY_EVENTS_META.verifiedAtIso,
    omEventsPublishedThrough: OM_DARK_SKY_EVENTS_META.publishedThrough,
    forecastHorizonDate,
    forecastCoveredDaysCount: days.filter((d) => d.forecast !== null).length,
    midsummerTooLightDays,
    allMonthTooLight: midsummerTooLightDays === daysInMonth,
    climatology: {
      month,
      monthName,
      referenceSite: NI_CLOUD_CLIMATOLOGY_META.referenceSite,
      period: NI_CLOUD_CLIMATOLOGY_META.period,
      meanNightCloudPercent: climatologyRow.meanNightCloudPercent,
      lowCloudNightsPercent: climatologyRow.lowCloudNightsPercent,
      lowCloudThresholdPercent: NI_CLOUD_CLIMATOLOGY_META.lowCloudThresholdPercent,
      sampleNights: climatologyRow.sampleNights,
      isForecast: false,
      disclaimer: CLIMATOLOGY_DISCLAIMER,
    },
    forecastDisclaimer: FORECAST_DISCLAIMER,
  };
}

/** Shifts a {year, month} pair by whole months. */
export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

