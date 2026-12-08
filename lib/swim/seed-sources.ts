/**
 * Turns the saved raw GIS responses in data/swim/sources/raw/ into the clipped layers in
 * data/swim/sources/geometry/. Shared by scripts/capture-swim-sources.ts and the seed
 * tests, so the tests can prove every committed layer is derived from a saved real
 * response and nothing else. Pure functions, no network.
 */

import { irishGridToWgs84 } from "./coordinates";
import { slugify, titleCaseNiName } from "./seed-build";
import {
  SIMPLIFY_TOLERANCE_DEG,
  clipPolygonsToWindows,
  mergeWindows,
  windowAround,
  type ClipWindow,
  type GeoJsonFeatureCollection,
} from "./seed-geometry";

export interface GeometryLayerSpec {
  key: string;
  keepProps: string[];
  simplifyToleranceDeg: number;
}

/** Single-request layers. ie-water-hvd is paged per window, see deriveWaterLayer. */
export const SINGLE_REQUEST_LAYERS: readonly GeometryLayerSpec[] = [
  { key: "ie-counties-20m", keepProps: [], simplifyToleranceDeg: SIMPLIFY_TOLERANCE_DEG },
  { key: "ni-outline", keepProps: [], simplifyToleranceDeg: SIMPLIFY_TOLERANCE_DEG },
  { key: "ni-counties", keepProps: ["CountyName"], simplifyToleranceDeg: SIMPLIFY_TOLERANCE_DEG },
  { key: "ie-lakes-250k", keepProps: [], simplifyToleranceDeg: SIMPLIFY_TOLERANCE_DEG },
  { key: "ni-lakes", keepProps: ["name"], simplifyToleranceDeg: SIMPLIFY_TOLERANCE_DEG },
];

/** Coarser (about 8 m): this layer only marks estuary and lake water. */
export const WATER_LAYER_TOLERANCE_DEG = 0.0001;

export interface SiteRef {
  id: string;
  lat: number;
  lon: number;
  waterType: "coastal" | "transitional" | "lake";
}

export function loadSiteRefs(
  epaList: ReadonlyArray<Record<string, unknown>>,
  odniFeatures: ReadonlyArray<{ properties: { Name: string; centroidX: number; centroidY: number } }>,
): SiteRef[] {
  const sites: SiteRef[] = [];
  for (const b of epaList) {
    if (b.beach_type !== "Identified Beach") continue;
    const id = String(b.beach_id);
    const { lat, lon } = irishGridToWgs84(Number(b.easting), Number(b.northing));
    const waterType = /^IE[A-Z]{2}BWL/.test(id)
      ? "lake"
      : /^IE[A-Z]{2}BWT/.test(id)
        ? "transitional"
        : "coastal";
    sites.push({ id, lat, lon, waterType });
  }
  for (const f of odniFeatures) {
    const p = f.properties;
    sites.push({
      id: `daera-${slugify(titleCaseNiName(p.Name))}`,
      lat: Number(p.centroidY.toFixed(6)),
      lon: Number(p.centroidX.toFixed(6)),
      waterType: p.Name.toLowerCase().includes("rea") ? "lake" : "coastal",
    });
  }
  return sites;
}

export function beachWindows(sites: readonly SiteRef[]): ClipWindow[] {
  return mergeWindows(sites.map((s) => windowAround(s.id, s.lat, s.lon)));
}

export function deriveLayer(
  raw: GeoJsonFeatureCollection,
  windows: readonly ClipWindow[],
  spec: GeometryLayerSpec,
): GeoJsonFeatureCollection {
  if (!Array.isArray(raw.features)) throw new Error(`No features in ${spec.key}`);
  return clipPolygonsToWindows(raw, windows, spec.keepProps, spec.simplifyToleranceDeg);
}

/** Raw page responses for one merged window, in page order. */
export function deriveWaterLayer(
  pages: ReadonlyArray<GeoJsonFeatureCollection>,
  windows: readonly ClipWindow[],
): { raw: GeoJsonFeatureCollection; clipped: GeoJsonFeatureCollection } {
  const byId = new Map<number, GeoJsonFeatureCollection["features"][number]>();
  for (const page of pages) {
    if (!Array.isArray(page.features)) throw new Error("No features in ie-water-hvd page");
    for (const f of page.features) {
      const id = Number(f.properties?.OBJECTID);
      if (!byId.has(id)) byId.set(id, f);
    }
  }
  const raw: GeoJsonFeatureCollection = { type: "FeatureCollection", features: [...byId.values()] };
  return { raw, clipped: clipPolygonsToWindows(raw, windows, [], WATER_LAYER_TOLERANCE_DEG) };
}
