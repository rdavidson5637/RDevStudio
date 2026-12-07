import type { WindExposure, WindRelativeResult } from "./types";

const EARTH_RADIUS_KM = 6371;
const COMPASS_POINTS = [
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
] as const;

export const OFFSHORE_HALF_CONE_DEG = 60;
export const ONSHORE_HALF_CONE_DEG = 60;

export function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/** Smallest unsigned angular separation in degrees [0, 180]. */
export function angularDifferenceDeg(a: number, b: number): number {
  const diff = Math.abs(normalizeBearing(a) - normalizeBearing(b));
  return diff > 180 ? 360 - diff : diff;
}

export function bearingToCompass(deg: number): string {
  const norm = normalizeBearing(deg);
  const idx = Math.round(norm / 22.5) % 16;
  return COMPASS_POINTS[idx];
}

/**
 * Classifies meteorological wind direction (direction wind blows FROM, in degrees)
 * against a beach's outward water-facing bearing (degrees [0, 360)).
 *
 * Wind is offshore when it blows from the land side within +/-60 degrees of the
 * landward bearing ((facingBearing + 180) % 360).
 */
export function classifyWindRelativeToBeach(
  windFromDeg: number,
  facingBearingDeg: number,
): WindRelativeResult {
  const facing = normalizeBearing(facingBearingDeg);
  const landwardBearing = normalizeBearing(facing + 180);
  const windFrom = normalizeBearing(windFromDeg);

  const angleFromOffshoreDeg = Number(angularDifferenceDeg(windFrom, landwardBearing).toFixed(2));
  const angleFromOnshoreDeg = Number(angularDifferenceDeg(windFrom, facing).toFixed(2));

  let exposure: WindExposure = "cross-shore";
  if (angleFromOffshoreDeg <= OFFSHORE_HALF_CONE_DEG) {
    exposure = "offshore";
  } else if (angleFromOnshoreDeg <= ONSHORE_HALF_CONE_DEG) {
    exposure = "onshore";
  }

  return {
    exposure,
    landwardBearing,
    angleFromOffshoreDeg,
    angleFromOnshoreDeg,
  };
}

/**
 * Converts Irish National Grid (TM65 / EPSG:29903, Airy Modified 1849) easting/northing
 * to WGS84 latitude/longitude using the OSi 7-parameter Helmert transform (EPSG:1641).
 */
export function irishGridToWgs84(easting: number, northing: number): { lat: number; lon: number } {
  const a = 6377340.189;
  const b = 6356034.447;
  const F0 = 1.000035;
  const lat0 = (53.5 * Math.PI) / 180;
  const lon0 = (-8.0 * Math.PI) / 180;
  const N0 = 250000;
  const E0 = 200000;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;

  let lat = lat0;
  let M = 0;
  do {
    lat = (northing - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (lat - lat0);
    const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc =
      ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0));
    const Md = (35 / 24) * n3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
  } while (Math.abs(northing - N0 - M) >= 0.00001);

  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const nu = (a * F0) / Math.sqrt(1 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1;
  const tanLat = Math.tan(lat);
  const tan2 = tanLat * tanLat;
  const tan4 = tan2 * tan2;
  const tan6 = tan4 * tan2;
  const secLat = 1 / cosLat;

  const VII = tanLat / (2 * rho * nu);
  const VIII = (tanLat / (24 * rho * Math.pow(nu, 3))) * (5 + 3 * tan2 + eta2 - 9 * tan2 * eta2);
  const IX = (tanLat / (720 * rho * Math.pow(nu, 5))) * (61 + 90 * tan2 + 45 * tan4);
  const X = secLat / nu;
  const XI = (secLat / (6 * Math.pow(nu, 3))) * (nu / rho + 2 * tan2);
  const XII = (secLat / (120 * Math.pow(nu, 5))) * (5 + 28 * tan2 + 24 * tan4);
  const XIIA = (secLat / (5040 * Math.pow(nu, 7))) * (61 + 662 * tan2 + 1320 * tan4 + 720 * tan6);

  const dE = easting - E0;
  const latAiry = lat - VII * dE ** 2 + VIII * dE ** 4 - IX * dE ** 6;
  const lonAiry = lon0 + X * dE - XI * dE ** 3 + XII * dE ** 5 - XIIA * dE ** 7;

  const nuA = a / Math.sqrt(1 - e2 * Math.sin(latAiry) ** 2);
  const x1 = nuA * Math.cos(latAiry) * Math.cos(lonAiry);
  const y1 = nuA * Math.cos(latAiry) * Math.sin(lonAiry);
  const z1 = nuA * (1 - e2) * Math.sin(latAiry);

  const tx = 482.53;
  const ty = -130.596;
  const tz = 564.557;
  const s = 8.15e-6;
  const rx = (-1.042 / 3600) * (Math.PI / 180);
  const ry = (-0.214 / 3600) * (Math.PI / 180);
  const rz = (-0.631 / 3600) * (Math.PI / 180);

  const x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1;
  const y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1;
  const z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1;

  const aW = 6378137.0;
  const bW = 6356752.314245;
  const e2W = 1 - (bW * bW) / (aW * aW);
  const p = Math.sqrt(x2 * x2 + y2 * y2);
  let latW = Math.atan2(z2, p * (1 - e2W));
  for (let i = 0; i < 10; i++) {
    const nuW = aW / Math.sqrt(1 - e2W * Math.sin(latW) ** 2);
    latW = Math.atan2(z2 + e2W * nuW * Math.sin(latW), p);
  }
  const lonW = Math.atan2(y2, x2);

  return {
    lat: Number(((latW * 180) / Math.PI).toFixed(6)),
    lon: Number(((lonW * 180) / Math.PI).toFixed(6)),
  };
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}
