import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import daeraMonitoringPointsFixture from "../__fixtures__/daera-monitoring-points.json";
import daeraSampleResultsFixture from "../__fixtures__/daera-sample-results.json";
import epaLocationsFixture from "../__fixtures__/epa-locations.json";
import epaMeasurementsFixture from "../__fixtures__/epa-measurements.json";
import forecastFixture from "../__fixtures__/open-meteo-forecast-portrush.json";
import marineFixture from "../__fixtures__/open-meteo-marine-portrush.json";
import { getAllBeaches, getBeachBySlug } from "../beaches";
import { nearestBeaches, rateBeachConditions } from "../conditions";
import {
  buildDaeraBeachSnapshot,
  parseDaeraMonitoringPointsResponse,
  parseDaeraSampleResultsResponse,
} from "../daera";
import { buildEpaBeachSnapshot, parseEpaAlertsResponse, parseEpaMeasurementsResponse } from "../epa";
import { parseSwimForecastResponse } from "../open-meteo-forecast";
import { parseMarineResponse } from "../open-meteo-marine";
import {
  SWIM_THRESHOLDS,
  buildSwimRatingInput,
  isInBathingSeason,
  next3HoursCoverage,
  rainHistoryCoverage,
  rateSwim,
  waterQualityInputFromDaera,
  type SwimFactorKey,
  type SwimRatingInput,
} from "../rating";
import { SWIM_SAFETY_FOOTER_TEXT } from "../sources";
import type {
  DaeraArcGisQueryResponse,
  DaeraMonitoringPointRaw,
  DaeraSampleResultRaw,
  EpaAlertsResponse,
  EpaLocationRaw,
  EpaLocationsResponse,
  EpaMeasurementsResponse,
  OpenMeteoMarineResponse,
  OpenMeteoSwimForecastResponse,
  SwimBeach,
} from "../types";

/*
 * Every case below starts from the real saved API responses in __fixtures__
 * (Open-Meteo Forecast and Marine for Portrush, EPA locations and
 * measurements, DAERA monitoring points and samples). The calm baseline edits
 * those responses to a quiet day, then each test changes one value only.
 */

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// Portrush faces roughly north, so wind from the north is onshore and from the south offshore.
const portrush = getBeachBySlug("portrush-curran-strand") as SwimBeach;
const OUT_OF_SEASON = new Date("2026-12-04T17:30:00Z");

function forecastResponse(
  current: Partial<NonNullable<OpenMeteoSwimForecastResponse["current"]>> = {},
  hourlyRainMm = 0,
  hourlyCode = 3,
): OpenMeteoSwimForecastResponse {
  const raw = clone(forecastFixture) as unknown as OpenMeteoSwimForecastResponse;
  const hourly = raw.hourly!;
  hourly.precipitation = hourly.time.map(() => hourlyRainMm);
  hourly.weather_code = hourly.time.map(() => hourlyCode);
  raw.current = {
    ...raw.current!,
    precipitation: 0,
    wind_speed_10m: 10,
    wind_gusts_10m: 15,
    wind_direction_10m: portrush.facingBearing, // onshore
    weather_code: 3,
    ...current,
  };
  return raw;
}

function marineResponse(
  current: Partial<NonNullable<OpenMeteoMarineResponse["current"]>> = {},
): OpenMeteoMarineResponse {
  const raw = clone(marineFixture) as unknown as OpenMeteoMarineResponse;
  raw.current = { ...raw.current!, wave_height: 0.4, sea_surface_temperature: 12, ...current };
  return raw;
}

function calmInput(overrides: Partial<SwimRatingInput> = {}): SwimRatingInput {
  const forecast = parseSwimForecastResponse(forecastResponse(), OUT_OF_SEASON.toISOString());
  const marine = parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString());
  const input = buildSwimRatingInput({
    beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
    forecast,
    marine,
    epa: epaSnapshot(),
    daera: null,
    now: OUT_OF_SEASON,
  });
  return { ...input, ...overrides };
}

function withForecast(current: Parameters<typeof forecastResponse>[0], rain = 0, code = 3) {
  const forecast = parseSwimForecastResponse(
    forecastResponse(current, rain, code),
    OUT_OF_SEASON.toISOString(),
  );
  return buildSwimRatingInput({
    beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
    forecast,
    marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
    epa: epaSnapshot(),
    daera: null,
    now: OUT_OF_SEASON,
  });
}

function withMarine(current: Parameters<typeof marineResponse>[0]) {
  return { ...calmInput(), marine: buildSwimRatingInput({
    beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
    forecast: null,
    marine: parseMarineResponse(marineResponse(current), OUT_OF_SEASON.toISOString()),
    epa: null,
    daera: null,
    now: OUT_OF_SEASON,
  }).marine };
}

const epaLocation = (epaLocationsFixture as unknown as EpaLocationsResponse).list[0];
const epaMeasurements = parseEpaMeasurementsResponse(
  epaMeasurementsFixture as unknown as EpaMeasurementsResponse,
);

function epaSnapshot(opts: {
  location?: Partial<EpaLocationRaw>;
  alerts?: EpaAlertsResponse["list"];
  measurementStatus?: string;
  measurementDate?: string;
  now?: Date;
} = {}) {
  const location = { ...epaLocation, ...opts.location } as EpaLocationRaw;
  let measurements = epaMeasurements.map((m) => ({ ...m, beachId: location.beach_id }));
  if (opts.measurementStatus || opts.measurementDate) {
    measurements = [
      {
        ...measurements[0],
        id: 999999999,
        resultDate: opts.measurementDate ?? "2099-01-01",
        status: opts.measurementStatus ?? measurements[0].status,
      },
    ];
  }
  const now = opts.now ?? OUT_OF_SEASON;
  return buildEpaBeachSnapshot({
    location,
    measurements,
    alerts: parseEpaAlertsResponse(
      { count: opts.alerts?.length ?? 0, length: 0, page: 1, list: opts.alerts ?? [] },
      now,
    ),
    alertsAsOfIso: now.toISOString(),
  });
}

function factor(input: SwimRatingInput, key: SwimFactorKey) {
  const result = rateSwim(input);
  const f = result.factors.find((x) => x.key === key);
  if (!f) throw new Error(`missing factor ${key}`);
  return { result, level: f.level, detail: f.detail };
}

const activeAlert = {
  alert_id: 1,
  beach_id: epaLocation.beach_id,
  alert_type: "Prohibition",
  title: "Do not swim: sewage overflow",
  date_issued: "2026-12-04T08:00:00",
  end_date: null,
  status: "Open",
};

describe("calm baseline from real fixtures", () => {
  it("rates Green when every factor is checked and none fires", () => {
    const result = rateSwim(calmInput());
    expect(result.factors.map((f) => [f.key, f.level])).toEqual([
      ["pollution", "ok"],
      ["waves", "ok"],
      ["gusts", "ok"],
      ["offshoreWind", "ok"],
      ["thunder", "ok"],
      ["rain", "ok"],
      ["waterTemp", "ok"],
      ["waterQualityAge", "not_applicable"],
    ]);
    expect(result.rating).toBe("green");
    expect(result.reasons).toEqual([]);
  });

  it("marks the thresholds as not approved", () => {
    expect(SWIM_THRESHOLDS.approved).toBe(false);
    expect(rateSwim(calmInput()).thresholdsApproved).toBe(false);
  });

  it("rates the untouched real Portrush fixtures Red on 20.9 km/h offshore wind", () => {
    const now = new Date("2026-12-04T17:30:00Z");
    const result = rateSwim(
      buildSwimRatingInput({
        beach: portrush,
        forecast: parseSwimForecastResponse(forecastFixture as OpenMeteoSwimForecastResponse),
        marine: parseMarineResponse(marineFixture as OpenMeteoMarineResponse),
        epa: null,
        daera: daeraSnapshotFor(portrush, now),
        now,
      }),
    );
    expect(result.factors.find((f) => f.key === "gusts")?.level).toBe("amber");
    expect(result.factors.find((f) => f.key === "waves")?.level).toBe("amber"); // 1.16 m
    // Wind 20.9 km/h from 160 deg, inside the offshore cone for a north-facing beach.
    expect(result.factors.find((f) => f.key === "offshoreWind")?.level).toBe("red");
    expect(result.rating).toBe("red");
  });
});

describe("Red rules", () => {
  it("Red: active EPA pollution alert", () => {
    const input = { ...calmInput(), waterQuality: buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
      forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
      epa: epaSnapshot({ alerts: [activeAlert] }),
    }).waterQuality };
    const { level, result, detail } = factor(input, "pollution");
    expect(level).toBe("red");
    expect(detail).toContain("Do not swim: sewage overflow");
    expect(result.rating).toBe("red");
  });

  it("an expired EPA alert does not count", () => {
    const input = { ...calmInput(), waterQuality: buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
      forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
      epa: epaSnapshot({ alerts: [{ ...activeAlert, end_date: "2026-11-01" }] }),
    }).waterQuality };
    expect(factor(input, "pollution").level).toBe("ok");
  });

  it("Red: swim restriction (EPA all-season restriction)", () => {
    const input = { ...calmInput(), waterQuality: buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
      forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
      epa: epaSnapshot({
        location: {
          has_all_season_bathing_restriction_in_place: "Yes",
          reason_for_all_season_bathing_restriction: "Poor classification",
        },
      }),
    }).waterQuality };
    expect(factor(input, "pollution").level).toBe("red");
  });

  it("Red: swim restriction (DAERA no bathing advice)", () => {
    const now = new Date("2026-07-01T12:00:00Z");
    const daera = daeraSnapshotFor(portrush, now);
    const input = {
      ...calmInput(),
      waterQuality: buildSwimRatingInput({
        beach: portrush, forecast: null, marine: null, epa: null, now,
        daera: { ...daera, indicator: "NoBathing" },
      }).waterQuality,
    };
    const { level, detail } = factor(input, "pollution");
    expect(level).toBe("red");
    expect(detail).toContain("no bathing");
  });

  it("Red: Poor water quality on the latest sample", () => {
    const input = { ...calmInput(), waterQuality: buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
      forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
      epa: epaSnapshot({ measurementStatus: "Poor" }),
    }).waterQuality };
    expect(factor(input, "pollution").level).toBe("red");
  });

  it("Red: a Good DAERA override never masks a Poor latest sample", () => {
    const now = new Date("2026-08-12T10:00:00Z");
    const daera = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        siteId: 30052,
        name: "Portrush Whiterocks",
        region: "North Coast",
        siteType: "Coastal",
        status: "Confirmed",
        operator: "Causeway Coast and Glens Borough Council",
        profileUrl: null,
        indicator: "Good",
        sampledAtIso: "2026-08-01T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [
        {
          objectId: 9,
          siteId: 30052,
          sampledAtIso: "2026-08-10T10:00:00.000Z",
          indicator: "Poor",
          eColiCfuPer100ml: 500,
          intestinalEnterococciCfuPer100ml: 200,
          blueGreenAlgaePresent: false,
        },
      ],
      fetchedAtIso: now.toISOString(),
      now,
    });
    expect(daera.indicator).toBe("Poor");
    const wq = waterQualityInputFromDaera(daera);
    expect(wq?.latestResult).toBe("Poor");
    expect(wq?.restriction).toBeNull();
    const input = {
      ...calmInput(),
      waterQuality: buildSwimRatingInput({
        beach: portrush,
        forecast: null,
        marine: null,
        epa: null,
        daera,
        now,
      }).waterQuality,
    };
    expect(factor(input, "pollution").level).toBe("red");
    expect(rateSwim(input).rating).toBe("red");
  });

  it("Red: a Poor DAERA override worsens a Good or Excellent latest sample (RD-FIX3-09B)", () => {
    const now = new Date("2026-08-12T10:00:00Z");
    for (const sampleIndicator of ["Good", "Excellent"] as const) {
      const daera = buildDaeraBeachSnapshot({
        beachId: "NI-30052",
        site: {
          siteId: 30052,
          name: "Portrush Whiterocks",
          region: "North Coast",
          siteType: "Coastal",
          status: "Confirmed",
          operator: "Causeway Coast and Glens Borough Council",
          profileUrl: null,
          indicator: "Poor",
          sampledAtIso: "2026-08-01T10:00:00.000Z",
          lastEditedAtIso: "2026-08-11T16:00:00.000Z",
          overrideActive: true,
        },
        samples: [
          {
            objectId: 10,
            siteId: 30052,
            sampledAtIso: "2026-08-10T10:00:00.000Z",
            indicator: sampleIndicator,
            eColiCfuPer100ml: 20,
            intestinalEnterococciCfuPer100ml: 10,
            blueGreenAlgaePresent: false,
          },
        ],
        fetchedAtIso: now.toISOString(),
        now,
      });
      expect(daera.indicator).toBe("Poor");
      expect(daera.indicatorSource).toBe("override");
      expect(daera.dataAsOf.sample).toBe("2026-08-01T10:00:00.000Z");
      const wq = waterQualityInputFromDaera(daera);
      expect(wq?.latestResult).toBe("Poor");
      expect(wq?.latestResultAt).toBe("2026-08-01T10:00:00.000Z");
      expect(wq?.restriction).toBeNull();
      const input = {
        ...calmInput(),
        now,
        waterQuality: buildSwimRatingInput({
          beach: portrush,
          forecast: null,
          marine: null,
          epa: null,
          daera,
          now,
        }).waterQuality,
      };
      expect(factor(input, "pollution").level).toBe("red");
      expect(rateSwim(input).rating).toBe("red");
    }
  });

  it("pairs result and sample date from the same record for an old Poor sample and a newer site date (RD-FIX3-09B)", () => {
    const now = new Date("2026-08-12T10:00:00Z");

    // 1. With Good override active: snapshot keeps old Poor sample AND its old date;
    // rating flags pollution Red and waterQualityAge Amber (stale).
    const withOverride = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        siteId: 30052,
        name: "Portrush Whiterocks",
        region: "North Coast",
        siteType: "Coastal",
        status: "Confirmed",
        operator: "Causeway Coast and Glens Borough Council",
        profileUrl: null,
        indicator: "Good",
        sampledAtIso: "2026-08-10T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [
        {
          objectId: 11,
          siteId: 30052,
          sampledAtIso: "2026-06-25T10:00:00.000Z",
          indicator: "Poor",
          eColiCfuPer100ml: 600,
          intestinalEnterococciCfuPer100ml: 250,
          blueGreenAlgaePresent: false,
        },
      ],
      fetchedAtIso: now.toISOString(),
      now,
    });
    expect(withOverride.indicator).toBe("Poor");
    expect(withOverride.dataAsOf.sample).toBe("2026-06-25T10:00:00.000Z");
    expect(withOverride.isStale).toBe(true);
    const wqOverride = waterQualityInputFromDaera(withOverride);
    expect(wqOverride?.latestResult).toBe("Poor");
    expect(wqOverride?.latestResultAt).toBe("2026-06-25T10:00:00.000Z");
    const overrideInput = { ...calmInput(), now, waterQuality: wqOverride };
    expect(factor(overrideInput, "pollution").level).toBe("red");
    expect(factor(overrideInput, "waterQualityAge").level).toBe("amber");
    expect(rateSwim(overrideInput).rating).toBe("red");

    // 2. Without override when the site record is newer than the old Poor sample:
    // both snapshot and rating use the newer site record's result and date together.
    const siteNewerGood = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        siteId: 30052,
        name: "Portrush Whiterocks",
        region: "North Coast",
        siteType: "Coastal",
        status: "Confirmed",
        operator: "Causeway Coast and Glens Borough Council",
        profileUrl: null,
        indicator: "Good",
        sampledAtIso: "2026-08-10T10:00:00.000Z",
        lastEditedAtIso: "2026-08-10T12:00:00.000Z",
        overrideActive: false,
      },
      samples: [
        {
          objectId: 12,
          siteId: 30052,
          sampledAtIso: "2026-06-25T10:00:00.000Z",
          indicator: "Poor",
          eColiCfuPer100ml: 600,
          intestinalEnterococciCfuPer100ml: 250,
          blueGreenAlgaePresent: false,
        },
      ],
      fetchedAtIso: now.toISOString(),
      now,
    });
    expect(siteNewerGood.indicator).toBe("Good");
    expect(siteNewerGood.indicatorSource).toBe("site");
    expect(siteNewerGood.dataAsOf.sample).toBe("2026-08-10T10:00:00.000Z");
    const wqSiteNewerGood = waterQualityInputFromDaera(siteNewerGood);
    expect(wqSiteNewerGood?.latestResult).toBe("Good");
    expect(wqSiteNewerGood?.latestResultAt).toBe("2026-08-10T10:00:00.000Z");
    const siteNewerGoodInput = { ...calmInput(), now, waterQuality: wqSiteNewerGood };
    expect(factor(siteNewerGoodInput, "pollution").level).toBe("ok");
    expect(factor(siteNewerGoodInput, "waterQualityAge").level).toBe("ok");

    // 3. Without override when the site record is newer and Poor while the old sample was Good:
    // rating picks up the newer site Poor result and its date instead of clearing on the old sample.
    const siteNewerPoor = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        siteId: 30052,
        name: "Portrush Whiterocks",
        region: "North Coast",
        siteType: "Coastal",
        status: "Confirmed",
        operator: "Causeway Coast and Glens Borough Council",
        profileUrl: null,
        indicator: "Poor",
        sampledAtIso: "2026-08-10T10:00:00.000Z",
        lastEditedAtIso: "2026-08-10T12:00:00.000Z",
        overrideActive: false,
      },
      samples: [
        {
          objectId: 13,
          siteId: 30052,
          sampledAtIso: "2026-06-25T10:00:00.000Z",
          indicator: "Good",
          eColiCfuPer100ml: 20,
          intestinalEnterococciCfuPer100ml: 10,
          blueGreenAlgaePresent: false,
        },
      ],
      fetchedAtIso: now.toISOString(),
      now,
    });
    expect(siteNewerPoor.indicator).toBe("Poor");
    expect(siteNewerPoor.dataAsOf.sample).toBe("2026-08-10T10:00:00.000Z");
    const wqSiteNewerPoor = waterQualityInputFromDaera(siteNewerPoor);
    expect(wqSiteNewerPoor?.latestResult).toBe("Poor");
    expect(wqSiteNewerPoor?.latestResultAt).toBe("2026-08-10T10:00:00.000Z");
    const siteNewerPoorInput = { ...calmInput(), now, waterQuality: wqSiteNewerPoor };
    expect(factor(siteNewerPoorInput, "pollution").level).toBe("red");
    expect(factor(siteNewerPoorInput, "waterQualityAge").level).toBe("ok");

    // 4. Defensive check: a hand-built override snapshot that tries to mask an old Poor sample
    // with a newer date still keeps both the Poor indicator and the Poor sample's own date.
    const rawMasked = waterQualityInputFromDaera({
      ...withOverride,
      indicator: "Good",
      dataAsOf: {
        ...withOverride.dataAsOf,
        sample: "2026-08-10T10:00:00.000Z",
      },
    });
    expect(rawMasked?.latestResult).toBe("Poor");
    expect(rawMasked?.latestResultAt).toBe("2026-06-25T10:00:00.000Z");

    // 5. Old Poor override + newer Good sample: snapshot and rating both pair the Poor
    // override with the site record's own old sample date (stale), never the Good sample's date (RD-FIX3-09C).
    const oldPoorOverrideOverFreshGood = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        siteId: 30052,
        name: "Portrush Whiterocks",
        region: "North Coast",
        siteType: "Coastal",
        status: "Confirmed",
        operator: "Causeway Coast and Glens Borough Council",
        profileUrl: null,
        indicator: "Poor",
        sampledAtIso: "2026-07-20T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [
        {
          objectId: 14,
          siteId: 30052,
          sampledAtIso: "2026-08-10T10:00:00.000Z",
          indicator: "Good",
          eColiCfuPer100ml: 20,
          intestinalEnterococciCfuPer100ml: 10,
          blueGreenAlgaePresent: false,
        },
      ],
      fetchedAtIso: now.toISOString(),
      now,
    });
    expect(oldPoorOverrideOverFreshGood.indicator).toBe("Poor");
    expect(oldPoorOverrideOverFreshGood.indicatorSource).toBe("override");
    expect(oldPoorOverrideOverFreshGood.dataAsOf.sample).toBe("2026-07-20T10:00:00.000Z");
    expect(oldPoorOverrideOverFreshGood.isStale).toBe(true);
    const wqOldPoorOverride = waterQualityInputFromDaera(oldPoorOverrideOverFreshGood);
    expect(wqOldPoorOverride?.latestResult).toBe("Poor");
    expect(wqOldPoorOverride?.latestResultAt).toBe("2026-07-20T10:00:00.000Z");
    const oldPoorOverrideInput = { ...calmInput(), now, waterQuality: wqOldPoorOverride };
    expect(factor(oldPoorOverrideInput, "pollution").level).toBe("red");
    expect(factor(oldPoorOverrideInput, "waterQualityAge").level).toBe("amber");
    expect(rateSwim(oldPoorOverrideInput).rating).toBe("red");

    // 6. Defensive check: a hand-built override snapshot with a mismatched dataAsOf.sample
    // still pairs with siteSampledAtIso in waterQualityInputFromDaera (RD-FIX3-09C).
    const rawMismatchedOverride = waterQualityInputFromDaera({
      ...oldPoorOverrideOverFreshGood,
      dataAsOf: {
        ...oldPoorOverrideOverFreshGood.dataAsOf,
        sample: "2026-08-10T10:00:00.000Z",
      },
    });
    expect(rawMismatchedOverride?.latestResult).toBe("Poor");
    expect(rawMismatchedOverride?.latestResultAt).toBe("2026-07-20T10:00:00.000Z");
  });

  it("Red: Poor annual classification", () => {
    const input = { ...calmInput(), waterQuality: buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
      forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
      epa: epaSnapshot({ location: { current_annual_water_quality_classification: "Poor" } }),
    }).waterQuality };
    expect(factor(input, "pollution").level).toBe("red");
  });

  it("Red: waves over 1.5 m (1.51 m)", () => {
    expect(factor(withMarine({ wave_height: 1.51 }), "waves").level).toBe("red");
  });

  it("edge: waves of exactly 1.5 m are Amber, not Red", () => {
    const { level, result } = factor(withMarine({ wave_height: 1.5 }), "waves");
    expect(level).toBe("amber");
    expect(result.rating).toBe("amber");
  });

  it("Red: gusts over 40 km/h (40.1 km/h)", () => {
    expect(factor(withForecast({ wind_gusts_10m: 40.1 }), "gusts").level).toBe("red");
  });

  it("edge: gusts of exactly 40 km/h are Amber, not Red", () => {
    const { level, result } = factor(withForecast({ wind_gusts_10m: 40 }), "gusts");
    expect(level).toBe("amber");
    expect(result.rating).toBe("amber");
  });

  it("Red: offshore wind over 20 km/h (20.1 km/h from the land)", () => {
    const landward = (portrush.facingBearing + 180) % 360;
    const { level, result } = factor(
      withForecast({ wind_speed_10m: 20.1, wind_direction_10m: landward }),
      "offshoreWind",
    );
    expect(level).toBe("red");
    expect(result.rating).toBe("red");
  });

  it("edge: offshore wind of exactly 20 km/h is not Red", () => {
    const landward = (portrush.facingBearing + 180) % 360;
    expect(
      factor(withForecast({ wind_speed_10m: 20, wind_direction_10m: landward }), "offshoreWind")
        .level,
    ).toBe("ok");
  });

  it("edge: offshore cone is +/-60 degrees of landward", () => {
    const landward = (portrush.facingBearing + 180) % 360;
    expect(
      factor(withForecast({ wind_speed_10m: 30, wind_direction_10m: (landward + 60) % 360 }), "offshoreWind").level,
    ).toBe("red");
    expect(
      factor(withForecast({ wind_speed_10m: 30, wind_direction_10m: (landward + 61) % 360 }), "offshoreWind").level,
    ).toBe("ok");
  });

  it("onshore wind over 20 km/h is not the offshore Red rule", () => {
    expect(
      factor(withForecast({ wind_speed_10m: 35, wind_direction_10m: portrush.facingBearing }), "offshoreWind").level,
    ).toBe("ok");
  });

  it("Red: thunder forecast in the next 3 hours (WMO 95, 96, 99)", () => {
    for (const code of [95, 96, 99]) {
      const { level, result } = factor(withForecast({ weather_code: code }), "thunder");
      expect(level).toBe("red");
      expect(result.rating).toBe("red");
    }
  });

  it("Red: thunder in the hourly forecast within 3 hours, not only now", () => {
    expect(factor(withForecast({}, 0, 95), "thunder").level).toBe("red");
  });

  it("does not treat one non-thunder code as a clear next-3-hours window", () => {
    const raw = forecastResponse({ weather_code: 3 }, 0, 3);
    // Keep only the current hour coded; blank the rest of the look-ahead.
    const refIso = raw.current!.time!;
    const refMs = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(refIso) ? refIso : `${refIso}Z`);
    raw.hourly!.weather_code = raw.hourly!.time.map((time, index) => {
      const ms = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(time) ? time : `${time}Z`);
      if (ms > refMs && ms <= refMs + 3 * 60 * 60 * 1000) return null;
      return raw.hourly!.weather_code![index];
    });
    const forecast = parseSwimForecastResponse(raw, OUT_OF_SEASON.toISOString());
    const input = buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
      forecast,
      marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
      epa: epaSnapshot(),
      daera: null,
      now: OUT_OF_SEASON,
    });
    expect(input.weather?.next3HoursComplete).toBe(false);
    expect(factor(input, "thunder").level).toBe("unknown");
    expect(rateSwim(input).rating).not.toBe("green");
  });

  it("treats a gap in the three-hour thunder window as incomplete (12, 13, 15 missing 14)", () => {
    const refMs = Date.parse("2026-12-04T12:00:00.000Z");
    const hour = 60 * 60 * 1000;
    const forecast = {
      available: true,
      dataAsOf: new Date(refMs).toISOString(),
      airTempC: 10,
      windSpeedKmh: 10,
      windGustsKmh: 15,
      windDirectionDeg: 0,
      weatherCode: 3,
      rainLast48hMm: 0,
      next3HoursWeatherCodes: [3],
      hourly: [
        {
          timeIso: new Date(refMs).toISOString(),
          timestampMs: refMs,
          airTempC: 10,
          precipitationMm: 0,
          windSpeedKmh: 10,
          windGustsKmh: 15,
          windDirectionDeg: 0,
          weatherCode: 3,
        },
        {
          timeIso: new Date(refMs + hour).toISOString(),
          timestampMs: refMs + hour,
          airTempC: 10,
          precipitationMm: 0,
          windSpeedKmh: 10,
          windGustsKmh: 15,
          windDirectionDeg: 0,
          weatherCode: 3,
        },
        // Missing 14:00 on purpose.
        {
          timeIso: new Date(refMs + 3 * hour).toISOString(),
          timestampMs: refMs + 3 * hour,
          airTempC: 10,
          precipitationMm: 0,
          windSpeedKmh: 10,
          windGustsKmh: 15,
          windDirectionDeg: 0,
          weatherCode: 3,
        },
      ],
    };
    const coverage = next3HoursCoverage(forecast);
    expect(coverage.codedHours).toBe(3);
    expect(coverage.complete).toBe(false);
    const input = buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
      forecast,
      marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
      epa: epaSnapshot(),
      daera: null,
      now: OUT_OF_SEASON,
    });
    expect(input.weather?.next3HoursComplete).toBe(false);
    expect(factor(input, "thunder").level).toBe("unknown");
    expect(rateSwim(input).rating).not.toBe("green");
  });
});

describe("Amber rules", () => {
  it("Amber: heavy rain in the last 48 hours (4.1 mm in one hour)", () => {
    const { level, result } = factor(withForecast({}, 4.1), "rain");
    expect(level).toBe("amber");
    expect(result.rating).toBe("amber");
  });

  it("edge: exactly 4 mm in one hour is not heavy rain", () => {
    expect(factor(withForecast({}, 4), "rain").level).toBe("ok");
  });

  it("does not treat a single calm rain hour as a clear 48-hour history", () => {
    const raw = forecastResponse({}, 0, 3);
    const refIso = raw.current!.time!;
    const refMs = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(refIso) ? refIso : `${refIso}Z`);
    let keptOne = false;
    raw.hourly!.precipitation = raw.hourly!.time.map((time) => {
      const ms = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(time) ? time : `${time}Z`);
      if (ms > refMs - 48 * 60 * 60 * 1000 && ms <= refMs) {
        if (!keptOne) {
          keptOne = true;
          return 0;
        }
        return null;
      }
      return 0;
    });
    const forecast = parseSwimForecastResponse(raw, OUT_OF_SEASON.toISOString());
    const input = buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
      forecast,
      marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
      epa: epaSnapshot(),
      daera: null,
      now: OUT_OF_SEASON,
    });
    expect(input.weather?.rainHistoryComplete).toBe(false);
    expect(input.weather?.maxHourlyRainLast48hMm).toBe(0);
    expect(factor(input, "rain").level).toBe("unknown");
    expect(rateSwim(input).rating).not.toBe("green");
  });

  it("does not let duplicate rain hours conceal a missing hour", () => {
    const refMs = Date.parse("2026-12-04T12:00:00.000Z");
    const hour = 60 * 60 * 1000;
    const mk = (offsetHours: number, precipitationMm: number) => ({
      timeIso: new Date(refMs - offsetHours * hour).toISOString(),
      timestampMs: refMs - offsetHours * hour,
      airTempC: 10,
      precipitationMm,
      windSpeedKmh: 10,
      windGustsKmh: 15,
      windDirectionDeg: 0,
      weatherCode: 3,
    });
    // 48 duplicate readings of the same hour would previously look "complete".
    const hourly = Array.from({ length: 48 }, () => mk(1, 0));
    const forecast = {
      available: true,
      dataAsOf: new Date(refMs).toISOString(),
      airTempC: 10,
      windSpeedKmh: 10,
      windGustsKmh: 15,
      windDirectionDeg: 0,
      weatherCode: 3,
      rainLast48hMm: 0,
      next3HoursWeatherCodes: [3],
      hourly,
    };
    const coverage = rainHistoryCoverage(forecast);
    expect(coverage.hourCount).toBe(1);
    expect(coverage.complete).toBe(false);
    const input = buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
      forecast,
      marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
      epa: epaSnapshot(),
      daera: null,
      now: OUT_OF_SEASON,
    });
    expect(input.weather?.rainHistoryComplete).toBe(false);
    expect(factor(input, "rain").level).toBe("unknown");
    expect(rateSwim(input).rating).not.toBe("green");
  });

  it("still flags Amber when heavy rain appears in an incomplete history", () => {
    const raw = forecastResponse({}, 0, 3);
    const refIso = raw.current!.time!;
    const refMs = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(refIso) ? refIso : `${refIso}Z`);
    let keptHeavy = false;
    raw.hourly!.precipitation = raw.hourly!.time.map((time) => {
      const ms = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(time) ? time : `${time}Z`);
      if (ms > refMs - 48 * 60 * 60 * 1000 && ms <= refMs) {
        if (!keptHeavy) {
          keptHeavy = true;
          return 5;
        }
        return null;
      }
      return 0;
    });
    const forecast = parseSwimForecastResponse(raw, OUT_OF_SEASON.toISOString());
    const input = buildSwimRatingInput({
      beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
      forecast,
      marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
      epa: epaSnapshot(),
      daera: null,
      now: OUT_OF_SEASON,
    });
    expect(input.weather?.rainHistoryComplete).toBe(false);
    expect(factor(input, "rain").level).toBe("amber");
    expect(rateSwim(input).rating).toBe("amber");
  });

  it("Amber: waves 0.8 to 1.5 m (1.0 m)", () => {
    expect(factor(withMarine({ wave_height: 1.0 }), "waves").level).toBe("amber");
  });

  it("edge: waves of exactly 0.8 m are Amber, 0.79 m are not", () => {
    expect(factor(withMarine({ wave_height: 0.8 }), "waves").level).toBe("amber");
    expect(factor(withMarine({ wave_height: 0.79 }), "waves").level).toBe("ok");
  });

  it("Amber: water under 10 C (9.9 C)", () => {
    const { level, result } = factor(withMarine({ sea_surface_temperature: 9.9 }), "waterTemp");
    expect(level).toBe("amber");
    expect(result.rating).toBe("amber");
  });

  it("edge: water of exactly 10 C is not Amber", () => {
    expect(factor(withMarine({ sea_surface_temperature: 10 }), "waterTemp").level).toBe("ok");
  });

  it("Amber: gusts 25 to 40 km/h (30 km/h)", () => {
    expect(factor(withForecast({ wind_gusts_10m: 30 }), "gusts").level).toBe("amber");
  });

  it("edge: gusts of exactly 25 km/h are Amber, 24.9 km/h are not", () => {
    expect(factor(withForecast({ wind_gusts_10m: 25 }), "gusts").level).toBe("amber");
    expect(factor(withForecast({ wind_gusts_10m: 24.9 }), "gusts").level).toBe("ok");
  });

  describe("Amber: no water quality result in the last 14 days during the bathing season", () => {
    const inSeason = new Date("2026-07-20T12:00:00Z");
    const wqInput = (measurementDate: string) => ({
      ...calmInput(),
      now: inSeason,
      waterQuality: buildSwimRatingInput({
        beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
        forecast: null, marine: null, daera: null, now: inSeason,
        epa: epaSnapshot({ measurementDate, now: inSeason }),
      }).waterQuality,
    });

    it("15 days old in season is Amber", () => {
      const { level, result } = factor(wqInput("2026-07-05"), "waterQualityAge");
      expect(level).toBe("amber");
      expect(result.rating).toBe("amber");
    });

    it("edge: exactly 14 days old still counts as recent", () => {
      expect(factor(wqInput("2026-07-06T12:00:00"), "waterQualityAge").level).toBe("ok");
    });

    it("no result at all in season is Amber", () => {
      const input = calmInput({
        now: inSeason,
        waterQuality: { activeAlerts: [], restriction: null, latestResult: null, annualClassification: null, latestResultAt: null },
      });
      expect(factor(input, "waterQualityAge").level).toBe("amber");
    });

    it("out of season the rule does not apply", () => {
      expect(factor({ ...wqInput("2026-07-05"), now: OUT_OF_SEASON }, "waterQualityAge").level).toBe(
        "not_applicable",
      );
    });

    it("DAERA samples use the same rule", () => {
      const daera = daeraSnapshotFor(portrush, inSeason);
      const stale = {
        ...daera,
        indicator: "Excellent",
        latestSample: daera.latestSample
          ? { ...daera.latestSample, sampledAtIso: "2026-07-01T09:00:00.000Z" }
          : null,
        dataAsOf: { ...daera.dataAsOf, sample: "2026-07-01T09:00:00.000Z" },
      };
      const input = {
        ...calmInput(),
        now: inSeason,
        waterQuality: buildSwimRatingInput({
          beach: portrush, forecast: null, marine: null, epa: null, now: inSeason, daera: stale,
        }).waterQuality,
      };
      expect(factor(input, "waterQualityAge").level).toBe("amber");
    });

    it("bathing season runs 1 June to 15 September", () => {
      expect(isInBathingSeason(new Date("2026-05-31T23:59:00Z"))).toBe(false);
      expect(isInBathingSeason(new Date("2026-06-01T00:00:00Z"))).toBe(true);
      expect(isInBathingSeason(new Date("2026-09-15T23:59:00Z"))).toBe(true);
      expect(isInBathingSeason(new Date("2026-09-16T00:00:00Z"))).toBe(false);
    });
  });
});

describe("an active EPA alert always gives Red, whatever the weather", () => {
  const alertWq = buildSwimRatingInput({
    beach: { authority: "EPA", facingBearing: 0, marineCoverage: true },
    forecast: null, marine: null, daera: null, now: OUT_OF_SEASON,
    epa: epaSnapshot({ alerts: [activeAlert] }),
  }).waterQuality;

  it.each([
    ["perfect calm weather", calmInput()],
    ["every weather source down", calmInput({ marine: null, weather: null })],
    ["already Amber weather", withForecast({ wind_gusts_10m: 30 })],
    ["inland lake with no marine model", calmInput({ marine: { covered: false, waveHeightM: null, waterTempC: null } })],
  ])("%s", (_name, base) => {
    const result = rateSwim({ ...base, waterQuality: alertWq });
    expect(result.rating).toBe("red");
    expect(result.reasons[0].key).toBe("pollution");
  });
});

describe("a source that is down shows Unknown and never a false Green", () => {
  it("weather source down", () => {
    const result = rateSwim(calmInput({ weather: null }));
    expect(result.rating).toBe("unknown");
    for (const key of ["gusts", "offshoreWind", "thunder", "rain"] as const) {
      expect(result.factors.find((f) => f.key === key)?.level).toBe("unknown");
    }
  });

  it("marine source down", () => {
    const result = rateSwim(calmInput({ marine: null }));
    expect(result.rating).toBe("unknown");
    expect(result.factors.find((f) => f.key === "waves")?.level).toBe("unknown");
    expect(result.factors.find((f) => f.key === "waterTemp")?.level).toBe("unknown");
  });

  it("water quality source down", () => {
    const result = rateSwim(calmInput({ waterQuality: null }));
    expect(result.rating).toBe("unknown");
    expect(result.factors.find((f) => f.key === "pollution")?.level).toBe("unknown");
  });

  it("a single missing reading inside a working source", () => {
    const noWaves = marineResponse({ wave_height: null });
    noWaves.hourly!.wave_height = noWaves.hourly!.time.map(() => null);
    const marine = parseMarineResponse(noWaves, OUT_OF_SEASON.toISOString());
    expect(marine.available).toBe(true);
    expect(
      rateSwim({ ...calmInput(), marine: { covered: true, waveHeightM: marine.waveHeightM, waterTempC: 12 } })
        .rating,
    ).toBe("unknown");
    const noDir = forecastResponse({ wind_direction_10m: null });
    noDir.hourly!.wind_direction_10m = noDir.hourly!.time.map(() => null);
    const forecast = parseSwimForecastResponse(noDir, OUT_OF_SEASON.toISOString());
    expect(forecast.available).toBe(true);
    expect(
      rateSwim(
        buildSwimRatingInput({
          beach: { authority: "EPA", facingBearing: portrush.facingBearing, marineCoverage: true },
          forecast,
          marine: parseMarineResponse(marineResponse(), OUT_OF_SEASON.toISOString()),
          epa: epaSnapshot(),
          daera: null,
          now: OUT_OF_SEASON,
        }),
      ).rating,
    ).toBe("unknown");
  });

  it("inland lakes have no wave or water temperature model, so never Green", () => {
    const result = rateSwim(calmInput({ marine: { covered: false, waveHeightM: null, waterTempC: null } }));
    expect(result.rating).toBe("unknown");
  });

  it("an Amber rule still shows Amber with unknown factors listed as reasons", () => {
    const result = rateSwim({ ...withForecast({ wind_gusts_10m: 30 }), marine: null });
    expect(result.rating).toBe("amber");
    expect(result.incomplete).toBe(true);
    expect(result.reasons.map((r) => r.level)).toEqual(["amber", "unknown", "unknown"]);
  });

  it("no combination of missing sources yields Green", () => {
    const base = calmInput();
    const options = [
      { waterQuality: null },
      { marine: null },
      { weather: null },
    ];
    for (let mask = 1; mask < 8; mask++) {
      const overrides = Object.assign({}, ...options.filter((_, i) => mask & (1 << i)));
      expect(rateSwim({ ...base, ...overrides }).rating).not.toBe("green");
    }
  });

  it("rateBeachConditions with every source null is Unknown", () => {
    const beach = getAllBeaches()[0];
    expect(
      rateBeachConditions(beach, { marine: null, forecast: null, epa: null, daera: null }).rating,
    ).toBe("unknown");
  });
});

describe("near me: closest 5 beaches", () => {
  it("returns 5 beaches nearest first from the seed file", () => {
    // Carrickfergus
    const result = nearestBeaches(getAllBeaches(), 54.7158, -5.8058, 5);
    expect(result).toHaveLength(5);
    for (let i = 1; i < result.length; i++) {
      expect(result[i].distanceKm).toBeGreaterThanOrEqual(result[i - 1].distanceKm);
    }
    expect(result.every((r) => r.beach.jurisdiction === "NI")).toBe(true);
  });

  it("finds Irish beaches for a Dublin location", () => {
    const result = nearestBeaches(getAllBeaches(), 53.3498, -6.2603, 5);
    expect(result.every((r) => r.beach.authority === "EPA")).toBe(true);
    expect(result[0].distanceKm).toBeLessThan(20);
  });

  it("returns nothing for an invalid location", () => {
    expect(nearestBeaches(getAllBeaches(), Number.NaN, 0)).toEqual([]);
  });
});

describe("safety footer", () => {
  const VERBATIM =
    "This is a guide, not a safety service. Always follow lifeguard flags and local signs. In an emergency call 999 or 112 and ask for the Coastguard.";

  it("matches the brief word for word", () => {
    expect(SWIM_SAFETY_FOOTER_TEXT).toBe(VERBATIM);
  });

  it("is rendered by every Swim page", () => {
    const root = path.resolve(__dirname, "../../../app/(site)/swim");
    const pages = [path.join(root, "page.tsx"), path.join(root, "[slug]/page.tsx")];
    for (const file of pages) {
      const src = fs.readFileSync(file, "utf8");
      expect(src).toContain("<SwimDataFooter />");
    }
    const footer = fs.readFileSync(
      path.resolve(__dirname, "../../../components/swim/SwimDataFooter.tsx"),
      "utf8",
    );
    expect(footer).toContain("{SWIM_SAFETY_FOOTER_TEXT}");
  });

  it("indexes /swim (Ryan decision 7 Dec 2026 15:35 UK)", () => {
    const directory = fs.readFileSync(
      path.resolve(__dirname, "../../../app/(site)/swim/page.tsx"),
      "utf8",
    );
    expect(directory).not.toMatch(/robots:\s*\{\s*index:\s*false/);
    const detail = fs.readFileSync(
      path.resolve(__dirname, "../../../app/(site)/swim/[slug]/page.tsx"),
      "utf8",
    );
    // Beach pages use createPageMetadata with no noindex. The not-found branch may stay noindex.
    expect(detail).toContain("return createPageMetadata({");
    expect(detail).not.toMatch(/createPageMetadata\([\s\S]*robots:\s*\{\s*index:\s*false/);
    const routes = fs.readFileSync(path.resolve(__dirname, "../../site-routes.ts"), "utf8");
    expect(routes).toContain('path: "/swim"');
  });
});

function daeraSnapshotFor(beach: SwimBeach, now: Date) {
  const sites = parseDaeraMonitoringPointsResponse(
    daeraMonitoringPointsFixture as unknown as DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>,
  );
  const site = sites.find((s) => s.siteId === beach.daeraSiteId) ?? sites[0];
  const samples = parseDaeraSampleResultsResponse(
    daeraSampleResultsFixture as unknown as DaeraArcGisQueryResponse<DaeraSampleResultRaw>,
  );
  return buildDaeraBeachSnapshot({
    beachId: beach.id,
    site,
    samples,
    fetchedAtIso: now.toISOString(),
    now,
  });
}
