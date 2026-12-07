import * as SunCalc from "suncalc";
import elementsJson from "@/data/stars/planet-elements.json";
import { getTwilightInfo } from "./astronomy";
import { gmstDegrees, normalizeDegrees } from "./constellations";
import { azimuthToCompass } from "./iss";
import type {
  BestPlanetTonightCall,
  CompassDirection,
  PlanetElementsCatalogFile,
  PlanetEphemerisState,
  PlanetHorizonEvent,
  PlanetId,
  PlanetOrbitalElements,
  PlanetVisibilityWindow,
  PlanetsTonightResult,
  SolarSystemBodyId,
  TonightPlanet,
  TwilightInfo,
} from "./types";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * Standard optical horizon altitude for a point-like planet, accounting for
 * mean atmospheric refraction at the horizon (-34 arcminutes = -0.5667 deg).
 * Matches NASA/JPL Horizons R_T_S_ONLY='TVH'.
 */
export const PLANET_HORIZON_ALTITUDE_DEG = -0.5667;

/**
 * Approximate TT - UTC offset (seconds) for the 2020s (Delta T ~ 69.2 s).
 */
const DELTA_T_MS = 69_184;

const COARSE_EVENT_STEP_MS = 5 * MS_PER_MINUTE;
const NIGHT_SAMPLE_STEP_MINUTES = 5;
const OVERHEAD_ALTITUDE_DEG = 82;
const EVENT_BRACKET_HOURS = 16;

export const OBSERVABLE_PLANET_IDS: readonly PlanetId[] = [
  "mercury",
  "venus",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
] as const;

const rawCatalog = elementsJson as PlanetElementsCatalogFile;
const OBLIQUITY_J2000_RAD = rawCatalog.obliquityJ2000Deg * DEG_TO_RAD;

export const PLANET_ELEMENTS_META = {
  source: rawCatalog.source,
  sourceUrl: rawCatalog.sourceUrl,
  validRange: rawCatalog.validRange,
  frame: rawCatalog.frame,
  verifiedAtIso: rawCatalog.verifiedAtIso,
} as const;

export const PLANET_ORBITAL_ELEMENTS: Readonly<Record<SolarSystemBodyId, PlanetOrbitalElements>> =
  rawCatalog.bodies;

function wrapSigned180(deg: number): number {
  const n = normalizeDegrees(deg);
  return n > 180 ? n - 360 : n;
}

/**
 * Computes Julian centuries since J2000.0 in Terrestrial Time (JDTDB/TT).
 */
export function julianCenturiesTT(date: Date): number {
  const jdTT = (date.getTime() + DELTA_T_MS) / MS_PER_DAY + 2440587.5;
  return (jdTT - 2451545.0) / 36525.0;
}

/**
 * Computes heliocentric J2000 ecliptic rectangular coordinates (AU) for a
 * solar system body using NASA/JPL Standish & Williams (1992) Table 1 elements.
 */
export function computeHeliocentricEclipticJ2000(
  body: SolarSystemBodyId,
  T: number,
): [number, number, number] {
  const el = PLANET_ORBITAL_ELEMENTS[body];
  const a = el.a + el.aRate * T;
  const e = el.e + el.eRate * T;
  const iRad = (el.iDeg + el.iRate * T) * DEG_TO_RAD;
  const lDeg = el.lDeg + el.lRate * T;
  const longPeriDeg = el.longPeriDeg + el.longPeriRate * T;
  const longNodeDeg = el.longNodeDeg + el.longNodeRate * T;

  const omegaRad = (longPeriDeg - longNodeDeg) * DEG_TO_RAD;
  const nodeRad = longNodeDeg * DEG_TO_RAD;
  const meanAnomalyDeg = wrapSigned180(lDeg - longPeriDeg);

  // Solve Kepler's equation M = E - e* sin(E) via Newton-Raphson (JPL documented formula).
  const eStar = RAD_TO_DEG * e;
  let eccAnomalyDeg = meanAnomalyDeg + eStar * Math.sin(meanAnomalyDeg * DEG_TO_RAD);
  for (let iter = 0; iter < 12; iter++) {
    const eccRad = eccAnomalyDeg * DEG_TO_RAD;
    const dM = meanAnomalyDeg - (eccAnomalyDeg - eStar * Math.sin(eccRad));
    const dE = dM / (1 - e * Math.cos(eccRad));
    eccAnomalyDeg += dE;
    if (Math.abs(dE) < 1e-7) break;
  }

  const eccRad = eccAnomalyDeg * DEG_TO_RAD;
  const xPrime = a * (Math.cos(eccRad) - e);
  const yPrime = a * Math.sqrt(1 - e * e) * Math.sin(eccRad);

  const cosO = Math.cos(nodeRad);
  const sinO = Math.sin(nodeRad);
  const cosW = Math.cos(omegaRad);
  const sinW = Math.sin(omegaRad);
  const cosI = Math.cos(iRad);
  const sinI = Math.sin(iRad);

  const xEcl =
    (cosW * cosO - sinW * sinO * cosI) * xPrime + (-sinW * cosO - cosW * sinO * cosI) * yPrime;
  const yEcl =
    (cosW * sinO + sinW * cosO * cosI) * xPrime + (-sinW * sinO + cosW * cosO * cosI) * yPrime;
  const zEcl = sinW * sinI * xPrime + cosW * sinI * yPrime;

  return [xEcl, yEcl, zEcl];
}

/**
 * Applies IAU 1976 (Lieske) equatorial precession from J2000.0 to mean equinox of date.
 */
function precessEquatorialJ2000ToDate(
  x: number,
  y: number,
  z: number,
  T: number,
): [number, number, number] {
  const t2 = T * T;
  const t3 = t2 * T;
  const zeta = ((2306.2181 * T + 0.30188 * t2 + 0.017998 * t3) / 3600) * DEG_TO_RAD;
  const zAngle = ((2306.2181 * T + 1.09468 * t2 + 0.018203 * t3) / 3600) * DEG_TO_RAD;
  const theta = ((2004.3109 * T - 0.42665 * t2 - 0.041833 * t3) / 3600) * DEG_TO_RAD;

  const cosZeta = Math.cos(zeta);
  const sinZeta = Math.sin(zeta);
  const cosZ = Math.cos(zAngle);
  const sinZ = Math.sin(zAngle);
  const cosTheta = Math.cos(theta);
  const sinTheta = Math.sin(theta);

  // Rz(-zAngle) * Ry(theta) * Rz(-zeta)
  const x1 = cosZeta * x - sinZeta * y;
  const y1 = sinZeta * x + cosZeta * y;
  const z1 = z;

  const x2 = cosTheta * x1 - sinTheta * z1;
  const y2 = y1;
  const z2 = sinTheta * x1 + cosTheta * z1;

  const x3 = cosZ * x2 - sinZ * y2;
  const y3 = sinZ * x2 + cosZ * y2;
  const z3 = z2;

  return [x3, y3, z3];
}

/**
 * Computes apparent visual magnitude V using Mallama & Hilton (2018),
 * "Computing Apparent Planetary Magnitudes for the Astronomical Almanac".
 */
function computeApparentMagnitude(params: {
  id: PlanetId;
  r: number;
  delta: number;
  phaseAngleDeg: number;
  helioEclJ2000: [number, number, number];
  geoEqJ2000: [number, number, number];
}): number {
  const { id, r, delta, phaseAngleDeg: a, helioEclJ2000, geoEqJ2000 } = params;
  const distTerm = 5 * Math.log10(r * delta);

  switch (id) {
    case "mercury":
      return (
        -0.613 +
        distTerm +
        6.328e-2 * a -
        1.6336e-3 * a * a +
        3.3644e-5 * a ** 3 -
        3.4265e-7 * a ** 4 +
        1.6893e-9 * a ** 5 -
        3.0334e-12 * a ** 6
      );
    case "venus":
      return a < 163.7
        ? -4.384 +
            distTerm -
            1.044e-3 * a +
            3.687e-4 * a * a -
            2.814e-6 * a ** 3 +
            8.938e-9 * a ** 4
        : 236.05828 + distTerm - 2.81914 * a + 8.39034e-3 * a * a;
    case "mars":
      return a <= 50
        ? -1.601 + distTerm + 0.02267 * a - 0.0001302 * a * a
        : -0.367 + distTerm - 0.02573 * a + 0.0003445 * a * a;
    case "jupiter":
      return -9.395 + distTerm - 0.00037 * a + 0.000616 * a * a;
    case "saturn": {
      // Saturn north ring pole (J2000): RA = 40.589 deg, Dec = 83.537 deg.
      const poleRa = 40.589 * DEG_TO_RAD;
      const poleDec = 83.537 * DEG_TO_RAD;
      const px = Math.cos(poleDec) * Math.cos(poleRa);
      const py = Math.cos(poleDec) * Math.sin(poleRa);
      const pz = Math.sin(poleDec);

      const sinBe = -(px * geoEqJ2000[0] + py * geoEqJ2000[1] + pz * geoEqJ2000[2]) / delta;

      const cosEps = Math.cos(OBLIQUITY_J2000_RAD);
      const sinEps = Math.sin(OBLIQUITY_J2000_RAD);
      const spx = helioEclJ2000[0];
      const spy = cosEps * helioEclJ2000[1] - sinEps * helioEclJ2000[2];
      const spz = sinEps * helioEclJ2000[1] + cosEps * helioEclJ2000[2];
      const sinBs = -(px * spx + py * spy + pz * spz) / r;

      const prod = sinBe * sinBs;
      const sinBeta = prod > 0 ? Math.sqrt(prod) : 0;
      return (
        -8.914 +
        distTerm -
        1.825 * sinBeta +
        0.026 * a -
        0.378 * sinBeta * Math.exp(-2.25 * a)
      );
    }
    case "uranus":
      return -7.11 + distTerm;
    case "neptune":
      return -7.0 + distTerm;
  }
}

/**
 * Computes a planet's topocentric-approximate horizontal position (altitude,
 * azimuth, compass direction), equatorial coordinates of date, apparent visual
 * magnitude, and solar elongation for an observer at (lat, lon, date).
 */
export function getPlanetState(
  id: PlanetId,
  date: Date,
  latDeg: number,
  lonDeg: number,
): PlanetEphemerisState {
  const T = julianCenturiesTT(date);
  const earthEcl = computeHeliocentricEclipticJ2000("earth", T);
  const planetEcl = computeHeliocentricEclipticJ2000(id, T);

  const dx = planetEcl[0] - earthEcl[0];
  const dy = planetEcl[1] - earthEcl[1];
  const dz = planetEcl[2] - earthEcl[2];

  const r = Math.hypot(planetEcl[0], planetEcl[1], planetEcl[2]);
  const delta = Math.hypot(dx, dy, dz);
  const earthR = Math.hypot(earthEcl[0], earthEcl[1], earthEcl[2]);

  const cosPhase = Math.max(-1, Math.min(1, (r * r + delta * delta - earthR * earthR) / (2 * r * delta)));
  const phaseAngleDeg = Math.acos(cosPhase) * RAD_TO_DEG;

  const cosElong = Math.max(
    -1,
    Math.min(1, (earthR * earthR + delta * delta - r * r) / (2 * earthR * delta)),
  );
  const elongationDeg = Math.acos(cosElong) * RAD_TO_DEG;

  // J2000 ecliptic to J2000 equatorial
  const cosEps = Math.cos(OBLIQUITY_J2000_RAD);
  const sinEps = Math.sin(OBLIQUITY_J2000_RAD);
  const xEq2000 = dx;
  const yEq2000 = cosEps * dy - sinEps * dz;
  const zEq2000 = sinEps * dy + cosEps * dz;

  // Precess J2000 equatorial to mean equinox of date
  const [xEq, yEq, zEq] = precessEquatorialJ2000ToDate(xEq2000, yEq2000, zEq2000, T);
  const raDeg = normalizeDegrees(Math.atan2(yEq, xEq) * RAD_TO_DEG);
  const decDeg = Math.asin(Math.max(-1, Math.min(1, zEq / delta))) * RAD_TO_DEG;

  // Local horizontal altitude and azimuth (clockwise from true North)
  const lmst = normalizeDegrees(gmstDegrees(date) + lonDeg);
  const haRad = normalizeDegrees(lmst - raDeg) * DEG_TO_RAD;
  const latRad = latDeg * DEG_TO_RAD;
  const decRad = decDeg * DEG_TO_RAD;

  const sinAlt =
    Math.sin(latRad) * Math.sin(decRad) +
    Math.cos(latRad) * Math.cos(decRad) * Math.cos(haRad);
  const altitudeDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD_TO_DEG;

  const yAz = -Math.sin(haRad) * Math.cos(decRad);
  const xAz =
    Math.sin(decRad) * Math.cos(latRad) -
    Math.cos(decRad) * Math.sin(latRad) * Math.cos(haRad);
  const azimuthDeg = normalizeDegrees(Math.atan2(yAz, xAz) * RAD_TO_DEG);

  const magnitude = computeApparentMagnitude({
    id,
    r,
    delta,
    phaseAngleDeg,
    helioEclJ2000: planetEcl,
    geoEqJ2000: [xEq2000, yEq2000, zEq2000],
  });

  return {
    id,
    name: PLANET_ORBITAL_ELEMENTS[id].name,
    raDeg,
    decDeg,
    altitudeDeg,
    azimuthDeg,
    direction: azimuthToCompass(azimuthDeg),
    magnitude,
    elongationDeg,
    phaseAngleDeg,
    distanceAu: delta,
    helioDistanceAu: r,
  };
}

function refineCrossing(
  id: PlanetId,
  loMs: number,
  hiMs: number,
  lat: number,
  lon: number,
  rising: boolean,
  horizonDeg: number,
): number {
  let lo = loMs;
  let hi = hiMs;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const alt = getPlanetState(id, new Date(mid), lat, lon).altitudeDeg;
    const isBeforeCrossing = rising ? alt < horizonDeg : alt >= horizonDeg;
    if (isBeforeCrossing) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.round((lo + hi) / 2);
}

function refinePeakAltitude(
  id: PlanetId,
  aMs: number,
  bMs: number,
  lat: number,
  lon: number,
): number {
  let lo = aMs;
  let hi = bMs;
  for (let i = 0; i < 18; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const alt1 = getPlanetState(id, new Date(m1), lat, lon).altitudeDeg;
    const alt2 = getPlanetState(id, new Date(m2), lat, lon).altitudeDeg;
    if (alt1 < alt2) {
      lo = m1;
    } else {
      hi = m2;
    }
  }
  return Math.round((lo + hi) / 2);
}

/**
 * Finds all rise, upper-transit (culmination above horizon), and set events
 * for a planet within [startMs, endMs] using the standard refracted horizon
 * (-0.5667 deg = -34 arcminutes).
 */
export function findPlanetRiseTransitSet(params: {
  id: PlanetId;
  startMs: number;
  endMs: number;
  lat: number;
  lon: number;
  horizonDeg?: number;
}): PlanetHorizonEvent[] {
  const {
    id,
    startMs,
    endMs,
    lat,
    lon,
    horizonDeg = PLANET_HORIZON_ALTITUDE_DEG,
  } = params;

  const events: PlanetHorizonEvent[] = [];
  if (endMs <= startMs) return events;

  const timestamps: number[] = [];
  for (let ms = startMs; ms < endMs; ms += COARSE_EVENT_STEP_MS) {
    timestamps.push(ms);
  }
  timestamps.push(endMs);

  const altitudes: number[] = timestamps.map(
    (ms) => getPlanetState(id, new Date(ms), lat, lon).altitudeDeg,
  );

  for (let i = 1; i < timestamps.length; i++) {
    const prevAlt = altitudes[i - 1];
    const currAlt = altitudes[i];
    const prevMs = timestamps[i - 1];
    const currMs = timestamps[i];

    // Rise crossing
    if (prevAlt < horizonDeg && currAlt >= horizonDeg) {
      const eventMs = refineCrossing(id, prevMs, currMs, lat, lon, true, horizonDeg);
      const st = getPlanetState(id, new Date(eventMs), lat, lon);
      events.push({
        type: "rise",
        timestampMs: eventMs,
        utcIso: new Date(eventMs).toISOString(),
        azimuthDeg: Number(st.azimuthDeg.toFixed(2)),
        direction: st.direction,
        altitudeDeg: Number(st.altitudeDeg.toFixed(3)),
        magnitude: Number(st.magnitude.toFixed(2)),
        elongationDeg: Number(st.elongationDeg.toFixed(2)),
      });
    }

    // Set crossing
    if (prevAlt >= horizonDeg && currAlt < horizonDeg) {
      const eventMs = refineCrossing(id, prevMs, currMs, lat, lon, false, horizonDeg);
      const st = getPlanetState(id, new Date(eventMs), lat, lon);
      events.push({
        type: "set",
        timestampMs: eventMs,
        utcIso: new Date(eventMs).toISOString(),
        azimuthDeg: Number(st.azimuthDeg.toFixed(2)),
        direction: st.direction,
        altitudeDeg: Number(st.altitudeDeg.toFixed(3)),
        magnitude: Number(st.magnitude.toFixed(2)),
        elongationDeg: Number(st.elongationDeg.toFixed(2)),
      });
    }

    // Local maximum above horizon (upper transit)
    if (
      i >= 2 &&
      altitudes[i - 1] > horizonDeg &&
      altitudes[i - 1] >= altitudes[i - 2] &&
      altitudes[i - 1] > altitudes[i]
    ) {
      const peakMs = refinePeakAltitude(id, timestamps[i - 2], timestamps[i], lat, lon);
      const st = getPlanetState(id, new Date(peakMs), lat, lon);
      if (st.altitudeDeg > horizonDeg) {
        events.push({
          type: "transit",
          timestampMs: peakMs,
          utcIso: new Date(peakMs).toISOString(),
          azimuthDeg: Number(st.azimuthDeg.toFixed(2)),
          direction: st.direction,
          altitudeDeg: Number(st.altitudeDeg.toFixed(3)),
          magnitude: Number(st.magnitude.toFixed(2)),
          elongationDeg: Number(st.elongationDeg.toFixed(2)),
        });
      }
    }
  }

  return events.sort((a, b) => a.timestampMs - b.timestampMs);
}

export function describePlanetBrightness(magnitude: number): string {
  if (magnitude <= -1.5) return "Very bright";
  if (magnitude <= 0.5) return "Bright";
  if (magnitude <= 2.2) return "Moderate";
  if (magnitude <= 6.0) return "Faint";
  return "Very faint";
}

function getVisibilityThresholds(id: PlanetId, magnitude: number, isTwilightFallback: boolean): {
  maxSunAltDeg: number;
  minPlanetAltDeg: number;
  minElongationDeg: number;
} {
  if (id === "uranus" || id === "neptune") {
    return {
      maxSunAltDeg: isTwilightFallback ? -8 : -12,
      minPlanetAltDeg: 10,
      minElongationDeg: 20,
    };
  }
  if (magnitude <= -1.5) {
    // Venus and Jupiter stand out clearly in civil twilight
    return {
      maxSunAltDeg: -4,
      minPlanetAltDeg: 5,
      minElongationDeg: 10,
    };
  }
  return {
    maxSunAltDeg: -6,
    minPlanetAltDeg: 5,
    minElongationDeg: 10,
  };
}

function classifyVisibilityWindow(params: {
  visibleFromMs: number;
  visibleUntilMs: number;
  sunsetMs: number;
  sunriseMs: number;
  visibleHours: number;
  maxAltitudeDeg: number;
  maxSunAltDuringVisible: number;
}): { window: PlanetVisibilityWindow; label: string } {
  const {
    visibleFromMs,
    visibleUntilMs,
    sunsetMs,
    sunriseMs,
    visibleHours,
    maxAltitudeDeg,
    maxSunAltDuringVisible,
  } = params;

  const nightDurationMs = Math.max(MS_PER_HOUR, sunriseMs - sunsetMs);
  const nightMidMs = sunsetMs + nightDurationMs / 2;
  const startFrac = (visibleFromMs - sunsetMs) / nightDurationMs;
  const endFrac = (visibleUntilMs - sunsetMs) / nightDurationMs;
  const visibleFrac = (visibleUntilMs - visibleFromMs) / nightDurationMs;

  if (visibleFrac >= 0.72) {
    return { window: "all-night", label: "All night" };
  }

  if (maxAltitudeDeg < 12 && visibleHours < 1.2 && maxSunAltDuringVisible > -9) {
    const isEvening = visibleUntilMs <= nightMidMs;
    return {
      window: "twilight",
      label: isEvening ? "Low in evening twilight" : "Low in morning twilight",
    };
  }

  if (startFrac < 0.25 && endFrac < 0.75) {
    return { window: "evening", label: "Evening" };
  }

  if (startFrac >= 0.6) {
    return { window: "pre-dawn", label: "Pre-dawn" };
  }

  if (startFrac >= 0.25 && endFrac >= 0.75) {
    return { window: "late-night", label: "Late night to dawn" };
  }

  return { window: "evening", label: "Part of the night" };
}

function computeViewingScore(planet: {
  viewingEquipment: "naked-eye" | "binoculars";
  magnitude: number;
  maxAltitudeDeg: number;
  visibleHours: number;
  visibilityWindow: PlanetVisibilityWindow;
}): number {
  const brightnessPts = Math.max(0, (3.0 - planet.magnitude) * 7);
  const altitudePts = Math.min(Math.max(planet.maxAltitudeDeg, 0), 55) * 0.85;
  const durationPts = Math.min(planet.visibleHours, 8) * 3.5;
  const twilightPenalty = planet.visibilityWindow === "twilight" ? -18 : 0;
  const equipmentPenalty = planet.viewingEquipment === "binoculars" ? -60 : 0;
  return Number(
    (brightnessPts + altitudePts + durationPts + twilightPenalty + equipmentPenalty).toFixed(1),
  );
}

function buildNotVisibleReason(params: {
  elongationDeg: number;
  maxNightAltDeg: number;
  alwaysDown: boolean;
  noDarkness: boolean;
  isTwilightFallback: boolean;
  viewingEquipment: "naked-eye" | "binoculars";
  riseBeforeSunrise: boolean;
  setAfterSunset: boolean;
}): string {
  const {
    elongationDeg,
    maxNightAltDeg,
    alwaysDown,
    noDarkness,
    isTwilightFallback,
    viewingEquipment,
    riseBeforeSunrise,
    setAfterSunset,
  } = params;

  if (noDarkness) {
    return "Sun stays above the horizon all night at this latitude";
  }
  if (elongationDeg < 10) {
    return `Too close to the Sun (${Math.round(elongationDeg)} deg away)`;
  }
  if (alwaysDown || maxNightAltDeg <= PLANET_HORIZON_ALTITUDE_DEG) {
    return "Below the horizon during tonight's dark hours";
  }
  if (viewingEquipment === "binoculars" && isTwilightFallback) {
    return "Sky stays too bright in midsummer twilight for faint outer planets";
  }
  if (setAfterSunset && !riseBeforeSunrise) {
    return "Sets too soon after sunset in bright evening twilight";
  }
  if (riseBeforeSunrise && !setAfterSunset) {
    return "Rises too close to sunrise in bright morning twilight";
  }
  return "Stays too low in twilight glare tonight";
}

function pickApparitionEvents(
  events: readonly PlanetHorizonEvent[],
  anchorMs: number,
  windowStartMs: number,
  windowEndMs: number,
  isUpAtAnchor: boolean,
): {
  rise: PlanetHorizonEvent | null;
  transit: PlanetHorizonEvent | null;
  set: PlanetHorizonEvent | null;
} {
  const rises = events.filter((e) => e.type === "rise");
  const sets = events.filter((e) => e.type === "set");
  const transits = events.filter((e) => e.type === "transit");

  if (isUpAtAnchor) {
    // Pick the contiguous above-horizon arc containing anchorMs.
    const rise =
      [...rises].reverse().find((e) => e.timestampMs <= anchorMs) ?? null;
    const set =
      sets.find((e) => e.timestampMs >= anchorMs) ?? null;
    const arcStart = rise ? rise.timestampMs : anchorMs - 12 * MS_PER_HOUR;
    const arcEnd = set ? set.timestampMs : anchorMs + 12 * MS_PER_HOUR;
    const transit =
      transits.find((e) => e.timestampMs >= arcStart && e.timestampMs <= arcEnd) ?? null;
    return { rise, transit, set };
  }

  // Otherwise pick events inside the tonight [windowStartMs, windowEndMs] span.
  const rise =
    rises.find((e) => e.timestampMs >= windowStartMs && e.timestampMs <= windowEndMs) ??
    rises[0] ??
    null;
  const set =
    sets.find((e) => e.timestampMs >= windowStartMs && e.timestampMs <= windowEndMs) ??
    sets[0] ??
    null;
  const transit =
    transits.find((e) => e.timestampMs >= windowStartMs && e.timestampMs <= windowEndMs) ??
    transits[0] ??
    null;
  return { rise, transit, set };
}

function formatUtcClock(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

function buildBestPlanetSummary(planet: TonightPlanet): string {
  const magText = `${planet.magnitude >= 0 ? "+" : ""}${planet.magnitude.toFixed(1)}`;
  const dirPart =
    planet.directionLabel === "Overhead"
      ? `near overhead (${planet.maxAltitudeDeg} deg)`
      : `${planet.maxAltitudeDeg} deg ${planet.direction}`;

  const timingPart =
    planet.visibilityWindow === "all-night"
      ? "Visible all night"
      : planet.visibilityWindow === "evening"
        ? "Best in the evening"
        : planet.visibilityWindow === "pre-dawn"
          ? "Best before dawn"
          : planet.visibilityWindow === "late-night"
            ? "Best from late evening into the early hours"
            : "Best during twilight";

  const bestClock = planet.bestTimeMs !== null ? ` around ${formatUtcClock(planet.bestTimeMs)}` : "";
  const equipmentNote =
    planet.viewingEquipment === "binoculars" ? " (needs binoculars or a small telescope)" : "";

  return `${planet.name} (mag ${magText}, ${planet.brightnessLabel.toLowerCase()})${equipmentNote}. ${timingPart}, reaching ${dirPart}${bestClock}.`;
}

/**
 * Computes which planets are visible tonight from (lat, lon), including
 * rise/set times, direction, altitude, apparent visual magnitude, and a
 * "best planet tonight" call. All calculations run locally on device from
 * verified NASA/JPL Keplerian orbital elements.
 */
export function getPlanetsForTonight(params: {
  lat: number;
  lon: number;
  referenceDate: Date;
  twilight?: TwilightInfo;
}): PlanetsTonightResult {
  const { lat, lon, referenceDate } = params;
  const twilight = params.twilight ?? getTwilightInfo(referenceDate, lat, lon);

  const windowStartMs = twilight.windowStart.getTime();
  const windowEndMs = twilight.windowEnd.getTime();
  const sunsetMs = twilight.sunset ? twilight.sunset.getTime() : null;
  const sunriseMs = twilight.sunrise ? twilight.sunrise.getTime() : null;
  const noDarkness = twilight.minSunAltitudeDeg >= 0;
  const isTwilightFallback = !noDarkness && twilight.isTooLight;

  // Determine the night sampling interval (sunset to sunrise, or full window in polar winter).
  let nightStartMs: number;
  let nightEndMs: number;
  if (sunsetMs !== null && sunriseMs !== null && sunriseMs > sunsetMs) {
    nightStartMs = sunsetMs;
    nightEndMs = sunriseMs;
  } else {
    nightStartMs = windowStartMs;
    nightEndMs = windowEndMs;
  }

  const sampleTimestamps: number[] = [];
  const stepMs = NIGHT_SAMPLE_STEP_MINUTES * MS_PER_MINUTE;
  for (let ms = nightStartMs; ms < nightEndMs; ms += stepMs) {
    sampleTimestamps.push(ms);
  }
  sampleTimestamps.push(nightEndMs);

  const sunAlts: number[] = sampleTimestamps.map(
    (ms) => SunCalc.getPosition(new Date(ms), lat, lon).altitude,
  );

  const bracketStartMs = windowStartMs - EVENT_BRACKET_HOURS * MS_PER_HOUR;
  const bracketEndMs = windowEndMs + EVENT_BRACKET_HOURS * MS_PER_HOUR;

  const allPlanets: TonightPlanet[] = [];

  for (const id of OBSERVABLE_PLANET_IDS) {
    const meta = PLANET_ORBITAL_ELEMENTS[id];
    const events = findPlanetRiseTransitSet({
      id,
      startMs: bracketStartMs,
      endMs: bracketEndMs,
      lat,
      lon,
    });

    const states = sampleTimestamps.map((ms) => getPlanetState(id, new Date(ms), lat, lon));
    const midState = states[Math.floor(states.length / 2)];
    const thresholds = getVisibilityThresholds(id, midState.magnitude, isTwilightFallback);

    let maxNightAlt = -90;
    let maxNightIdx = 0;
    let maxVisibleAlt = -90;
    let bestVisibleIdx = -1;
    let maxSunAltDuringVisible = -90;
    const isVisibleAtSample: boolean[] = new Array(states.length).fill(false);

    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      const sunAlt = sunAlts[i];

      if (st.altitudeDeg > maxNightAlt) {
        maxNightAlt = st.altitudeDeg;
        maxNightIdx = i;
      }

      if (
        !noDarkness &&
        sunAlt <= thresholds.maxSunAltDeg &&
        st.altitudeDeg >= thresholds.minPlanetAltDeg &&
        st.elongationDeg >= thresholds.minElongationDeg
      ) {
        isVisibleAtSample[i] = true;
        if (sunAlt > maxSunAltDuringVisible) {
          maxSunAltDuringVisible = sunAlt;
        }
        if (st.altitudeDeg > maxVisibleAlt) {
          maxVisibleAlt = st.altitudeDeg;
          bestVisibleIdx = i;
        }
      }
    }

    // Require at least 15 minutes (3 samples at 5-min spacing) of contiguous visibility
    // around bestVisibleIdx to avoid single-sample twilight grazing false positives.
    let visibleSpanStartIdx = bestVisibleIdx;
    let visibleSpanEndIdx = bestVisibleIdx;
    let contiguousVisibleCount = 0;

    if (bestVisibleIdx !== -1) {
      while (visibleSpanStartIdx > 0 && isVisibleAtSample[visibleSpanStartIdx - 1]) {
        visibleSpanStartIdx -= 1;
      }
      while (
        visibleSpanEndIdx < isVisibleAtSample.length - 1 &&
        isVisibleAtSample[visibleSpanEndIdx + 1]
      ) {
        visibleSpanEndIdx += 1;
      }
      contiguousVisibleCount = visibleSpanEndIdx - visibleSpanStartIdx + 1;
    }

    const visible = bestVisibleIdx !== -1 && contiguousVisibleCount >= 3;
    const anchorIdx = visible ? bestVisibleIdx : maxNightIdx;
    const anchorMs = sampleTimestamps[anchorIdx];
    const anchorState = states[anchorIdx];
    const isUpAtAnchor = anchorState.altitudeDeg >= PLANET_HORIZON_ALTITUDE_DEG;

    const apparition = pickApparitionEvents(
      events,
      anchorMs,
      windowStartMs,
      windowEndMs,
      isUpAtAnchor,
    );

    const hasAnyRiseOrSetInWindow = events.some(
      (e) =>
        (e.type === "rise" || e.type === "set") &&
        e.timestampMs >= windowStartMs &&
        e.timestampMs <= windowEndMs,
    );
    const alwaysUp =
      !hasAnyRiseOrSetInWindow &&
      states.every((st) => st.altitudeDeg >= PLANET_HORIZON_ALTITUDE_DEG);
    const alwaysDown =
      !hasAnyRiseOrSetInWindow &&
      states.every((st) => st.altitudeDeg < PLANET_HORIZON_ALTITUDE_DEG);

    const visibleFromMs = visible ? sampleTimestamps[visibleSpanStartIdx] : null;
    const visibleUntilMs = visible ? sampleTimestamps[visibleSpanEndIdx] : null;
    const visibleHours =
      visible && visibleFromMs !== null && visibleUntilMs !== null
        ? Number(((visibleUntilMs - visibleFromMs) / MS_PER_HOUR).toFixed(1))
        : 0;

    const roundedMag = Number(anchorState.magnitude.toFixed(1));
    const roundedMaxAlt = Math.round(visible ? maxVisibleAlt : maxNightAlt);
    const roundedBestAz = Math.round(anchorState.azimuthDeg) % 360;
    const direction: CompassDirection = anchorState.direction;
    const directionLabel =
      visible && roundedMaxAlt >= OVERHEAD_ALTITUDE_DEG ? "Overhead" : direction;
    const brightnessLabel = describePlanetBrightness(roundedMag);

    let visibilityWindow: PlanetVisibilityWindow = "not-visible";
    let visibilityLabel = "Not visible tonight";
    let notVisibleReason: string | null = null;

    if (visible && visibleFromMs !== null && visibleUntilMs !== null) {
      const classified = classifyVisibilityWindow({
        visibleFromMs,
        visibleUntilMs,
        sunsetMs: nightStartMs,
        sunriseMs: nightEndMs,
        visibleHours,
        maxAltitudeDeg: roundedMaxAlt,
        maxSunAltDuringVisible,
      });
      visibilityWindow = classified.window;
      visibilityLabel = classified.label;
    } else {
      const setAfterSunset =
        apparition.set !== null &&
        sunsetMs !== null &&
        apparition.set.timestampMs >= sunsetMs &&
        apparition.set.timestampMs <= sunsetMs + 2 * MS_PER_HOUR;
      const riseBeforeSunrise =
        apparition.rise !== null &&
        sunriseMs !== null &&
        apparition.rise.timestampMs <= sunriseMs &&
        apparition.rise.timestampMs >= sunriseMs - 2 * MS_PER_HOUR;

      notVisibleReason = buildNotVisibleReason({
        elongationDeg: midState.elongationDeg,
        maxNightAltDeg: maxNightAlt,
        alwaysDown,
        noDarkness,
        isTwilightFallback,
        viewingEquipment: meta.viewingEquipment,
        riseBeforeSunrise,
        setAfterSunset,
      });
    }

    const viewingScore = visible
      ? computeViewingScore({
          viewingEquipment: meta.viewingEquipment,
          magnitude: roundedMag,
          maxAltitudeDeg: roundedMaxAlt,
          visibleHours,
          visibilityWindow,
        })
      : -100;

    allPlanets.push({
      id,
      name: meta.name,
      viewingEquipment: meta.viewingEquipment,
      visible,
      visibilityWindow,
      visibilityLabel,
      notVisibleReason,
      riseTimeMs: alwaysUp || alwaysDown ? null : (apparition.rise?.timestampMs ?? null),
      riseTimeIso: alwaysUp || alwaysDown ? null : (apparition.rise?.utcIso ?? null),
      riseDirection: alwaysUp || alwaysDown ? null : (apparition.rise?.direction ?? null),
      transitTimeMs: alwaysDown ? null : (apparition.transit?.timestampMs ?? null),
      transitTimeIso: alwaysDown ? null : (apparition.transit?.utcIso ?? null),
      setTimeMs: alwaysUp || alwaysDown ? null : (apparition.set?.timestampMs ?? null),
      setTimeIso: alwaysUp || alwaysDown ? null : (apparition.set?.utcIso ?? null),
      setDirection: alwaysUp || alwaysDown ? null : (apparition.set?.direction ?? null),
      alwaysUp,
      alwaysDown,
      bestTimeMs: visible ? anchorMs : null,
      bestTimeIso: visible ? new Date(anchorMs).toISOString() : null,
      maxAltitudeDeg: roundedMaxAlt,
      bestAzimuthDeg: roundedBestAz,
      direction,
      directionLabel,
      visibleFromMs,
      visibleFromIso: visibleFromMs !== null ? new Date(visibleFromMs).toISOString() : null,
      visibleUntilMs,
      visibleUntilIso: visibleUntilMs !== null ? new Date(visibleUntilMs).toISOString() : null,
      visibleHours,
      magnitude: roundedMag,
      brightnessLabel,
      elongationDeg: Math.round(anchorState.elongationDeg),
      viewingScore,
    });
  }

  const visible = allPlanets
    .filter((p) => p.visible)
    .sort((a, b) => b.viewingScore - a.viewingScore || a.magnitude - b.magnitude);

  const notVisible = allPlanets.filter((p) => !p.visible);

  const top = visible[0] ?? null;
  const bestPlanet: BestPlanetTonightCall | null =
    top && top.bestTimeMs !== null && top.bestTimeIso !== null
      ? {
          planetId: top.id,
          planetName: top.name,
          viewingEquipment: top.viewingEquipment,
          magnitude: top.magnitude,
          brightnessLabel: top.brightnessLabel,
          visibilityLabel: top.visibilityLabel,
          bestTimeMs: top.bestTimeMs,
          bestTimeIso: top.bestTimeIso,
          maxAltitudeDeg: top.maxAltitudeDeg,
          direction: top.direction,
          directionLabel: top.directionLabel,
          riseTimeMs: top.riseTimeMs,
          riseDirection: top.riseDirection,
          setTimeMs: top.setTimeMs,
          setDirection: top.setDirection,
          visibleHours: top.visibleHours,
          summary: buildBestPlanetSummary(top),
        }
      : null;

  return {
    windowStartMs,
    windowStartIso: twilight.windowStart.toISOString(),
    windowEndMs,
    windowEndIso: twilight.windowEnd.toISOString(),
    sunsetMs,
    sunriseMs,
    isTwilightFallback,
    noDarkness,
    visible,
    notVisible,
    allPlanets,
    bestPlanet,
  };
}
