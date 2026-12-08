import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import catalogJson from "@/data/stars/meteor-showers.json";
import imoSnapshotFixture from "../__fixtures__/imo-calendar-snapshot.json";
import imoManifest from "../__fixtures__/imo/manifest.json";
import {
  extractImoPdfPages,
  parseImoExtractText,
  parseImoTable5Rows,
  verifyCatalogAgainstImoData,
} from "../imo-calendar-pdf";
import {
  METEOR_SHOWER_CATALOG,
  METEOR_SHOWER_CATALOG_META,
  getNextMeteorShowerChangeMs,
  getUpcomingMeteorShowers,
  parseImoCalendarSnapshot,
  scheduleMeteorShowerRefresh,
  selectUnpassedMeteorShowers,
} from "../meteor-showers";

const BELFAST = { lat: 54.5973, lon: -5.9301 };
const SYDNEY = { lat: -33.8688, lon: 151.2093 };
const IMO_FIXTURE_DIR = path.resolve(__dirname, "../__fixtures__/imo");

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("STARS-04: Verified IMO meteor shower catalog & fixtures", () => {
  it("contains 13 verified annual meteor showers with valid coordinates, rates, and 2026/2027 peaks", () => {
    expect(METEOR_SHOWER_CATALOG_META.count).toBe(13);
    expect(METEOR_SHOWER_CATALOG).toHaveLength(13);
    expect(METEOR_SHOWER_CATALOG_META.verifiedYears).toEqual([2026, 2027]);
    expect(METEOR_SHOWER_CATALOG_META.sourceUrls).toContain("https://www.imo.net");
    expect(METEOR_SHOWER_CATALOG_META.sourceSha256?.["cal2026.pdf"]).toBe(
      imoManifest.calendars["2026"].pdfSha256,
    );
    expect(METEOR_SHOWER_CATALOG_META.sourceSha256?.["cal2027.pdf"]).toBe(
      imoManifest.calendars["2027"].pdfSha256,
    );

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

  it("decodes FlateDecode PDF streams and parses IMO Table 5 rows directly", () => {
    const sampleStream =
      "BT /F1 10 Tf (Geminids \\(004 GEM\\) Dec 04{Dec 20 Dec 14 262 : 2 112 +33 35 2.6 150) Tj ET";
    const compressed = deflateSync(Buffer.from(sampleStream, "latin1"));
    const fakePdf = Buffer.concat([
      Buffer.from("%PDF-1.5\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"),
      compressed,
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
    ]);

    const pages = extractImoPdfPages(fakePdf);
    expect(pages).toHaveLength(1);
    const rows = parseImoTable5Rows(pages[0], 2026, ["004 GEM"]);
    expect(rows["004 GEM"].peakDate).toBe("2026-12-14");
    expect(rows["004 GEM"].solarLongitudeDeg).toBe(262.2);
    expect(rows["004 GEM"].zhr).toBe(150);
    expect(rows["004 GEM"].radiantRaDeg).toBe(112);
    expect(rows["004 GEM"].radiantDecDeg).toBe(33);
  });
});

describe("STARS-04: Acceptance test 1 - Peak dates match verified IMO 2026 and 2027 PDF extracts", () => {
  it("matches every 2026 and 2027 peak date, UTC time, solar longitude, ZHR, activity span, velocity, and radiant parsed from verbatim IMO PDF extracts", () => {
    const orderedCodes = METEOR_SHOWER_CATALOG.map((s) => s.iauCode);

    const extract2026 = fs.readFileSync(
      path.join(IMO_FIXTURE_DIR, imoManifest.calendars["2026"].extractFile),
      "utf8",
    );
    const extract2027 = fs.readFileSync(
      path.join(IMO_FIXTURE_DIR, imoManifest.calendars["2027"].extractFile),
      "utf8",
    );

    expect(sha256(extract2026)).toBe(imoManifest.calendars["2026"].extractSha256);
    expect(sha256(extract2027)).toBe(imoManifest.calendars["2027"].extractSha256);

    const parsed2026 = parseImoExtractText(extract2026, 2026, orderedCodes);
    const parsed2027 = parseImoExtractText(extract2027, 2027, orderedCodes);

    expect(Object.keys(parsed2026.table5Rows)).toHaveLength(13);
    expect(Object.keys(parsed2027.table5Rows)).toHaveLength(13);

    const mismatches = verifyCatalogAgainstImoData(METEOR_SHOWER_CATALOG, {
      "2026": parsed2026,
      "2027": parsed2027,
    });
    expect(mismatches).toEqual([]);
  });
});

describe("RD-FIX3-06: Catalog matches an independent pypdf extract of the official IMO PDFs", () => {
  const MONTHS: Record<string, string> = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
    Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
  };
  const ROW =
    /\((\d{3} [A-Z]{3})\)\s*(\w{3}) ?(\d{2})\s*\u2013\s*(\w{3}) ?(\d{2}) (\w{3}) (\d{2}) (\d+) ?(?:\.\u25e6(\d+)|\u25e6).* (\d+\+?)$/;

  for (const year of ["2026", "2027"] as const) {
    it(`matches every ${year} peak date, activity span, solar longitude and ZHR in the independent extract`, () => {
      const cal = imoManifest.calendars[year];
      const extract = fs.readFileSync(
        path.join(IMO_FIXTURE_DIR, cal.independentExtract.file),
        "utf8",
      );
      expect(sha256(extract)).toBe(cal.independentExtract.sha256);
      // The extract header records the PDF it came from; it must be the same
      // PDF (by sha256 and URL) that the catalog cites.
      expect(extract).toContain(`# URL: ${cal.url}`);
      expect(extract).toContain(`# PDF sha256: ${cal.pdfSha256}`);
      expect(METEOR_SHOWER_CATALOG_META.sourceUrls).toContain(cal.url);

      const rows = new Map<string, RegExpMatchArray>();
      for (const line of extract.split("\n")) {
        if (line.startsWith("#") || line.trim() === "") continue;
        const match = line.match(ROW);
        expect(match, `unparsed row: ${line}`).not.toBeNull();
        rows.set(match![1], match!);
      }
      expect(rows.size).toBe(13);

      for (const shower of METEOR_SHOWER_CATALOG) {
        const row = rows.get(shower.iauCode);
        expect(row, `${shower.iauCode} missing from ${year} extract`).toBeDefined();
        const [, , aMon, aDay, eMon, eDay, pMon, pDay, lonInt, lonFrac, zhrLabel] = row!;
        const peak = shower.peaksByYear[year];
        expect(peak.peakDate, `${shower.id} ${year} peak date`).toBe(
          `${year}-${MONTHS[pMon]}-${pDay}`,
        );
        expect(shower.activityStart).toBe(`${MONTHS[aMon]}-${aDay}`);
        expect(shower.activityEnd).toBe(`${MONTHS[eMon]}-${eDay}`);
        expect(peak.solarLongitudeDeg).toBe(Number(lonFrac ? `${lonInt}.${lonFrac}` : lonInt));
        // zhrLabel can carry the calendar's text-section wording (for example
        // "20+"), so only the Table 5 number is compared here.
        expect(peak.zhr, `${shower.id} ${year} ZHR`).toBe(Number(zhrLabel.replace("+", "")));
      }
    });
  }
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
      expect(shower.peakCutoffMs).toBeGreaterThanOrEqual(refDate.getTime());
      expect(shower.bestNightEndMs).toBeGreaterThanOrEqual(refDate.getTime());
      if (shower.peakUtcIso) {
        expect(Date.parse(shower.peakUtcIso)).toBeGreaterThanOrEqual(refDate.getTime());
      }
      expect(shower.peakSortMs).toBeGreaterThanOrEqual(prevPeakMs);
      prevPeakMs = shower.peakSortMs;
      if (shower.peakYear === 2026) {
        expect(["geminids", "ursids"]).toContain(shower.id);
      }
    }
  });

  it("at Belfast on 14 Dec 2026 at 15:00 UTC, excludes 2026 Geminids because its 14:00 UTC peak has passed", () => {
    const beforePeak = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-14T13:59:00Z"),
    });
    expect(beforePeak.upcoming[0].id).toBe("geminids");
    expect(beforePeak.upcoming[0].peakYear).toBe(2026);
    expect(beforePeak.upcoming[0].isPeakTonight).toBe(true);

    const justAfterPeak = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-14T14:01:00Z"),
    });
    expect(
      justAfterPeak.upcoming.find((s) => s.id === "geminids" && s.peakYear === 2026),
    ).toBeUndefined();
    expect(justAfterPeak.upcoming[0].id).toBe("ursids");
    expect(justAfterPeak.upcoming[0].peakYear).toBe(2026);

    const oneHourAfterPeak = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-14T15:00:00Z"),
    });
    expect(
      oneHourAfterPeak.upcoming.find((s) => s.id === "geminids" && s.peakYear === 2026),
    ).toBeUndefined();
    expect(oneHourAfterPeak.upcoming[0].id).toBe("ursids");
    expect(oneHourAfterPeak.upcoming[0].peakYear).toBe(2026);
    expect(oneHourAfterPeak.upcoming[0].isPeakTonight).toBe(false);

    const nextGeminids = oneHourAfterPeak.upcoming.find((s) => s.id === "geminids");
    expect(nextGeminids?.peakYear).toBe(2027);
    expect(nextGeminids?.peakDate).toBe("2027-12-14");
  });

  it("excludes broad date-only showers once their peak date passes (2026 Orionids on 22 Oct 2026)", () => {
    const afterOrionids = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-10-22T00:01:00Z"),
    });
    expect(
      afterOrionids.upcoming.find((s) => s.id === "orionids" && s.peakYear === 2026),
    ).toBeUndefined();
    expect(afterOrionids.upcoming[0].id).toBe("southern-taurids");
    expect(afterOrionids.upcoming[0].peakYear).toBe(2026);
  });

  it("excludes 2026 Perseids after its peak time passes (13 Aug 2026 03:01 UTC and 14 Aug midday)", () => {
    const justAfterPerseids = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-08-13T03:01:00Z"),
    });
    expect(
      justAfterPerseids.upcoming.find((s) => s.id === "perseids" && s.peakYear === 2026),
    ).toBeUndefined();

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

describe("RD-FIX3-06: an open page drops a passed peak at the peak instant, not on a minute tick", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const isGem2026 = (s: { id: string; peakYear: number }) =>
    s.id === "geminids" && s.peakYear === 2026;

  it("shows the 14:00 UTC 2026 Geminids peak at 13:59:30 and removes it by 14:00:10 with no minute tick", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T13:59:30Z"));

    const compute = () =>
      getUpcomingMeteorShowers({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        referenceDate: new Date(Date.now()),
      }).upcoming;

    // The page computed its list at 13:59:30 (as after a minute tick).
    let shown = compute();
    expect(shown.find(isGem2026)?.peakCutoffMs).toBe(Date.parse("2026-12-14T14:00:00Z"));
    expect(selectUnpassedMeteorShowers(shown, Date.now()).some(isGem2026)).toBe(true);

    // Only the peak timer is armed: no 60-second interval runs in this test.
    let refreshes = 0;
    scheduleMeteorShowerRefresh(shown, Date.now(), () => {
      refreshes += 1;
      shown = compute();
    });
    expect(vi.getTimerCount()).toBe(1);

    // 14:00:10, 40 seconds later and well before the next 14:00:30 minute tick.
    vi.advanceTimersByTime(40_000);
    expect(new Date(Date.now()).toISOString()).toBe("2026-12-14T14:00:10.000Z");
    expect(refreshes).toBe(1);
    expect(shown.some(isGem2026)).toBe(false);
    expect(shown[0].id).toBe("ursids");
  });

  it("fires the refresh at the first millisecond after the peak cutoff", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T13:59:30Z"));
    const list = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(Date.now()),
    }).upcoming;
    expect(getNextMeteorShowerChangeMs(list, Date.now())).toBe(
      Date.parse("2026-12-14T14:00:00.001Z"),
    );

    let fired = false;
    scheduleMeteorShowerRefresh(list, Date.now(), () => {
      fired = true;
    });
    vi.advanceTimersByTime(30_000);
    expect(fired).toBe(false);
    vi.advanceTimersByTime(1);
    expect(fired).toBe(true);
  });

  it("a stale list rendered at 14:00:10 no longer includes the passed 2026 Geminids peak", () => {
    const staleList = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-14T13:59:30Z"),
    }).upcoming;
    expect(staleList.some(isGem2026)).toBe(true);
    const rendered = selectUnpassedMeteorShowers(staleList, Date.parse("2026-12-14T14:00:10Z"));
    expect(rendered.some(isGem2026)).toBe(false);
    expect(rendered[0].id).toBe("ursids");
  });

  it("rearm after the cutoff immediately drops a peak that passed between render and effect", () => {
    vi.useFakeTimers();
    // Render just before 14:00 - the committed list still includes Geminids.
    vi.setSystemTime(new Date("2026-12-14T13:59:59.500Z"));
    const shown = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(Date.now()),
    }).upcoming;
    expect(shown.find(isGem2026)?.peakCutoffMs).toBe(Date.parse("2026-12-14T14:00:00Z"));
    expect(selectUnpassedMeteorShowers(shown, Date.now()).some(isGem2026)).toBe(true);

    // Effect runs after 14:00:00.001 - the helper would otherwise skip the
    // already-passed cutoff and leave Geminids until a minute tick.
    vi.setSystemTime(new Date("2026-12-14T14:00:00.001Z"));
    expect(getNextMeteorShowerChangeMs(shown, Date.now())).not.toBe(
      Date.parse("2026-12-14T14:00:00.001Z"),
    );

    let refreshes = 0;
    let liveShown = shown;
    scheduleMeteorShowerRefresh(shown, Date.now(), () => {
      refreshes += 1;
      liveShown = getUpcomingMeteorShowers({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        referenceDate: new Date(Date.now()),
      }).upcoming;
    });

    // Immediate refresh: peak gone with no 60-second tick and no pending timer.
    expect(refreshes).toBe(1);
    expect(liveShown.some(isGem2026)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("location change at 13:59:50 rearms the peak timer from a fresh clock, not the 13:59:30 tick", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T13:59:30Z"));

    // Page computed its list on the last minute tick.
    const staleNowMs = Date.now();
    const shown = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(staleNowMs),
    }).upcoming;
    expect(shown.find(isGem2026)?.peakCutoffMs).toBe(Date.parse("2026-12-14T14:00:00Z"));

    // 20 seconds later a location change recomputes and rearms, but React
    // state still holds the stale tick. The component must pass Date.now().
    vi.advanceTimersByTime(20_000);
    expect(new Date(Date.now()).toISOString()).toBe("2026-12-14T13:59:50.000Z");

    // Stale nowMs would schedule a 30.001s delay and fire at 14:00:20.
    expect(getNextMeteorShowerChangeMs(shown, staleNowMs)! - staleNowMs).toBe(30_001);

    let refreshes = 0;
    let liveShown = shown;
    // Same call shape as StarsTonightApp after a location change: delay from
    // Date.now(), then refresh nowMs; render filter also uses a fresh clock.
    scheduleMeteorShowerRefresh(shown, Date.now(), () => {
      refreshes += 1;
      liveShown = getUpcomingMeteorShowers({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        referenceDate: new Date(Date.now()),
      }).upcoming;
    });
    expect(vi.getTimerCount()).toBe(1);

    // Peak cutoff is 10s away from the fresh clock, not 30s from the stale tick.
    vi.advanceTimersByTime(10_000);
    expect(new Date(Date.now()).toISOString()).toBe("2026-12-14T14:00:00.000Z");
    expect(refreshes).toBe(0);
    vi.advanceTimersByTime(1);
    expect(refreshes).toBe(1);
    expect(liveShown.some(isGem2026)).toBe(false);

    // By 14:00:10 the render-time filter also drops the peak with no minute tick.
    vi.advanceTimersByTime(9_999);
    expect(new Date(Date.now()).toISOString()).toBe("2026-12-14T14:00:10.000Z");
    expect(
      selectUnpassedMeteorShowers(shown, Math.max(staleNowMs, Date.now())).some(isGem2026),
    ).toBe(false);
  });

  it("cancels the pending timer when the page moves on", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T13:59:30Z"));
    const list = getUpcomingMeteorShowers({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(Date.now()),
    }).upcoming;
    const cancel = scheduleMeteorShowerRefresh(list, Date.now(), () => {
      throw new Error("should not fire after cancel");
    });
    cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
  });
});
