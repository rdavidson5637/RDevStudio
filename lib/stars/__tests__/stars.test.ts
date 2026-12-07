import { describe, expect, it } from "vitest";
import forecastFixture from "../__fixtures__/open-meteo-forecast-belfast.json";
import geocodingFixture from "../__fixtures__/open-meteo-geocoding-belfast.json";
import { getMoonInfo, getMoonPhaseName, getTwilightInfo } from "../astronomy";
import {
  DARK_SITES,
  OM_DARK_SKY_PARK,
  getDarkSitesWithDistance,
  haversineKm,
} from "../dark-sites";
import {
  buildForecastUrl,
  buildGeocodingUrl,
  computeEffectiveCloud,
  forecastForLocation,
  parseForecastResponse,
  parseGeocodingResponse,
} from "../open-meteo";
import { LIGHT_POLLUTION_POINTS, scoreStargazingNight } from "../scoring";
import { loadSavedLocation, saveLocation } from "../storage";
import type { OpenMeteoForecastResponse, StarLocation } from "../types";

const BELFAST = { lat: 54.5973, lon: -5.9301 };

function makeUniformForecast(
  startDateIso: string,
  hours: number,
  cloud: { total: number; low: number; mid: number; high: number },
): OpenMeteoForecastResponse {
  const startMs = Date.parse(startDateIso);
  const time: string[] = [];
  const cloud_cover: number[] = [];
  const cloud_cover_low: number[] = [];
  const cloud_cover_mid: number[] = [];
  const cloud_cover_high: number[] = [];

  for (let i = 0; i < hours; i++) {
    const dt = new Date(startMs + i * 3600_000);
    time.push(dt.toISOString().slice(0, 16));
    cloud_cover.push(cloud.total);
    cloud_cover_low.push(cloud.low);
    cloud_cover_mid.push(cloud.mid);
    cloud_cover_high.push(cloud.high);
  }

  return {
    latitude: BELFAST.lat,
    longitude: BELFAST.lon,
    utc_offset_seconds: 0,
    timezone: "GMT",
    hourly: {
      time,
      cloud_cover,
      cloud_cover_low,
      cloud_cover_mid,
      cloud_cover_high,
    },
  };
}

describe("STARS-01 acceptance tests", () => {
  it("gives No when cloud is 100% all night", () => {
    // 2026-01-18 is a New Moon in winter (long dark night)
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 100,
      low: 100,
      mid: 100,
      high: 100,
    });

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.isTooLight).toBe(false);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
    expect(result.breakdown.cloud).toBe(0);
  });

  it("forces No when cloud stays above 80% all night regardless of numeric score", () => {
    // New moon (20) + dark site (20) + winter darkness (10) + 85% cloud (~7 pts) = ~57 pts
    // Without the >80% all-night rule this would be Maybe; the rule must force No.
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 85,
      low: 85,
      mid: 0,
      high: 0,
    });

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.score).not.toBeNull();
    expect(result.score as number).toBeGreaterThanOrEqual(45);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
  });

  it("gives Yes with 90+ for clear sky, new moon, dark site", () => {
    // 2026-01-18 19:52 UTC is a published New Moon
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 0,
      low: 0,
      mid: 0,
      high: 0,
    });

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.isTooLight).toBe(false);
    expect(result.cloudOverride).toBe(false);
    expect(result.verdict).toBe("Yes");
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.breakdown.cloud).toBe(50);
    expect(result.breakdown.moon).toBeGreaterThanOrEqual(19);
    expect(result.breakdown.lightPollution).toBe(20);
    expect(result.breakdown.darkness).toBe(10);
  });

  it("matches published moon phases for 3+ known dates", () => {
    // Published USNO / Timeanddate UTC primary phase instants:
    // 1. Full Moon:     2025-01-13 22:27 UTC
    // 2. New Moon:      2025-01-29 12:36 UTC
    // 3. First Quarter: 2025-02-05 08:02 UTC
    // 4. Last Quarter:  2025-02-20 17:32 UTC
    const cases = [
      {
        iso: "2025-01-13T22:27:00Z",
        expectedName: "Full Moon",
        minIllum: 0.98,
        maxIllum: 1.0,
      },
      {
        iso: "2025-01-29T12:36:00Z",
        expectedName: "New Moon",
        minIllum: 0.0,
        maxIllum: 0.02,
      },
      {
        iso: "2025-02-05T08:02:00Z",
        expectedName: "First Quarter",
        minIllum: 0.48,
        maxIllum: 0.52,
      },
      {
        iso: "2025-02-20T17:32:00Z",
        expectedName: "Last Quarter",
        minIllum: 0.48,
        maxIllum: 0.52,
      },
    ] as const;

    for (const item of cases) {
      const moon = getMoonInfo(new Date(item.iso), BELFAST.lat, BELFAST.lon);
      expect(moon.phaseName, item.iso).toBe(item.expectedName);
      expect(moon.illuminationFraction, item.iso).toBeGreaterThanOrEqual(item.minIllum);
      expect(moon.illuminationFraction, item.iso).toBeLessThanOrEqual(item.maxIllum);
    }
  });

  it("shows midsummer too light message for a late-June date in Belfast", () => {
    const forecast = makeUniformForecast("2026-06-21T00:00:00Z", 48, {
      total: 0,
      low: 0,
      mid: 0,
      high: 0,
    });

    for (const dateIso of ["2026-06-21T12:00:00Z", "2026-06-25T12:00:00Z"]) {
      const result = scoreStargazingNight({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        lightPollution: "dark_site",
        forecast,
        referenceDate: new Date(dateIso),
      });

      expect(result.isTooLight, dateIso).toBe(true);
      expect(result.verdict, dateIso).toBe("Too light");
      expect(result.score, dateIso).toBeNull();
      expect(result.headline.toLowerCase(), dateIso).toContain("too light this time of year");
    }
  });
});

describe("Verdict thresholds and scoring breakdown", () => {
  it("returns Maybe for a mid-range score (45-69) without cloud override", () => {
    // Clear-ish 50% cloud (25 pts) + full moon up (~0-5 pts) + town (10 pts) + darkness (10 pts)
    // Using 40% low cloud -> 30 cloud pts + city (4) + full moon (2026-01-03) up all night (~0) + darkness (10) = 44 (No)
    // Using 35% low cloud -> 33 cloud pts + town (10) + full moon (0) + darkness (10) = 53 (Maybe)
    const forecast = makeUniformForecast("2026-01-03T00:00:00Z", 48, {
      total: 35,
      low: 35,
      mid: 0,
      high: 0,
    });

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "town",
      forecast,
      referenceDate: new Date("2026-01-03T12:00:00Z"),
    });

    expect(result.cloudOverride).toBe(false);
    expect(result.score).not.toBeNull();
    expect(result.score as number).toBeGreaterThanOrEqual(45);
    expect(result.score as number).toBeLessThanOrEqual(69);
    expect(result.verdict).toBe("Maybe");
  });

  it("returns No for a score under 45 without cloud override", () => {
    // 65% low cloud (18 pts) + full moon up (0 pts) + city (4 pts) + darkness (10 pts) = 32 (No)
    const forecast = makeUniformForecast("2026-01-03T00:00:00Z", 48, {
      total: 65,
      low: 65,
      mid: 0,
      high: 0,
    });

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      forecast,
      referenceDate: new Date("2026-01-03T12:00:00Z"),
    });

    expect(result.cloudOverride).toBe(false);
    expect(result.score).not.toBeNull();
    expect(result.score as number).toBeLessThan(45);
    expect(result.verdict).toBe("No");
  });

  it("scores light pollution monotonically across city, town, countryside, dark site", () => {
    expect(LIGHT_POLLUTION_POINTS.city).toBeLessThan(LIGHT_POLLUTION_POINTS.town);
    expect(LIGHT_POLLUTION_POINTS.town).toBeLessThan(LIGHT_POLLUTION_POINTS.countryside);
    expect(LIGHT_POLLUTION_POINTS.countryside).toBeLessThan(LIGHT_POLLUTION_POINTS.dark_site);
    expect(LIGHT_POLLUTION_POINTS.dark_site).toBe(20);
  });

  it("penalises low cloud more than thin high cloud of the same percentage", () => {
    const lowOnly = computeEffectiveCloud(60, 0, 0, 60);
    const highOnly = computeEffectiveCloud(0, 0, 60, 60);
    expect(lowOnly).toBeGreaterThan(highOnly);
    expect(computeEffectiveCloud(0, 0, 0, 0)).toBe(0);
    expect(computeEffectiveCloud(100, 100, 100, 100)).toBe(100);
  });
});

describe("Real Open-Meteo fixtures", () => {
  it("parses and scores the saved real Belfast Open-Meteo forecast fixture", () => {
    const parsed = parseForecastResponse(forecastFixture as OpenMeteoForecastResponse);
    expect(parsed.length).toBe(48);
    expect(parsed[0].timeIso).toBe("2026-12-04T00:00:00.000Z");

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      forecast: forecastFixture as OpenMeteoForecastResponse,
      referenceDate: new Date("2026-12-04T16:50:00Z"),
    });

    // Real Belfast forecast on 2026-12-04 night has 85-100% cloud cover all night
    expect(result.isTooLight).toBe(false);
    expect(result.hourly.length).toBeGreaterThanOrEqual(12);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
    expect(result.twilight.darkHours).toBeGreaterThan(12);

    expect(result.forecastComplete).toBe(true);
    expect(result.missingDarkHours).toBe(0);

    // The fixture stops at 2026-12-05 23:00 UTC, so the 5 -> 6 Dec night is only
    // part covered (the clear evening hours). A part night must not get a verdict.
    const nextEvening = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      forecast: forecastFixture as OpenMeteoForecastResponse,
      referenceDate: new Date("2026-12-05T12:00:00Z"),
    });
    expect(nextEvening.forecastComplete).toBe(false);
    expect(nextEvening.missingDarkHours).toBeGreaterThan(0);
    expect(nextEvening.verdict).toBe("Not enough data");
    expect(nextEvening.score).toBeNull();
    expect(nextEvening.cloudOverride).toBe(false);
    expect(nextEvening.bestWindow).toBeNull();
  });

  it("does not score a night in progress from the hours after midnight only", () => {
    // Same real fixture with 4 Dec removed, which is what a request starting on the
    // current UTC date returns after midnight: the 4 Dec evening hours are gone.
    const full = forecastFixture as OpenMeteoForecastResponse;
    const keep = full.hourly.time.map((t) => t >= "2026-12-05T00:00");
    const pick = <T,>(values: T[]) => values.filter((_, i) => keep[i]);
    const fromMidnight: OpenMeteoForecastResponse = {
      ...full,
      hourly: {
        time: pick(full.hourly.time),
        cloud_cover: pick(full.hourly.cloud_cover),
        cloud_cover_low: pick(full.hourly.cloud_cover_low),
        cloud_cover_mid: pick(full.hourly.cloud_cover_mid),
        cloud_cover_high: pick(full.hourly.cloud_cover_high),
      },
    };
    const referenceDate = new Date("2026-12-05T02:00:00Z");

    const partial = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      forecast: fromMidnight,
      referenceDate,
    });
    expect(partial.forecastComplete).toBe(false);
    expect(partial.cloudOverride).toBe(false);
    expect(partial.verdict).toBe("Not enough data");
    expect(partial.score).toBeNull();
    expect(partial.summary).not.toContain("80%");

    // With the previous evening included the same night scores in full.
    const whole = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      forecast: full,
      referenceDate,
    });
    expect(whole.forecastComplete).toBe(true);
    expect(whole.cloudOverride).toBe(true);
    expect(whole.verdict).toBe("No");
  });

  it("treats missing or null cloud values as no data, not clear sky", () => {
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 100,
      low: 100,
      mid: 100,
      high: 100,
    });
    // Null out 2026-01-18 18:00 to 23:00 (indexes 18..23). Dark starts after 18:00 at
    // the park in January, so 19:00 to 23:00 are the 5 dark hours this removes.
    for (let i = 18; i <= 23; i++) {
      forecast.hourly.cloud_cover[i] = null;
      forecast.hourly.cloud_cover_low[i] = null;
      forecast.hourly.cloud_cover_mid[i] = null;
      forecast.hourly.cloud_cover_high[i] = null;
    }
    // Drop one value off the end of the low cloud array entirely.
    forecast.hourly.cloud_cover_low.length = 47;

    const parsed = parseForecastResponse(forecast);
    expect(parsed.length).toBe(48 - 6 - 1);
    expect(parsed.some((p) => p.timeIso.startsWith("2026-01-18T20"))).toBe(false);
    expect(parsed.every((p) => p.effective === 100)).toBe(true);

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });
    expect(result.forecastComplete).toBe(false);
    expect(result.missingDarkHours).toBe(5);
    expect(result.verdict).toBe("Not enough data");
    expect(result.score).toBeNull();
    expect(result.hourly.every((h) => h.cloudTotal === 100)).toBe(true);
  });

  it("does not trigger cloud override when clear breaks appear during the night", () => {
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 100,
      low: 100,
      mid: 100,
      high: 100,
    });
    // Clear the sky from 00:00 to 05:00 on 2026-01-19 (hours 24..29)
    for (let i = 24; i <= 29; i++) {
      forecast.hourly.cloud_cover[i] = 0;
      forecast.hourly.cloud_cover_low[i] = 0;
      forecast.hourly.cloud_cover_mid[i] = 0;
      forecast.hourly.cloud_cover_high[i] = 0;
    }

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.cloudOverride).toBe(false);
    expect(result.score).not.toBeNull();
    expect(result.score as number).toBeGreaterThanOrEqual(65);
  });

  it("parses the saved real Open-Meteo geocoding fixture for Belfast", () => {
    const places = parseGeocodingResponse(geocodingFixture);
    expect(places.length).toBeGreaterThan(0);
    expect(places[0].name).toBe("Belfast");
    expect(places[0].region).toContain("Northern Ireland");
    expect(places[0].lat).toBeCloseTo(54.597, 2);
    expect(places[0].lon).toBeCloseTo(-5.925, 2);
    expect(places[0].suggestedLightPollution).toBe("city");
  });

  it("builds valid Open-Meteo API URLs", () => {
    const forecastUrl = buildForecastUrl(54.5973, -5.9301);
    expect(forecastUrl).toContain("https://api.open-meteo.com/v1/forecast");
    expect(forecastUrl).toContain("cloud_cover_low");
    expect(forecastUrl).toContain("cloud_cover_mid");
    expect(forecastUrl).toContain("cloud_cover_high");

    // Includes the previous UTC day so a night in progress after midnight keeps its evening.
    expect(new URL(forecastUrl).searchParams.get("past_days")).toBe("1");

    const geoUrl = buildGeocodingUrl("Omagh");
    expect(geoUrl).toContain("https://geocoding-api.open-meteo.com/v1/search");
    expect(geoUrl).toContain("name=Omagh");
  });
});

describe("Short-night fallback (dark window between two forecast hours)", () => {
  // Belfast, night of 7 to 8 June 2026: dark from about 00:06 to 00:38 UTC on 8 June,
  // so no whole forecast hour falls inside the dark window. Inline data, no live calls.
  const SHORT_NIGHT_REF = new Date("2026-06-07T12:00:00Z");
  const MIDNIGHT_INDEX = 24; // 2026-06-08T00:00 UTC
  const ONE_AM_INDEX = 25; // 2026-06-08T01:00 UTC
  const MIDNIGHT_MS = Date.parse("2026-06-08T00:00:00Z");
  const ONE_AM_MS = Date.parse("2026-06-08T01:00:00Z");

  function overcastJuneForecast(): OpenMeteoForecastResponse {
    return makeUniformForecast("2026-06-07T00:00:00Z", 48, {
      total: 100,
      low: 100,
      mid: 100,
      high: 100,
    });
  }

  function nullHour(forecast: OpenMeteoForecastResponse, index: number) {
    forecast.hourly.cloud_cover[index] = null;
    forecast.hourly.cloud_cover_low[index] = null;
    forecast.hourly.cloud_cover_mid[index] = null;
    forecast.hourly.cloud_cover_high[index] = null;
  }

  function scoreShortNight(forecast: OpenMeteoForecastResponse) {
    return scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "town",
      forecast,
      referenceDate: SHORT_NIGHT_REF,
    });
  }

  function expectIncompleteWithNoCloudClaim(result: ReturnType<typeof scoreShortNight>) {
    expect(result.isTooLight).toBe(false);
    expect(result.forecastComplete).toBe(false);
    expect(result.verdict).toBe("Not enough data");
    expect(result.score).toBeNull();
    expect(result.cloudOverride).toBe(false);
    expect(result.cloudInterpolated).toBe(false);
    expect(result.avgTotalCloud).toBeNull();
    expect(result.summary).not.toContain("80%");
    expect(result.summary.toLowerCase()).not.toContain("cloud stays");
    expect(result.hourly).toHaveLength(0);
    expect(result.bestWindow).toBeNull();
  }

  it("has a dark window of about 00:06 to 00:38 UTC with no whole hour inside it", () => {
    const twilight = getTwilightInfo(SHORT_NIGHT_REF, BELFAST.lat, BELFAST.lon);
    expect(twilight.isTooLight).toBe(false);
    expect(twilight.darkStart!.getTime()).toBeGreaterThan(MIDNIGHT_MS);
    expect(twilight.darkEnd!.getTime()).toBeLessThan(ONE_AM_MS);
    expect(twilight.darkStart!.toISOString().slice(11, 16)).toBe("00:06");
    expect(twilight.darkEnd!.toISOString().slice(11, 16)).toBe("00:38");
  });

  it("is incomplete, with no all-night cloud claim, when 00:00 is null and 01:00 is 100%", () => {
    const forecast = overcastJuneForecast();
    nullHour(forecast, MIDNIGHT_INDEX);

    const result = scoreShortNight(forecast);
    expectIncompleteWithNoCloudClaim(result);
    expect(result.missingDarkHours).toBe(1);
    expect(result.hourly.some((h) => h.timestampMs === ONE_AM_MS)).toBe(false);
  });

  it("is incomplete when 01:00 is null and 00:00 is present", () => {
    const forecast = overcastJuneForecast();
    nullHour(forecast, ONE_AM_INDEX);

    const result = scoreShortNight(forecast);
    expectIncompleteWithNoCloudClaim(result);
    expect(result.missingDarkHours).toBe(1);
    expect(result.hourly.some((h) => h.timestampMs === MIDNIGHT_MS)).toBe(false);
  });

  it("is incomplete when both bracketing hours are null, even with data further away", () => {
    const forecast = overcastJuneForecast();
    nullHour(forecast, MIDNIGHT_INDEX);
    nullHour(forecast, ONE_AM_INDEX);

    const result = scoreShortNight(forecast);
    expectIncompleteWithNoCloudClaim(result);
    expect(result.missingDarkHours).toBe(2);
  });

  it("interpolates between both bracketing hours when both are present and says so", () => {
    const result = scoreShortNight(overcastJuneForecast());
    const twilight = result.twilight;

    expect(result.forecastComplete).toBe(true);
    expect(result.cloudInterpolated).toBe(true);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
    expect(result.summary.toLowerCase()).toContain("interpolated");
    expect(result.hourly).toHaveLength(1);
    const [point] = result.hourly;
    expect(point.timestampMs).toBeGreaterThanOrEqual(twilight.darkStart!.getTime());
    expect(point.timestampMs).toBeLessThanOrEqual(twilight.darkEnd!.getTime());
    expect(point.cloudTotal).toBe(100);
  });

  it("weights the interpolation by where the dark window sits between the two hours", () => {
    const forecast = overcastJuneForecast();
    for (const key of ["cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"] as const) {
      forecast.hourly[key][MIDNIGHT_INDEX] = 0;
      forecast.hourly[key][ONE_AM_INDEX] = 100;
    }

    const result = scoreShortNight(forecast);
    const darkStartMs = result.twilight.darkStart!.getTime();
    const darkEndMs = result.twilight.darkEnd!.getTime();
    const expected = (((darkStartMs + darkEndMs) / 2 - MIDNIGHT_MS) / (ONE_AM_MS - MIDNIGHT_MS)) * 100;

    expect(result.forecastComplete).toBe(true);
    expect(result.cloudInterpolated).toBe(true);
    expect(result.cloudOverride).toBe(false);
    expect(result.hourly).toHaveLength(1);
    expect(result.hourly[0].cloudTotal).toBeCloseTo(expected, 6);
    expect(result.hourly[0].cloudTotal).toBeGreaterThan(30);
    expect(result.hourly[0].cloudTotal).toBeLessThan(45);
  });

  function setBracketingHours(
    forecast: OpenMeteoForecastResponse,
    midnightPercent: number,
    oneAmPercent: number,
  ) {
    // Total cloud only, layers zero, so effective cloud equals total cloud and
    // the test pins the reviewer's readings exactly.
    forecast.hourly.cloud_cover[MIDNIGHT_INDEX] = midnightPercent;
    forecast.hourly.cloud_cover[ONE_AM_INDEX] = oneAmPercent;
    for (const key of ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"] as const) {
      forecast.hourly[key][MIDNIGHT_INDEX] = 0;
      forecast.hourly[key][ONE_AM_INDEX] = 0;
    }
  }

  function cloudAt(ms: number, midnightPercent: number, oneAmPercent: number) {
    return midnightPercent + (oneAmPercent - midnightPercent) * ((ms - MIDNIGHT_MS) / (ONE_AM_MS - MIDNIGHT_MS));
  }

  it("makes no all-night claim when the average is above 80% but dark start is not (70% to 100%)", () => {
    const forecast = overcastJuneForecast();
    setBracketingHours(forecast, 70, 100);

    const result = scoreShortNight(forecast);
    const darkStartMs = result.twilight.darkStart!.getTime();
    const darkEndMs = result.twilight.darkEnd!.getTime();

    // The reviewer's case: averaged reading above 80%, value at dark start about 73%.
    expect(result.hourly[0].cloudTotal).toBeGreaterThan(80);
    expect(result.hourly[0].cloudEffective).toBeGreaterThan(80);
    expect(cloudAt(darkStartMs, 70, 100)).toBeGreaterThan(72);
    expect(cloudAt(darkStartMs, 70, 100)).toBeLessThan(74);
    expect(cloudAt(darkEndMs, 70, 100)).toBeGreaterThan(80);

    expect(result.forecastComplete).toBe(true);
    expect(result.cloudInterpolated).toBe(true);
    expect(result.cloudOverride).toBe(false);
    expect(result.summary.toLowerCase()).not.toContain("cloud stays");
    expect(result.summary).not.toContain("above 80%");
    expect(result.summary.toLowerCase()).toContain("interpolated");
  });

  it("makes the all-night claim when both ends of the dark window are above 80%", () => {
    const forecast = overcastJuneForecast();
    setBracketingHours(forecast, 85, 95);

    const result = scoreShortNight(forecast);
    expect(cloudAt(result.twilight.darkStart!.getTime(), 85, 95)).toBeGreaterThan(80);
    expect(cloudAt(result.twilight.darkEnd!.getTime(), 85, 95)).toBeGreaterThan(80);

    expect(result.forecastComplete).toBe(true);
    expect(result.cloudInterpolated).toBe(true);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
    expect(result.summary).toContain("above 80%");
    expect(result.summary.toLowerCase()).toContain("interpolated");
  });

  it("makes no all-night claim when dark start is above 80% but dark end is below", () => {
    const forecast = overcastJuneForecast();
    setBracketingHours(forecast, 100, 40);

    const result = scoreShortNight(forecast);
    expect(cloudAt(result.twilight.darkStart!.getTime(), 100, 40)).toBeGreaterThan(80);
    expect(cloudAt(result.twilight.darkEnd!.getTime(), 100, 40)).toBeLessThan(80);

    expect(result.forecastComplete).toBe(true);
    expect(result.cloudInterpolated).toBe(true);
    expect(result.cloudOverride).toBe(false);
    expect(result.summary.toLowerCase()).not.toContain("cloud stays");
  });

  it("still scores a normal full night from its own hours, without interpolation", () => {
    const forecast = makeUniformForecast("2026-01-18T00:00:00Z", 48, {
      total: 100,
      low: 100,
      mid: 100,
      high: 100,
    });
    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "town",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });
    expect(result.forecastComplete).toBe(true);
    expect(result.missingDarkHours).toBe(0);
    expect(result.cloudInterpolated).toBe(false);
    expect(result.cloudOverride).toBe(true);
    expect(result.verdict).toBe("No");
    expect(result.hourly.length).toBeGreaterThan(6);
    expect(result.summary.toLowerCase()).not.toContain("interpolated");
  });
});

describe("Forecast and location matching", () => {
  it("only returns a loaded forecast for the coordinates it was fetched for", () => {
    const loaded = {
      data: forecastFixture as OpenMeteoForecastResponse,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      fetchedAt: new Date("2026-12-04T16:50:00Z"),
    };
    expect(forecastForLocation(loaded, BELFAST.lat, BELFAST.lon)).toBe(loaded);
    expect(forecastForLocation(loaded, OM_DARK_SKY_PARK.lat, OM_DARK_SKY_PARK.lon)).toBeNull();
    expect(forecastForLocation(null, BELFAST.lat, BELFAST.lon)).toBeNull();
  });
});

describe("Astronomy and dark sites", () => {
  it("hard-codes OM Dark Sky Park first with exact coordinates and calculates distance", () => {
    expect(DARK_SITES[0].name).toBe("OM Dark Sky Park");
    expect(DARK_SITES[0].lat).toBe(54.71022);
    expect(DARK_SITES[0].lon).toBe(-6.87889);

    const dist = haversineKm(BELFAST.lat, BELFAST.lon, OM_DARK_SKY_PARK.lat, OM_DARK_SKY_PARK.lon);
    expect(dist).toBeGreaterThan(55);
    expect(dist).toBeLessThan(70);

    const withDist = getDarkSitesWithDistance(BELFAST.lat, BELFAST.lon);
    expect(withDist[0].id).toBe("om-dark-sky-park");
    expect(withDist[0].distanceKm).toBeCloseTo(dist, 1);
    expect(withDist[0].distanceMiles).toBeCloseTo(dist * 0.621371, 1);
  });

  it("maps phase values around the lunar cycle to all eight names", () => {
    expect(getMoonPhaseName(0)).toBe("New Moon");
    expect(getMoonPhaseName(0.99)).toBe("New Moon");
    expect(getMoonPhaseName(0.12)).toBe("Waxing Crescent");
    expect(getMoonPhaseName(0.25)).toBe("First Quarter");
    expect(getMoonPhaseName(0.38)).toBe("Waxing Gibbous");
    expect(getMoonPhaseName(0.5)).toBe("Full Moon");
    expect(getMoonPhaseName(0.62)).toBe("Waning Gibbous");
    expect(getMoonPhaseName(0.75)).toBe("Last Quarter");
    expect(getMoonPhaseName(0.88)).toBe("Waning Crescent");
  });

  it("computes winter twilight window cleanly for Belfast even after midnight", () => {
    const evening = getTwilightInfo(new Date("2026-12-04T20:00:00Z"), BELFAST.lat, BELFAST.lon);
    const postMidnight = getTwilightInfo(new Date("2026-12-05T02:00:00Z"), BELFAST.lat, BELFAST.lon);

    expect(evening.isTooLight).toBe(false);
    expect(postMidnight.isTooLight).toBe(false);
    // Both timestamps belong to the same Dec 4 -> Dec 5 night
    expect(evening.darkStart?.toISOString().slice(0, 13)).toBe(
      postMidnight.darkStart?.toISOString().slice(0, 13),
    );
    expect(evening.darkEnd?.toISOString().slice(0, 13)).toBe(
      postMidnight.darkEnd?.toISOString().slice(0, 13),
    );
  });
});

describe("Device location storage", () => {
  it("saves and reloads a valid location and ignores corrupt data", () => {
    const backing = new Map<string, string>();
    const store = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    const loc: StarLocation = {
      name: "Carrickfergus",
      region: "Northern Ireland",
      lat: 54.7158,
      lon: -5.8058,
      lightPollution: "town",
    };

    saveLocation(loc, store);
    expect(loadSavedLocation(store)).toEqual(loc);

    backing.set("rdev-stars-location-v1", "{bad json");
    expect(loadSavedLocation(store)).toBeNull();
  });
});
