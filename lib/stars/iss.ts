import * as satellite from "satellite.js";
import * as SunCalc from "suncalc";
import type { CompassDirection, IssTlePayload, IssVisiblePass } from "./types";

export const ISS_NORAD_ID = 25544;
export const CELESTRAK_ISS_TLE_URL =
  "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE";
export const ARISS_ISS_TLE_URL = "https://live.ariss.org/iss.txt";

export const ISS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const ISS_MIN_ELEVATION_DEG = 10;
export const ISS_OBSERVER_DARK_SUN_MAX_DEG = -6;

const EARTH_RADIUS_KM = 6378.137;
const COARSE_STEP_MS = 15_000;
const FINE_STEP_MS = 1_000;
const MS_PER_DAY = 86_400_000;

/**
 * Checks whether a satellite at ECI coordinates (km) is sunlit (outside Earth's shadow).
 * Uses the Sun direction vector from satellite.sunPos(jd).rsun and tests whether
 * the Sun's centre clears Earth's limb (equivalent to shadow fraction < 0.5).
 */
export function isSatelliteSunlit(
  sunEciAu: readonly number[],
  satEciKm: satellite.EciVec3<number>,
): boolean {
  const sx = sunEciAu[0];
  const sy = sunEciAu[1];
  const sz = sunEciAu[2];
  const sunMag = Math.hypot(sx, sy, sz);
  if (sunMag === 0) return false;

  const ux = sx / sunMag;
  const uy = sy / sunMag;
  const uz = sz / sunMag;

  // Projection of satellite position onto the Earth-to-Sun unit vector.
  const proj = satEciKm.x * ux + satEciKm.y * uy + satEciKm.z * uz;
  if (proj >= 0) {
    return true;
  }

  // Perpendicular distance from the anti-solar Earth shadow axis.
  const rSq = satEciKm.x * satEciKm.x + satEciKm.y * satEciKm.y + satEciKm.z * satEciKm.z;
  const perpSq = Math.max(0, rSq - proj * proj);
  return perpSq > EARTH_RADIUS_KM * EARTH_RADIUS_KM;
}

const COMPASS_POINTS: readonly CompassDirection[] = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

export function azimuthToCompass(azimuthDeg: number): CompassDirection {
  const normalized = ((azimuthDeg % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % 16;
  return COMPASS_POINTS[index];
}

/**
 * Decodes TLE line 1 epoch (YYDDD.DDDDDDDD, UTC day-of-year starting at 1.0)
 * into a UTC Date.
 */
export function parseTleEpoch(line1: string): Date {
  const raw = line1.slice(18, 32).trim();
  if (raw.length < 5) {
    throw new Error("TLE line 1 is missing a valid epoch field.");
  }
  const yy = Number.parseInt(raw.slice(0, 2), 10);
  const dayOfYear = Number.parseFloat(raw.slice(2));
  if (!Number.isFinite(yy) || !Number.isFinite(dayOfYear) || dayOfYear < 1) {
    throw new Error("TLE epoch could not be parsed.");
  }
  const year = yy >= 57 ? 1900 + yy : 2000 + yy;
  const jan1Ms = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  return new Date(jan1Ms + (dayOfYear - 1) * MS_PER_DAY);
}

/**
 * Parses a standard 2-line or 3-line NORAD/CelesTrak TLE text block.
 */
export function parseIssTleText(raw: string): {
  name: string;
  line1: string;
  line2: string;
  epochIso: string;
} {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const line1Index = lines.findIndex((line) => line.startsWith("1 "));
  if (line1Index === -1 || line1Index + 1 >= lines.length) {
    throw new Error("TLE response did not contain valid line 1 and line 2 records.");
  }

  const line1 = lines[line1Index];
  const line2 = lines[line1Index + 1];

  if (!line2.startsWith("2 ") || line1.length < 60 || line2.length < 60) {
    throw new Error("TLE lines are malformed or incomplete.");
  }

  const name =
    line1Index > 0 && !lines[line1Index - 1].startsWith("1 ") && !lines[line1Index - 1].startsWith("2 ")
      ? lines[line1Index - 1]
      : "ISS (ZARYA)";

  const epoch = parseTleEpoch(line1);

  return {
    name,
    line1,
    line2,
    epochIso: epoch.toISOString(),
  };
}

export function isIssTleCacheFresh(
  payload: Pick<IssTlePayload, "fetchedAtIso">,
  now: Date = new Date(),
  maxAgeMs: number = ISS_CACHE_TTL_MS,
): boolean {
  const fetchedMs = Date.parse(payload.fetchedAtIso);
  if (Number.isNaN(fetchedMs)) return false;
  const ageMs = now.getTime() - fetchedMs;
  return ageMs >= -60_000 && ageMs <= maxAgeMs;
}

interface SamplePoint {
  ms: number;
  elevationDeg: number;
  azimuthDeg: number;
  visible: boolean;
}

function sampleIssVisibility(
  satrec: satellite.SatRec,
  observerGd: satellite.GeodeticLocation,
  lat: number,
  lon: number,
  ms: number,
  minElevationDeg: number,
  observerDarkSunMaxDeg: number,
): SamplePoint | null {
  const dt = new Date(ms);

  // Fast reject when observer is not in darkness (avoids unnecessary SGP4 propagation).
  const sunAltDeg = SunCalc.getPosition(dt, lat, lon).altitude;
  if (sunAltDeg > observerDarkSunMaxDeg) {
    return null;
  }

  const pv = satellite.propagate(satrec, dt);
  if (!pv || !pv.position || typeof pv.position === "boolean") {
    return null;
  }

  const gmst = satellite.gstime(dt);
  const positionEcf = satellite.eciToEcf(pv.position, gmst);
  const look = satellite.ecfToLookAngles(observerGd, positionEcf);
  const elevationDeg = satellite.radiansToDegrees(look.elevation);

  if (elevationDeg < minElevationDeg) {
    return {
      ms,
      elevationDeg,
      azimuthDeg: satellite.radiansToDegrees(look.azimuth),
      visible: false,
    };
  }

  const jd = satellite.jday(dt);
  const sun = satellite.sunPos(jd);
  const isSunlit = isSatelliteSunlit(sun.rsun, pv.position);

  return {
    ms,
    elevationDeg,
    azimuthDeg: satellite.radiansToDegrees(look.azimuth),
    visible: isSunlit,
  };
}

export interface PredictIssPassesInput {
  tle: Pick<IssTlePayload, "line1" | "line2">;
  lat: number;
  lon: number;
  startDate: Date;
  windowHours?: number;
  minElevationDeg?: number;
  observerDarkSunMaxDeg?: number;
  observerHeightKm?: number;
}

/**
 * Predicts visible ISS passes in the requested window (default: next 24 hours).
 * A pass is only counted when:
 * 1. The observer is in darkness (sun at least 6 deg below horizon),
 * 2. The ISS is in sunlight (Earth shadow fraction < 0.5), and
 * 3. The ISS is at least 10 deg above the local horizon.
 */
export function predictVisibleIssPasses({
  tle,
  lat,
  lon,
  startDate,
  windowHours = 24,
  minElevationDeg = ISS_MIN_ELEVATION_DEG,
  observerDarkSunMaxDeg = ISS_OBSERVER_DARK_SUN_MAX_DEG,
  observerHeightKm = 0,
}: PredictIssPassesInput): IssVisiblePass[] {
  const satrec = satellite.twoline2satrec(tle.line1, tle.line2);
  const observerGd: satellite.GeodeticLocation = {
    longitude: satellite.degreesToRadians(lon),
    latitude: satellite.degreesToRadians(lat),
    height: observerHeightKm,
  };

  const windowStartMs = startDate.getTime();
  const windowEndMs = windowStartMs + windowHours * 3_600_000;

  // Coarse pass detection every 15 seconds.
  const coarseRanges: Array<{ startMs: number; endMs: number }> = [];
  let inPass = false;
  let rangeStart = 0;
  let rangeEnd = 0;

  for (let ms = windowStartMs; ms <= windowEndMs; ms += COARSE_STEP_MS) {
    const sample = sampleIssVisibility(
      satrec,
      observerGd,
      lat,
      lon,
      ms,
      minElevationDeg,
      observerDarkSunMaxDeg,
    );
    const isVisible = Boolean(sample?.visible);

    if (isVisible) {
      if (!inPass) {
        inPass = true;
        rangeStart = ms;
      }
      rangeEnd = ms;
    } else if (inPass) {
      coarseRanges.push({ startMs: rangeStart, endMs: rangeEnd });
      inPass = false;
    }
  }
  if (inPass) {
    coarseRanges.push({ startMs: rangeStart, endMs: rangeEnd });
  }

  // Refine each detected pass to 1-second resolution for start, max elevation, and end.
  const passes: IssVisiblePass[] = [];

  for (const range of coarseRanges) {
    const scanStart = Math.max(windowStartMs, range.startMs - COARSE_STEP_MS);
    const scanEnd = Math.min(windowEndMs, range.endMs + COARSE_STEP_MS);

    let firstVisible: SamplePoint | null = null;
    let lastVisible: SamplePoint | null = null;
    let maxVisible: SamplePoint | null = null;

    for (let ms = scanStart; ms <= scanEnd; ms += FINE_STEP_MS) {
      const sample = sampleIssVisibility(
        satrec,
        observerGd,
        lat,
        lon,
        ms,
        minElevationDeg,
        observerDarkSunMaxDeg,
      );
      if (!sample?.visible) continue;

      if (!firstVisible) {
        firstVisible = sample;
      }
      lastVisible = sample;
      if (!maxVisible || sample.elevationDeg > maxVisible.elevationDeg) {
        maxVisible = sample;
      }
    }

    if (!firstVisible || !lastVisible || !maxVisible) continue;

    const startDirection = azimuthToCompass(firstVisible.azimuthDeg);
    const maxDirection = azimuthToCompass(maxVisible.azimuthDeg);
    const endDirection = azimuthToCompass(lastVisible.azimuthDeg);

    passes.push({
      startTimeIso: new Date(firstVisible.ms).toISOString(),
      startTimeMs: firstVisible.ms,
      startAzimuthDeg: Math.round(firstVisible.azimuthDeg),
      startDirection,
      startElevationDeg: Math.round(firstVisible.elevationDeg),
      maxTimeIso: new Date(maxVisible.ms).toISOString(),
      maxTimeMs: maxVisible.ms,
      maxElevationDeg: Math.round(maxVisible.elevationDeg),
      maxAzimuthDeg: Math.round(maxVisible.azimuthDeg),
      maxDirection,
      endTimeIso: new Date(lastVisible.ms).toISOString(),
      endTimeMs: lastVisible.ms,
      endAzimuthDeg: Math.round(lastVisible.azimuthDeg),
      endDirection,
      endElevationDeg: Math.round(lastVisible.elevationDeg),
      durationSeconds: Math.max(1, Math.round((lastVisible.ms - firstVisible.ms) / 1000)),
      directionSummary: `${startDirection} to ${endDirection}`,
    });
  }

  return passes;
}

/** How far the prediction anchor moves at a time on a page left open. */
export const ISS_PREDICTION_STEP_MS = 15 * 60_000;
export const ISS_LOOKAHEAD_HOURS = 24;

/**
 * Start of the prediction run for a given moment, rounded down to the step so
 * an open page re-propagates every 15 minutes rather than every tick.
 */
export function issPredictionAnchorMs(nowMs: number): number {
  return Math.floor(nowMs / ISS_PREDICTION_STEP_MS) * ISS_PREDICTION_STEP_MS;
}

/** Hours to propagate from the anchor so the run always covers now + 24 hours. */
export const ISS_PREDICTION_WINDOW_HOURS =
  ISS_LOOKAHEAD_HOURS + ISS_PREDICTION_STEP_MS / 3_600_000;

/**
 * Passes still to come within the next 24 hours of `nowMs`. A pass that has
 * already ended is dropped; one in progress stays until it ends.
 */
export function selectUpcomingIssPasses(
  passes: IssVisiblePass[],
  nowMs: number,
  lookaheadHours: number = ISS_LOOKAHEAD_HOURS,
): IssVisiblePass[] {
  const endMs = nowMs + lookaheadHours * 3_600_000;
  return passes.filter((pass) => pass.endTimeMs > nowMs && pass.startTimeMs <= endMs);
}
