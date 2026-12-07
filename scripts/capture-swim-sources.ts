/**
 * Captures every input that scripts/generate-swim-seed.ts needs and writes it into
 * data/swim/sources/, so the seed can be rebuilt from the repo alone.
 *
 * - Every real HTTP response is saved in data/swim/sources/raw/, byte for byte. GIS
 *   layers and EPA Locations are gzip-compressed (fixed header, so the same bytes give
 *   the same file); the DAERA Bathing Water Areas layer is saved uncompressed.
 *   manifest.json records each URL, retrieval time, size and SHA-256 of the raw bytes.
 * - data/swim/sources/geometry/ holds layers derived from those raw responses by
 *   lib/swim/seed-sources.ts: clipped to a window around every beach and simplified.
 *   The bearing scan never probes outside those windows. The seed tests rebuild every
 *   derived layer from the raw responses and compare.
 * - Open-Meteo Marine coverage audit for all 187 sites, keyed by seed beach id.
 *
 * Not run in tests or during `next build`. Run manually with:
 *   npx tsx scripts/capture-swim-sources.ts            (all sources)
 *   npx tsx scripts/capture-swim-sources.ts --geometry (EPA + geometry only)
 *   npx tsx scripts/capture-swim-sources.ts --marine   (marine audit only)
 * Downloads are also cached in SWIM_RAW_DIR (default /tmp/swim-raw) so a rerun does not
 * fetch again; delete that folder to force a fresh capture.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { GeoJsonFeatureCollection } from "../lib/swim/seed-geometry";
import {
  SINGLE_REQUEST_LAYERS,
  WATER_LAYER_TOLERANCE_DEG,
  beachWindows,
  deriveLayer,
  deriveWaterLayer,
  loadSiteRefs,
} from "../lib/swim/seed-sources";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "data/swim/sources");
const GEOM_DIR = path.join(OUT_DIR, "geometry");
const REPO_RAW_DIR = path.join(OUT_DIR, "raw");
const RAW_DIR = process.env.SWIM_RAW_DIR || "/tmp/swim-raw";
const ODNI_FIXTURE = path.join(ROOT, "lib/swim/__fixtures__/opendatani-bathing-water-areas.json");

const ARCGIS_QUERY = "query?where=1%3D1&outFields=*&outSR=4326&geometryPrecision=6&f=geojson";
const TE = "https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services";
const OSNI =
  "https://utility.arcgis.com/usrsvcs/servers/07a85d2e8e1c472580e8817efcf4ddce/rest/services/Boundaries/OSNIAdministrativeBoundaries/MapServer";
const DAERA_BATHING_AREAS_URL =
  "https://services-eu1.arcgis.com/kswen6BYexuc1SUk/arcgis/rest/services/BathingWatersDirectiveProtectedAreas/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson";
const DAERA_LAKES =
  "https://services-eu1.arcgis.com/kswen6BYexuc1SUk/arcgis/rest/services/Lakes_of_Northern_Ireland/FeatureServer/0";

interface LayerSpec {
  key: string;
  name: string;
  publisher: string;
  licence: string;
  url: string;
}

const LAYERS: LayerSpec[] = [
  {
    key: "ie-counties-20m",
    name: "Counties - National Statutory Boundaries - 2019 - Generalised 20m",
    publisher: "Tailte Eireann",
    licence: "CC BY 4.0",
    url: `${TE}/Counties___OSi_National_Statutory_Boundaries___Generalised_20m/FeatureServer/0/${ARCGIS_QUERY}`,
  },
  {
    key: "ni-outline",
    name: "OSNI Administrative Boundaries - NI Outline",
    publisher: "Ordnance Survey of Northern Ireland (OSNI)",
    licence: "UK Open Government Licence v3.0",
    url: `${OSNI}/1/${ARCGIS_QUERY}`,
  },
  {
    key: "ni-counties",
    name: "OSNI Administrative Boundaries - County Boundaries",
    publisher: "Ordnance Survey of Northern Ireland (OSNI)",
    licence: "UK Open Government Licence v3.0",
    url: `${OSNI}/2/${ARCGIS_QUERY}`,
  },
  {
    key: "ie-lakes-250k",
    name: "Lakes & Reservoirs - National 250k Map Of Ireland",
    publisher: "Tailte Eireann",
    licence: "CC BY 4.0",
    url: `${TE}/Lakes___Reservoirs___OSi_National_250k_Map_Of_Ireland/FeatureServer/0/${ARCGIS_QUERY}`,
  },
  {
    key: "ni-lakes",
    name: "Lakes of Northern Ireland",
    publisher: "DAERA",
    licence: "UK Open Government Licence v3.0",
    url: `${DAERA_LAKES}/${ARCGIS_QUERY}`,
  },
];

const EPA_LOCATIONS_URL = "https://data.epa.ie/bw/api/v1/Locations?per_page=1000";

function sha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/** Saves a raw response in the repo, unchanged. Returns provenance for manifest.json. */
function saveRaw(buf: Buffer, relName: string, gzip: boolean) {
  const file = path.join(REPO_RAW_DIR, gzip ? `${relName}.gz` : relName);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, gzip ? zlib.gzipSync(buf, { level: 9 }) : buf);
  return {
    file: path.relative(ROOT, file),
    encoding: gzip ? "gzip" : "none",
    sha256: sha256(buf),
    bytes: buf.length,
  };
}

async function download(url: string, cacheName: string): Promise<{ buf: Buffer; retrievedAt: string }> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const cachePath = path.join(RAW_DIR, cacheName);
  const metaPath = `${cachePath}.meta.json`;
  if (fs.existsSync(cachePath) && fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { retrievedAt: string };
    return { buf: fs.readFileSync(cachePath), retrievedAt: meta.retrievedAt };
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const retrievedAt = new Date().toISOString();
  fs.writeFileSync(cachePath, buf);
  fs.writeFileSync(metaPath, JSON.stringify({ url, retrievedAt }));
  return { buf, retrievedAt };
}

function writeJson(file: string, data: unknown, pretty = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data)}\n`);
}

async function captureGeometry() {
  const epa = await download(EPA_LOCATIONS_URL, "epa-locations.json");
  writeJson(path.join(OUT_DIR, "epa-locations.json"), JSON.parse(epa.buf.toString("utf8")));
  const epaParsed = JSON.parse(epa.buf.toString("utf8")) as { list: Array<Record<string, unknown>> };
  const odniBuf = fs.readFileSync(ODNI_FIXTURE);
  const odniFeatures = (JSON.parse(odniBuf.toString("utf8")) as {
    features: Array<{ properties: { Name: string; centroidX: number; centroidY: number } }>;
  }).features;
  const windows = beachWindows(loadSiteRefs(epaParsed.list, odniFeatures));
  const daera = await download(DAERA_BATHING_AREAS_URL, "daera-bathing-water-areas.geojson");
  const daeraCount = (JSON.parse(daera.buf.toString("utf8")) as { features: unknown[] }).features
    .length;
  const manifest: Record<string, unknown> = {
    note:
      "Inputs for scripts/generate-swim-seed.ts. EPA and OpenDataNI responses are committed in full. GIS layers are committed clipped to a window of +/-0.035 deg latitude and +/-0.06 deg longitude around each beach (overlapping windows merged), after Douglas-Peucker simplification at 0.00003 deg (about 3 m); sha256 is of the full raw response as downloaded.",
    epaLocations: {
      name: "EPA Ireland Bathing Water API (Locations)",
      publisher: "Environmental Protection Agency (Ireland)",
      licence: "CC BY 4.0",
      url: EPA_LOCATIONS_URL,
      retrievedAt: epa.retrievedAt,
      sha256: sha256(epa.buf),
      file: "data/swim/sources/epa-locations.json",
      recordCount: epaParsed.list.length,
      raw: saveRaw(epa.buf, "epa-locations.json", true),
    },
    openDataNi: {
      name: "OpenDataNI DAERA Bathing Water Areas GeoJSON",
      publisher: "DAERA via OpenDataNI",
      licence: "UK Open Government Licence v3.0",
      url: "https://find.opendatani.gov.uk/dataset/bathing-water-areas",
      sha256: sha256(odniBuf),
      file: "lib/swim/__fixtures__/opendatani-bathing-water-areas.json",
      recordCount: (JSON.parse(odniBuf.toString("utf8")) as { features: unknown[] }).features.length,
      retrievedAt: null,
      retrievedAtNote:
        "Saved in SWIM-DATA-01 (PR #62) without a recorded retrieval time. Used for parser tests only. The seed takes NI sites from daeraBathingWaterAreas, which the tests check holds the same 33 sites, names, codes and centroids.",
    },
    daeraBathingWaterAreas: {
      name: "DAERA Bathing Water Areas (BathingWatersDirectiveProtectedAreas) layer",
      publisher: "DAERA",
      licence: "UK Open Government Licence v3.0",
      url: DAERA_BATHING_AREAS_URL,
      itemUrl: "https://www.arcgis.com/home/item.html?id=aeda40124d52464eb347aa93db64b3d8",
      retrievedAt: daera.retrievedAt,
      raw: saveRaw(daera.buf, "daera-bathing-water-areas.geojson", false),
      recordCount: daeraCount,
    },
    layers: {} as Record<string, unknown>,
  };

  for (const layer of LAYERS) {
    const raw = await download(layer.url, `${layer.key}.geojson`);
    const fc = JSON.parse(raw.buf.toString("utf8")) as GeoJsonFeatureCollection;
    const spec = SINGLE_REQUEST_LAYERS.find((l) => l.key === layer.key);
    if (!spec) throw new Error(`No derivation spec for ${layer.key}`);
    const clipped = deriveLayer(fc, windows, spec);
    const file = path.join(GEOM_DIR, `${layer.key}.json`);
    writeJson(file, clipped);
    (manifest.layers as Record<string, unknown>)[layer.key] = {
      name: layer.name,
      publisher: layer.publisher,
      licence: layer.licence,
      url: layer.url,
      retrievedAt: raw.retrievedAt,
      sha256: sha256(raw.buf),
      rawFeatureCount: fc.features.length,
      file: path.relative(ROOT, file),
      clippedPieceCount: clipped.features.length,
      raw: saveRaw(raw.buf, `${layer.key}.geojson`, true),
    };
    console.log(`${layer.key}: ${fc.features.length} raw features -> ${clipped.features.length} clipped pieces`);
  }

  // Tailte Eireann Water (high value dataset) has 500k+ features, so it is queried per
  // merged beach window. Polygons of 10 ha or more only: estuaries, harbours and lakes.
  {
    const key = "ie-water-hvd";
    const base = `${TE}/Water/FeatureServer/6/query`;
    const hash = crypto.createHash("sha256");
    const pages: GeoJsonFeatureCollection[] = [];
    const rawPages: Array<Record<string, unknown>> = [];
    let retrievedAt = "";
    let requestCount = 0;
    for (const w of windows) {
      for (let offset = 0; ; offset += 2000) {
        const params = new URLSearchParams({
          where: "Shape__Area>100000",
          geometry: `${w.minLon},${w.minLat},${w.maxLon},${w.maxLat}`,
          geometryType: "esriGeometryEnvelope",
          inSR: "4326",
          spatialRel: "esriSpatialRelIntersects",
          outFields: "OBJECTID,Shape__Area",
          outSR: "4326",
          geometryPrecision: "6",
          orderByFields: "OBJECTID",
          resultOffset: String(offset),
          resultRecordCount: "2000",
          f: "geojson",
        });
        const raw = await download(`${base}?${params.toString()}`, `${key}-${w.id}-${offset}.geojson`);
        requestCount++;
        hash.update(raw.buf);
        if (raw.retrievedAt > retrievedAt) retrievedAt = raw.retrievedAt;
        const fc = JSON.parse(raw.buf.toString("utf8")) as GeoJsonFeatureCollection & {
          properties?: { exceededTransferLimit?: boolean };
          exceededTransferLimit?: boolean;
        };
        if (!Array.isArray(fc.features)) throw new Error(`No features in ${key} ${w.id}`);
        pages.push(fc);
        rawPages.push({
          window: w.id,
          offset,
          url: `${base}?${params.toString()}`,
          retrievedAt: raw.retrievedAt,
          ...saveRaw(raw.buf, `${key}/${w.id}-${offset}.geojson`, true),
        });
        const more = fc.exceededTransferLimit || fc.properties?.exceededTransferLimit;
        if (!more) break;
      }
    }
    // Coarser simplification (0.0001 deg, about 8 m) keeps this layer small. It only
    // marks estuary and lake water, so metre-level edges do not change any bearing.
    const { raw: fc, clipped } = deriveWaterLayer(pages, windows);
    const file = path.join(GEOM_DIR, `${key}.json`);
    writeJson(file, clipped);
    (manifest.layers as Record<string, unknown>)[key] = {
      name: "High Value Dataset - Water (polygons of 10 ha or more)",
      publisher: "Tailte Eireann",
      licence: "CC BY 4.0",
      url: `${base}?where=Shape__Area>100000&geometryType=esriGeometryEnvelope (one query per merged beach window)`,
      retrievedAt,
      sha256: hash.digest("hex"),
      sha256Note: "SHA-256 over every raw page response, in window then page order.",
      simplifyToleranceDeg: WATER_LAYER_TOLERANCE_DEG,
      requestCount,
      rawFeatureCount: fc.features.length,
      file: path.relative(ROOT, file),
      clippedPieceCount: clipped.features.length,
      rawPages,
    };
    console.log(`${key}: ${fc.features.length} raw features -> ${clipped.features.length} clipped pieces`);
  }

  writeJson(path.join(OUT_DIR, "manifest.json"), manifest, true);
}

const MARINE_FIELDS = [
  "wave_height",
  "wave_direction",
  "wave_period",
  "swell_wave_height",
  "swell_wave_direction",
  "swell_wave_period",
  "sea_surface_temperature",
] as const;

async function captureMarineAudit() {
  const epaList = (
    JSON.parse(fs.readFileSync(path.join(OUT_DIR, "epa-locations.json"), "utf8")) as {
      list: Array<Record<string, unknown>>;
    }
  ).list;
  const odniFeatures = (JSON.parse(fs.readFileSync(ODNI_FIXTURE, "utf8")) as {
    features: Array<{ properties: { Name: string; centroidX: number; centroidY: number } }>;
  }).features;
  const sites = loadSiteRefs(epaList, odniFeatures);
  const startedAt = new Date().toISOString();
  const perBeach: Array<Record<string, unknown>> = [];
  for (const site of sites) {
    const params = new URLSearchParams({
      latitude: site.lat.toFixed(5),
      longitude: site.lon.toFixed(5),
      current: MARINE_FIELDS.join(","),
      cell_selection: "sea",
      timezone: "UTC",
    });
    const url = `https://marine-api.open-meteo.com/v1/marine?${params.toString()}`;
    let current: Record<string, unknown> | null = null;
    let grid: { lat: number; lon: number } | null = null;
    let error: string | null = null;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      const json = (await res.json()) as {
        latitude?: number;
        longitude?: number;
        current?: Record<string, unknown>;
        reason?: string;
      };
      if (!res.ok) error = json.reason ?? `HTTP ${res.status}`;
      current = json.current ?? null;
      if (typeof json.latitude === "number" && typeof json.longitude === "number") {
        grid = { lat: json.latitude, lon: json.longitude };
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const values: Record<string, unknown> = {};
    const missingFields: string[] = [];
    for (const field of MARINE_FIELDS) {
      const v = current?.[field];
      values[field] = typeof v === "number" ? v : null;
      if (typeof v !== "number") missingFields.push(field);
    }
    perBeach.push({
      id: site.id,
      waterType: site.waterType,
      lat: site.lat,
      lon: site.lon,
      grid,
      currentTime: current?.time ?? null,
      values,
      missingFields,
      error,
    });
    await new Promise((r) => setTimeout(r, 120));
  }
  const checkedAt = new Date().toISOString();
  const full = perBeach.filter((r) => (r.missingFields as string[]).length === 0).length;
  writeJson(
    path.join(OUT_DIR, "marine-audit.json"),
    {
      note:
        "Open-Meteo Marine current values for every designated site with cell_selection=sea, keyed by seed beach id. Recaptured in RD-FIX-03 because the SWIM-DATA-01 audit file (/tmp/marine-audit-187.json) was not kept.",
      startedAt,
      checkedAt,
      fields: MARINE_FIELDS,
      siteCount: perBeach.length,
      allFieldsPopulatedCount: full,
      perBeach,
    },
    true,
  );
  console.log(`Marine audit: ${full}/${perBeach.length} sites with all ${MARINE_FIELDS.length} fields`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const all = !args.has("--geometry") && !args.has("--marine");
  if (all || args.has("--geometry")) await captureGeometry();
  if (all || args.has("--marine")) await captureMarineAudit();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
