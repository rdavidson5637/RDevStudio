/**
 * Offline/CLI generator for data/swim/beaches.json from official public datasets:
 * - Ireland EPA Bathing Water API (Locations, CC BY 4.0)
 * - Northern Ireland OpenDataNI Bathing Water Areas GeoJSON (DAERA, UK OGL)
 * - Tailte Eireann 20m Counties, 250k Coastline, 250k Lakes & WFD Lakes (CC BY 4.0)
 * - OSNI Largescale NI Outline, County Boundaries & NI Lakes (UK OGL)
 * - Open-Meteo Marine API full-beach coverage verification (cell_selection=sea)
 *
 * Not called in tests or during `next build`. Run manually with:
 *   npx tsx scripts/generate-swim-seed.ts
 */

import fs from "node:fs";
import path from "node:path";

type WaterType = "coastal" | "transitional" | "lake";

interface EpaLocationRaw {
  location_id: number;
  beach_id: string;
  beach_name: string;
  hashtag: string | null;
  county_name: string;
  local_authority_name: string;
  easting: number;
  northing: number;
  beach_type: string;
  current_annual_water_quality_classification: string | null;
  current_annual_classification_year: number | null;
  has_all_season_bathing_restriction_in_place: string | null;
  is_blue_flag: string | null;
  last_updated: string | null;
}

interface OpenDataNiFeature {
  type: "Feature";
  properties: {
    OBJECTID_1?: number;
    Name: string;
    PA_CD: string | null;
    MS_CD: string | null;
    HYPERLINK: string | null;
    DESIG_DATE: string | null;
    BEGIN_LIFE: string | null;
    centroidX: number;
    centroidY: number;
    GlobalID: string;
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

interface GeoJsonCollection {
  type: "FeatureCollection";
  features: Array<{
    properties?: Record<string, unknown>;
    geometry: {
      type: string;
      coordinates: unknown;
    } | null;
  }>;
}

interface PolygonRecord {
  name?: string;
  outer: number[][];
  holes: number[][][];
  bbox: [number, number, number, number];
}

function irishGridToWgs84(E: number, N: number): { lat: number; lon: number } {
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
    lat = (N - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (lat - lat0);
    const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0));
    const Md = (35 / 24) * n3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
  } while (Math.abs(N - N0 - M) >= 0.00001);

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

  const dE = E - E0;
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

function itmToWgs84(E: number, N: number): { lat: number; lon: number } {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const b = a * (1 - f);
  const F0 = 0.99982;
  const lat0 = (53.5 * Math.PI) / 180;
  const lon0 = (-8.0 * Math.PI) / 180;
  const N0 = 750000;
  const E0 = 600000;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;
  let lat = lat0;
  let M = 0;
  do {
    lat = (N - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (lat - lat0);
    const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0));
    const Md = (35 / 24) * n3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
  } while (Math.abs(N - N0 - M) >= 0.00001);
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const nu = (a * F0) / Math.sqrt(1 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1;
  const tanLat = Math.tan(lat);
  const tan2 = tanLat * tanLat;
  const tan4 = tan2 * tan2;
  const secLat = 1 / cosLat;
  const VII = tanLat / (2 * rho * nu);
  const VIII = (tanLat / (24 * rho * Math.pow(nu, 3))) * (5 + 3 * tan2 + eta2 - 9 * tan2 * eta2);
  const IX = (tanLat / (720 * rho * Math.pow(nu, 5))) * (61 + 90 * tan2 + 45 * tan4);
  const X = secLat / nu;
  const XI = (secLat / (6 * Math.pow(nu, 3))) * (nu / rho + 2 * tan2);
  const XII = (secLat / (120 * Math.pow(nu, 5))) * (5 + 28 * tan2 + 24 * tan4);
  const dE = E - E0;
  const latW = lat - VII * dE ** 2 + VIII * dE ** 4 - IX * dE ** 6;
  const lonW = lon0 + X * dE - XI * dE ** 3 + XII * dE ** 5;
  return { lat: (latW * 180) / Math.PI, lon: (lonW * 180) / Math.PI };
}

function ringBbox(ring: number[][]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function extractPolygons(fc: GeoJsonCollection, nameKey?: string): PolygonRecord[] {
  const out: PolygonRecord[] = [];
  for (const f of fc.features) {
    if (!f.geometry) continue;
    const name = nameKey && f.properties ? String(f.properties[nameKey] ?? "") : undefined;
    if (f.geometry.type === "Polygon") {
      const coords = f.geometry.coordinates as number[][][];
      out.push({ name, outer: coords[0], holes: coords.slice(1), bbox: ringBbox(coords[0]) });
    } else if (f.geometry.type === "MultiPolygon") {
      const polys = f.geometry.coordinates as number[][][][];
      for (const coords of polys) {
        out.push({ name, outer: coords[0], holes: coords.slice(1), bbox: ringBbox(coords[0]) });
      }
    }
  }
  return out;
}

function pointInRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolys(lat: number, lon: number, polys: PolygonRecord[]): PolygonRecord | null {
  for (const p of polys) {
    const [minX, minY, maxX, maxY] = p.bbox;
    if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
    if (pointInRing(lon, lat, p.outer)) {
      let inHole = false;
      for (const h of p.holes) {
        if (pointInRing(lon, lat, h)) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return p;
    }
  }
  return null;
}

function movePoint(lat: number, lon: number, bearingDeg: number, distM: number) {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dR = distM / R;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
      Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: (lat2 * 180) / Math.PI, lon: (lon2 * 180) / Math.PI };
}

function titleCaseNiName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function computeCoastalFacing(lat: number, lon: number, landPolys: PolygonRecord[]): number | null {
  const radii = [
    { d: 150, w: 1.5 },
    { d: 350, w: 2.0 },
    { d: 700, w: 2.0 },
    { d: 1200, w: 1.5 },
    { d: 2000, w: 1.0 },
  ];
  let sx = 0;
  let sy = 0;
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    let blocked = false;
    for (const { d, w } of radii) {
      const pt = movePoint(lat, lon, deg, d);
      if (pointInPolys(pt.lat, pt.lon, landPolys)) {
        blocked = true;
      } else if (!blocked) {
        sx += Math.sin(rad) * w;
        sy += Math.cos(rad) * w;
      }
    }
  }
  if (Math.hypot(sx, sy) < 0.01) return null;
  return Math.round(((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360) % 360;
}

function computeLakeFacing(lat: number, lon: number, lakePolys: PolygonRecord[]): number | null {
  const radii = [
    { d: 50, w: 1.0 },
    { d: 120, w: 1.5 },
    { d: 250, w: 2.0 },
    { d: 500, w: 2.0 },
    { d: 900, w: 1.5 },
    { d: 1500, w: 1.0 },
  ];
  let sx = 0;
  let sy = 0;
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    let entered = false;
    let left = false;
    for (const { d, w } of radii) {
      const pt = movePoint(lat, lon, deg, d);
      if (pointInPolys(pt.lat, pt.lon, lakePolys)) {
        if (!left) {
          entered = true;
          sx += Math.sin(rad) * w;
          sy += Math.cos(rad) * w;
        }
      } else if (entered) {
        left = true;
      }
    }
  }
  if (Math.hypot(sx, sy) < 0.01) return null;
  return Math.round(((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360) % 360;
}

function findNiCounty(lat: number, lon: number, countyPolys: PolygonRecord[]): string {
  const direct = pointInPolys(lat, lon, countyPolys);
  if (direct?.name) return titleCaseNiName(direct.name);
  // Centroids of DAERA coastal polygons sit ~100m offshore; probe inland at 100m-600m
  for (const dist of [150, 300, 600, 1200]) {
    for (let deg = 0; deg < 360; deg += 15) {
      const pt = movePoint(lat, lon, deg, dist);
      const hit = pointInPolys(pt.lat, pt.lon, countyPolys);
      if (hit?.name) return titleCaseNiName(hit.name);
    }
  }
  return "Northern Ireland";
}

async function computeCoastlineFallbackBearing(
  lat0: number,
  lon0: number,
  segs: Array<[{ lat: number; lon: number }, { lat: number; lon: number }]>,
): Promise<number> {
  const R = 6371000;
  const rad = Math.PI / 180;
  const cos0 = Math.cos(lat0 * rad);
  let c2 = 0;
  let s2 = 0;
  for (const [a, b] of segs) {
    if (Math.abs(a.lat - lat0) > 0.03 || Math.abs(a.lon - lon0) > 0.05) continue;
    const ax = (a.lon - lon0) * rad * R * cos0;
    const ay = (a.lat - lat0) * rad * R;
    const bx = (b.lon - lon0) * rad * R * cos0;
    const by = (b.lat - lat0) * rad * R;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len)));
    const dist = Math.hypot(ax + t * dx, ay + t * dy);
    if (dist > 1200) continue;
    const theta = Math.atan2(dx, dy);
    const w = len / Math.pow(dist + 40, 2.5);
    s2 += Math.sin(2 * theta) * w;
    c2 += Math.cos(2 * theta) * w;
  }
  const tangentDeg = ((0.5 * Math.atan2(s2, c2) * 180) / Math.PI + 180) % 180;
  const n1 = (tangentDeg + 90) % 360;
  const n2 = (tangentDeg + 270) % 360;
  const probes = [300, 700, 1500].flatMap((d) => [
    movePoint(lat0, lon0, n1, d),
    movePoint(lat0, lon0, n2, d),
  ]);
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${probes.map((p) => p.lat.toFixed(5)).join(",")}&longitude=${probes.map((p) => p.lon.toFixed(5)).join(",")}`;
  const res = await fetch(url);
  const { elevation } = (await res.json()) as { elevation: number[] };
  const e1 = elevation[0] + elevation[2] + elevation[4];
  const e2 = elevation[1] + elevation[3] + elevation[5];
  return Math.round(e1 <= e2 ? n1 : n2) % 360;
}

async function main() {
  const epaRaw = JSON.parse(
    fs.readFileSync("/tmp/epa-all-locations.json", "utf8"),
  ) as EpaLocationRaw[];
  const odniRaw = JSON.parse(fs.readFileSync("/tmp/odni.geojson", "utf8")) as {
    features: OpenDataNiFeature[];
  };
  const ieCounties = JSON.parse(
    fs.readFileSync("/tmp/ie-counties.geojson", "utf8"),
  ) as GeoJsonCollection;
  const niOutline = JSON.parse(
    fs.readFileSync("/tmp/ni-outline.geojson", "utf8"),
  ) as GeoJsonCollection;
  const niCounties = JSON.parse(
    fs.readFileSync("/tmp/ni-counties.geojson", "utf8"),
  ) as GeoJsonCollection;
  const ieLakes = JSON.parse(
    fs.readFileSync("/tmp/ie-lakes.geojson", "utf8"),
  ) as GeoJsonCollection;
  const niLakes = JSON.parse(
    fs.readFileSync("/tmp/ni-lakes.geojson", "utf8"),
  ) as GeoJsonCollection;
  const twoLakes = JSON.parse(
    fs.readFileSync("/tmp/two-lakes.geojson", "utf8"),
  ) as GeoJsonCollection;
  const ieCoast = JSON.parse(
    fs.readFileSync("/tmp/ireland-coast.geojson", "utf8"),
  ) as GeoJsonCollection;
  const marineAudit = JSON.parse(fs.readFileSync("/tmp/marine-audit-187.json", "utf8")) as {
    checkedAt: string;
    perBeach: Array<{ id: string; missingFields: string[] }>;
  };

  const landPolys = [...extractPolygons(ieCounties), ...extractPolygons(niOutline)];
  const lakePolys = [
    ...extractPolygons(ieLakes),
    ...extractPolygons(niLakes),
    ...extractPolygons(twoLakes),
  ];
  const niCountyPolys = extractPolygons(niCounties, "CountyName");

  const coastSegs: Array<[{ lat: number; lon: number }, { lat: number; lon: number }]> = [];
  for (const f of ieCoast.features) {
    if (!f.geometry || f.geometry.type !== "LineString") continue;
    const pts = (f.geometry.coordinates as number[][]).map(([e, n]) => itmToWgs84(e, n));
    for (let i = 0; i < pts.length - 1; i++) {
      coastSegs.push([pts[i], pts[i + 1]]);
    }
  }

  const marineCoverageById = new Map<string, boolean>();
  for (const row of marineAudit.perBeach) {
    marineCoverageById.set(row.id, row.missingFields.length === 0);
  }

  const epaIdentified = epaRaw.filter((b) => b.beach_type === "Identified Beach");
  let latestEpaUpdate = "";
  for (const b of epaIdentified) {
    if (b.last_updated && b.last_updated > latestEpaUpdate) {
      latestEpaUpdate = b.last_updated;
    }
  }
  const epaLocationsAsOf = latestEpaUpdate
    ? latestEpaUpdate.endsWith("Z")
      ? latestEpaUpdate
      : `${latestEpaUpdate}Z`
    : new Date().toISOString();

  const rawEntries: Array<{
    id: string;
    baseSlug: string;
    name: string;
    county: string;
    localAuthority: string;
    jurisdiction: "IE" | "NI";
    authority: "EPA" | "DAERA";
    sourceId: string;
    lat: number;
    lon: number;
    facingBearing: number;
    waterType: WaterType;
    marineCoverage: boolean;
    epaAnnualClassification: string | null;
    epaClassificationYear: number | null;
    hasAllSeasonRestriction: boolean;
    isBlueFlag: boolean;
    sourceUrl: string;
    seedAsOf: string;
  }> = [];

  for (const b of epaIdentified) {
    const { lat, lon } = irishGridToWgs84(b.easting, b.northing);
    const waterType: WaterType = /^IE[A-Z]{2}BWL/.test(b.beach_id)
      ? "lake"
      : /^IE[A-Z]{2}BWT/.test(b.beach_id)
        ? "transitional"
        : "coastal";

    let bearing =
      waterType === "lake"
        ? computeLakeFacing(lat, lon, lakePolys)
        : computeCoastalFacing(lat, lon, landPolys);

    if (bearing === null) {
      bearing = await computeCoastlineFallbackBearing(lat, lon, coastSegs);
    }

    rawEntries.push({
      id: b.beach_id,
      baseSlug: slugify(b.beach_name),
      name: b.beach_name.trim(),
      county: b.county_name.trim(),
      localAuthority: b.local_authority_name.trim(),
      jurisdiction: "IE",
      authority: "EPA",
      sourceId: b.beach_id,
      lat,
      lon,
      facingBearing: bearing,
      waterType,
      marineCoverage: marineCoverageById.get(b.beach_id) ?? waterType !== "lake",
      epaAnnualClassification: b.current_annual_water_quality_classification ?? null,
      epaClassificationYear: b.current_annual_classification_year ?? null,
      hasAllSeasonRestriction: b.has_all_season_bathing_restriction_in_place === "Yes",
      isBlueFlag: b.is_blue_flag === "Yes",
      sourceUrl: `https://www.beaches.ie/find-a-beach/#/${encodeURIComponent(b.beach_id)}`,
      seedAsOf: b.last_updated
        ? b.last_updated.endsWith("Z")
          ? b.last_updated
          : `${b.last_updated}Z`
        : epaLocationsAsOf,
    });
  }

  for (const f of odniRaw.features) {
    const p = f.properties;
    const name = titleCaseNiName(p.Name);
    const lat = Number(p.centroidY.toFixed(6));
    const lon = Number(p.centroidX.toFixed(6));
    const waterType: WaterType = p.Name.toLowerCase().includes("rea") ? "lake" : "coastal";
    const county = findNiCounty(lat, lon, niCountyPolys);

    const bearing =
      waterType === "lake"
        ? computeLakeFacing(lat, lon, lakePolys)
        : computeCoastalFacing(lat, lon, landPolys);

    if (bearing === null) {
      throw new Error(`Could not compute facing bearing for DAERA site ${name}`);
    }

    const auditKey = p.PA_CD || p.GlobalID;
    const stableSlug = slugify(name);
    rawEntries.push({
      id: `daera-${stableSlug}`,
      baseSlug: stableSlug,
      name,
      county,
      localAuthority: "DAERA Northern Ireland",
      jurisdiction: "NI",
      authority: "DAERA",
      sourceId: p.PA_CD || p.MS_CD || p.GlobalID,
      lat,
      lon,
      facingBearing: bearing,
      waterType,
      marineCoverage: marineCoverageById.get(auditKey) ?? waterType !== "lake",
      epaAnnualClassification: null,
      epaClassificationYear: null,
      hasAllSeasonRestriction: false,
      isBlueFlag: false,
      sourceUrl: p.HYPERLINK || "https://www.daera-ni.gov.uk/articles/bathing-water-quality",
      seedAsOf: marineAudit.checkedAt,
    });
  }

  // Deduplicate slugs if any beach names collide across counties
  const slugCounts = new Map<string, number>();
  for (const e of rawEntries) {
    slugCounts.set(e.baseSlug, (slugCounts.get(e.baseSlug) ?? 0) + 1);
  }
  const usedSlugs = new Set<string>();
  const beaches = rawEntries
    .map(({ baseSlug, ...rest }) => {
      let slug = baseSlug;
      if ((slugCounts.get(baseSlug) ?? 0) > 1) {
        slug = `${baseSlug}-${slugify(rest.county)}`;
      }
      let suffix = 2;
      while (usedSlugs.has(slug)) {
        slug = `${baseSlug}-${slugify(rest.county)}-${suffix++}`;
      }
      usedSlugs.add(slug);
      return { ...rest, slug };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));

  const seed = {
    generatedAt: marineAudit.checkedAt,
    sources: {
      epaLocations: {
        name: "EPA Ireland Bathing Water API (Locations)",
        url: "https://data.epa.ie/bw/api/v1/Locations",
        licence: "CC BY 4.0",
        asOf: epaLocationsAsOf,
        count: epaIdentified.length,
      },
      openDataNi: {
        name: "OpenDataNI DAERA Bathing Water Areas GeoJSON",
        url: "https://find.opendatani.gov.uk/dataset/bathing-water-areas",
        licence: "UK Open Government Licence v3.0",
        asOf: marineAudit.checkedAt,
        count: odniRaw.features.length,
      },
      openMeteoMarineVerification: {
        name: "Open-Meteo Marine API (cell_selection=sea)",
        url: "https://marine-api.open-meteo.com/v1/marine",
        licence: "CC BY 4.0",
        verifiedAt: marineAudit.checkedAt,
        coveredCount: beaches.filter((b) => b.marineCoverage).length,
        inlandLakeExcludedCount: beaches.filter((b) => !b.marineCoverage).length,
      },
      coastline: {
        name: "Tailte Eireann 20m Counties / 250k Coast & Lakes + OSNI Largescale NI Outline & Lakes",
        url: "https://data-osi.opendata.arcgis.com/",
        licence: "CC BY 4.0 / UK Open Government Licence v3.0",
      },
    },
    beaches,
  };

  const outPath = path.join(process.cwd(), "data/swim/beaches.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(seed, null, 2)}\n`);

  console.log(`Wrote ${beaches.length} beaches to ${outPath}`);
  console.log(
    `EPA: ${beaches.filter((b) => b.authority === "EPA").length}, DAERA: ${beaches.filter((b) => b.authority === "DAERA").length}`,
  );
  console.log(
    `Marine coverage: ${beaches.filter((b) => b.marineCoverage).length}/${beaches.length} (inland lakes: ${beaches.filter((b) => !b.marineCoverage).length})`,
  );
  console.log(
    "DAERA counties:",
    beaches
      .filter((b) => b.authority === "DAERA")
      .map((b) => `${b.name} (${b.county}, ${b.facingBearing}deg)`),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
