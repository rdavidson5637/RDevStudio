import * as SunCalc from "suncalc";
import catalogJson from "@/data/stars/meteor-showers.json";
import { getMoonInfo, getTwilightInfo } from "./astronomy";
import { raDecToAltAz } from "./constellations";
import { azimuthToCompass } from "./iss";
import type {
  CompassDirection,
  MeteorShowerCatalogEntry,
  MeteorShowerCatalogFile,
  MeteorShowerYearPeak,
  MeteorShowersResult,
  MoonInterferenceLevel,
  ShowerMoonInterference,
  UpcomingMeteorShower,
} from "./types";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MOON_SAMPLE_STEP_MINUTES = 30;

const rawCatalog = catalogJson as MeteorShowerCatalogFile;

export const METEOR_SHOWER_CATALOG_META = {
  source: rawCatalog.source,
  sourceUrls: rawCatalog.sourceUrls,
  license: rawCatalog.license,
  sourceSha256: rawCatalog.sourceSha256,
  verifiedYears: rawCatalog.verifiedYears,
  verifiedAtIso: rawCatalog.verifiedAtIso,
  count: rawCatalog.count,
} as const;

export const METEOR_SHOWER_CATALOG: readonly MeteorShowerCatalogEntry[] = rawCatalog.showers;

export interface RawImoSnapshotShower {
  id: string;
  name: string;
  activity: {
    start: string;
    end: string;
  };
  nextPeak: {
    year: number;
    start: string;
    end: string;
  };
  radiant: {
    ra: string;
    dec: string;
  };
  zhr: number;
  velocityKmSec: number;
  parentObject: string;
}

export interface RawImoCalendarSnapshot {
  source: string;
  sourceUrl: string;
  capturedAtIso: string;
  renderedOn?: string;
  showers: RawImoSnapshotShower[];
}

export interface ParsedImoSnapshotShower {
  id: string;
  name: string;
  peakYear: number;
  peakWindowStartDate: string;
  peakWindowEndDate: string;
  activityStart: string;
  activityEnd: string;
  radiantRaDeg: number;
  radiantDecDeg: number;
  zhr: number;
  velocityKmSec: number;
  parentObject: string;
}

function parseRightAscensionToDeg(ra: string): number {
  const match = ra.match(/(\d+)\s*h\s*(\d+)\s*m/i);
  if (!match) return Number.NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return Number(((hours + minutes / 60) * 15).toFixed(2));
}

function parseDeclinationToDeg(dec: string): number {
  const normalized = dec.replace(/−/g, "-").replace(/°|deg/gi, "").trim();
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Parses a raw snapshot captured from https://www.imo.net/calendar/ into
 * normalized numeric fields for verification tests.
 */
export function parseImoCalendarSnapshot(
  snapshot: RawImoCalendarSnapshot,
): ParsedImoSnapshotShower[] {
  const parsed: ParsedImoSnapshotShower[] = [];
  for (const item of snapshot.showers) {
    const radiantRaDeg = parseRightAscensionToDeg(item.radiant.ra);
    const radiantDecDeg = parseDeclinationToDeg(item.radiant.dec);
    if (!Number.isFinite(radiantRaDeg) || !Number.isFinite(radiantDecDeg)) continue;

    const endYear = item.nextPeak.year;
    const startMonth = Number(item.nextPeak.start.slice(0, 2));
    const endMonth = Number(item.nextPeak.end.slice(0, 2));
    const startYear = startMonth > endMonth ? endYear - 1 : endYear;

    parsed.push({
      id: item.id,
      name: item.name,
      peakYear: endYear,
      peakWindowStartDate: `${startYear}-${item.nextPeak.start}`,
      peakWindowEndDate: `${endYear}-${item.nextPeak.end}`,
      activityStart: item.activity.start,
      activityEnd: item.activity.end,
      radiantRaDeg,
      radiantDecDeg,
      zhr: item.zhr,
      velocityKmSec: item.velocityKmSec,
      parentObject: item.parentObject,
    });
  }
  return parsed;
}

function parseIsoDateParts(isoDate: string): [number, number, number] {
  const [y, m, d] = isoDate.split("-").map(Number);
  return [y, m, d];
}

function toIsoDateUtc(ms: number): string {
  const date = new Date(ms);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = parseIsoDateParts(isoDate);
  const shifted = Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0);
  return toIsoDateUtc(shifted);
}

function endOfUtcDayMs(isoDate: string): number {
  const [y, m, d] = parseIsoDateParts(isoDate);
  return Date.UTC(y, m - 1, d, 23, 59, 59, 999);
}

/**
 * Returns the exact UTC millisecond cutoff after which a meteor shower peak is
 * considered past. Uses the published UTC peak timestamp when available (or
 * the end of the UTC peak date for broad date-only peaks), capped at the end
 * of the selected peak viewing night so a stale viewing night is never shown.
 */
export function getShowerPeakCutoffMs(
  peak: MeteorShowerYearPeak,
  bestNightEndMs: number,
): number {
  const peakEndMs = peak.peakUtcIso ? Date.parse(peak.peakUtcIso) : endOfUtcDayMs(peak.peakDate);
  return Math.min(peakEndMs, bestNightEndMs);
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatShortUtcDate(isoDate: string, includeYear = false): string {
  const [y, m, d] = parseIsoDateParts(isoDate);
  const month = SHORT_MONTHS[m - 1] ?? "";
  return includeYear ? `${d} ${month} ${y}` : `${d} ${month}`;
}

export function formatNightRangeLabel(eveningIso: string, morningIso: string): string {
  const [ey, em, ed] = parseIsoDateParts(eveningIso);
  const [my, mm, md] = parseIsoDateParts(morningIso);
  const eMonth = SHORT_MONTHS[em - 1] ?? "";
  const mMonth = SHORT_MONTHS[mm - 1] ?? "";
  if (ey === my && em === mm) {
    return `${ed}-${md} ${eMonth} ${ey}`;
  }
  if (ey === my) {
    return `${ed} ${eMonth} - ${md} ${mMonth} ${ey}`;
  }
  return `${ed} ${eMonth} ${ey} - ${md} ${mMonth} ${my}`;
}

function isMmDdInActivityWindow(mmdd: string, start: string, end: string): boolean {
  if (start <= end) {
    return mmdd >= start && mmdd <= end;
  }
  // Wraps across New Year (e.g. Quadrantids 12-28 to 01-12)
  return mmdd >= start || mmdd <= end;
}

interface CandidateNightEvaluation {
  eveningDate: string;
  morningDate: string;
  windowStartMs: number;
  windowEndMs: number;
  darkStartMs: number;
  darkEndMs: number;
  isMidsummerTwilight: boolean;
  distanceToPeakMs: number;
  moonInterference: ShowerMoonInterference;
  radiantRises: boolean;
  maxRadiantAltitudeDeg: number;
  bestRadiantDirection: CompassDirection;
  bestRadiantTimeMs: number;
}

function classifyMoonInterference(effectiveGlare: number): {
  level: MoonInterferenceLevel;
  label: string;
  washedOut: boolean;
} {
  if (effectiveGlare < 0.08) {
    return { level: "none", label: "None", washedOut: false };
  }
  if (effectiveGlare < 0.28) {
    return { level: "low", label: "Low", washedOut: false };
  }
  if (effectiveGlare < 0.55) {
    return { level: "moderate", label: "Moderate", washedOut: false };
  }
  return { level: "high", label: "Severe (washed out)", washedOut: true };
}

function buildMoonSummary(params: {
  level: MoonInterferenceLevel;
  phaseName: string;
  illuminationPercent: number;
  moonUpPercent: number;
  moonSetDuringDark: boolean;
  moonRiseDuringDark: boolean;
}): string {
  const {
    level,
    phaseName,
    illuminationPercent,
    moonUpPercent,
    moonSetDuringDark,
    moonRiseDuringDark,
  } = params;

  if (level === "none") {
    if (moonUpPercent === 0) {
      return `${phaseName} (${illuminationPercent}% lit) stays below the horizon during dark hours.`;
    }
    return `${phaseName} (${illuminationPercent}% lit) leaves dark, moon-free skies.`;
  }

  if (level === "low") {
    if (moonSetDuringDark) {
      return `${phaseName} (${illuminationPercent}% lit) sets early, leaving most of the night dark.`;
    }
    if (moonRiseDuringDark) {
      return `${phaseName} (${illuminationPercent}% lit) rises late near dawn with minimal glare.`;
    }
    return `${phaseName} (${illuminationPercent}% lit) adds only mild sky glow.`;
  }

  if (level === "moderate") {
    if (moonSetDuringDark) {
      return `${phaseName} (${illuminationPercent}% lit) washes out fainter meteors until moonset.`;
    }
    if (moonRiseDuringDark) {
      return `${phaseName} (${illuminationPercent}% lit) brightens the sky after moonrise.`;
    }
    return `${phaseName} (${illuminationPercent}% lit) trims faint meteors for much of the night.`;
  }

  return `${phaseName} (${illuminationPercent}% lit) washes out fainter meteors for most of the night; only bright streaks cut through.`;
}

function evaluateCandidateNight(params: {
  eveningDate: string;
  peakUtcMs: number | null;
  shower: MeteorShowerCatalogEntry;
  lat: number;
  lon: number;
}): CandidateNightEvaluation {
  const { eveningDate, peakUtcMs, shower, lat, lon } = params;
  const morningDate = shiftIsoDate(eveningDate, 1);

  const [y, m, d] = parseIsoDateParts(eveningDate);
  // Anchor near local solar noon on eveningDate so SunCalc returns the night
  // spanning eveningDate -> morningDate at any longitude worldwide.
  const approxLocalNoonMs = Date.UTC(y, m - 1, d, 12, 0, 0) - (lon / 15) * MS_PER_HOUR;
  const twilight = getTwilightInfo(new Date(approxLocalNoonMs), lat, lon);

  const windowStartMs = twilight.windowStart.getTime();
  const windowEndMs = twilight.windowEnd.getTime();

  let darkStartMs: number;
  let darkEndMs: number;
  let isMidsummerTwilight = false;

  if (!twilight.isTooLight && twilight.darkStart && twilight.darkEnd) {
    darkStartMs = twilight.darkStart.getTime();
    darkEndMs = twilight.darkEnd.getTime();
  } else if (twilight.sunset && twilight.sunrise) {
    darkStartMs = twilight.sunset.getTime();
    darkEndMs = twilight.sunrise.getTime();
    isMidsummerTwilight = true;
  } else {
    // Polar summer/winter fallback: 8-hour block centered on local solar midnight
    const localMidnightMs = (windowStartMs + windowEndMs) / 2;
    darkStartMs = localMidnightMs - 4 * MS_PER_HOUR;
    darkEndMs = localMidnightMs + 4 * MS_PER_HOUR;
    isMidsummerTwilight = twilight.minSunAltitudeDeg > -12;
  }

  if (darkEndMs <= darkStartMs) {
    darkEndMs = darkStartMs + 6 * MS_PER_HOUR;
  }

  const midDarkMs = Math.round((darkStartMs + darkEndMs) / 2);
  const moonInfo = getMoonInfo(new Date(midDarkMs), lat, lon, {
    start: twilight.windowStart,
    end: twilight.windowEnd,
  });

  let sampleCount = 0;
  let moonUpCount = 0;
  let maxRadiantAlt = -90;
  let bestRadiantAz = 0;
  let bestRadiantTimeMs = midDarkMs;

  const stepMs = MOON_SAMPLE_STEP_MINUTES * MS_PER_MINUTE;
  for (let ms = darkStartMs; ms <= darkEndMs; ms += stepMs) {
    const sampleDate = new Date(ms);
    sampleCount += 1;

    const moonPos = SunCalc.getMoonPosition(sampleDate, lat, lon);
    if (moonPos.altitude > 0) {
      moonUpCount += 1;
    }

    const radPos = raDecToAltAz(shower.radiantRaDeg, shower.radiantDecDeg, lat, lon, sampleDate);
    if (radPos.altitudeDeg > maxRadiantAlt) {
      maxRadiantAlt = radPos.altitudeDeg;
      bestRadiantAz = radPos.azimuthDeg;
      bestRadiantTimeMs = ms;
    }
  }

  const moonUpFraction = sampleCount > 0 ? moonUpCount / sampleCount : 0;
  const moonUpPercent = Math.round(moonUpFraction * 100);
  const effectiveGlare =
    moonUpFraction > 0
      ? Number((moonInfo.illuminationFraction * (0.25 + 0.75 * moonUpFraction)).toFixed(3))
      : 0;

  const { level, label, washedOut } = classifyMoonInterference(effectiveGlare);

  const moonRiseMs = moonInfo.rise ? moonInfo.rise.getTime() : null;
  const moonSetMs = moonInfo.set ? moonInfo.set.getTime() : null;
  const moonSetDuringDark =
    moonSetMs !== null && moonSetMs > darkStartMs && moonSetMs < darkEndMs;
  const moonRiseDuringDark =
    moonRiseMs !== null && moonRiseMs > darkStartMs && moonRiseMs < darkEndMs;

  const moonInterference: ShowerMoonInterference = {
    level,
    label,
    washedOut,
    phaseName: moonInfo.phaseName,
    illuminationPercent: moonInfo.illuminationPercent,
    moonUpPercent,
    effectiveGlare,
    moonRiseIso: moonInfo.rise ? moonInfo.rise.toISOString() : null,
    moonSetIso: moonInfo.set ? moonInfo.set.toISOString() : null,
    summary: buildMoonSummary({
      level,
      phaseName: moonInfo.phaseName,
      illuminationPercent: moonInfo.illuminationPercent,
      moonUpPercent,
      moonSetDuringDark,
      moonRiseDuringDark,
    }),
  };

  let distanceToPeakMs = 0;
  if (peakUtcMs !== null) {
    if (peakUtcMs < darkStartMs) {
      distanceToPeakMs = darkStartMs - peakUtcMs;
    } else if (peakUtcMs > darkEndMs) {
      distanceToPeakMs = peakUtcMs - darkEndMs;
    }
  }

  return {
    eveningDate,
    morningDate,
    windowStartMs,
    windowEndMs,
    darkStartMs,
    darkEndMs,
    isMidsummerTwilight,
    distanceToPeakMs,
    moonInterference,
    radiantRises: maxRadiantAlt > 0,
    maxRadiantAltitudeDeg: Math.round(maxRadiantAlt),
    bestRadiantDirection: azimuthToCompass(bestRadiantAz),
    bestRadiantTimeMs,
  };
}

function formatMoonPhaseLower(phaseName: string): string {
  const lower = phaseName.toLowerCase();
  return lower.endsWith("moon") ? lower : `${lower} moon`;
}

function buildBestNightCall(
  night: CandidateNightEvaluation,
  shower: MeteorShowerCatalogEntry,
): string {
  const nightLabel = formatNightRangeLabel(night.eveningDate, night.morningDate);

  if (!night.radiantRises) {
    return `${nightLabel} - Radiant stays below the horizon at this latitude.`;
  }

  const lowRadiantNote =
    night.maxRadiantAltitudeDeg < 20
      ? ` Radiant stays low (${night.maxRadiantAltitudeDeg} deg max), so expect fewer meteors than the ZHR.`
      : "";

  const moon = night.moonInterference;
  const moonSetMs = moon.moonSetIso ? Date.parse(moon.moonSetIso) : null;
  const moonRiseMs = moon.moonRiseIso ? Date.parse(moon.moonRiseIso) : null;
  const setsDuringDark =
    moonSetMs !== null && moonSetMs > night.darkStartMs && moonSetMs < night.darkEndMs;
  const risesDuringDark =
    moonRiseMs !== null && moonRiseMs > night.darkStartMs && moonRiseMs < night.darkEndMs;

  if (moon.washedOut) {
    return `${nightLabel} - Bright ${formatMoonPhaseLower(moon.phaseName)} (${moon.illuminationPercent}%) washes out fainter meteors; watch for the brightest streaks only.${lowRadiantNote}`;
  }

  if (moon.level === "none") {
    const windowHint =
      shower.id === "draconids"
        ? "Dark moonless skies; best in the early evening right after dusk."
        : "Dark moonless skies all night; best after midnight.";
    return `${nightLabel} - ${windowHint}${lowRadiantNote}`;
  }

  if (moon.level === "low") {
    if (setsDuringDark) {
      return `${nightLabel} - Moon sets early; dark skies from moonset until dawn.${lowRadiantNote}`;
    }
    if (risesDuringDark) {
      return `${nightLabel} - Dark skies through most of the night until the moon rises late.${lowRadiantNote}`;
    }
    return `${nightLabel} - Mild moonlight only; good viewing once the radiant climbs.${lowRadiantNote}`;
  }

  // Moderate interference
  if (setsDuringDark) {
    return `${nightLabel} - Watch after moonset for dark pre-dawn hours.${lowRadiantNote}`;
  }
  if (risesDuringDark) {
    return `${nightLabel} - Watch before moonrise for the darkest sky.${lowRadiantNote}`;
  }
  return `${nightLabel} - Bright moon trims fainter meteors; look away from the moon after midnight.${lowRadiantNote}`;
}

function chooseBestNight(
  shower: MeteorShowerCatalogEntry,
  peak: MeteorShowerYearPeak,
  lat: number,
  lon: number,
): CandidateNightEvaluation {
  const peakUtcMs = peak.peakUtcIso ? Date.parse(peak.peakUtcIso) : null;
  const nightBefore = evaluateCandidateNight({
    eveningDate: shiftIsoDate(peak.peakDate, -1),
    peakUtcMs,
    shower,
    lat,
    lon,
  });
  const nightAfter = evaluateCandidateNight({
    eveningDate: peak.peakDate,
    peakUtcMs,
    shower,
    lat,
    lon,
  });

  if (peakUtcMs !== null) {
    if (nightBefore.distanceToPeakMs === 0 && nightAfter.distanceToPeakMs > 0) {
      return nightBefore;
    }
    if (nightAfter.distanceToPeakMs === 0 && nightBefore.distanceToPeakMs > 0) {
      return nightAfter;
    }

    if (shower.peakBroadness === "narrow") {
      return nightBefore.distanceToPeakMs <= nightAfter.distanceToPeakMs
        ? nightBefore
        : nightAfter;
    }

    // For moderate/broad showers with a daytime UTC peak, balance proximity to peak
    // with moon darkness across the two bracketing nights.
    const scoreBefore =
      (nightBefore.distanceToPeakMs / MS_PER_HOUR) * 0.04 +
      nightBefore.moonInterference.effectiveGlare;
    const scoreAfter =
      (nightAfter.distanceToPeakMs / MS_PER_HOUR) * 0.04 +
      nightAfter.moonInterference.effectiveGlare;

    return scoreBefore <= scoreAfter ? nightBefore : nightAfter;
  }

  // Broad peak with date only: pick the darker bracketing night (tie goes to nightBefore,
  // e.g. night of Oct 20-21 for an Oct 21 peak date).
  const glareDiff =
    nightBefore.moonInterference.effectiveGlare - nightAfter.moonInterference.effectiveGlare;
  if (glareDiff > 0.08) {
    return nightAfter;
  }
  return nightBefore;
}

/** Evening date (YYYY-MM-DD) of the best night for a shower peak, from the same call used on /stars. */
export function getShowerBestNightEveningDate(
  shower: MeteorShowerCatalogEntry,
  peak: MeteorShowerYearPeak,
  lat: number,
  lon: number,
): string {
  return chooseBestNight(shower, peak, lat, lon).eveningDate;
}

/**
 * Returns verified upcoming meteor showers from the IMO 2026 & 2027 calendars,
 * excluding past showers, with peak date, radiant, expected ZHR, dynamic moon
 * interference (from STARS-01's SunCalc moon module), and a "best night" call.
 */
export function getUpcomingMeteorShowers(params: {
  lat: number;
  lon: number;
  referenceDate: Date;
  catalog?: readonly MeteorShowerCatalogEntry[];
}): MeteorShowersResult {
  const { lat, lon, referenceDate, catalog = METEOR_SHOWER_CATALOG } = params;
  const refMs = referenceDate.getTime();
  const refUtcMmDd = referenceDate.toISOString().slice(5, 10);

  const upcoming: UpcomingMeteorShower[] = [];

  for (const shower of catalog) {
    const sortedYears = Object.keys(shower.peaksByYear)
      .map(Number)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    for (const year of sortedYears) {
      const peak = shower.peaksByYear[String(year)];
      if (!peak) continue;

      const bestNight = chooseBestNight(shower, peak, lat, lon);
      const peakEndMs = peak.peakUtcIso
        ? Date.parse(peak.peakUtcIso)
        : endOfUtcDayMs(peak.peakDate);
      const peakCutoffMs = getShowerPeakCutoffMs(peak, bestNight.windowEndMs);

      // Exclude any shower whose recorded peak (or selected peak viewing night) has passed.
      if (refMs > peakCutoffMs) {
        continue;
      }

      const isPeakTonight =
        (refMs >= bestNight.windowStartMs && refMs <= peakCutoffMs) ||
        (peak.peakUtcIso !== null &&
          toIsoDateUtc(refMs) === peak.peakDate &&
          refMs <= peakCutoffMs);
      const peakSortMs = peak.peakUtcIso
        ? Date.parse(peak.peakUtcIso)
        : bestNight.darkStartMs;

      const msUntilTarget = Math.max(
        0,
        (peak.peakUtcIso ? peakEndMs : bestNight.darkStartMs) - refMs,
      );
      const daysUntilPeak = isPeakTonight
        ? 0
        : Math.max(1, Math.round(msUntilTarget / MS_PER_DAY));

      const isActiveTonight =
        isPeakTonight ||
        (daysUntilPeak <= 45 &&
          isMmDdInActivityWindow(refUtcMmDd, shower.activityStart, shower.activityEnd));

      upcoming.push({
        id: shower.id,
        iauCode: shower.iauCode,
        name: shower.name,
        peakYear: year,
        peakDate: peak.peakDate,
        peakUtcIso: peak.peakUtcIso,
        peakTimeLabel: peak.peakTimeLabel,
        peakSortMs,
        activityStart: shower.activityStart,
        activityEnd: shower.activityEnd,
        zhr: peak.zhr,
        zhrLabel: peak.zhrLabel,
        velocityKmSec: shower.velocityKmSec,
        parentObject: shower.parentObject,
        radiantConstellation: shower.radiantConstellation,
        radiantRaDeg: shower.radiantRaDeg,
        radiantDecDeg: shower.radiantDecDeg,
        radiantRaLabel: shower.radiantRaLabel,
        radiantDecLabel: shower.radiantDecLabel,
        radiantRises: bestNight.radiantRises,
        maxRadiantAltitudeDeg: bestNight.maxRadiantAltitudeDeg,
        bestRadiantDirection: bestNight.bestRadiantDirection,
        bestNightEveningDate: bestNight.eveningDate,
        bestNightMorningDate: bestNight.morningDate,
        bestNightLabel: formatNightRangeLabel(bestNight.eveningDate, bestNight.morningDate),
        bestNightStartMs: bestNight.darkStartMs,
        bestNightDarkEndMs: bestNight.darkEndMs,
        bestNightEndMs: bestNight.windowEndMs,
        peakCutoffMs,
        bestNightCall: buildBestNightCall(bestNight, shower),
        daysUntilPeak,
        isPeakTonight,
        isActiveTonight,
        moonInterference: bestNight.moonInterference,
        viewingNote: shower.viewingNote,
      });

      // Only include the next upcoming occurrence per shower.
      break;
    }
  }

  upcoming.sort((a, b) => a.peakSortMs - b.peakSortMs || b.zhr - a.zhr);

  return {
    referenceDateIso: referenceDate.toISOString(),
    verifiedYears: [...METEOR_SHOWER_CATALOG_META.verifiedYears],
    calendarExpired: upcoming.length === 0,
    upcoming,
  };
}

/**
 * Drops any shower whose peak cutoff has passed at `nowMs`. The list from
 * getUpcomingMeteorShowers is computed against the clock at the time it ran,
 * so an open page re-filters it against the current time before rendering.
 * Uses the same rule as getUpcomingMeteorShowers: past once now > cutoff.
 */
export function selectUnpassedMeteorShowers(
  upcoming: readonly UpcomingMeteorShower[],
  nowMs: number,
): UpcomingMeteorShower[] {
  return upcoming.filter((shower) => nowMs <= shower.peakCutoffMs);
}

/**
 * The next instant after `nowMs` at which the listed showers change: a peak
 * cutoff passing (cutoff + 1 ms, the first millisecond it counts as past) or a
 * peak viewing night starting. Returns null when nothing in the list changes.
 */
export function getNextMeteorShowerChangeMs(
  upcoming: readonly UpcomingMeteorShower[],
  nowMs: number,
): number | null {
  let next: number | null = null;
  for (const shower of upcoming) {
    for (const candidate of [shower.peakCutoffMs + 1, shower.bestNightStartMs]) {
      if (candidate > nowMs && (next === null || candidate < next)) {
        next = candidate;
      }
    }
  }
  return next;
}

// setTimeout overflows above 2^31 - 1 ms (about 24.8 days) and fires at once.
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Sets one timer for the next meteor shower change in `upcoming` and calls
 * `onChange` exactly then, so a passed peak leaves the page at its cutoff
 * instead of on the next minute tick. Returns a cancel function.
 *
 * A cutoff can pass between the render that built `upcoming` and this rearm
 * (for example render at 13:59:59.999, effect at 14:00:00.001). In that case
 * getNextMeteorShowerChangeMs skips the already-passed cutoff, so refresh
 * immediately rather than leave the peak visible until the next minute tick.
 */
export function scheduleMeteorShowerRefresh(
  upcoming: readonly UpcomingMeteorShower[],
  nowMs: number,
  onChange: () => void,
): () => void {
  if (upcoming.some((shower) => nowMs > shower.peakCutoffMs)) {
    onChange();
    return () => {};
  }
  const nextMs = getNextMeteorShowerChangeMs(upcoming, nowMs);
  if (nextMs === null) return () => {};
  const timer = setTimeout(onChange, Math.min(nextMs - nowMs, MAX_TIMEOUT_MS));
  return () => clearTimeout(timer);
}
