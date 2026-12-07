/**
 * Deterministic seed builder. Used by scripts/generate-swim-seed.ts to write
 * data/swim/beaches.json and by the seed tests to prove the committed seed is exactly
 * what the committed inputs produce.
 */

import {
  computeCoastalFacing,
  computeLakeFacing,
  extractPolygons,
  movePoint,
  pointInPolys,
  type GeoJsonFeatureCollection,
  type PolygonRecord,
} from "./seed-geometry";
import type {
  EpaLocationRaw,
  SwimBeach,
  SwimBeachSeedFile,
  SwimGeometrySourceCredit,
  SwimWaterType,
} from "./types";

interface ManifestLayer {
  name: string;
  publisher: string;
  licence: string;
  url: string;
  retrievedAt: string;
}

export interface SwimSeedInputs {
  manifest: {
    epaLocations: { url: string; retrievedAt: string };
    openDataNi: { url: string };
    daeraBathingWaterAreas: { url: string; retrievedAt: string };
    layers: Record<string, ManifestLayer>;
  };
  epaLocations: { list: Array<EpaLocationRaw & { beach_type?: string; local_authority_name: string }> };
  /** Raw DAERA Bathing Water Areas layer response (data/swim/sources/raw/). */
  daeraBathingWaterAreas: {
    features: Array<{
      properties: {
        Name: string;
        PA_CD: string | null;
        MS_CD: string | null;
        HYPERLINK: string | null;
        /** Epoch milliseconds in the ArcGIS layer, HTTP date in the OpenDataNI export. */
        BEGIN_LIFE?: number | string | null;
        centroidX: number;
        centroidY: number;
        GlobalID: string;
      };
    }>;
  };
  geometry: {
    ieCounties: GeoJsonFeatureCollection;
    niOutline: GeoJsonFeatureCollection;
    niCounties: GeoJsonFeatureCollection;
    ieLakes: GeoJsonFeatureCollection;
    niLakes: GeoJsonFeatureCollection;
    ieWater: GeoJsonFeatureCollection;
  };
  marineAudit: {
    checkedAt: string;
    perBeach: Array<{ id: string; missingFields: string[] }>;
  };
  /**
   * data/swim/sources/tide-station-map.json: per-beach Marine Institute ERDDAP tide station
   * and DAERA monitoring site IDs (SWIM-DATA-02), plus their source credits.
   */
  stationMap: {
    marineInstituteErddapTides: { name: string; url: string; licence: string };
    daeraWaterQuality: {
      name: string;
      url: string;
      dashboardUrl: string;
      licence: string;
      bathingSeason: string;
      fallbackPolicy: string;
    };
    beaches: Record<
      string,
      {
        erddapTideStationId: string | null;
        erddapHighLowStationId: string | null;
        daeraSiteId: number | null;
      }
    >;
  };
}

export interface SwimSeedPolygons {
  land: PolygonRecord[];
  lakes: PolygonRecord[];
  water: PolygonRecord[];
  niCounties: PolygonRecord[];
}

export function buildSeedPolygons(geometry: SwimSeedInputs["geometry"]): SwimSeedPolygons {
  return {
    land: [...extractPolygons(geometry.ieCounties), ...extractPolygons(geometry.niOutline)],
    lakes: [...extractPolygons(geometry.ieLakes), ...extractPolygons(geometry.niLakes)],
    water: extractPolygons(geometry.ieWater),
    niCounties: extractPolygons(geometry.niCounties, "CountyName"),
  };
}

export function titleCaseNiName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toIsoUtc(raw: number | string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? new Date(raw).toISOString() : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^\d{4}-\d{2}-\d{2}T/.test(trimmed) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}Z`
    : trimmed;
  const ms = Date.parse(candidate);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

function maxIso(values: ReadonlyArray<string | null>): string | null {
  let best: string | null = null;
  for (const v of values) {
    if (v && (!best || Date.parse(v) > Date.parse(best))) best = v;
  }
  return best;
}

function findNiCounty(lat: number, lon: number, countyPolys: PolygonRecord[]): string {
  const direct = pointInPolys(lat, lon, countyPolys);
  if (direct?.name) return titleCaseNiName(direct.name);
  // DAERA polygon centroids sit just offshore, so probe inland up to 1.2 km.
  for (const dist of [150, 300, 600, 1200]) {
    for (let deg = 0; deg < 360; deg += 15) {
      const pt = movePoint(lat, lon, deg, dist);
      const hit = pointInPolys(pt.lat, pt.lon, countyPolys);
      if (hit?.name) return titleCaseNiName(hit.name);
    }
  }
  return "Northern Ireland";
}

export function computeFacing(
  kind: SwimWaterType,
  lat: number,
  lon: number,
  polys: SwimSeedPolygons,
): number | null {
  return kind === "lake"
    ? computeLakeFacing(lat, lon, [...polys.lakes, ...polys.water])
    : computeCoastalFacing(lat, lon, polys.land, polys.water);
}

export function buildSwimSeed(
  inputs: SwimSeedInputs,
  irishGridToWgs84: (e: number, n: number) => { lat: number; lon: number },
): SwimBeachSeedFile {
  const polys = buildSeedPolygons(inputs.geometry);
  const marineById = new Map(
    inputs.marineAudit.perBeach.map((row) => [row.id, row.missingFields.length === 0]),
  );
  const missingBearing: string[] = [];

  type Raw = Omit<SwimBeach, "slug"> & { baseSlug: string };
  const stationsFor = (id: string) => {
    const m = inputs.stationMap.beaches[id];
    if (!m) throw new Error(`No tide station / DAERA site mapping for ${id}`);
    return {
      erddapTideStationId: m.erddapTideStationId,
      erddapHighLowStationId: m.erddapHighLowStationId,
      daeraSiteId: m.daeraSiteId,
    };
  };
  const raw: Raw[] = [];

  const epaIdentified = inputs.epaLocations.list.filter((b) => b.beach_type === "Identified Beach");
  for (const b of epaIdentified) {
    const { lat, lon } = irishGridToWgs84(b.easting, b.northing);
    const waterType: SwimWaterType = /^IE[A-Z]{2}BWL/.test(b.beach_id)
      ? "lake"
      : /^IE[A-Z]{2}BWT/.test(b.beach_id)
        ? "transitional"
        : "coastal";
    const bearing = computeFacing(waterType, lat, lon, polys);
    if (bearing === null) missingBearing.push(b.beach_id);
    const seedAsOf = toIsoUtc(b.last_updated);
    if (!seedAsOf) throw new Error(`EPA record ${b.beach_id} has no last_updated`);
    const hasRestriction = b.has_all_season_bathing_restriction_in_place === "Yes";
    raw.push({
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
      facingBearing: bearing ?? -1,
      waterType,
      marineCoverage: marineById.get(b.beach_id) ?? false,
      epaAnnualClassification: b.current_annual_water_quality_classification ?? null,
      epaClassificationYear: b.current_annual_classification_year ?? null,
      hasAllSeasonRestriction: hasRestriction,
      restrictionReason: hasRestriction
        ? b.reason_for_all_season_bathing_restriction?.trim() || null
        : null,
      isBlueFlag: b.is_blue_flag === "Yes",
      sourceUrl: `https://www.beaches.ie/find-a-beach/#/${encodeURIComponent(b.beach_id)}`,
      seedAsOf,
      seedAsOfField: "EPA last_updated",
      siteRecordCreated: null,
      ...stationsFor(b.beach_id),
    });
  }

  const daeraRetrievedAt = toIsoUtc(inputs.manifest.daeraBathingWaterAreas.retrievedAt);
  if (!daeraRetrievedAt) throw new Error("DAERA layer has no retrievedAt in the manifest");

  for (const f of inputs.daeraBathingWaterAreas.features) {
    const p = f.properties;
    const name = titleCaseNiName(p.Name);
    const lat = Number(p.centroidY.toFixed(6));
    const lon = Number(p.centroidX.toFixed(6));
    const waterType: SwimWaterType = p.Name.toLowerCase().includes("rea") ? "lake" : "coastal";
    const stableSlug = slugify(name);
    const id = `daera-${stableSlug}`;
    const bearing = computeFacing(waterType, lat, lon, polys);
    if (bearing === null) missingBearing.push(id);
    // BEGIN_LIFE is when the site record was created, not when its position was last
    // checked, so it is kept as siteRecordCreated and never used as the data date.
    const siteRecordCreated = toIsoUtc(p.BEGIN_LIFE ?? null);
    raw.push({
      id,
      baseSlug: stableSlug,
      name,
      county: findNiCounty(lat, lon, polys.niCounties),
      localAuthority: "DAERA Northern Ireland",
      jurisdiction: "NI",
      authority: "DAERA",
      sourceId: p.PA_CD || p.MS_CD || p.GlobalID,
      lat,
      lon,
      facingBearing: bearing ?? -1,
      waterType,
      marineCoverage: marineById.get(id) ?? false,
      epaAnnualClassification: null,
      epaClassificationYear: null,
      hasAllSeasonRestriction: false,
      restrictionReason: null,
      isBlueFlag: false,
      sourceUrl: p.HYPERLINK || "https://www.daera-ni.gov.uk/articles/bathing-water-quality",
      seedAsOf: daeraRetrievedAt,
      seedAsOfField: "DAERA layer retrieved",
      siteRecordCreated,
      ...stationsFor(id),
    });
  }

  if (missingBearing.length > 0) {
    throw new Error(`No facing bearing from committed geometry for: ${missingBearing.join(", ")}`);
  }

  const slugCounts = new Map<string, number>();
  for (const e of raw) slugCounts.set(e.baseSlug, (slugCounts.get(e.baseSlug) ?? 0) + 1);
  const usedSlugs = new Set<string>();
  const beaches: SwimBeach[] = raw
    .map(({ baseSlug, ...rest }) => {
      let slug = baseSlug;
      if ((slugCounts.get(baseSlug) ?? 0) > 1) slug = `${baseSlug}-${slugify(rest.county)}`;
      let suffix = 2;
      while (usedSlugs.has(slug)) slug = `${baseSlug}-${slugify(rest.county)}-${suffix++}`;
      usedSlugs.add(slug);
      return { ...rest, slug };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));

  const layers = inputs.manifest.layers;
  const geometrySources: SwimGeometrySourceCredit[] = Object.values(layers).map((l) => ({
    name: l.name,
    publisher: l.publisher,
    url: l.url,
    licence: l.licence,
    retrievedAt: l.retrievedAt,
  }));

  const epaAsOf = maxIso(epaIdentified.map((b) => toIsoUtc(b.last_updated)));
  const niAsOf = daeraRetrievedAt;
  const generatedAt = maxIso([
    inputs.manifest.epaLocations.retrievedAt,
    daeraRetrievedAt,
    inputs.marineAudit.checkedAt,
    ...Object.values(layers).map((l) => l.retrievedAt),
  ]);
  if (!epaAsOf || !niAsOf || !generatedAt) throw new Error("Missing source timestamps");

  return {
    generatedAt,
    sources: {
      epaLocations: {
        name: "EPA Ireland Bathing Water API (Locations)",
        url: "https://data.epa.ie/bw/api/v1/Locations",
        licence: "CC BY 4.0",
        asOf: epaAsOf,
        retrievedAt: inputs.manifest.epaLocations.retrievedAt,
        count: epaIdentified.length,
      },
      openDataNi: {
        name: "OpenDataNI DAERA Bathing Water Areas GeoJSON",
        url: inputs.manifest.openDataNi.url,
        licence: "UK Open Government Licence v3.0",
        asOf: niAsOf,
        retrievedAt: daeraRetrievedAt,
        count: inputs.daeraBathingWaterAreas.features.length,
      },
      openMeteoMarineVerification: {
        name: "Open-Meteo Marine API (cell_selection=sea)",
        url: "https://marine-api.open-meteo.com/v1/marine",
        licence: "CC BY 4.0",
        verifiedAt: inputs.marineAudit.checkedAt,
        coveredCount: beaches.filter((b) => b.marineCoverage).length,
        inlandLakeExcludedCount: beaches.filter((b) => !b.marineCoverage).length,
      },
      geometry: geometrySources,
      marineInstituteErddapTides: {
        ...inputs.stationMap.marineInstituteErddapTides,
        mappedCoastalEpaCount: beaches.filter((b) => b.erddapTideStationId !== null).length,
        inlandLakesExcludedCount: beaches.filter(
          (b) => b.authority === "EPA" && b.waterType === "lake",
        ).length,
      },
      daeraWaterQuality: {
        ...inputs.stationMap.daeraWaterQuality,
        matchedNiSitesCount: beaches.filter((b) => b.daeraSiteId !== null).length,
      },
    },
    beaches,
  };
}
