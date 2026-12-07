import { describe, expect, it } from "vitest";
import catalogJson from "@/data/stars/meteor-showers.json";
import imoSnapshotFixture from "../__fixtures__/imo-calendar-snapshot.json";
import imoTable5Fixture from "../__fixtures__/imo-table5-reference.json";
import {
  METEOR_SHOWER_CATALOG,
  METEOR_SHOWER_CATALOG_META,
  getUpcomingMeteorShowers,
  parseImoCalendarSnapshot,
} from "../meteor-showers";

const BELFAST = { lat: 54.5973, lon: -5.9301 };
const SYDNEY = { lat: -33.8688, lon: 151.2093 };

describe("STARS-04: Verified IMO meteor shower catalog & fixtures", () => {
  it("contains 13 verified annual meteor showers with valid coordinates, rates, and 2026/2027 peaks", () => {
    expect(METEOR_SHOWER_CATALOG_META.count).toBe(13);
    expect(METEOR_SHOWER_CATALOG).toHaveLength(13);
    expect(METEOR_SHOWER_CATALOG_META.verifiedYears).toEqual([2026, 2027]);
    expect(METEOR_SHOWER_CATALOG_META.sourceUrls).toContain("https://www.imo.net");

    const ids = new Set<string>();
    for (const shower of METEOR_SHOWER_CATALOG) {
      expect(ids.has(shower.id)).toBe(false);
      ids.add(shower.id);
      expect(shower.iauCode).toMatch(/^\d{3}\s[A-Z]{3}$/);
      expect(shower.radiantConstellation.length).toBeGreaterThan(0);
      expect(shower.radiantRaDeg).toBeGreaterThanOrEqual(0);
      expect(shower.radiantRaDeg).toBeLessThan(360);
      expect(shower.radiantDecDeg).toBeGreaterThanOrEqual(-90);
      expect(shower.radiantDecDeg).toBeLessThanOrEqual(90);
      expect(shower.activityStart).toMatch(/^\d{2}-\d{2}$/);
      expect(shower.activityEnd).toMatch(/^\d{2}-\d{2}$/);
      expect(shower.velocityKmSec).toBeGreaterThan(0);

      for (const yearKey of ["2026", "2027"] as const) {
        const peak = shower.peaksByYear[yearKey];
        expect(peak).toBeDefined();
        expect(peak.peakDate).toMatch(new RegExp(`^${yearKey}-\\d{2}-\\d{2}$`));
        expect(peak.zhr).toBeGreaterThan(0);
      }
    }
  });

  it("contains astronomy data only (no horoscope, zodiac, astrology, or em dashes)", () => {
    const serialized = JSON.stringify(catalogJson);
    expect(serialized.toLowerCase()).not.toMatch(/horoscope|zodiac|astrology|birth chart|sun sign/);
    expect(serialized).not.toContain("—");
  });

  it("parses the saved raw IMO web calendar snapshot fixture accurately", () => {
    const parsed = parseImoCalendarSnapshot(imoSnapshotFixture);
    expect(parsed).toHaveLength(12);

    const gem = parsed.find((s) => s.id === "geminids");
    expect(gem).toBeDefined();
    expect(gem?.peakYear).toBe(2026);
    expect(gem?.peakWindowStartDate).toBe("2026-12-13");
    expect(gem?.peakWindowEndDate).toBe("2026-12-14");
    expect(gem?.zhr).toBe(150);
    expect(gem?.radiantRaDeg).toBeCloseTo(112, 0);
    expect(gem?.radiantDecDeg).toBeCloseTo(33, 0);

    const qua = parsed.find((s) => s.id === "quadrantids");
    expect(qua).toBeDefined();
    expect(qua?.peakYear).toBe(2027);
    expect(qua?.peakWindowEndDate).toBe("2027-01-04");
    expect(qua?.radiantRaDeg).toBeCloseTo(230, 0);
    expect(qua?.radiantDecDeg).toBeCloseTo(49, 0);
  });
});

describe("STARS-04: Acceptance test 1 - Peak dates match verified IMO 2026 and 2027 sources", () => {
  it("matches every 2026 peak date and ZHR from IMO Calendar 2026 Table 5", () => {
    const expected2026 = imoTable5Fixture.years["2026"];
    for (const [id, ref] of Object.entries(expected2026)) {
      const entry = METEOR_SHOWER_CATALOG.find((s) => s.id === id);
      expect(entry, `Missing shower ${id}`).toBeDefined();
      expect(entry!.peaksByYear["2026"].peakDate).toBe(ref.peakDate);
      expect(entry!.peaksByYear["2026"].zhr).toBe(ref.zhr);
    }
  });

  it("matches every 2027 peak date and ZHR from IMO Calendar 2027 Table 5", () => {
    const expected2027 = imoTable5Fixture.years["2027"];
    for (const [id, ref] of Object.entries(expected2027)) {
      const entry = METEOR_SHOWER_CATALOG.find((s) => s.id === id);
      expect(entry, `Missing shower ${id}`).toBeDefined();
      expect(entry!.peaksByYear["2027"].peakDate).toBe(ref.peakDate);
      expect(entry!.peaksByYear["2027"].zhr).toBe(ref.zhr);
    }
  });
});

describe("STARS-04: Acceptance test 2 - Past showers are never shown as upcoming", () => {
  it("on 7 Dec 2026, excludes all earlier 2026 showers and starts with 2026 Geminids, 2026 Ursids, then 2027 Quadrantids", () => {
    const refDate = new Date("2026-12-07T12:00:00Z");
    const result = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: refDate,
    });

    expect(result.calendarExpired).toBe(false);
    expect(result.upcoming.length).toBeGreaterThanOrEqual(10);

    // First three upcoming showers in chronological order
    expect(result.upcoming[0].id).toBe("geminids");
    expect(result.upcoming[0].peakYear).toBe(2026);
    expect(result.upcoming[0].peakDate).toBe("2026-12-14");
    expect(result.upcoming[0].isActiveTonight).toBe(true); // active Dec 4-20

    expect(result.upcoming[1].id).toBe("ursids");
    expect(result.upcoming[1].peakYear).toBe(2026);
    expect(result.upcoming[1].peakDate).toBe("2026-12-22");

    expect(result.upcoming[2].id).toBe("quadrantids");
    expect(result.upcoming[2].peakYear).toBe(2027);
    expect(result.upcoming[2].peakDate).toBe("2027-01-04");

    // No past 2026 showers appear, each shower appears at most once, and list is chronological
    const seenIds = new Set<string>();
    let prevPeakMs = 0;
    for (const shower of result.upcoming) {
      expect(seenIds.has(shower.id)).toBe(false);
      seenIds.add(shower.id);
      expect(shower.bestNightEndMs).toBeGreaterThanOrEqual(refDate.getTime());
      expect(shower.peakSortMs).toBeGreaterThanOrEqual(prevPeakMs);
      prevPeakMs = shower.peakSortMs;
      if (shower.peakYear === 2026) {
        expect(["geminids", "ursids"]).toContain(shower.id);
      }
    }
  });

  it("excludes 2026 Perseids after its peak night has passed (14 Aug 2026 midday)", () => {
    const refDate = new Date("2026-08-14T12:00:00Z");
    const result = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: refDate,
    });

    const perseids2026 = result.upcoming.find(
      (s) => s.id === "perseids" && s.peakYear === 2026,
    );
    expect(perseids2026).toBeUndefined();
    expect(result.upcoming[0].id).toBe("draconids");
    expect(result.upcoming[0].peakDate).toBe("2026-10-09");
  });

  it("keeps 2026 Perseids in the list and flags isPeakTonight during its peak night (12-13 Aug 2026)", () => {
    const eveningBefore = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-08-12T22:00:00Z"),
    });
    expect(eveningBefore.upcoming[0].id).toBe("perseids");
    expect(eveningBefore.upcoming[0].peakYear).toBe(2026);
    expect(eveningBefore.upcoming[0].isPeakTonight).toBe(true);

    const preDawnPeak = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-08-13T02:30:00Z"),
    });
    expect(preDawnPeak.upcoming[0].id).toBe("perseids");
    expect(preDawnPeak.upcoming[0].peakYear).toBe(2026);
    expect(preDawnPeak.upcoming[0].isPeakTonight).toBe(true);
  });

  it("never invents unverified 2028+ peak dates once the 2026-2027 IMO calendar expires", () => {
    const result = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2028-02-01T12:00:00Z"),
    });

    expect(result.calendarExpired).toBe(true);
    expect(result.upcoming).toEqual([]);
  });
});

describe("STARS-04: Moon interference and best-night call", () => {
  it("flags Full Moon showers as washed out (2026 Quadrantids, 2026 Ursids, 2027 Geminids)", () => {
    const jan2026 = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-01-01T12:00:00Z"),
    });
    const qua2026 = jan2026.upcoming.find((s) => s.id === "quadrantids");
    expect(qua2026?.moonInterference.level).toBe("high");
    expect(qua2026?.moonInterference.washedOut).toBe(true);
    expect(qua2026?.moonInterference.illuminationPercent).toBeGreaterThanOrEqual(95);
    expect(qua2026?.bestNightCall.toLowerCase()).toMatch(/wash|moon|bright/);

    const dec2026 = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });
    const urs2026 = dec2026.upcoming.find((s) => s.id === "ursids" && s.peakYear === 2026);
    expect(urs2026?.moonInterference.level).toBe("high");
    expect(urs2026?.moonInterference.washedOut).toBe(true);

    const dec2027 = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2027-12-01T12:00:00Z"),
    });
    const gem2027 = dec2027.upcoming.find((s) => s.id === "geminids" && s.peakYear === 2027);
    expect(gem2027?.moonInterference.level).toBe("high");
    expect(gem2027?.moonInterference.washedOut).toBe(true);
  });

  it("flags moon-free showers with none/low interference (2026 Perseids, 2026 Geminids, 2027 Quadrantids)", () => {
    const aug2026 = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-08-01T12:00:00Z"),
    });
    const per2026 = aug2026.upcoming.find((s) => s.id === "perseids");
    expect(per2026?.moonInterference.level).toBe("none");
    expect(per2026?.moonInterference.washedOut).toBe(false);
    expect(per2026?.bestNightEveningDate).toBe("2026-08-12");
    expect(per2026?.bestNightMorningDate).toBe("2026-08-13");

    const dec2026 = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });
    const gem2026 = dec2026.upcoming.find((s) => s.id === "geminids" && s.peakYear === 2026);
    expect(["none", "low"]).toContain(gem2026?.moonInterference.level);
    expect(gem2026?.moonInterference.washedOut).toBe(false);

    const qua2027 = dec2026.upcoming.find((s) => s.id === "quadrantids" && s.peakYear === 2027);
    expect(qua2027?.moonInterference.level).toBe("none");
    expect(qua2027?.moonInterference.washedOut).toBe(false);
    expect(qua2027?.bestNightEveningDate).toBe("2027-01-03");
    expect(qua2027?.bestNightMorningDate).toBe("2027-01-04");
  });

  it("adapts radiant visibility to the observer's latitude (Belfast vs Sydney)", () => {
    const refDate = new Date("2026-12-07T12:00:00Z");

    const belfast = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: refDate,
    });
    const belfastUrsids = belfast.upcoming.find((s) => s.id === "ursids" && s.peakYear === 2026);
    expect(belfastUrsids?.radiantRises).toBe(true);
    expect(belfastUrsids!.maxRadiantAltitudeDeg).toBeGreaterThan(50);

    const sydney = getUpcomingMeteorShowers({
      lat: SYDNEY.lat,
      lon: SYDNEY.lon,
      referenceDate: refDate,
    });
    const sydneyUrsids = sydney.upcoming.find((s) => s.id === "ursids" && s.peakYear === 2026);
    expect(sydneyUrsids?.radiantRises).toBe(false);
    expect(sydneyUrsids!.maxRadiantAltitudeDeg).toBeLessThanOrEqual(0);
    expect(sydneyUrsids?.bestNightCall.toLowerCase()).toContain("below the horizon");
  });
});
