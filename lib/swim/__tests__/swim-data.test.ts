import { describe, expect, it } from "vitest";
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
  parseEpaAlertsResponse,
  parseEpaMeasurementsResponse,
} from "../epa";
import { buildSwimForecastUrl, parseSwimForecastResponse } from "../open-meteo-forecast";
import { buildMarineUrl, parseMarineResponse } from "../open-meteo-marine";
import {
  SWIM_DATA_SOURCES,
  SWIM_SAFETY_FOOTER_TEXT,
  buildSourceFreshnessList,
} from "../sources";
import type {
  EpaAlertsResponse,
  EpaLocationsResponse,
  EpaMeasurementsResponse,
  OpenDataNiGeoJson,
  OpenMeteoMarineResponse,
  OpenMeteoSwimForecastResponse,
} from "../types";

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
      fetchedAtIso: "2026-12-04T17:35:00.000Z",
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

  it("lists every data source with a link and keeps the safety footer text verbatim", () => {
    const ids = SWIM_DATA_SOURCES.map((s) => s.id);
    expect(ids).toContain("epa-bathing-water");
    expect(ids).toContain("opendatani-daera");
    expect(ids).toContain("open-meteo-marine");
    expect(ids).toContain("open-meteo-forecast");
    for (const src of SWIM_DATA_SOURCES) {
      expect(src.url).toMatch(/^https:\/\//);
    }

    expect(SWIM_SAFETY_FOOTER_TEXT).toBe(
      "This is a guide, not a safety service. Always follow lifeguard flags and local signs. In an emergency call 999 or 112 and ask for the Coastguard.",
    );
  });
});
