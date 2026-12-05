import seedJson from "@/data/swim/beaches.json";
import { distanceKm, irishGridToWgs84 } from "./coordinates";
import type {
  EpaLocationsResponse,
  OpenDataNiGeoJson,
  SwimBeach,
  SwimBeachSeedFile,
  SwimSeedMetadata,
  SwimWaterType,
} from "./types";

const SEED = seedJson as SwimBeachSeedFile;

const BEACH_BY_SLUG = new Map<string, SwimBeach>(
  SEED.beaches.map((beach) => [beach.slug, beach]),
);
const BEACH_BY_ID = new Map<string, SwimBeach>(
  SEED.beaches.map((beach) => [beach.id, beach]),
);

export function getSeedMetadata(): SwimSeedMetadata {
  return {
    generatedAt: SEED.generatedAt,
    sources: SEED.sources,
  };
}

export function getAllBeaches(): readonly SwimBeach[] {
  return SEED.beaches;
}

export function getBeachBySlug(slug: string): SwimBeach | undefined {
  return BEACH_BY_SLUG.get(slug);
}

export function getBeachById(id: string): SwimBeach | undefined {
  return BEACH_BY_ID.get(id);
}

export function getNearestBeaches(
  lat: number,
  lon: number,
  limit = 5,
): Array<SwimBeach & { distanceKm: number }> {
  return SEED.beaches
    .map((beach) => ({
      ...beach,
      distanceKm: Number(distanceKm(lat, lon, beach.lat, beach.lon).toFixed(1)),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, Math.max(0, limit));
}

function titleCaseNiName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

export interface ParsedEpaLocationSummary {
  id: string;
  name: string;
  county: string;
  localAuthority: string;
  lat: number;
  lon: number;
  waterType: SwimWaterType;
  annualClassification: string | null;
  classificationYear: number | null;
  hasAllSeasonRestriction: boolean;
  lastUpdatedIso: string | null;
}

/**
 * Parses an EPA Bathing Water Locations API payload, keeping only officially
 * designated ("Identified Beach") bathing waters and converting Irish National Grid
 * easting/northing to WGS84 coordinates.
 */
export function parseEpaLocationsResponse(
  data: EpaLocationsResponse,
): ParsedEpaLocationSummary[] {
  if (!Array.isArray(data.list)) return [];

  return data.list
    .filter((item) => item.beach_type === "Identified Beach")
    .map((item) => {
      const { lat, lon } = irishGridToWgs84(item.easting, item.northing);
      const waterType: SwimWaterType = /^IE[A-Z]{2}BWL/.test(item.beach_id)
        ? "lake"
        : /^IE[A-Z]{2}BWT/.test(item.beach_id)
          ? "transitional"
          : "coastal";

      const rawUpdated = item.last_updated?.trim() || null;
      const lastUpdatedIso = rawUpdated
        ? rawUpdated.endsWith("Z")
          ? rawUpdated
          : `${rawUpdated}Z`
        : null;

      return {
        id: item.beach_id,
        name: item.beach_name.trim(),
        county: item.county_name.trim(),
        localAuthority: item.local_authority_name.trim(),
        lat,
        lon,
        waterType,
        annualClassification: item.current_annual_water_quality_classification ?? null,
        classificationYear: item.current_annual_classification_year ?? null,
        hasAllSeasonRestriction: item.has_all_season_bathing_restriction_in_place === "Yes",
        lastUpdatedIso,
      };
    });
}

export interface ParsedOpenDataNiSite {
  sourceId: string;
  name: string;
  rawName: string;
  lat: number;
  lon: number;
  waterType: SwimWaterType;
  hyperlink: string;
}

/**
 * Parses the official OpenDataNI DAERA Bathing Water Areas GeoJSON FeatureCollection
 * (33 designated sites in Northern Ireland).
 */
export function parseOpenDataNiGeoJson(geojson: OpenDataNiGeoJson): ParsedOpenDataNiSite[] {
  if (!Array.isArray(geojson.features)) return [];

  return geojson.features.map((feature) => {
    const props = feature.properties;
    const rawName = props.Name.trim();
    const name = titleCaseNiName(rawName);
    const waterType: SwimWaterType = rawName.toLowerCase().includes("rea") ? "lake" : "coastal";
    return {
      sourceId: props.PA_CD || props.MS_CD || props.GlobalID,
      name,
      rawName,
      lat: Number(props.centroidY.toFixed(6)),
      lon: Number(props.centroidX.toFixed(6)),
      waterType,
      hyperlink: props.HYPERLINK || "https://www.daera-ni.gov.uk/articles/bathing-water-quality",
    };
  });
}
