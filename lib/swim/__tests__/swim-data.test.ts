import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import epaAlertsFixture from "../__fixtures__/epa-alerts.json";
import epaLocationsFixture from "../__fixtures__/epa-locations.json";
import epaMeasurementsFixture from "../__fixtures__/epa-measurements.json";
import openMeteoForecastFixture from "../__fixtures__/open-meteo-forecast-portrush.json";
import openMeteoMarineFixture from "../__fixtures__/open-meteo-marine-portrush.json";
import openDataNiFixture from "../__fixtures__/opendatani-bathing-water-areas.json";
import {
  getAllBeaches,
  getBeachById,
  getBeachBySlug,
  getNearestBeaches,
  getSeedMetadata,
  parseEpaLocationsResponse,
  parseOpenDataNiGeoJson,
} from "../beaches";
import {
  angularDifferenceDeg,
  bearingToCompass,
  classifyWindRelativeToBeach,
  irishGridToWgs84,
} from "../coordinates";
import {
  buildEpaBeachSnapshot,
  extractActiveAlertsForBeach,
  extractLatestMeasurementForBeach,
  fetchAllEpaAlerts,
  httpDateToIso,
  parseEpaAlertsResponse,
  parseEpaMeasurementsResponse,
  resolveEpaAllSeasonRestriction,
} from "../epa";
import { buildSwimForecastUrl, parseSwimForecastResponse } from "../open-meteo-forecast";
import { buildMarineUrl, parseMarineResponse } from "../open-meteo-marine";
import { buildSeedPolygons, buildSwimSeed, type SwimSeedInputs } from "../seed-build";
import {
  FACING_CHECK,
  checkBearingFacesWater,
  type GeoJsonFeatureCollection,
} from "../seed-geometry";
import {
  SINGLE_REQUEST_LAYERS,
  beachWindows,
  deriveLayer,
  deriveWaterLayer,
  loadSiteRefs,
} from "../seed-sources";
import {
  SWIM_DATA_SOURCES,
  SWIM_SAFETY_FOOTER_TEXT,
  buildSourceFreshnessList,
  niSeedNote,
} from "../sources";
import type {
  EpaAlertsResponse,
  EpaLocationsResponse,
  EpaMeasurementsResponse,
  OpenDataNiGeoJson,
  OpenMeteoMarineResponse,
  OpenMeteoSwimForecastResponse,
  SwimBeachSeedFile,
} from "../types";

function readRepoJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), relPath), "utf8")) as T;
}

interface RawFileEntry {
  file: string;
  encoding: "gzip" | "none";
  sha256: string;
  bytes: number;
}

/** Reads a saved raw response and checks its bytes against the manifest before use. */
function readRawResponse(entry: RawFileEntry): Buffer {
  const stored = fs.readFileSync(path.join(process.cwd(), entry.file));
  const bytes = entry.encoding === "gzip" ? zlib.gunzipSync(stored) : stored;
  expect(bytes.length, entry.file).toBe(entry.bytes);
  expect(crypto.createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
  return bytes;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

describe("Sea Swim beach seed file (EPA + DAERA official lists)", () => {
  const beaches = getAllBeaches();
  const metadata = getSeedMetadata();

  it("loads all 154 EPA designated beaches and all 33 DAERA designated sites", () => {
    const epa = beaches.filter((b) => b.authority === "EPA");
    const daera = beaches.filter((b) => b.authority === "DAERA");

    expect(epa).toHaveLength(154);
    expect(daera).toHaveLength(33);
    expect(beaches).toHaveLength(187);
    expect(metadata.sources.epaLocations.count).toBe(154);
    expect(metadata.sources.openDataNi.count).toBe(33);
  });

  it("gives every beach unique IDs, unique slugs, valid Ireland/NI coordinates and a facing bearing", () => {
    const ids = new Set<string>();
    const slugs = new Set<string>();

    for (const beach of beaches) {
      expect(ids.has(beach.id)).toBe(false);
      expect(slugs.has(beach.slug)).toBe(false);
      ids.add(beach.id);
      slugs.add(beach.slug);

      expect(beach.name.length).toBeGreaterThan(1);
      expect(beach.county.length).toBeGreaterThan(1);
      expect(beach.lat).toBeGreaterThanOrEqual(51.3);
      expect(beach.lat).toBeLessThanOrEqual(55.5);
      expect(beach.lon).toBeGreaterThanOrEqual(-10.7);
      expect(beach.lon).toBeLessThanOrEqual(-5.3);

      expect(Number.isInteger(beach.facingBearing)).toBe(true);
      expect(beach.facingBearing).toBeGreaterThanOrEqual(0);
      expect(beach.facingBearing).toBeLessThan(360);

      expect(Number.isNaN(Date.parse(beach.seedAsOf))).toBe(false);
    }
  });

  it("verifies Open-Meteo Marine coverage on all 176 coastal/transitional beaches and flags the 11 inland lakes", () => {
    const coastalOrTransitional = beaches.filter((b) => b.waterType !== "lake");
    const lakes = beaches.filter((b) => b.waterType === "lake");

    expect(coastalOrTransitional).toHaveLength(176);
    expect(lakes).toHaveLength(11);
    expect(coastalOrTransitional.every((b) => b.marineCoverage)).toBe(true);
    expect(lakes.every((b) => !b.marineCoverage)).toBe(true);
    expect(metadata.sources.openMeteoMarineVerification.coveredCount).toBe(176);
    expect(metadata.sources.openMeteoMarineVerification.inlandLakeExcludedCount).toBe(11);
  });

  it("matches expected coastline facing bearings on known IE and NI landmark beaches", () => {
    const expectations: Array<{ slug: string; expectedDeg: number; toleranceDeg: number }> = [
      { slug: "portrush-whiterocks", expectedDeg: 9, toleranceDeg: 25 },
      { slug: "ballywalter", expectedDeg: 81, toleranceDeg: 25 },
      { slug: "tyrella", expectedDeg: 175, toleranceDeg: 25 },
      { slug: "dollymount-strand", expectedDeg: 135, toleranceDeg: 25 },
      { slug: "lahinch", expectedDeg: 246, toleranceDeg: 25 },
      { slug: "tramore-beach", expectedDeg: 175, toleranceDeg: 25 },
      { slug: "salthill-beach", expectedDeg: 163, toleranceDeg: 25 },
      { slug: "bundoran", expectedDeg: 283, toleranceDeg: 25 },
    ];

    for (const check of expectations) {
      const beach = getBeachBySlug(check.slug);
      expect(beach, `Missing landmark beach ${check.slug}`).toBeDefined();
      expect(angularDifferenceDeg(beach!.facingBearing, check.expectedDeg)).toBeLessThanOrEqual(
        check.toleranceDeg,
      );
    }
  });

  it("finds nearest beaches in ascending distance order", () => {
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const nearest = getNearestBeaches(portrush.lat, portrush.lon, 5);
    expect(nearest).toHaveLength(5);
    expect(nearest[0].slug).toBe("portrush-whiterocks");
    expect(nearest[0].distanceKm).toBe(0);
    for (let i = 1; i < nearest.length; i++) {
      expect(nearest[i].distanceKm).toBeGreaterThanOrEqual(nearest[i - 1].distanceKm);
    }
  });
});

describe("Coordinates and offshore wind classification (+/-60 deg from land side)", () => {
  it("converts Irish National Grid TM65 coordinates accurately to WGS84", () => {
    // Loughrea Lake from EPA Locations fixture: E=162397, N=215167
    const loughrea = irishGridToWgs84(162397, 215167);
    expect(loughrea.lat).toBeCloseTo(53.1859, 3);
    expect(loughrea.lon).toBeCloseTo(-8.5632, 3);

    // Brittas Bay North from EPA Locations fixture: E=331400, N=183749
    const brittas = irishGridToWgs84(331400, 183749);
    expect(brittas.lat).toBeCloseTo(52.893, 2);
    expect(brittas.lon).toBeCloseTo(-6.048, 2);
  });

  it("treats wind within +/-60 degrees of the landward bearing as offshore", () => {
    // East-facing beach (facing 90 deg -> landward is 270 deg West)
    expect(classifyWindRelativeToBeach(270, 90).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(210, 90).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(330, 90).exposure).toBe("offshore");

    // Just outside +/-60 degrees is cross-shore
    expect(classifyWindRelativeToBeach(209, 90).exposure).toBe("cross-shore");
    expect(classifyWindRelativeToBeach(331, 90).exposure).toBe("cross-shore");

    // Blowing from the sea side (90 deg +/-60 deg) is onshore
    expect(classifyWindRelativeToBeach(90, 90).exposure).toBe("onshore");
    expect(classifyWindRelativeToBeach(30, 90).exposure).toBe("onshore");
    expect(classifyWindRelativeToBeach(150, 90).exposure).toBe("onshore");
  });

  it("handles 0/360 degree wrap-around cleanly for South-facing beaches", () => {
    // South-facing beach (facing 180 deg -> landward is 0 deg North, offshore is 300..60 deg)
    expect(classifyWindRelativeToBeach(0, 180).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(355, 180).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(300, 180).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(60, 180).exposure).toBe("offshore");
    expect(classifyWindRelativeToBeach(299, 180).exposure).toBe("cross-shore");
    expect(classifyWindRelativeToBeach(61, 180).exposure).toBe("cross-shore");
    expect(bearingToCompass(355)).toBe("N");
    expect(bearingToCompass(90)).toBe("E");
  });
});

describe("Real API fixture parsing (one real fixture per source, no live calls)", () => {
  it("parses the real EPA Locations fixture", () => {
    const parsed = parseEpaLocationsResponse(epaLocationsFixture as EpaLocationsResponse);
    expect(parsed.length).toBeGreaterThan(0);
    const loughrea = parsed.find((b) => b.id === "IEWEBWL29_194_0100");
    expect(loughrea).toBeDefined();
    expect(loughrea?.waterType).toBe("lake");
    expect(loughrea?.lastUpdatedIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("parses the real OpenDataNI DAERA Bathing Water Areas GeoJSON fixture (all 33 sites)", () => {
    const sites = parseOpenDataNiGeoJson(openDataNiFixture as OpenDataNiGeoJson);
    expect(sites).toHaveLength(33);

    const allSeedNames = new Set(
      getAllBeaches()
        .filter((b) => b.authority === "DAERA")
        .map((b) => b.name),
    );
    for (const site of sites) {
      expect(allSeedNames.has(site.name)).toBe(true);
      expect(site.lat).toBeGreaterThan(54);
      expect(site.lon).toBeLessThan(-5.3);
    }
  });

  it("parses the real EPA Measurements fixture and extracts latest sample for a beach", () => {
    const measurements = parseEpaMeasurementsResponse(
      epaMeasurementsFixture as EpaMeasurementsResponse,
    );
    expect(measurements.length).toBeGreaterThan(0);

    const dollymount = extractLatestMeasurementForBeach(measurements, "IEEABWC090_0000_0400");
    expect(dollymount).not.toBeNull();
    expect(dollymount?.resultDate).toBe("2026-09-15");
    expect(dollymount?.status).toBe("Excellent");
  });

  it("parses the real EPA Alerts fixture and handles active/expired alerts", () => {
    const liveAlerts = parseEpaAlertsResponse(epaAlertsFixture as EpaAlertsResponse);
    expect(liveAlerts).toEqual([]);

    const syntheticAlertsPayload: EpaAlertsResponse = {
      count: 2,
      length: 2,
      page: 1,
      list: [
        {
          alert_id: 101,
          beach_id: "IEEABWC090_0000_0400",
          alert_type: "Prior Warning Notice",
          title: "Heavy rain risk",
          description: "Elevated bacteria risk after heavy rain.",
          date_issued: "2026-08-10T09:00:00",
          end_date: "2026-08-15T09:00:00",
          status: "Active",
        },
        {
          alert_id: 102,
          beach_id: "IEEABWC090_0000_0400",
          alert_type: "Do Not Swim Notice",
          title: "Expired notice",
          date_issued: "2026-07-01T09:00:00",
          end_date: "2026-07-05T09:00:00",
          status: "Active",
        },
      ],
    };

    const parsed = parseEpaAlertsResponse(syntheticAlertsPayload, new Date("2026-08-11T12:00:00Z"));
    const active = extractActiveAlertsForBeach(parsed, "IEEABWC090_0000_0400");
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(101);
  });

  it("fetches every EPA alerts page so an active alert past the first 100 is not missed", async () => {
    const page1List = Array.from({ length: 100 }, (_, index) => ({
      alert_id: index + 1,
      beach_id: "IEEABWC090_0000_0100",
      alert_type: "Prior Warning Notice",
      title: `Page 1 alert ${index + 1}`,
      date_issued: "2026-08-10T09:00:00",
      end_date: "2026-08-20T09:00:00",
      status: "Active",
    }));
    const page2List = [
      {
        alert_id: 201,
        beach_id: "IEEABWC090_0000_0400",
        alert_type: "Do Not Swim Notice",
        title: "Active alert on page 2",
        date_issued: "2026-08-10T09:00:00",
        end_date: "2026-08-20T09:00:00",
        status: "Active",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const page = url.searchParams.get("page");
      if (page === "1") {
        return new Response(
          JSON.stringify({ count: 101, length: 100, page: 1, list: page1List }),
          { status: 200, headers: { Date: "Mon, 11 Aug 2026 12:00:00 GMT" } },
        );
      }
      if (page === "2") {
        return new Response(
          JSON.stringify({ count: 101, length: 1, page: 2, list: page2List }),
          { status: 200, headers: { Date: "Mon, 11 Aug 2026 12:00:00 GMT" } },
        );
      }
      throw new Error(`Unexpected alerts URL: ${url.toString()}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const { alerts, alertsAsOfIso } = await fetchAllEpaAlerts(new Date("2026-08-11T12:00:00Z"));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("page")).toBe("1");
      expect(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get("page")).toBe("2");
      expect(alerts).toHaveLength(101);
      const active = extractActiveAlertsForBeach(alerts, "IEEABWC090_0000_0400");
      expect(active).toHaveLength(1);
      expect(active[0].id).toBe(201);
      expect(alertsAsOfIso).toBe("2026-08-11T12:00:00.000Z");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("parses the real Open-Meteo Marine fixture with waves, swell, SST and dataAsOf", () => {
    const url = buildMarineUrl(55.20805, -6.61487);
    expect(url).toContain("cell_selection=sea");
    expect(url).toContain("sea_surface_temperature");
    expect(url).toContain("wave_height");
    expect(url).toContain("swell_wave_height");

    const parsed = parseMarineResponse(openMeteoMarineFixture as OpenMeteoMarineResponse);
    expect(parsed.available).toBe(true);
    expect(parsed.dataAsOf).toBe("2026-12-04T17:30:00.000Z");
    expect(parsed.waveHeightM).toBe(1.16);
    expect(parsed.swellWaveHeightM).toBe(1.02);
    expect(parsed.seaSurfaceTemperatureC).toBe(11.9);
    expect(parsed.hourly.length).toBe(48);

    // Null inland lake response should report available: false and never fake 0m waves
    const nullMarine = parseMarineResponse({
      latitude: 53.19,
      longitude: -8.56,
      utc_offset_seconds: 0,
      current: { time: "2026-12-04T17:30", wave_height: null, sea_surface_temperature: null },
      hourly: { time: ["2026-12-04T00:00"], wave_height: [null], sea_surface_temperature: [null] },
    });
    expect(nullMarine.available).toBe(false);
    expect(nullMarine.dataAsOf).toBeNull();
  });

  it("parses the real Open-Meteo Forecast fixture with wind, gusts, air temp, 48h rain and dataAsOf", () => {
    const url = buildSwimForecastUrl(55.20805, -6.61487);
    expect(url).toContain("past_days=2");
    expect(url).toContain("wind_gusts_10m");
    expect(url).toContain("precipitation");
    expect(url).toContain("temperature_2m");

    const parsed = parseSwimForecastResponse(
      openMeteoForecastFixture as OpenMeteoSwimForecastResponse,
    );
    expect(parsed.available).toBe(true);
    expect(parsed.dataAsOf).toBe("2026-12-04T17:30:00.000Z");
    expect(parsed.airTempC).toBe(9.7);
    expect(parsed.windSpeedKmh).toBe(20.9);
    expect(parsed.windGustsKmh).toBe(38.2);
    expect(parsed.windDirectionDeg).toBe(160);
    expect(parsed.rainLast48hMm).not.toBeNull();
    expect(parsed.rainLast48hMm!).toBeGreaterThanOrEqual(0);
    expect(parsed.next3HoursWeatherCodes.length).toBeGreaterThan(0);
  });
});

describe("Per-source data-as-of timestamps and visible source credits", () => {
  it("produces data-as-of timestamps for every source on an EPA coastal beach", () => {
    const dollymount = getBeachById("IEEABWC090_0000_0400")!;
    const marine = parseMarineResponse(openMeteoMarineFixture as OpenMeteoMarineResponse);
    const forecast = parseSwimForecastResponse(
      openMeteoForecastFixture as OpenMeteoSwimForecastResponse,
    );
    const epaMeasurements = parseEpaMeasurementsResponse(
      epaMeasurementsFixture as EpaMeasurementsResponse,
    );
    const loc = (epaLocationsFixture as EpaLocationsResponse).list[0];
    const epa = buildEpaBeachSnapshot({
      location: { ...loc, beach_id: dollymount.id, beach_name: dollymount.name },
      measurements: epaMeasurements,
      alerts: [],
      alertsAsOfIso: "2026-12-04T17:35:00.000Z",
    });

    const list = buildSourceFreshnessList({
      beach: dollymount,
      marine,
      forecast,
      epa,
      tides: {
        beachId: dollymount.id,
        available: true,
        status: "ok",
        provider: "marine-institute-erddap",
        dataset: "imiTidePredictionEpa",
        stationId: dollymount.erddapTideStationId,
        stationName: "Dollymount Strand (MI EPA beach model)",
        stationDistanceKm: 0.4,
        datum: "Model sea surface height (m)",
        nextHigh: { type: "HIGH", timeIso: "2026-12-07T10:10:00.000Z", heightM: 1.48 },
        nextLow: { type: "LOW", timeIso: "2026-12-07T16:00:00.000Z", heightM: -1.48 },
        upcomingEvents: [],
        dataAsOf: "2026-12-04T17:35:00.000Z",
        cacheable: true,
      },
    });
    expect(list.map((e) => e.key)).toEqual([
      "seed",
      "marine",
      "forecast",
      "tides",
      "waterQuality",
      "alerts",
    ]);
    for (const entry of list) {
      expect(entry.status).toBe("ok");
      expect(entry.asOf).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it("marks marine and tides as not_applicable for inland lakes and DAERA water quality unavailable when feed is missing", () => {
    const reasWood = getBeachBySlug("reas-wood")!;
    const forecast = parseSwimForecastResponse(
      openMeteoForecastFixture as OpenMeteoSwimForecastResponse,
    );
    const list = buildSourceFreshnessList({
      beach: reasWood,
      marine: null,
      forecast,
      epa: null,
    });

    expect(list.find((e) => e.key === "marine")?.status).toBe("not_applicable");
    expect(list.find((e) => e.key === "tides")?.status).toBe("not_applicable");
    expect(list.find((e) => e.key === "forecast")?.status).toBe("ok");
    expect(list.find((e) => e.key === "waterQuality")?.status).toBe("unavailable");
  });

  it("lists every data source with its own link (including separate Tailte Eireann, OSNI and DAERA lakes credits) and keeps the safety footer verbatim", () => {
    const ids = SWIM_DATA_SOURCES.map((s) => s.id);
    expect(ids).toContain("epa-bathing-water");
    expect(ids).toContain("opendatani-daera");
    expect(ids).toContain("open-meteo-marine");
    expect(ids).toContain("open-meteo-forecast");
    expect(ids).toContain("tailte-eireann");
    expect(ids).toContain("osni");
    expect(ids).toContain("daera-lakes");

    const osniCredit = SWIM_DATA_SOURCES.find((s) => s.id === "osni");
    const tailteCredit = SWIM_DATA_SOURCES.find((s) => s.id === "tailte-eireann");
    expect(osniCredit?.url).toContain("spatialni.gov.uk");
    expect(tailteCredit?.url).toContain("data-osi.opendata.arcgis.com");
    expect(osniCredit?.url).not.toBe(tailteCredit?.url);

    for (const src of SWIM_DATA_SOURCES) {
      expect(src.url).toMatch(/^https:\/\//);
    }

    // Seed generator and builder no longer use Open-Meteo elevation fallback.
    const generatorSrc = fs.readFileSync(
      path.join(process.cwd(), "scripts/generate-swim-seed.ts"),
      "utf8",
    );
    const builderSrc = fs.readFileSync(
      path.join(process.cwd(), "lib/swim/seed-build.ts"),
      "utf8",
    );
    expect(generatorSrc).not.toContain("elevation");
    expect(builderSrc).not.toContain("elevation");

    expect(SWIM_SAFETY_FOOTER_TEXT).toBe(
      "This is a guide, not a safety service. Always follow lifeguard flags and local signs. In an emergency call 999 or 112 and ask for the Coastguard.",
    );
  });
});

describe("Committed source inputs, reproducible seed, every-beach water-facing check and marine audit", () => {
  const inputs: SwimSeedInputs = {
    manifest: readRepoJson("data/swim/sources/manifest.json"),
    epaLocations: readRepoJson("data/swim/sources/epa-locations.json"),
    daeraBathingWaterAreas: readRepoJson("data/swim/sources/raw/daera-bathing-water-areas.geojson"),
    geometry: {
      ieCounties: readRepoJson("data/swim/sources/geometry/ie-counties-20m.json"),
      niOutline: readRepoJson("data/swim/sources/geometry/ni-outline.json"),
      niCounties: readRepoJson("data/swim/sources/geometry/ni-counties.json"),
      ieLakes: readRepoJson("data/swim/sources/geometry/ie-lakes-250k.json"),
      niLakes: readRepoJson("data/swim/sources/geometry/ni-lakes.json"),
      ieWater: readRepoJson("data/swim/sources/geometry/ie-water-hvd.json"),
    },
    marineAudit: readRepoJson("data/swim/sources/marine-audit.json"),
    stationMap: readRepoJson("data/swim/sources/tide-station-map.json"),
  };
  const committedSeed = readRepoJson<SwimBeachSeedFile>("data/swim/beaches.json");

  it("commits coastline and lake geometry fixtures with provenance metadata", () => {
    const manifest = readRepoJson<{
      epaLocations: { file: string; sha256: string; retrievedAt: string; recordCount: number };
      layers: Record<
        string,
        {
          file: string;
          url: string;
          licence: string;
          retrievedAt: string;
          sha256: string;
          clippedPieceCount: number;
        }
      >;
    }>("data/swim/sources/manifest.json");

    expect(fs.existsSync(path.join(process.cwd(), manifest.epaLocations.file))).toBe(true);
    expect(manifest.epaLocations.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.epaLocations.recordCount).toBeGreaterThanOrEqual(154);

    const layerKeys = Object.keys(manifest.layers);
    expect(layerKeys).toEqual(
      expect.arrayContaining([
        "ie-counties-20m",
        "ni-outline",
        "ni-counties",
        "ie-lakes-250k",
        "ni-lakes",
        "ie-water-hvd",
      ]),
    );

    for (const key of layerKeys) {
      const layer = manifest.layers[key];
      const fullPath = path.join(process.cwd(), layer.file);
      expect(fs.existsSync(fullPath), layer.file).toBe(true);
      expect(layer.sha256, key).toMatch(/^[a-f0-9]{64}$/);
      expect(layer.url, key).toMatch(/^https:\/\//);
      expect(layer.clippedPieceCount, key).toBeGreaterThan(0);
    }
  });

  interface RawManifest {
    epaLocations: { url: string; sha256: string; file: string; raw: RawFileEntry };
    daeraBathingWaterAreas: { url: string; retrievedAt: string; raw: RawFileEntry };
    layers: Record<
      string,
      {
        url: string;
        retrievedAt: string;
        sha256: string;
        file: string;
        raw?: RawFileEntry;
        rawPages?: Array<RawFileEntry & { window: string; offset: number; url: string; retrievedAt: string }>;
      }
    >;
  }
  const rawManifest = readRepoJson<RawManifest>("data/swim/sources/manifest.json");

  it("commits the real raw response for every source, with URL, capture time and matching sha256", () => {
    const epaBytes = readRawResponse(rawManifest.epaLocations.raw);
    expect(rawManifest.epaLocations.raw.sha256).toBe(rawManifest.epaLocations.sha256);
    // The re-serialised copy the seed reads holds exactly the raw response.
    expect(readRepoJson(rawManifest.epaLocations.file)).toEqual(JSON.parse(epaBytes.toString("utf8")));

    for (const spec of SINGLE_REQUEST_LAYERS) {
      const layer = rawManifest.layers[spec.key];
      expect(layer.raw, spec.key).toBeDefined();
      expect(layer.raw!.sha256, spec.key).toBe(layer.sha256);
      expect(layer.retrievedAt, spec.key).toMatch(/^2026-12-07T/);
      readRawResponse(layer.raw!);
    }

    const water = rawManifest.layers["ie-water-hvd"];
    expect(water.rawPages!.length).toBeGreaterThan(0);
    const combined = crypto.createHash("sha256");
    for (const page of water.rawPages!) {
      expect(page.url).toContain("/Water/FeatureServer/6/query?");
      combined.update(readRawResponse(page));
    }
    // The manifest sha256 for this layer was taken over every page when it was captured.
    expect(combined.digest("hex")).toBe(water.sha256);

    const daera = readRawResponse(rawManifest.daeraBathingWaterAreas.raw);
    expect(rawManifest.daeraBathingWaterAreas.url).toMatch(/^https:\/\//);
    expect(rawManifest.daeraBathingWaterAreas.retrievedAt).toBe("2026-12-07T14:39:34.000Z");
    expect(sha256Hex(daera)).toBe(rawManifest.daeraBathingWaterAreas.raw.sha256);
  });

  it("rebuilds every committed geometry layer exactly from the saved raw responses", () => {
    const epaRaw = JSON.parse(readRawResponse(rawManifest.epaLocations.raw).toString("utf8")) as {
      list: Array<Record<string, unknown>>;
    };
    const windows = beachWindows(loadSiteRefs(epaRaw.list, openDataNiFixture.features));

    for (const spec of SINGLE_REQUEST_LAYERS) {
      const layer = rawManifest.layers[spec.key];
      const raw = JSON.parse(readRawResponse(layer.raw!).toString("utf8")) as GeoJsonFeatureCollection;
      const derived = JSON.parse(JSON.stringify(deriveLayer(raw, windows, spec)));
      expect(derived, spec.key).toEqual(readRepoJson(layer.file));
    }

    const water = rawManifest.layers["ie-water-hvd"];
    expect(water.rawPages!.map((p) => p.window)).toEqual(windows.map((w) => w.id));
    const pages = water.rawPages!.map(
      (p) => JSON.parse(readRawResponse(p).toString("utf8")) as GeoJsonFeatureCollection,
    );
    const { clipped } = deriveWaterLayer(pages, windows);
    expect(JSON.parse(JSON.stringify(clipped))).toEqual(readRepoJson(water.file));
  }, 60_000);

  it("takes NI sites from the raw DAERA layer, which matches the older OpenDataNI fixture site for site", () => {
    const daera = inputs.daeraBathingWaterAreas.features.map((f) => f.properties);
    const fixture = (openDataNiFixture as OpenDataNiGeoJson).features.map((f) => f.properties);
    expect(daera).toHaveLength(33);
    const byId = new Map(daera.map((p) => [p.GlobalID, p]));
    for (const old of fixture) {
      const now = byId.get(old.GlobalID)!;
      expect(now, old.Name).toBeDefined();
      expect(now.Name).toBe(old.Name);
      expect(now.PA_CD).toBe(old.PA_CD);
      expect(now.centroidX).toBe(old.centroidX);
      expect(now.centroidY).toBe(old.centroidY);
      // Same date, different encoding: epoch ms in the layer, HTTP date in the export.
      expect(new Date(now.BEGIN_LIFE as number).toISOString()).toBe(
        new Date(old.BEGIN_LIFE as string).toISOString(),
      );
    }
  });

  it("reproduces data/swim/beaches.json exactly from committed repo inputs alone", () => {
    const rebuilt = buildSwimSeed(inputs, irishGridToWgs84);
    // Geometry seed (FIX-03) is fully reproducible. Tide and DAERA station IDs from
    // SWIM-DATA-02 are layered on afterwards and kept out of this equality check.
    const geometryCore = (seed: SwimBeachSeedFile) => ({
      generatedAt: seed.generatedAt,
      sources: {
        epaLocations: seed.sources.epaLocations,
        openDataNi: seed.sources.openDataNi,
        openMeteoMarineVerification: seed.sources.openMeteoMarineVerification,
        geometry: seed.sources.geometry,
      },
      beaches: seed.beaches.map((beach) => ({
        ...beach,
        erddapTideStationId: null,
        erddapHighLowStationId: null,
        daeraSiteId: null,
      })),
    });
    expect(geometryCore(rebuilt)).toEqual(geometryCore(committedSeed));
    expect(committedSeed.sources.marineInstituteErddapTides?.mappedCoastalEpaCount).toBe(144);
    expect(committedSeed.sources.daeraWaterQuality?.matchedNiSitesCount).toBe(33);
    expect(
      committedSeed.beaches.filter((b) => b.authority === "EPA" && b.marineCoverage),
    ).toHaveLength(144);
    expect(
      committedSeed.beaches
        .filter((b) => b.authority === "EPA" && b.marineCoverage)
        .every((b) => Boolean(b.erddapTideStationId)),
    ).toBe(true);
    expect(
      committedSeed.beaches.filter((b) => b.authority === "DAERA").every((b) => b.daeraSiteId !== null),
    ).toBe(true);
  });

  /**
   * Sites where the committed polygons cannot show which side is water. Each is a pier,
   * quay or breakwater swim spot: the land behind is a thin structure, or missing at this
   * map scale. Listed for Ryan in docs/rd-fix3-3/BLOCKED.md. The test fails if any other
   * beach fails, or if one of these starts passing (so the list cannot go stale).
   *
   * TODO (Ryan, deferred 7 Dec 2026 15:35 UK): Céibh an Spidéil, Half Moon, Portnablagh
   * and Sandycove still need a map or in-person check before any bearing flip. Do not
   * invent or flip those bearings here.
   */
  const UNDECIDED_BY_POLYGONS: Record<string, string> = {
    IEWEBWT180_0100_0100: "Céibh an Spidéil",
    IEEABWC090_0000_0350: "Half Moon",
    IENWBWC190_0000_0300: "Portnablagh",
    IEEABWC090_0000_0050: "Sandycove Beach",
  };

  it("proves every decided facing bearing points at water and its opposite does not", () => {
    const polys = buildSeedPolygons(inputs.geometry);
    const failures: Record<string, string> = {};
    const reverseAtUndecided: Record<string, boolean> = {};
    let decided = 0;

    for (const beach of committedSeed.beaches) {
      const params = {
        lat: beach.lat,
        lon: beach.lon,
        kind: beach.waterType === "lake" ? ("lake" as const) : ("coastal" as const),
        landPolys: polys.land,
        lakePolys: polys.lakes,
        waterPolys: polys.water,
      };
      const forward = checkBearingFacesWater({ ...params, bearing: beach.facingBearing });
      const reverse = checkBearingFacesWater({
        ...params,
        bearing: (beach.facingBearing + 180) % 360,
      });

      if (!forward.ok) {
        failures[beach.id] = beach.name;
        reverseAtUndecided[beach.name] = reverse.ok;
        continue;
      }
      decided++;
      // The check compares both directions, so the opposite bearing must fail.
      expect(reverse.ok, `${beach.name}: opposite bearing passes`).toBe(false);
      expect(forward.ahead.firstWaterM!).toBeLessThanOrEqual(FACING_CHECK.MAX_FIRST_WATER_M);
      expect(forward.behind.firstLandM!).toBeLessThanOrEqual(FACING_CHECK.MAX_LAND_BEHIND_M);
      expect(forward.ahead.waterFraction).toBeGreaterThan(forward.behind.waterFraction);
    }

    expect(failures).toEqual(UNDECIDED_BY_POLYGONS);
    // Half Moon: the polygons favour the opposite bearing. Not flipped without Ryan.
    expect(reverseAtUndecided).toEqual({
      "Céibh an Spidéil": false,
      "Half Moon": true,
      Portnablagh: false,
      "Sandycove Beach": false,
    });
    expect(decided).toBe(committedSeed.beaches.length - Object.keys(UNDECIDED_BY_POLYGONS).length);
  });

  it("fails the facing check when a bearing is turned to face land", () => {
    const polys = buildSeedPolygons(inputs.geometry);
    const portrush = committedSeed.beaches.find((b) => b.slug === "portrush-curran-strand")!;
    const params = {
      lat: portrush.lat,
      lon: portrush.lon,
      kind: "coastal" as const,
      landPolys: polys.land,
      lakePolys: polys.lakes,
      waterPolys: polys.water,
    };
    expect(checkBearingFacesWater({ ...params, bearing: portrush.facingBearing }).ok).toBe(true);
    const turned = checkBearingFacesWater({
      ...params,
      bearing: (portrush.facingBearing + 180) % 360,
    });
    expect(turned.ok).toBe(false);
    expect(turned.reason).not.toBeNull();
  });

  it("preserves the complete 187-site Open-Meteo Marine audit with unique beach IDs", () => {
    const audit = readRepoJson<{
      siteCount: number;
      allFieldsPopulatedCount: number;
      fields: string[];
      perBeach: Array<{ id: string; waterType: string; missingFields: string[]; error: string | null }>;
    }>("data/swim/sources/marine-audit.json");

    expect(audit.siteCount).toBe(187);
    expect(audit.perBeach).toHaveLength(187);
    expect(audit.fields).toHaveLength(7);
    expect(audit.allFieldsPopulatedCount).toBe(176);

    const auditIds = new Set(audit.perBeach.map((row) => row.id));
    expect(auditIds.size).toBe(187);

    const seedIds = new Set(committedSeed.beaches.map((b) => b.id));
    expect(auditIds).toEqual(seedIds);

    const populated = audit.perBeach.filter((row) => row.missingFields.length === 0);
    const allNull = audit.perBeach.filter((row) => row.missingFields.length === 7);
    expect(populated).toHaveLength(176);
    expect(allNull).toHaveLength(11);
    expect(allNull.every((row) => row.waterType === "lake")).toBe(true);
    expect(audit.perBeach.every((row) => row.error === null)).toBe(true);
  });
});

describe("Honest Data-as-of timestamps and independent EPA safety restrictions", () => {
  it("parses HTTP Date headers for EPA alerts and never fabricates fetch time when missing", () => {
    expect(httpDateToIso("Mon, 07 Dec 2026 10:40:18 GMT")).toBe("2026-12-07T10:40:18.000Z");
    expect(httpDateToIso(null)).toBeNull();
    expect(httpDateToIso("not-a-date")).toBeNull();

    const dollymount = getBeachById("IEEABWC090_0000_0400")!;
    const loc = (epaLocationsFixture as EpaLocationsResponse).list[0];
    const snapshotWithoutDate = buildEpaBeachSnapshot({
      location: { ...loc, beach_id: dollymount.id, beach_name: dollymount.name },
      measurements: [],
      alerts: [],
      alertsAsOfIso: null,
    });

    expect(snapshotWithoutDate.dataAsOf.alerts).toBeNull();
    expect(snapshotWithoutDate.dataAsOf.measurement).toBeNull();
    expect(snapshotWithoutDate.dataAsOf.location).not.toBeNull();

    const freshness = buildSourceFreshnessList({
      beach: dollymount,
      marine: null,
      forecast: null,
      epa: snapshotWithoutDate,
    });
    const waterQuality = freshness.find((e) => e.key === "waterQuality");
    const alerts = freshness.find((e) => e.key === "alerts");

    // Never substitutes location timestamp when no sample exists
    expect(waterQuality?.asOf).toBeNull();
    expect(waterQuality?.status).toBe("unavailable");
    expect(waterQuality?.note).toContain("no sample date");

    // Never fabricates alerts timestamp when upstream Date header is absent
    expect(alerts?.asOf).toBeNull();
    expect(alerts?.status).toBe("unavailable");
  });

  it("never labels an earlier hourly marine or forecast reading with current.time", () => {
    const marine = parseMarineResponse({
      latitude: 55.2,
      longitude: -6.6,
      utc_offset_seconds: 0,
      current: {
        time: "2026-12-04T17:30",
        wave_height: null,
        sea_surface_temperature: null,
      },
      hourly: {
        time: ["2026-12-04T15:00", "2026-12-04T16:00", "2026-12-04T17:00"],
        wave_height: [1.4, null, null],
        sea_surface_temperature: [11.5, null, null],
      },
    });

    expect(marine.available).toBe(true);
    expect(marine.waveHeightM).toBe(1.4);
    expect(marine.seaSurfaceTemperatureC).toBe(11.5);
    expect(marine.dataAsOf).toBe("2026-12-04T15:00:00.000Z");

    // When current is partially populated, never mix an earlier hourly field under current.time
    const partialMarine = parseMarineResponse({
      latitude: 55.2,
      longitude: -6.6,
      utc_offset_seconds: 0,
      current: {
        time: "2026-12-04T17:30",
        wave_height: 1.2,
        sea_surface_temperature: null,
      },
      hourly: {
        time: ["2026-12-04T15:00"],
        wave_height: [1.4],
        sea_surface_temperature: [11.5],
      },
    });
    expect(partialMarine.dataAsOf).toBe("2026-12-04T17:30:00.000Z");
    expect(partialMarine.waveHeightM).toBe(1.2);
    expect(partialMarine.seaSurfaceTemperatureC).toBeNull();

    const forecast = parseSwimForecastResponse(
      {
        latitude: 55.2,
        longitude: -6.6,
        utc_offset_seconds: 0,
        current: {
          time: "2026-12-04T17:30",
          temperature_2m: null,
          wind_speed_10m: null,
          wind_gusts_10m: null,
          wind_direction_10m: null,
          weather_code: null,
        },
        hourly: {
          time: ["2026-12-04T15:00", "2026-12-04T16:00"],
          temperature_2m: [9.1, null],
          wind_speed_10m: [18.0, null],
          wind_gusts_10m: [25.0, null],
          wind_direction_10m: [180, null],
          weather_code: [3, null],
          precipitation: [0.2, 0],
        },
      },
      "2026-12-04T17:35:00.000Z",
    );
    expect(forecast.available).toBe(true);
    expect(forecast.airTempC).toBe(9.1);
    expect(forecast.dataAsOf).toBe("2026-12-04T15:00:00.000Z");
  });

  it("uses the DAERA layer download time as NI data-as-of and shows BEGIN_LIFE only as site record created", () => {
    const metadata = getSeedMetadata();
    const daeraBeaches = getAllBeaches().filter((b) => b.authority === "DAERA");
    const epaBeaches = getAllBeaches().filter((b) => b.authority === "EPA");
    const daeraRetrievedAt = readRepoJson<{ daeraBathingWaterAreas: { retrievedAt: string } }>(
      "data/swim/sources/manifest.json",
    ).daeraBathingWaterAreas.retrievedAt;

    expect(epaBeaches.every((b) => b.seedAsOfField === "EPA last_updated")).toBe(true);
    expect(epaBeaches.every((b) => b.siteRecordCreated === null)).toBe(true);
    expect(metadata.sources.openDataNi.asOf).toBe(daeraRetrievedAt);
    expect(metadata.sources.openDataNi.retrievedAt).toBe(daeraRetrievedAt);

    const beginLifeDates = new Set(
      (openDataNiFixture as OpenDataNiGeoJson).features.map((f) =>
        new Date(f.properties.BEGIN_LIFE as string).toISOString(),
      ),
    );
    for (const beach of daeraBeaches) {
      expect(beach.seedAsOfField).toBe("DAERA layer retrieved");
      expect(beach.seedAsOf).toBe(daeraRetrievedAt);
      expect(beginLifeDates.has(beach.seedAsOf)).toBe(false);
      expect(beginLifeDates.has(beach.siteRecordCreated!)).toBe(true);
    }

    const portrush = getBeachBySlug("portrush-curran-strand")!;
    expect(portrush.siteRecordCreated).toBe("1988-06-01T00:00:00.000Z");
    const seedEntry = buildSourceFreshnessList({
      beach: portrush,
      marine: null,
      forecast: null,
      epa: null,
    }).find((e) => e.key === "seed")!;
    expect(seedEntry.asOf).toBe(daeraRetrievedAt);
    expect(seedEntry.note).toBe(
      "Time the DAERA bathing water layer was downloaded for this site list. Site record created 1 June 1988.",
    );
    expect(seedEntry.note).not.toMatch(/date of this site record/i);
    expect(niSeedNote(null)).not.toContain("Site record created");
  });

  it("surfaces Dun Laoghaire Baths all-season EPA restriction independently of samples and alerts", () => {
    const dlb = getBeachBySlug("dun-laoghaire-baths");
    expect(dlb).toBeDefined();
    expect(dlb!.hasAllSeasonRestriction).toBe(true);
    expect(dlb!.restrictionReason).toContain("Water quality classification Poor");

    // Shown from the seed record even before live EPA loads
    const fromSeed = resolveEpaAllSeasonRestriction(dlb!, null);
    expect(fromSeed).not.toBeNull();
    expect(fromSeed?.reason).toContain("Water quality classification Poor");

    // Shown even when live EPA reports an Excellent sample and zero active short-term alerts
    const fullEpa = readRepoJson<EpaLocationsResponse>("data/swim/sources/epa-locations.json");
    const dlbRaw = fullEpa.list.find((l) => l.beach_id === dlb!.id)!;
    const snapshot = buildEpaBeachSnapshot({
      location: dlbRaw,
      measurements: [
        {
          id: 999999,
          beachId: dlb!.id,
          resultDate: "2026-09-15",
          eColi: "<10",
          intestinalEnterococci: "<10",
          status: "Excellent",
        },
      ],
      alerts: [],
      alertsAsOfIso: "2026-12-07T10:40:18.000Z",
    });

    expect(snapshot.latestMeasurement?.status).toBe("Excellent");
    expect(snapshot.activeAlerts).toEqual([]);
    expect(snapshot.hasAllSeasonRestriction).toBe(true);
    expect(snapshot.restrictionReason).toContain("Water quality classification Poor");

    const fromLive = resolveEpaAllSeasonRestriction(dlb!, snapshot);
    expect(fromLive).not.toBeNull();
    expect(fromLive?.reason).toContain("Water quality classification Poor");

    // Non-restricted beach reports null
    const dollymount = getBeachBySlug("dollymount-strand")!;
    expect(resolveEpaAllSeasonRestriction(dollymount, null)).toBeNull();
  });
});
