import * as SunCalc from "suncalc";
import catalogJson from "@/data/stars/constellations.json";
import { getTwilightInfo } from "./astronomy";
import { azimuthToCompass } from "./iss";
import type {
  ConstellationCatalogEntry,
  ConstellationCatalogFile,
  ConstellationPosition,
  ConstellationRank,
  ConstellationsTonightResult,
  TonightConstellation,
  TwilightInfo,
} from "./types";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;
const SAMPLE_STEP_MINUTES = 10;
const DEFAULT_MIN_ALTITUDE_DEG = 15;
const DEFAULT_HIGHLIGHT_MIN_ALTITUDE_DEG = 20;
const DEFAULT_MAX_HIGHLIGHTS = 12;
const OVERHEAD_ALTITUDE_DEG = 82;

const rawCatalog = catalogJson as ConstellationCatalogFile;

export const CONSTELLATION_CATALOG_META = {
  source: rawCatalog.source,
  sourceUrls: rawCatalog.sourceUrls,
  license: rawCatalog.license,
  epoch: rawCatalog.epoch,
  verifiedAtIso: rawCatalog.verifiedAtIso,
  count: rawCatalog.count,
} as const;

export const CONSTELLATION_CATALOG: readonly ConstellationCatalogEntry[] =
  rawCatalog.constellations;

export const D3_CELESTIAL_CONSTELLATIONS_URL =
  "https://github.com/ofrohn/d3-celestial/blob/master/data/constellations.json";
export const D3_CELESTIAL_STARS_URL =
  "https://github.com/ofrohn/d3-celestial/blob/master/data/stars.6.json";

export interface RawD3CelestialFeature {
  id: string;
  properties: {
    name: string;
    en: string;
    rank: string | number;
    display: number[];
  };
}

export interface RawD3CelestialCollection {
  type: string;
  features: RawD3CelestialFeature[];
}

export interface ParsedConstellationGeometry {
  id: string;
  name: string;
  commonName: string;
  rank: ConstellationRank;
  raDeg: number;
  decDeg: number;
}

export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function normalizeLabel(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Parses a raw d3-celestial constellations.json GeoJSON FeatureCollection into
 * unique IAU constellation records (normalizing Unicode thin spaces and merging
 * Serpens Caput / Serpens Cauda into a single Serpens entry).
 */
export function parseD3CelestialConstellations(
  collection: RawD3CelestialCollection,
): ParsedConstellationGeometry[] {
  const seen = new Set<string>();
  const parsed: ParsedConstellationGeometry[] = [];

  for (const feature of collection.features) {
    const id = feature.id.trim();
    if (!id || seen.has(id)) continue;
    const display = feature.properties?.display;
    if (!Array.isArray(display) || display.length < 2) continue;

    const raDeg = Number(normalizeDegrees(Number(display[0])).toFixed(4));
    const decDeg = Number(Number(display[1]).toFixed(4));
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg) || decDeg < -90 || decDeg > 90) {
      continue;
    }

    const rawRank = Number(feature.properties.rank);
    const rank: ConstellationRank = rawRank === 1 ? 1 : rawRank === 2 ? 2 : 3;
    const name = id === "Ser" ? "Serpens" : normalizeLabel(feature.properties.name);
    const commonName = normalizeLabel(feature.properties.en || name);

    seen.add(id);
    parsed.push({
      id,
      name,
      commonName,
      rank,
      raDeg,
      decDeg,
    });
  }

  return parsed;
}

/**
 * Converts a JS Date (UTC) to Julian Date.
 */
export function dateToJulianDate(date: Date): number {
  return date.getTime() / MS_PER_DAY + 2440587.5;
}

/**
 * Greenwich Mean Sidereal Time in degrees [0, 360), IAU 1982 / Meeus formula.
 */
export function gmstDegrees(date: Date): number {
  const jd = dateToJulianDate(date);
  const d = jd - 2451545.0;
  const t = d / 36525.0;
  const gmst =
    280.46061837 +
    360.98564736629 * d +
    0.000387933 * t * t -
    (t * t * t) / 38_710_000.0;
  return normalizeDegrees(gmst);
}

/**
 * Local Mean Sidereal Time in degrees [0, 360) for observer longitude
 * (East positive, West negative).
 */
export function lmstDegrees(date: Date, lonDeg: number): number {
  return normalizeDegrees(gmstDegrees(date) + lonDeg);
}

/**
 * Converts equatorial coordinates (RA, Dec in degrees) to horizontal
 * altitude and azimuth (clockwise from true North) for an observer at (lat, lon, date).
 */
export function raDecToAltAz(
  raDeg: number,
  decDeg: number,
  latDeg: number,
  lonDeg: number,
  date: Date,
): ConstellationPosition {
  const lmst = lmstDegrees(date, lonDeg);
  const hourAngleRad = normalizeDegrees(lmst - raDeg) * DEG_TO_RAD;
  const latRad = latDeg * DEG_TO_RAD;
  const decRad = decDeg * DEG_TO_RAD;

  const sinAlt =
    Math.sin(latRad) * Math.sin(decRad) +
    Math.cos(latRad) * Math.cos(decRad) * Math.cos(hourAngleRad);
  const altitudeDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD_TO_DEG;

  const y = -Math.sin(hourAngleRad) * Math.cos(decRad);
  const x =
    Math.sin(decRad) * Math.cos(latRad) -
    Math.cos(decRad) * Math.sin(latRad) * Math.cos(hourAngleRad);
  const azimuthDeg = normalizeDegrees(Math.atan2(y, x) * RAD_TO_DEG);

  return {
    altitudeDeg,
    azimuthDeg,
    direction: azimuthToCompass(azimuthDeg),
  };
}

export interface InstantConstellation extends ConstellationCatalogEntry, ConstellationPosition {}

/**
 * Returns all constellations currently above minAltitudeDeg at a single instant,
 * sorted by altitude descending.
 */
export function getVisibleConstellationsAtInstant(params: {
  lat: number;
  lon: number;
  date: Date;
  minAltitudeDeg?: number;
  catalog?: readonly ConstellationCatalogEntry[];
}): InstantConstellation[] {
  const {
    lat,
    lon,
    date,
    minAltitudeDeg = DEFAULT_MIN_ALTITUDE_DEG,
    catalog = CONSTELLATION_CATALOG,
  } = params;

  const visible: InstantConstellation[] = [];
  for (const entry of catalog) {
    const pos = raDecToAltAz(entry.raDeg, entry.decDeg, lat, lon, date);
    if (pos.altitudeDeg >= minAltitudeDeg) {
      visible.push({ ...entry, ...pos });
    }
  }

  return visible.sort((a, b) => b.altitudeDeg - a.altitudeDeg || a.rank - b.rank);
}

function findTwilightSpan(
  windowStartMs: number,
  windowEndMs: number,
  lat: number,
  lon: number,
  maxSunAltitudeDeg: number,
): { startMs: number; endMs: number } | null {
  const stepMs = SAMPLE_STEP_MINUTES * MS_PER_MINUTE;
  let firstMs: number | null = null;
  let lastMs: number | null = null;

  for (let ms = windowStartMs; ms <= windowEndMs; ms += stepMs) {
    const sunAlt = SunCalc.getPosition(new Date(ms), lat, lon).altitude;
    if (sunAlt <= maxSunAltitudeDeg) {
      if (firstMs === null) firstMs = ms;
      lastMs = ms;
    }
  }

  if (firstMs === null || lastMs === null) return null;
  return { startMs: firstMs, endMs: lastMs };
}

function computeHighlightPriority(item: TonightConstellation): number {
  const magScore = Math.max(0, (4.0 - item.brightestStarMag) * 10);
  const rankBonus = item.rank === 1 ? 14 : item.rank === 2 ? 4 : 0;
  const altBonus = Math.min(item.maxAltitudeDeg, 70) * 0.35;
  const durationBonus = Math.min(item.visibleHours, 8) * 3.5;
  const allNightBonus = item.aboveHorizonAllNight ? 4 : 0;
  return magScore + rankBonus + altBonus + durationBonus + allNightBonus;
}

/**
 * Computes "What to look for tonight": verified IAU constellations visible from
 * (lat, lon) during tonight's dark window, with best viewing time (highest altitude)
 * and compass direction.
 */
export function getConstellationsForTonight(params: {
  lat: number;
  lon: number;
  referenceDate: Date;
  twilight?: TwilightInfo;
  minAltitudeDeg?: number;
  minHighlightAltitudeDeg?: number;
  maxHighlights?: number;
  catalog?: readonly ConstellationCatalogEntry[];
}): ConstellationsTonightResult {
  const {
    lat,
    lon,
    referenceDate,
    minAltitudeDeg = DEFAULT_MIN_ALTITUDE_DEG,
    minHighlightAltitudeDeg = DEFAULT_HIGHLIGHT_MIN_ALTITUDE_DEG,
    maxHighlights = DEFAULT_MAX_HIGHLIGHTS,
    catalog = CONSTELLATION_CATALOG,
  } = params;

  const twilight = params.twilight ?? getTwilightInfo(referenceDate, lat, lon);

  let startMs: number | null = null;
  let endMs: number | null = null;
  let isTwilightFallback = false;

  if (!twilight.isTooLight && twilight.darkStart && twilight.darkEnd) {
    startMs = twilight.darkStart.getTime();
    endMs = twilight.darkEnd.getTime();
  } else if (twilight.minSunAltitudeDeg < 0) {
    isTwilightFallback = true;
    const civilSpan =
      findTwilightSpan(twilight.windowStart.getTime(), twilight.windowEnd.getTime(), lat, lon, -6) ??
      findTwilightSpan(twilight.windowStart.getTime(), twilight.windowEnd.getTime(), lat, lon, 0);
    if (civilSpan) {
      startMs = civilSpan.startMs;
      endMs = civilSpan.endMs;
    }
  }

  if (startMs === null || endMs === null || endMs < startMs) {
    return {
      windowStartMs: null,
      windowStartIso: null,
      windowEndMs: null,
      windowEndIso: null,
      isTwilightFallback: false,
      noDarkness: true,
      highlights: [],
      allVisible: [],
    };
  }

  const sampleTimestamps: number[] = [];
  const stepMs = SAMPLE_STEP_MINUTES * MS_PER_MINUTE;
  for (let ms = startMs; ms < endMs; ms += stepMs) {
    sampleTimestamps.push(ms);
  }
  sampleTimestamps.push(endMs);
  const sampleDates = sampleTimestamps.map((ms) => new Date(ms));

  const candidates: Array<{ item: TonightConstellation; priority: number }> = [];

  for (const entry of catalog) {
    let maxAlt = -90;
    let bestIndex = 0;
    let bestAz = 0;
    let visibleSampleCount = 0;
    let highlightSampleCount = 0;
    const altitudes: number[] = new Array(sampleDates.length);

    for (let i = 0; i < sampleDates.length; i++) {
      const pos = raDecToAltAz(entry.raDeg, entry.decDeg, lat, lon, sampleDates[i]);
      altitudes[i] = pos.altitudeDeg;
      if (pos.altitudeDeg > maxAlt) {
        maxAlt = pos.altitudeDeg;
        bestIndex = i;
        bestAz = pos.azimuthDeg;
      }
      if (pos.altitudeDeg >= minAltitudeDeg) {
        visibleSampleCount += 1;
      }
      if (pos.altitudeDeg >= minHighlightAltitudeDeg) {
        highlightSampleCount += 1;
      }
    }

    if (maxAlt < minAltitudeDeg) {
      continue;
    }

    // Use the contiguous visibility span containing bestIndex so a constellation
    // that sets mid-night and rises again before dawn does not report one span
    // across the hours it was below the minimum altitude.
    let spanStartIndex = bestIndex;
    while (spanStartIndex > 0 && altitudes[spanStartIndex - 1] >= minAltitudeDeg) {
      spanStartIndex -= 1;
    }
    let spanEndIndex = bestIndex;
    while (
      spanEndIndex < altitudes.length - 1 &&
      altitudes[spanEndIndex + 1] >= minAltitudeDeg
    ) {
      spanEndIndex += 1;
    }

    const bestMs = sampleTimestamps[bestIndex];
    const visibleFromMs = sampleTimestamps[spanStartIndex];
    const visibleUntilMs = sampleTimestamps[spanEndIndex];

    const roundedAlt = Math.round(maxAlt);
    const roundedAz = Math.round(bestAz) % 360;
    const direction = azimuthToCompass(bestAz);
    const directionLabel = roundedAlt >= OVERHEAD_ALTITUDE_DEG ? "Overhead" : direction;
    const totalSamples = sampleDates.length;
    const aboveHorizonAllNight = visibleSampleCount === totalSamples;
    const visibleHours = Number(
      (((highlightSampleCount > 0 ? highlightSampleCount : visibleSampleCount) *
        SAMPLE_STEP_MINUTES) /
        60).toFixed(1),
    );

    const item: TonightConstellation = {
      id: entry.id,
      name: entry.name,
      commonName: entry.commonName,
      rank: entry.rank,
      brightestStarName: entry.brightestStarName,
      brightestStarMag: entry.brightestStarMag,
      bestTimeMs: bestMs,
      bestTimeIso: new Date(bestMs).toISOString(),
      maxAltitudeDeg: roundedAlt,
      bestAzimuthDeg: roundedAz,
      direction,
      directionLabel,
      visibleFromMs,
      visibleFromIso: new Date(visibleFromMs).toISOString(),
      visibleUntilMs,
      visibleUntilIso: new Date(visibleUntilMs).toISOString(),
      visibleHours,
      aboveHorizonAllNight,
    };

    candidates.push({ item, priority: computeHighlightPriority(item) });
  }

  const allVisible = candidates
    .map((c) => c.item)
    .sort((a, b) => a.bestTimeMs - b.bestTimeMs || a.rank - b.rank || b.maxAltitudeDeg - a.maxAltitudeDeg);

  const highlights = candidates
    .filter((c) => c.item.rank <= 2 && c.item.maxAltitudeDeg >= minHighlightAltitudeDeg)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxHighlights)
    .map((c) => c.item)
    .sort((a, b) => a.bestTimeMs - b.bestTimeMs || a.rank - b.rank || b.maxAltitudeDeg - a.maxAltitudeDeg);

  return {
    windowStartMs: startMs,
    windowStartIso: new Date(startMs).toISOString(),
    windowEndMs: endMs,
    windowEndIso: new Date(endMs).toISOString(),
    isTwilightFallback,
    noDarkness: false,
    highlights,
    allVisible,
  };
}
