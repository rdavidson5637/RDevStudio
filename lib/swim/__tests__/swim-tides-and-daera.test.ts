import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import daeraMonitoringPointsFixture from "../__fixtures__/daera-monitoring-points.json";
import daeraSampleResultsFixture from "../__fixtures__/daera-sample-results.json";
import erddapEpaTidesFixture from "../__fixtures__/erddap-epa-tides-dollymount.json";
import erddapHighLowFixture from "../__fixtures__/erddap-highlow-dublin-port.json";
import { getAllBeaches, getBeachBySlug, getSeedMetadata } from "../beaches";
import {
  DAERA_ARCGIS_BASE,
  DAERA_STALE_SAMPLE_DAYS,
  buildDaeraBeachSnapshot,
  formatDaeraStaleAgeText,
  isInNiBathingSeason,
  parseDaeraMonitoringPointsResponse,
  parseDaeraSampleResultsResponse,
} from "../daera";
import { SWIM_DATA_SOURCES, buildSourceFreshnessList } from "../sources";
import {
  ADMIRALTY_API_BASE,
  fetchAdmiraltyTidesForBeach,
  findNearestAdmiraltyStation,
  parseAdmiraltyTidalEvents,
} from "../tides-admiralty";
import {
  IE_TIDE_EXPIRY_BUFFER_SECONDS,
  IE_TIDE_MAX_CACHE_SECONDS,
  buildEpaTideCacheHeaders,
  buildErddapEpaTidesUrl,
  buildErddapHighLowTidesUrl,
  extractTurningPointsFromSeries,
  fetchErddapTidesForBeach,
  parseErddapEpaTidesResponse,
  parseErddapHighLowResponse,
} from "../tides-erddap";
import type {
  AdmiraltyStationsGeoJson,
  AdmiraltyTidalEventRaw,
  DaeraArcGisQueryResponse,
  DaeraMonitoringPointRaw,
  DaeraSampleResult,
  DaeraSampleResultRaw,
  DaeraSiteSummary,
  ErddapTableResponse,
} from "../types";
import { GET as getSwimTidesRoute } from "@/app/api/swim-tides/route";
import { GET as getDaeraRoute } from "@/app/api/swim/daera/route";

/**
 * Inline unit-test mocks for ADMIRALTY UK Tidal API parser and no-cache proof.
 * These are NOT saved real API fixtures: live ADMIRALTY capture is blocked in
 * this environment because ADMIRALTY_API_KEY is not configured (HTTP 401
 * without a subscription key).
 */
const MOCK_ADMIRALTY_STATIONS: AdmiraltyStationsGeoJson = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-6.6567, 55.205] },
      properties: { Id: "0634", Name: "Portrush", Country: "Northern Ireland" },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-5.9167, 54.6] },
      properties: { Id: "0622", Name: "Belfast", Country: "Northern Ireland" },
    },
  ],
};

const MOCK_ADMIRALTY_TIDAL_EVENTS: readonly AdmiraltyTidalEventRaw[] = [
  {
    EventType: "HighWater",
    DateTime: "2026-12-07T06:54:00",
    IsApproximateTime: false,
    Height: 2.12,
    IsApproximateHeight: false,
  },
  {
    EventType: "LowWater",
    DateTime: "2026-12-07T13:18:00",
    IsApproximateTime: false,
    Height: 0.56,
    IsApproximateHeight: false,
  },
  {
    EventType: "HighWater",
    DateTime: "2026-12-07T19:27:00",
    IsApproximateTime: false,
    Height: 1.98,
    IsApproximateHeight: false,
  },
];

const ORIGINAL_ADMIRALTY_KEY = process.env.ADMIRALTY_API_KEY;

afterEach(() => {
  vi.restoreAllMocks();
  if (ORIGINAL_ADMIRALTY_KEY === undefined) {
    delete process.env.ADMIRALTY_API_KEY;
  } else {
    process.env.ADMIRALTY_API_KEY = ORIGINAL_ADMIRALTY_KEY;
  }
});

describe("Marine Institute ERDDAP tides (Ireland EPA beaches)", () => {
  it("maps every coastal and transitional EPA beach to ERDDAP station IDs and excludes lakes", () => {
    const beaches = getAllBeaches();
    const coastalEpa = beaches.filter((b) => b.authority === "EPA" && b.waterType !== "lake");
    const lakes = beaches.filter((b) => b.waterType === "lake");
    const niBeaches = beaches.filter((b) => b.authority === "DAERA");

    expect(coastalEpa).toHaveLength(144);
    for (const beach of coastalEpa) {
      expect(beach.erddapTideStationId).toMatch(/_MODELLED$/);
      expect(beach.erddapHighLowStationId).toBeTruthy();
      expect(beach.daeraSiteId).toBeNull();
    }
    for (const lake of lakes) {
      expect(lake.erddapTideStationId).toBeNull();
      expect(lake.erddapHighLowStationId).toBeNull();
    }
    for (const ni of niBeaches) {
      expect(ni.erddapTideStationId).toBeNull();
      expect(ni.erddapHighLowStationId).toBeNull();
    }
  });

  it("extracts next high and low tide for an EPA beach from the real imiTidePredictionEpa fixture", () => {
    const dollymount = getBeachBySlug("dollymount-strand")!;
    const now = new Date("2026-12-07T08:00:00Z");

    const url = buildErddapEpaTidesUrl(
      dollymount.erddapTideStationId!,
      "2026-12-07T00:00:00Z",
      "2026-12-09T00:00:00Z",
    );
    expect(url).toContain("erddap.marine.ie/erddap/tabledap/imiTidePredictionEpa.json");
    expect(url).toContain("IEEABWC090_0000_0400_MODELLED");

    const snapshot = parseErddapEpaTidesResponse(
      erddapEpaTidesFixture as ErddapTableResponse,
      dollymount,
      now,
    );

    expect(snapshot.available).toBe(true);
    expect(snapshot.status).toBe("ok");
    expect(snapshot.provider).toBe("marine-institute-erddap");
    expect(snapshot.dataset).toBe("imiTidePredictionEpa");
    expect(snapshot.stationId).toBe("IEEABWC090_0000_0400_MODELLED");
    expect(snapshot.nextHigh).toEqual({
      type: "HIGH",
      timeIso: "2026-12-07T10:10:00.000Z",
      heightM: 1.48,
    });
    expect(snapshot.nextLow).toEqual({
      type: "LOW",
      timeIso: "2026-12-07T15:50:00.000Z",
      heightM: -1.48,
    });
    expect(snapshot.upcomingEvents.length).toBeGreaterThanOrEqual(4);
    expect(snapshot.dataAsOf).toBe("2026-12-07T08:00:00.000Z");
  });

  it("extracts turning points cleanly across flat height plateaus", () => {
    const points = [
      { timeIso: "2026-12-07T08:00:00Z", heightM: 1.0 },
      { timeIso: "2026-12-07T08:10:00Z", heightM: 1.4 },
      { timeIso: "2026-12-07T08:20:00Z", heightM: 1.4 },
      { timeIso: "2026-12-07T08:30:00Z", heightM: 1.1 },
      { timeIso: "2026-12-07T14:00:00Z", heightM: -1.2 },
      { timeIso: "2026-12-07T14:10:00Z", heightM: -1.2 },
      { timeIso: "2026-12-07T14:20:00Z", heightM: -0.9 },
    ];
    const events = extractTurningPointsFromSeries(points);
    expect(events).toHaveLength(2);
    expect(events[0].type).toBe("HIGH");
    expect(events[0].heightM).toBe(1.4);
    expect(events[1].type).toBe("LOW");
    expect(events[1].heightM).toBe(-1.2);
  });

  it("parses the real IMI_TidePrediction_HighLow fixture and supports fallback when EPA dataset fails", async () => {
    const dollymount = getBeachBySlug("dollymount-strand")!;
    const now = new Date("2026-12-07T08:00:00Z");

    const hlUrl = buildErddapHighLowTidesUrl(
      "Dublin_Port",
      "2026-12-07T00:00:00Z",
      "2026-12-09T00:00:00Z",
    );
    expect(hlUrl).toContain("erddap.marine.ie/erddap/tabledap/IMI_TidePrediction_HighLow.json");

    const parsedHl = parseErddapHighLowResponse(
      erddapHighLowFixture as ErddapTableResponse,
      dollymount,
      now,
    );
    expect(parsedHl.available).toBe(true);
    expect(parsedHl.dataset).toBe("IMI_TidePrediction_HighLow");
    expect(parsedHl.nextHigh?.timeIso).toBe("2026-12-07T10:30:00.000Z");
    expect(parsedHl.nextLow?.timeIso).toBe("2026-12-07T16:10:00.000Z");

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("imiTidePredictionEpa")) {
        return new Response("ERDDAP busy", { status: 503 });
      }
      return new Response(JSON.stringify(erddapHighLowFixture), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const fallbackResult = await fetchErddapTidesForBeach(dollymount, now, mockFetch);
    expect(fallbackResult.available).toBe(true);
    expect(fallbackResult.dataset).toBe("IMI_TidePrediction_HighLow");
    expect(fallbackResult.nextHigh?.timeIso).toBe("2026-12-07T10:30:00.000Z");
    expect(fallbackResult.nextLow?.timeIso).toBe("2026-12-07T16:10:00.000Z");
  });
});

describe("ADMIRALTY UK Tidal API - Discovery (NI beaches) and strict no-cache proof", () => {
  it("finds nearest ADMIRALTY station and parses next high and low tide for Portrush Whiterocks", () => {
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const nearest = findNearestAdmiraltyStation(
      MOCK_ADMIRALTY_STATIONS,
      portrush.lat,
      portrush.lon,
    );
    expect(nearest).not.toBeNull();
    expect(nearest?.id).toBe("0634");
    expect(nearest?.name).toBe("Portrush");
    expect(nearest!.distanceKm).toBeLessThan(5);

    const snapshot = parseAdmiraltyTidalEvents(MOCK_ADMIRALTY_TIDAL_EVENTS, {
      beachId: portrush.id,
      stationId: nearest!.id,
      stationName: nearest!.name,
      stationDistanceKm: nearest!.distanceKm,
      now: new Date("2026-12-07T08:00:00Z"),
    });

    expect(snapshot.available).toBe(true);
    expect(snapshot.status).toBe("ok");
    expect(snapshot.provider).toBe("admiralty-discovery");
    expect(snapshot.cacheable).toBe(false);
    expect(snapshot.nextLow).toEqual({
      type: "LOW",
      timeIso: "2026-12-07T13:18:00.000Z",
      heightM: 0.56,
      approximate: false,
    });
    expect(snapshot.nextHigh).toEqual({
      type: "HIGH",
      timeIso: "2026-12-07T19:27:00.000Z",
      heightM: 1.98,
      approximate: false,
    });
  });

  it("returns unconfigured with no upstream fetch and Cache-Control: no-store when ADMIRALTY_API_KEY is unset", async () => {
    delete process.env.ADMIRALTY_API_KEY;
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const req = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(portrush.id)}`,
    );
    const res = await getSwimTidesRoute(req);
    const body = await res.json();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(body.available).toBe(false);
    expect(body.status).toBe("unconfigured");
    expect(body.cacheable).toBe(false);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("cdn-cache-control")).toBe("no-store");
    expect(res.headers.get("vercel-cdn-cache-control")).toBe("no-store");
  });

  it("PROVES NI tide data is never cached in upstream fetches, server memory, or HTTP headers", async () => {
    const testKey = "test-fixture-key-never-real";
    process.env.ADMIRALTY_API_KEY = testKey;
    const portrush = getBeachBySlug("portrush-whiterocks")!;

    let tidalEventsCallCount = 0;
    const seenFetchCalls: Array<{ url: string; init: RequestInit | undefined }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      seenFetchCalls.push({ url, init });

      if (url === `${ADMIRALTY_API_BASE}/Stations`) {
        return new Response(JSON.stringify(MOCK_ADMIRALTY_STATIONS), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.includes("/Stations/0634/TidalEvents")) {
        tidalEventsCallCount += 1;
        // Return distinct heights on call 1 vs call 2 to prove zero in-memory caching.
        const mutated = MOCK_ADMIRALTY_TIDAL_EVENTS.map((evt) => ({
          ...evt,
          Height:
            typeof evt.Height === "number"
              ? Number((evt.Height + (tidalEventsCallCount === 2 ? 0.15 : 0)).toFixed(2))
              : evt.Height,
        }));
        return new Response(JSON.stringify(mutated), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      throw new Error(`Unexpected URL in NI tide test: ${url}`);
    });

    const req1 = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(portrush.id)}&at=2026-12-07T08:00:00Z`,
    );
    const res1 = await getSwimTidesRoute(req1);
    const body1 = await res1.json();

    const req2 = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(portrush.id)}&at=2026-12-07T08:00:00Z`,
    );
    const res2 = await getSwimTidesRoute(req2);
    const body2 = await res2.json();

    // 1. Both requests hit the upstream API (zero in-memory cache).
    expect(tidalEventsCallCount).toBe(2);
    expect(seenFetchCalls.length).toBe(4);
    expect(body1.nextHigh.heightM).toBe(1.98);
    expect(body2.nextHigh.heightM).toBe(2.13);

    // 2. Every upstream ADMIRALTY fetch explicitly sets cache: "no-store" and never sets next.revalidate.
    for (const call of seenFetchCalls) {
      expect(call.init?.cache).toBe("no-store");
      expect((call.init as { next?: { revalidate?: unknown } } | undefined)?.next).toBeUndefined();
      const headers = new Headers(call.init?.headers);
      expect(headers.get("Ocp-Apim-Subscription-Key")).toBe(testKey);
    }

    // 3. Every HTTP response header explicitly forbids browser and CDN caching.
    for (const res of [res1, res2]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(res.headers.get("cdn-cache-control")).toBe("no-store");
      expect(res.headers.get("vercel-cdn-cache-control")).toBe("no-store");
    }

    // 4. API key is never echoed in the response body or headers.
    const serialized = JSON.stringify(body1) + JSON.stringify(body2);
    expect(serialized).not.toContain(testKey);
    expect(body1.cacheable).toBe(false);
    expect(body2.cacheable).toBe(false);
  });

  it("never leaks ADMIRALTY_API_KEY and keeps Cache-Control: no-store on upstream error", async () => {
    const testKey = "secret-admiralty-key-do-not-leak";
    process.env.ADMIRALTY_API_KEY = testKey;
    const portrush = getBeachBySlug("portrush-whiterocks")!;

    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error(`Connection failed with key ${testKey}`),
    );

    const req = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(portrush.id)}`,
    );
    const res = await getSwimTidesRoute(req);
    const text = await res.text();

    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("vercel-cdn-cache-control")).toBe("no-store");
    expect(text).not.toContain(testKey);
  });

  it("PROVES seed file, ADMIRALTY client and proxy route uphold no-cache and secret hygiene", () => {
    const repoRoot = path.resolve(__dirname, "../../..");

    // 1. Seed file never stores tide times, tide heights, or ADMIRALTY data.
    const seedRaw = fs.readFileSync(path.join(repoRoot, "data/swim/beaches.json"), "utf8");
    expect(seedRaw).not.toMatch(/admiralty/i);
    expect(seedRaw).not.toMatch(/HighWater|LowWater|TidalEvents|nextHigh|nextLow/);

    // 2. ADMIRALTY module and tide proxy route never import fs, database, Redis or cache APIs.
    const admiraltySrc = fs.readFileSync(
      path.join(repoRoot, "lib/swim/tides-admiralty.ts"),
      "utf8",
    );
    const routeSrc = fs.readFileSync(
      path.join(repoRoot, "app/api/swim-tides/route.ts"),
      "utf8",
    );
    for (const src of [admiraltySrc, routeSrc]) {
      expect(src).not.toMatch(/node:fs|from ["']fs["']|@supabase|upstash|redis|unstable_cache|localStorage|sessionStorage/i);
    }
    expect(admiraltySrc).toContain('cache: "no-store"');
    expect(admiraltySrc).not.toMatch(/revalidate\s*:/);
    expect(routeSrc).toContain('export const dynamic = "force-dynamic"');
    expect(routeSrc).toContain("no-store");

    // 3. ADMIRALTY key is read server-side from process.env (never NEXT_PUBLIC_, never from disk).
    expect(admiraltySrc).toContain("process.env.ADMIRALTY_API_KEY");
    expect(admiraltySrc).not.toContain("NEXT_PUBLIC_ADMIRALTY");
    expect(routeSrc).not.toContain("NEXT_PUBLIC_ADMIRALTY");

    // 4. __fixtures__ contains only saved real API responses (no constructed .schema.json files).
    const fixtureFiles = fs.readdirSync(path.join(repoRoot, "lib/swim/__fixtures__"));
    expect(fixtureFiles.filter((f) => f.includes("schema"))).toEqual([]);
  });

  it("handles EPA beaches and inland lakes cleanly through /api/swim-tides", async () => {
    const dollymount = getBeachBySlug("dollymount-strand")!;
    const reasWood = getBeachBySlug("reas-wood")!;

    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify(erddapEpaTidesFixture), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const epaReq = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(dollymount.id)}&at=2026-12-07T08:00:00Z`,
    );
    const epaRes = await getSwimTidesRoute(epaReq);
    const epaBody = await epaRes.json();

    expect(epaRes.status).toBe(200);
    expect(epaBody.available).toBe(true);
    expect(epaBody.nextHigh.timeIso).toBe("2026-12-07T10:10:00.000Z");
    expect(epaBody.nextLow.timeIso).toBe("2026-12-07T15:50:00.000Z");
    expect(epaRes.headers.get("cache-control")).not.toContain("stale-while-revalidate");
    expect(epaRes.headers.get("cache-control")).toContain(
      `s-maxage=${IE_TIDE_MAX_CACHE_SECONDS}`,
    );

    // 10 minutes before the 10:10 high tide: cache TTL must expire before 10:10 so a passed event is never served as "next".
    const nearTideReq = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(dollymount.id)}&at=2026-12-07T10:00:00Z`,
    );
    const nearTideRes = await getSwimTidesRoute(nearTideReq);
    expect(nearTideRes.status).toBe(200);
    expect(nearTideRes.headers.get("cache-control")).toBe(
      `public, max-age=0, s-maxage=${600 - IE_TIDE_EXPIRY_BUFFER_SECONDS}, must-revalidate`,
    );
    expect(nearTideRes.headers.get("cache-control")).not.toContain("stale-while-revalidate");

    // 20 seconds before the 10:10 high tide: inside the expiry buffer, so response must be no-store.
    const imminentTideReq = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(dollymount.id)}&at=2026-12-07T10:09:40Z`,
    );
    const imminentTideRes = await getSwimTidesRoute(imminentTideReq);
    expect(imminentTideRes.status).toBe(200);
    expect(imminentTideRes.headers.get("cache-control")).toContain("no-store");
    expect(imminentTideRes.headers.get("cdn-cache-control")).toBe("no-store");
    expect(imminentTideRes.headers.get("vercel-cdn-cache-control")).toBe("no-store");

    // Direct helper check: unavailable or non-cacheable snapshot always returns no-store.
    const uncacheableHeaders = buildEpaTideCacheHeaders(
      { ...epaBody, cacheable: false },
      new Date("2026-12-07T08:00:00Z"),
    );
    expect(uncacheableHeaders["Cache-Control"]).toContain("no-store");

    const lakeReq = new NextRequest(
      `http://localhost:3000/api/swim-tides?beachId=${encodeURIComponent(reasWood.id)}`,
    );
    const lakeRes = await getSwimTidesRoute(lakeReq);
    const lakeBody = await lakeRes.json();

    expect(lakeRes.status).toBe(200);
    expect(lakeBody.available).toBe(false);
    expect(lakeBody.status).toBe("not_applicable");
    expect(lakeRes.headers.get("cache-control")).toContain("no-store");
  });

  it("also returns unconfigured when fetchAdmiraltyTidesForBeach is called without a key", async () => {
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const result = await fetchAdmiraltyTidesForBeach(portrush, { apiKey: "" });
    expect(result.available).toBe(false);
    expect(result.status).toBe("unconfigured");
    expect(result.cacheable).toBe(false);
  });
});

describe("DAERA Northern Ireland water quality feed and stale/fallback handling", () => {
  it("matches all 33 NI beaches in beaches.json to unique DAERA site IDs and documents fallback policy", () => {
    const niBeaches = getAllBeaches().filter((b) => b.authority === "DAERA");
    const sites = parseDaeraMonitoringPointsResponse(
      daeraMonitoringPointsFixture as DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>,
    );
    const siteIds = new Set(sites.map((s) => s.siteId));

    expect(niBeaches).toHaveLength(33);
    expect(sites).toHaveLength(33);

    const seenBeachDaeraIds = new Set<number>();
    for (const beach of niBeaches) {
      expect(beach.daeraSiteId).not.toBeNull();
      expect(siteIds.has(beach.daeraSiteId!)).toBe(true);
      expect(seenBeachDaeraIds.has(beach.daeraSiteId!)).toBe(false);
      seenBeachDaeraIds.add(beach.daeraSiteId!);
    }

    const meta = getSeedMetadata();
    expect(meta.sources.daeraWaterQuality?.matchedNiSitesCount).toBe(33);
    expect(meta.sources.daeraWaterQuality?.fallbackPolicy).toMatch(/weekly/i);
    expect(meta.sources.daeraWaterQuality?.fallbackPolicy).toMatch(/1 June to 15 September/i);
  });

  it("parses real DAERA monitoring points and sample results for Portrush Whiterocks and Rea's Wood", () => {
    const sites = parseDaeraMonitoringPointsResponse(
      daeraMonitoringPointsFixture as DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>,
    );
    const samples = parseDaeraSampleResultsResponse(
      daeraSampleResultsFixture as DaeraArcGisQueryResponse<DaeraSampleResultRaw>,
    );

    const portrushBeach = getBeachBySlug("portrush-whiterocks")!;
    const portrushSite = sites.find((s) => s.siteId === portrushBeach.daeraSiteId)!;
    const portrushSnap = buildDaeraBeachSnapshot({
      beachId: portrushBeach.id,
      site: portrushSite,
      samples,
      fetchedAtIso: "2026-10-25T12:00:00.000Z",
      now: new Date("2026-10-25T12:00:00.000Z"),
    });

    expect(portrushSnap.indicator).toBe("Excellent");
    expect(portrushSnap.blueGreenAlgaePresent).toBe(false);
    expect(portrushSnap.latestSample?.eColiCfuPer100ml).toBe(10);
    expect(portrushSnap.latestSample?.intestinalEnterococciCfuPer100ml).toBe(10);
    expect(portrushSnap.isStale).toBe(false);
    expect(portrushSnap.sampleAgeDays).toBeLessThanOrEqual(DAERA_STALE_SAMPLE_DAYS);

    // Same sample viewed in December (> 14 days later) MUST be marked stale so it is never shown as current.
    const portrushStale = buildDaeraBeachSnapshot({
      beachId: portrushBeach.id,
      site: portrushSite,
      samples,
      fetchedAtIso: "2026-12-07T08:00:00.000Z",
      now: new Date("2026-12-07T08:00:00.000Z"),
    });
    expect(portrushStale.isStale).toBe(true);
    expect(portrushStale.sampleAgeDays).toBeGreaterThan(DAERA_STALE_SAMPLE_DAYS);

    // Rea's Wood reports NoBathing and blue-green algae present.
    const reasBeach = getBeachBySlug("reas-wood")!;
    const reasSite = sites.find((s) => s.siteId === reasBeach.daeraSiteId)!;
    const reasSnap = buildDaeraBeachSnapshot({
      beachId: reasBeach.id,
      site: reasSite,
      samples,
      fetchedAtIso: "2026-08-26T12:00:00.000Z",
      now: new Date("2026-08-26T12:00:00.000Z"),
    });
    expect(reasSnap.indicator).toBe("NoBathing");
    expect(reasSnap.indicatorLabel).toBe("No bathing advised");
    expect(reasSnap.blueGreenAlgaePresent).toBe(true);
    expect(reasSnap.latestSample?.eColiCfuPer100ml).toBe(700);
    expect(reasSnap.latestSample?.intestinalEnterococciCfuPer100ml).toBe(400);
    expect(isInNiBathingSeason(new Date("2026-07-15T12:00:00Z"))).toBe(true);
    expect(isInNiBathingSeason(new Date("2026-12-07T12:00:00Z"))).toBe(false);
  });

  it("ignores invalid or unpublished DAERA sample rows", () => {
    const filtered = parseDaeraSampleResultsResponse({
      features: [
        {
          attributes: {
            OBJECTID: 1,
            wqa_location_id: 30052,
            result_numeric_value_ec: 999,
            result_numeric_value_ie: 999,
            water_quality_indicator: "Poor",
            invalid_result: "Yes",
            parent_site_active: "Yes",
            bga_present: "No",
            sampling_datetime: 1792400000000,
            Publish_To_Viewer: "Yes",
            last_edited_date: 1792400000000,
          },
        },
        {
          attributes: {
            OBJECTID: 2,
            wqa_location_id: 30052,
            result_numeric_value_ec: 500,
            result_numeric_value_ie: 500,
            water_quality_indicator: "Good",
            invalid_result: "No",
            parent_site_active: "Yes",
            bga_present: "No",
            sampling_datetime: 1792400000000,
            Publish_To_Viewer: "No",
            last_edited_date: 1792400000000,
          },
        },
      ],
    });
    expect(filtered).toEqual([]);
  });

  it("serves NI DAERA water quality through /api/swim/daera using fixtures", async () => {
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const layer0Match = {
      features: (
        daeraMonitoringPointsFixture as DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>
      ).features!.filter((f) => f.attributes.Unique_Site_ID_Code === portrush.daeraSiteId),
    };
    const table1Match = {
      features: (
        daeraSampleResultsFixture as DaeraArcGisQueryResponse<DaeraSampleResultRaw>
      ).features!.filter((f) => f.attributes.wqa_location_id === portrush.daeraSiteId),
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith(`${DAERA_ARCGIS_BASE}/0/query`)) {
        return new Response(JSON.stringify(layer0Match), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith(`${DAERA_ARCGIS_BASE}/1/query`)) {
        return new Response(JSON.stringify(table1Match), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected DAERA URL: ${url}`);
    });

    const req = new NextRequest(
      `http://localhost:3000/api/swim/daera?beachId=${encodeURIComponent(portrush.id)}`,
    );
    const res = await getDaeraRoute(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.siteId).toBe(30052);
    expect(body.indicator).toBe("Excellent");
    expect(body.latestSample.eColiCfuPer100ml).toBe(10);
  });

  it("enforces the exact 14-day staleness limit without flooring away fractional days", () => {
    const sampleIso = "2026-08-01T10:00:00.000Z";
    const site: DaeraSiteSummary = {
      siteId: 30052,
      name: "Portrush Whiterocks",
      region: "North Coast",
      siteType: "Coastal",
      status: "Confirmed",
      operator: "Causeway Coast and Glens Borough Council",
      profileUrl: null,
      indicator: "Excellent",
      sampledAtIso: sampleIso,
      lastEditedAtIso: sampleIso,
      overrideActive: false,
    };
    const samples: DaeraSampleResult[] = [
      {
        objectId: 1,
        siteId: 30052,
        sampledAtIso: sampleIso,
        indicator: "Excellent",
        eColiCfuPer100ml: 10,
        intestinalEnterococciCfuPer100ml: 10,
        blueGreenAlgaePresent: false,
      },
    ];

    // Exactly 14 days (14d 00h 00m 00s) is still within the 14-day window.
    const atExactLimit = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site,
      samples,
      fetchedAtIso: "2026-08-15T10:00:00.000Z",
      now: new Date("2026-08-15T10:00:00.000Z"),
    });
    expect(atExactLimit.isStale).toBe(false);
    expect(atExactLimit.sampleAgeDays).toBe(14);

    // 14 days + 1 second MUST be flagged stale (never delayed until day 15).
    const oneSecondOver = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site,
      samples,
      fetchedAtIso: "2026-08-15T10:00:01.000Z",
      now: new Date("2026-08-15T10:00:01.000Z"),
    });
    expect(oneSecondOver.isStale).toBe(true);
    expect(oneSecondOver.sampleAgeDays).toBe(14);
    expect(formatDaeraStaleAgeText(oneSecondOver.sampleAgeDays)).toBe("over 14 days ago");

    // 14 days + 12 hours MUST be flagged stale.
    const twelveHoursOver = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site,
      samples,
      fetchedAtIso: "2026-08-15T22:00:00.000Z",
      now: new Date("2026-08-15T22:00:00.000Z"),
    });
    expect(twelveHoursOver.isStale).toBe(true);
    expect(twelveHoursOver.sampleAgeDays).toBe(14);
  });

  it("never pairs a site indicator with a different sample timestamp", () => {
    const baseSite: DaeraSiteSummary = {
      siteId: 30052,
      name: "Portrush Whiterocks",
      region: "North Coast",
      siteType: "Coastal",
      status: "Confirmed",
      operator: "Causeway Coast and Glens Borough Council",
      profileUrl: null,
      indicator: "Poor",
      sampledAtIso: "2026-07-01T10:00:00.000Z",
      lastEditedAtIso: "2026-07-01T10:00:00.000Z",
      overrideActive: false,
    };
    const newerSample: DaeraSampleResult = {
      objectId: 2,
      siteId: 30052,
      sampledAtIso: "2026-08-10T10:00:00.000Z",
      indicator: "Excellent",
      eColiCfuPer100ml: 10,
      intestinalEnterococciCfuPer100ml: 10,
      blueGreenAlgaePresent: false,
    };

    // 1. Sample is newer than site: uses sample indicator AND sample timestamp together.
    const sampleNewer = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: baseSite,
      samples: [newerSample],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(sampleNewer.indicator).toBe("Excellent");
    expect(sampleNewer.dataAsOf.sample).toBe("2026-08-10T10:00:00.000Z");
    expect(sampleNewer.isStale).toBe(false);

    // 2. Site is newer than sample: uses site indicator AND site timestamp together.
    const siteNewer = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "Good",
        sampledAtIso: "2026-08-11T10:00:00.000Z",
      },
      samples: [
        {
          ...newerSample,
          indicator: "Excellent",
          sampledAtIso: "2026-07-20T10:00:00.000Z",
        },
      ],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(siteNewer.indicator).toBe("Good");
    expect(siteNewer.dataAsOf.sample).toBe("2026-08-11T10:00:00.000Z");
    expect(siteNewer.isStale).toBe(false);

    // 3. Site has WQI_Override active: uses the override indicator AND the site record's own
    // sample date (not the unrelated newer Table 1 sample's date), with edit time separate.
    const siteOverride = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "NoBathing",
        sampledAtIso: "2026-08-01T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [newerSample],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(siteOverride.indicator).toBe("NoBathing");
    expect(siteOverride.indicatorSource).toBe("override");
    expect(siteOverride.overrideActive).toBe(true);
    expect(siteOverride.dataAsOf.sample).toBe("2026-08-01T10:00:00.000Z");
    expect(siteOverride.dataAsOf.overrideEditedAt).toBe("2026-08-11T16:00:00.000Z");
    expect(siteOverride.isStale).toBe(false);

    // 4. Sample has null indicator while site has an old indicator: uses site indicator + old site date (stale).
    const sampleWithoutIndicator = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: baseSite,
      samples: [{ ...newerSample, indicator: null }],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(sampleWithoutIndicator.indicator).toBe("Poor");
    expect(sampleWithoutIndicator.dataAsOf.sample).toBe("2026-07-01T10:00:00.000Z");
    expect(sampleWithoutIndicator.isStale).toBe(true);

    // 5. Good override must not mask a Poor latest sample (RD-FIX3-09).
    const poorSampleMasked = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "Good",
        sampledAtIso: "2026-08-01T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [{ ...newerSample, indicator: "Poor", sampledAtIso: "2026-08-10T10:00:00.000Z" }],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(poorSampleMasked.indicator).toBe("Poor");
    expect(poorSampleMasked.indicatorSource).toBe("sample");
    expect(poorSampleMasked.overrideActive).toBe(true);
    expect(poorSampleMasked.dataAsOf.sample).toBe("2026-08-10T10:00:00.000Z");
    expect(poorSampleMasked.dataAsOf.overrideEditedAt).toBe("2026-08-11T16:00:00.000Z");

    // 6. Poor override worsens a Good latest sample and stays paired with the site override's
    // own sample date rather than borrowing the later Good sample's date (RD-FIX3-09C).
    const poorOverrideOverGood = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "Poor",
        sampledAtIso: "2026-07-20T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [{ ...newerSample, indicator: "Good", sampledAtIso: "2026-08-10T10:00:00.000Z" }],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(poorOverrideOverGood.indicator).toBe("Poor");
    expect(poorOverrideOverGood.indicatorSource).toBe("override");
    expect(poorOverrideOverGood.overrideActive).toBe(true);
    expect(poorOverrideOverGood.dataAsOf.sample).toBe("2026-07-20T10:00:00.000Z");
    expect(poorOverrideOverGood.dataAsOf.overrideEditedAt).toBe("2026-08-11T16:00:00.000Z");
    expect(poorOverrideOverGood.isStale).toBe(true);
    expect(poorOverrideOverGood.sampleAgeDays).toBe(23);

    // 7. Old Poor sample + newer site sample date with Good override must keep the
    // Poor sample's OWN old date rather than stamping it with the newer site date (RD-FIX3-09B).
    const oldPoorWithNewerSiteDate = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "Good",
        sampledAtIso: "2026-08-10T10:00:00.000Z",
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [{ ...newerSample, indicator: "Poor", sampledAtIso: "2026-06-25T10:00:00.000Z" }],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(oldPoorWithNewerSiteDate.indicator).toBe("Poor");
    expect(oldPoorWithNewerSiteDate.indicatorSource).toBe("sample");
    expect(oldPoorWithNewerSiteDate.dataAsOf.sample).toBe("2026-06-25T10:00:00.000Z");
    expect(oldPoorWithNewerSiteDate.isStale).toBe(true);
    expect(oldPoorWithNewerSiteDate.sampleAgeDays).toBe(48);

    // 8. Poor override with no site sample date does not borrow a Good sample's date (RD-FIX3-09C).
    const poorOverrideWithoutSiteDate = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: {
        ...baseSite,
        indicator: "Poor",
        sampledAtIso: null,
        lastEditedAtIso: "2026-08-11T16:00:00.000Z",
        overrideActive: true,
      },
      samples: [{ ...newerSample, indicator: "Good", sampledAtIso: "2026-08-10T10:00:00.000Z" }],
      fetchedAtIso: "2026-08-12T10:00:00.000Z",
      now: new Date("2026-08-12T10:00:00.000Z"),
    });
    expect(poorOverrideWithoutSiteDate.indicator).toBe("Poor");
    expect(poorOverrideWithoutSiteDate.indicatorSource).toBe("override");
    expect(poorOverrideWithoutSiteDate.dataAsOf.sample).toBeNull();
    expect(poorOverrideWithoutSiteDate.sampleAgeDays).toBeNull();
    expect(poorOverrideWithoutSiteDate.isStale).toBe(true);
  });
});

describe("DAERA override edit time is never a sample time (RD-FIX3-04)", () => {
  const site: DaeraSiteSummary = {
    siteId: 30052,
    name: "Portrush Whiterocks",
    region: "North Coast",
    siteType: "Coastal",
    status: "Confirmed",
    operator: "Causeway Coast and Glens Borough Council",
    profileUrl: null,
    indicator: "NoBathing",
    sampledAtIso: "2026-06-20T10:00:00.000Z",
    lastEditedAtIso: "2026-08-14T09:00:00.000Z",
    overrideActive: true,
  };
  const oldSample: DaeraSampleResult = {
    objectId: 7,
    siteId: 30052,
    sampledAtIso: "2026-06-25T10:00:00.000Z",
    indicator: "Excellent",
    eColiCfuPer100ml: 12,
    intestinalEnterococciCfuPer100ml: 8,
    blueGreenAlgaePresent: false,
  };
  const now = "2026-08-15T10:00:00.000Z";

  it("keeps an old override sample stale even when the override was edited yesterday", () => {
    const snap = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site,
      samples: [oldSample],
      fetchedAtIso: now,
      now: new Date(now),
    });
    expect(snap.indicator).toBe("NoBathing");
    expect(snap.indicatorSource).toBe("override");
    expect(snap.overrideActive).toBe(true);
    expect(snap.dataAsOf.sample).toBe("2026-06-20T10:00:00.000Z");
    expect(snap.dataAsOf.sample).not.toBe(site.lastEditedAtIso);
    expect(snap.dataAsOf.overrideEditedAt).toBe("2026-08-14T09:00:00.000Z");
    expect(snap.sampleAgeDays).toBe(56);
    expect(snap.isStale).toBe(true);
  });

  it("uses the site sample date when there are no sample rows, and never the edit time", () => {
    const snap = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site,
      samples: [],
      fetchedAtIso: now,
      now: new Date(now),
    });
    expect(snap.dataAsOf.sample).toBe("2026-06-20T10:00:00.000Z");
    expect(snap.isStale).toBe(true);
  });

  it("has no sample date and stays stale when only the edit time is known", () => {
    const snap = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: { ...site, sampledAtIso: null },
      samples: [],
      fetchedAtIso: now,
      now: new Date(now),
    });
    expect(snap.dataAsOf.sample).toBeNull();
    expect(snap.sampleAgeDays).toBeNull();
    expect(snap.isStale).toBe(true);
    expect(snap.dataAsOf.overrideEditedAt).toBe("2026-08-14T09:00:00.000Z");
  });

  it("reports no override edit time when no override is active", () => {
    const snap = buildDaeraBeachSnapshot({
      beachId: "NI-30052",
      site: { ...site, overrideActive: false, indicator: "Good" },
      samples: [oldSample],
      fetchedAtIso: now,
      now: new Date(now),
    });
    expect(snap.overrideActive).toBe(false);
    expect(snap.dataAsOf.overrideEditedAt).toBeNull();
  });
});

describe("Visible source credits and freshness entries for tides and DAERA", () => {
  it("credits Marine Institute ERDDAP, ADMIRALTY UK Tidal API, DAERA, Tailte Eireann and OSNI separately", () => {
    const ids = SWIM_DATA_SOURCES.map((s) => s.id);
    expect(ids).not.toContain("osi-osni-coastline");
    expect(ids).toContain("tailte-eireann");
    expect(ids).toContain("osni");
    expect(ids).toContain("daera-lakes");
    // The restacked seed (RD-FIX3-03) no longer uses an elevation fallback, so it is not credited.
    expect(ids).not.toContain("open-meteo-elevation");
    expect(ids).toContain("marine-institute-erddap");
    expect(ids).toContain("admiralty-uk-tidal-api");
    expect(ids).toContain("daera-bathing-water-feed");

    const tailte = SWIM_DATA_SOURCES.find((s) => s.id === "tailte-eireann")!;
    const osni = SWIM_DATA_SOURCES.find((s) => s.id === "osni")!;
    expect(tailte.url).not.toBe(osni.url);
    expect(osni.url).toContain("spatialni.gov.uk");

    for (const src of SWIM_DATA_SOURCES) {
      expect(src.url).toMatch(/^https:\/\//);
    }
  });

  it("reports tides and DAERA water quality freshness honestly on NI beaches", () => {
    const portrush = getBeachBySlug("portrush-whiterocks")!;
    const sites = parseDaeraMonitoringPointsResponse(
      daeraMonitoringPointsFixture as DaeraArcGisQueryResponse<DaeraMonitoringPointRaw>,
    );
    const samples = parseDaeraSampleResultsResponse(
      daeraSampleResultsFixture as DaeraArcGisQueryResponse<DaeraSampleResultRaw>,
    );
    const daera = buildDaeraBeachSnapshot({
      beachId: portrush.id,
      site: sites.find((s) => s.siteId === portrush.daeraSiteId)!,
      samples,
      fetchedAtIso: "2026-12-07T08:00:00.000Z",
      now: new Date("2026-12-07T08:00:00.000Z"),
    });

    const list = buildSourceFreshnessList({
      beach: portrush,
      marine: null,
      forecast: null,
      epa: null,
      daera,
      tides: {
        beachId: portrush.id,
        available: false,
        status: "unconfigured",
        provider: "admiralty-discovery",
        dataset: "ADMIRALTY UK Tidal API - Discovery",
        stationId: null,
        stationName: null,
        stationDistanceKm: null,
        datum: null,
        nextHigh: null,
        nextLow: null,
        upcomingEvents: [],
        dataAsOf: null,
        cacheable: false,
        note: "Waiting on ADMIRALTY_API_KEY in Vercel environment variables.",
      },
    });

    const tideEntry = list.find((e) => e.key === "tides");
    expect(tideEntry?.status).toBe("pending");
    expect(tideEntry?.sourceName).toContain("ADMIRALTY");

    const wqEntry = list.find((e) => e.key === "waterQuality");
    expect(wqEntry?.status).toBe("ok");
    expect(wqEntry?.sourceName).toContain("DAERA");
    expect(wqEntry?.note).toMatch(/days ago/i);
  });
});
