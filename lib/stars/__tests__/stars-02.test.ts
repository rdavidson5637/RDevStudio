import { GET as getIssRoute } from "@/app/api/stars/iss/route";
import { afterEach, describe, expect, it, vi } from "vitest";
import forecastFixture from "../__fixtures__/open-meteo-forecast-belfast.json";
import haPassesFixture from "../__fixtures__/heavens-above-belfast-passes.json";
import issTleFixture from "../__fixtures__/iss-tle-25544.json";
import { OM_DARK_SKY_PARK } from "../dark-sites";
import {
  ARISS_ISS_TLE_URL,
  CELESTRAK_ISS_TLE_URL,
  ISS_CACHE_TTL_MS,
  azimuthToCompass,
  isIssTleCacheFresh,
  parseIssTleText,
  predictVisibleIssPasses,
} from "../iss";
import {
  clearIssServerCacheForTests,
  fetchIssTleFromSources,
  getCachedIssTle,
} from "../iss-fetch";
import { findBestTwoHourWindow, scoreStargazingNight } from "../scoring";
import { loadCachedIssTle, saveCachedIssTle } from "../storage";
import type { IssTlePayload, OpenMeteoForecastResponse } from "../types";

const BELFAST = { lat: 54.5973, lon: -5.9301 };

function makeHourlyForecast(
  startDateIso: string,
  hours: number,
  cloudForHour: (hourIndex: number, iso: string) => {
    total: number;
    low: number;
    mid: number;
    high: number;
  },
): OpenMeteoForecastResponse {
  const startMs = Date.parse(startDateIso);
  const time: string[] = [];
  const cloud_cover: number[] = [];
  const cloud_cover_low: number[] = [];
  const cloud_cover_mid: number[] = [];
  const cloud_cover_high: number[] = [];

  for (let i = 0; i < hours; i++) {
    const dt = new Date(startMs + i * 3_600_000);
    const iso = dt.toISOString();
    const c = cloudForHour(i, iso);
    time.push(iso.slice(0, 16));
    cloud_cover.push(c.total);
    cloud_cover_low.push(c.low);
    cloud_cover_mid.push(c.mid);
    cloud_cover_high.push(c.high);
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

describe("STARS-02: Best 2-hour window", () => {
  it("picks the clearest 2-hour window when skies clear mid-night", () => {
    // 2026-01-18 is a winter New Moon night; dark hours span ~18:00 to ~07:00 UTC.
    // Overcast everywhere except 01:00 and 02:00 UTC on 2026-01-19 (indices 25 and 26).
    const forecast = makeHourlyForecast("2026-01-18T00:00:00Z", 48, (i) =>
      i === 25 || i === 26
        ? { total: 0, low: 0, mid: 0, high: 0 }
        : { total: 95, low: 95, mid: 80, high: 60 },
    );

    const result = scoreStargazingNight({
      lat: OM_DARK_SKY_PARK.lat,
      lon: OM_DARK_SKY_PARK.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.bestWindow).not.toBeNull();
    expect(result.bestWindow?.startIso).toBe("2026-01-19T01:00:00.000Z");
    expect(result.bestWindow?.endIso).toBe("2026-01-19T03:00:00.000Z");
    expect(result.bestWindow?.durationMinutes).toBe(120);
    expect(result.bestWindow?.avgTotalCloud).toBe(0);
    expect(result.bestWindow?.score).toBeGreaterThanOrEqual(90);
  });

  it("prefers hours after moonset when skies are equally clear", () => {
    // 2026-01-25 is near First Quarter; moon is up in the early evening and sets mid-night.
    const forecast = makeHourlyForecast("2026-01-25T00:00:00Z", 48, () => ({
      total: 0,
      low: 0,
      mid: 0,
      high: 0,
    }));

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "countryside",
      forecast,
      referenceDate: new Date("2026-01-25T12:00:00Z"),
    });

    expect(result.bestWindow).not.toBeNull();
    expect(result.bestWindow?.moonAboveHorizon).toBe(false);
    expect(result.bestWindow?.durationMinutes).toBe(120);
  });

  it("breaks equal-score ties in favour of the earlier 2-hour window", () => {
    // Clear New Moon night where every dark hour scores identically.
    const forecast = makeHourlyForecast("2026-01-18T00:00:00Z", 48, () => ({
      total: 0,
      low: 0,
      mid: 0,
      high: 0,
    }));

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(result.bestWindow).not.toBeNull();
    expect(result.bestWindow?.startMs).toBe(result.hourly[0].timestampMs);
    expect(result.bestWindow?.endMs).toBe(result.hourly[0].timestampMs + 2 * 3_600_000);
  });

  it("computes the best 2-hour window on the saved real Belfast Open-Meteo fixture", () => {
    // The fixture only covers the whole 4 -> 5 Dec night (the 5 Dec evening clear spell
    // runs past the end of the fixture, so that night is not scored). The 4 Dec night is
    // overcast; the least cloudy pair is 04:00-06:00 UTC on 5 Dec as low cloud breaks.
    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      forecast: forecastFixture as OpenMeteoForecastResponse,
      referenceDate: new Date("2026-12-04T16:50:00Z"),
    });

    expect(result.forecastComplete).toBe(true);
    expect(result.bestWindow).not.toBeNull();
    expect(result.bestWindow?.durationMinutes).toBe(120);
    expect(result.bestWindow?.startIso).toBe("2026-12-05T04:00:00.000Z");

    const pairAverages = result.hourly
      .slice(0, -1)
      .map((hour, i) => (hour.cloudEffective + result.hourly[i + 1].cloudEffective) / 2);
    expect(result.bestWindow?.avgEffectiveCloud).toBe(Math.round(Math.min(...pairAverages)));
  });

  it("returns null for midsummer too-light nights in Belfast", () => {
    const forecast = makeHourlyForecast("2026-06-21T00:00:00Z", 48, () => ({
      total: 0,
      low: 0,
      mid: 0,
      high: 0,
    }));

    const result = scoreStargazingNight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      forecast,
      referenceDate: new Date("2026-06-21T12:00:00Z"),
    });

    expect(result.isTooLight).toBe(true);
    expect(result.bestWindow).toBeNull();
  });

  it("returns null when hourly list is empty", () => {
    expect(findBestTwoHourWindow([], null, null)).toBeNull();
  });
});

describe("STARS-02: ISS TLE parsing, caching, and Heavens-Above verification", () => {
  it("parses the saved real 3-line NORAD TLE fixture and decodes epoch", () => {
    const parsed = parseIssTleText(issTleFixture.rawTle);
    expect(parsed.name).toBe("ISS (ZARYA)");
    expect(parsed.line1).toBe(issTleFixture.line1);
    expect(parsed.line2).toBe(issTleFixture.line2);
    // Day 338.03763307 of 2026 = 2026-12-04 ~00:54 UTC
    expect(parsed.epochIso.startsWith("2026-12-04T00:54")).toBe(true);
  });

  it("rejects invalid TLE text", () => {
    expect(() => parseIssTleText("not a tle")).toThrow();
  });

  it("maps compass azimuths to 16-point directions", () => {
    expect(azimuthToCompass(0)).toBe("N");
    expect(azimuthToCompass(90)).toBe("E");
    expect(azimuthToCompass(180)).toBe("S");
    expect(azimuthToCompass(225)).toBe("SW");
    expect(azimuthToCompass(359)).toBe("N");
  });

  it("matches Heavens-Above within 2 minutes for 3+ real visible ISS passes over Belfast", () => {
    const tle = { line1: issTleFixture.line1, line2: issTleFixture.line2 };
    expect(haPassesFixture.passes.length).toBeGreaterThanOrEqual(3);

    for (const expected of haPassesFixture.passes) {
      // Search a 24-hour window starting 6 hours before the expected pass.
      const windowStart = new Date(Date.parse(expected.startIso) - 6 * 3_600_000);
      const predicted = predictVisibleIssPasses({
        tle,
        lat: haPassesFixture.observer.lat,
        lon: haPassesFixture.observer.lon,
        startDate: windowStart,
        windowHours: 24,
      });

      const expectedStartMs = Date.parse(expected.startIso);
      const expectedMaxMs = Date.parse(expected.maxIso);

      const match = predicted.find(
        (pass) => Math.abs(pass.startTimeMs - expectedStartMs) <= 120_000,
      );

      expect(match, `Missing pass matching Heavens-Above ${expected.dateLabel}`).toBeDefined();
      if (!match) continue;

      const startDeltaSec = Math.abs(match.startTimeMs - expectedStartMs) / 1000;
      const maxDeltaSec = Math.abs(match.maxTimeMs - expectedMaxMs) / 1000;

      expect(startDeltaSec, `${expected.dateLabel} start delta (s)`).toBeLessThanOrEqual(120);
      expect(maxDeltaSec, `${expected.dateLabel} max delta (s)`).toBeLessThanOrEqual(120);
      expect(
        Math.abs(match.maxElevationDeg - expected.maxElevationDeg),
        `${expected.dateLabel} max elevation`,
      ).toBeLessThanOrEqual(3);
      expect(match.startDirection, `${expected.dateLabel} start direction`).toBe(
        expected.startDirection,
      );
      expect(match.endDirection, `${expected.dateLabel} end direction`).toBe(
        expected.endDirection,
      );
    }
  });

  it("excludes passes when the observer is in daylight or the ISS is in Earth shadow", () => {
    const tle = { line1: issTleFixture.line1, line2: issTleFixture.line2 };

    // On 4 Dec 2026 over Belfast, ISS passes overhead during daylight and inside Earth's
    // shadow at night; Heavens-Above lists zero visible passes between 4 Dec and 11 Dec.
    const dec4To5 = predictVisibleIssPasses({
      tle,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      startDate: new Date("2026-12-04T12:00:00Z"),
      windowHours: 24,
    });
    expect(dec4To5).toHaveLength(0);

    // Midday-only window (10:00-14:00 UTC) must never produce visible passes over Belfast.
    const middayOnly = predictVisibleIssPasses({
      tle,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      startDate: new Date("2026-12-14T10:00:00Z"),
      windowHours: 4,
    });
    expect(middayOnly).toHaveLength(0);
  });

  it("only counts visible passes within the requested 24-hour window", () => {
    const tle = { line1: issTleFixture.line1, line2: issTleFixture.line2 };
    const startDate = new Date("2026-12-15T20:00:00Z");
    const passes = predictVisibleIssPasses({
      tle,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      startDate,
      windowHours: 24,
    });

    // 16 Dec 2026 has two real morning visible passes (05:39 and 07:13 UTC).
    expect(passes.length).toBe(2);
    const windowEndMs = startDate.getTime() + 24 * 3_600_000;
    for (const pass of passes) {
      expect(pass.startTimeMs).toBeGreaterThanOrEqual(startDate.getTime());
      expect(pass.startTimeMs).toBeLessThanOrEqual(windowEndMs);
      expect(pass.maxElevationDeg).toBeGreaterThanOrEqual(10);
      expect(pass.directionSummary).toContain(" to ");
    }
  });
});

describe("STARS-02: Once-a-day ISS TLE caching and upstream fetcher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearIssServerCacheForTests();
  });

  it("treats cached TLE as fresh for 24 hours and stale after", () => {
    const fetchedAt = new Date("2026-12-04T06:00:00Z");
    const payload = { fetchedAtIso: fetchedAt.toISOString() };

    expect(
      isIssTleCacheFresh(payload, new Date(fetchedAt.getTime() + ISS_CACHE_TTL_MS - 60_000)),
    ).toBe(true);
    expect(
      isIssTleCacheFresh(payload, new Date(fetchedAt.getTime() + ISS_CACHE_TTL_MS + 60_000)),
    ).toBe(false);
  });

  it("saves and reloads ISS TLE in device storage and ignores corrupt payloads", () => {
    const backing = new Map<string, string>();
    const store = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    const payload: IssTlePayload = {
      name: issTleFixture.name,
      noradId: issTleFixture.noradId,
      line1: issTleFixture.line1,
      line2: issTleFixture.line2,
      epochIso: "2026-12-04T00:54:11.497Z",
      fetchedAtIso: "2026-12-04T17:00:00.000Z",
      source: "celestrak",
      sourceUrl: CELESTRAK_ISS_TLE_URL,
    };

    saveCachedIssTle(payload, store);
    expect(loadCachedIssTle(store)).toEqual(payload);

    backing.set("rdev-stars-iss-tle-v1", "{bad");
    expect(loadCachedIssTle(store)).toBeNull();
  });

  it("fetches from CelesTrak first and caches for 24 hours without re-fetching", async () => {
    clearIssServerCacheForTests();
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(issTleFixture.rawTle, { status: 200 }),
    );

    const t0 = new Date("2026-12-04T12:00:00Z");
    const first = await getCachedIssTle({ fetchImpl: mockFetch, now: t0 });
    expect(first.source).toBe("celestrak");
    expect(first.sourceUrl).toBe(CELESTRAK_ISS_TLE_URL);
    expect(first.line1).toBe(issTleFixture.line1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toBe(CELESTRAK_ISS_TLE_URL);

    // Second call 12 hours later returns cached TLE without another network call.
    const t1 = new Date(t0.getTime() + 12 * 3_600_000);
    const second = await getCachedIssTle({ fetchImpl: mockFetch, now: t1 });
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Call after 24 hours refreshes from CelesTrak.
    const t2 = new Date(t0.getTime() + ISS_CACHE_TTL_MS + 60_000);
    await getCachedIssTle({ fetchImpl: mockFetch, now: t2 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("falls back to ARISS NORAD TLE mirror if CelesTrak returns 503", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(issTleFixture.rawTle, { status: 200 }));

    const result = await fetchIssTleFromSources(mockFetch, new Date("2026-12-04T17:10:00Z"));
    expect(result.source).toBe("ariss-fallback");
    expect(result.sourceUrl).toBe(ARISS_ISS_TLE_URL);
    expect(result.line1).toBe(issTleFixture.line1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("GET /api/stars/iss returns daily Cache-Control headers and handles upstream failure", async () => {
    clearIssServerCacheForTests();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(issTleFixture.rawTle, { status: 200 }),
    );

    const okRes = await getIssRoute();
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toContain("s-maxage=86400");
    const body = (await okRes.json()) as IssTlePayload;
    expect(body.noradId).toBe(25544);
    expect(body.line1).toBe(issTleFixture.line1);

    clearIssServerCacheForTests();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Service Unavailable", { status: 503 }),
    );

    const errRes = await getIssRoute();
    expect(errRes.status).toBe(502);
    expect(errRes.headers.get("cache-control")).toBe("no-store");
  });
});
