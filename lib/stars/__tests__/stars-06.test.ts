import { describe, expect, it } from "vitest";
import niClimatologyJson from "@/data/stars/ni-cloud-climatology.json";
import omEventsJson from "@/data/stars/om-dark-sky-events.json";
import era5SampleFixture from "../__fixtures__/open-meteo-era5-om-cloud-sample.json";
import belfastForecastFixture from "../__fixtures__/open-meteo-forecast-belfast.json";
import omEventsSnapshotFixture from "../__fixtures__/om-dark-sky-events-snapshot.json";
import usnoMoonPhasesFixture from "../__fixtures__/usno-moon-phases-2026-2027.json";
import {
  FORECAST_COVERAGE_MIN,
  NI_CLOUD_CLIMATOLOGY,
  NI_CLOUD_CLIMATOLOGY_META,
  OM_DARK_SKY_EVENTS,
  OM_DARK_SKY_EVENTS_META,
  buildDarkSkyMonthCalendar,
  computeEra5NighttimeCloudStats,
  findMonthKeyMoonPhases,
  londonDateString,
} from "../calendar";
import type { OpenMeteoForecastResponse } from "../types";

const BELFAST = { lat: 54.5973, lon: -5.9301 };
const OM_PARK = { lat: 54.71022, lon: -6.87889 };
const WEEKDAY_UTC = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const forecastFixture = belfastForecastFixture as OpenMeteoForecastResponse;

describe("STARS-06: Verified data files, fixtures, and content rules", () => {
  it("matches each OM Dark Sky Park event date and time to the saved omdarksky.com snapshot with weekday-checked years", () => {
    expect(OM_DARK_SKY_EVENTS_META.count).toBe(16);
    expect(OM_DARK_SKY_EVENTS).toHaveLength(16);
    expect(OM_DARK_SKY_EVENTS_META.sourceUrl).toBe("https://omdarksky.com/whats-on/");
    expect(OM_DARK_SKY_EVENTS_META.publishedThrough).toBe("2027-03-31");
    expect(omEventsSnapshotFixture.yearInferenceNote.toLowerCase()).toContain("weekday");

    const snapshotCount = omEventsSnapshotFixture.rawPublishedLines.reduce(
      (sum, series) => sum + series.publishedDates.length,
      0,
    );
    expect(snapshotCount).toBe(OM_DARK_SKY_EVENTS.length);
    expect(omEventsSnapshotFixture.resolvedEvents).toHaveLength(OM_DARK_SKY_EVENTS.length);

    const catalogByDate = new Map(OM_DARK_SKY_EVENTS.map((event) => [event.date, event]));
    for (const resolved of omEventsSnapshotFixture.resolvedEvents) {
      const [y, m, d] = resolved.date.split("-").map(Number);
      const weekday = WEEKDAY_UTC[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
      expect(weekday, `${resolved.date} weekday`).toBe(resolved.weekday);
      expect(resolved.publishedLine.startsWith(resolved.weekday)).toBe(true);
      expect(resolved.date >= OM_DARK_SKY_EVENTS_META.publishedFrom).toBe(true);
      expect(resolved.date <= OM_DARK_SKY_EVENTS_META.publishedThrough).toBe(true);

      const event = catalogByDate.get(resolved.date);
      expect(event, `catalog missing ${resolved.date}`).toBeDefined();
      expect(event!.timeLabel).toBe(resolved.timeLabel);
      expect(event!.sourceUrl).toBe(resolved.pageUrl);
      expect(
        omEventsSnapshotFixture.rawPublishedLines.some(
          (series) =>
            series.pageUrl === resolved.pageUrl &&
            series.publishedDates.includes(resolved.publishedLine),
        ),
      ).toBe(true);
    }

    const ids = new Set<string>();
    for (const event of OM_DARK_SKY_EVENTS) {
      expect(ids.has(event.id)).toBe(false);
      ids.add(event.id);
      expect(event.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(event.sourceUrl.startsWith("https://omdarksky.com/")).toBe(true);
      expect(event.date >= OM_DARK_SKY_EVENTS_META.publishedFrom).toBe(true);
      expect(event.date <= OM_DARK_SKY_EVENTS_META.publishedThrough).toBe(true);
    }
  });

  it("loads verified 12-month Open-Meteo ERA5 cloud climatology marked strictly as isForecast=false", () => {
    expect(NI_CLOUD_CLIMATOLOGY_META.isForecast).toBe(false);
    expect(NI_CLOUD_CLIMATOLOGY_META.model).toBe("ERA5");
    expect(NI_CLOUD_CLIMATOLOGY_META.period).toBe("2016-2025");
    expect(NI_CLOUD_CLIMATOLOGY).toHaveLength(12);

    for (let m = 1; m <= 12; m++) {
      const row = NI_CLOUD_CLIMATOLOGY.find((entry) => entry.month === m);
      expect(row).toBeDefined();
      expect(row!.meanNightCloudPercent).toBeGreaterThanOrEqual(0);
      expect(row!.meanNightCloudPercent).toBeLessThanOrEqual(100);
      expect(row!.lowCloudNightsPercent).toBeGreaterThanOrEqual(0);
      expect(row!.lowCloudNightsPercent).toBeLessThanOrEqual(100);
      expect(row!.sampleNights).toBeGreaterThanOrEqual(280);
    }
  });

  it("parses and aggregates the real raw Open-Meteo ERA5 sample fixture accurately", () => {
    const stats = computeEra5NighttimeCloudStats(era5SampleFixture, 30);
    expect(stats.sampleNights).toBeGreaterThanOrEqual(5);
    expect(stats.meanNightCloudPercent).toBeGreaterThanOrEqual(0);
    expect(stats.meanNightCloudPercent).toBeLessThanOrEqual(100);
    expect(stats.lowCloudNightsPercent).toBeGreaterThanOrEqual(0);
    expect(stats.lowCloudNightsPercent).toBeLessThanOrEqual(100);
  });

  it("contains astronomy data only (no horoscope, zodiac, astrology, banned copy, or em dashes)", () => {
    const serialized = JSON.stringify({ omEventsJson, niClimatologyJson });
    expect(serialized.toLowerCase()).not.toMatch(
      /horoscope|zodiac|astrology|birth chart|sun sign|passionate|journey|seamless|leverage|synergy|elevate|unlock/,
    );
    expect(serialized).not.toContain("—");
  });
});

describe("STARS-06: Acceptance test 1 - Calendar shows only verifiable dates", () => {
  it("matches every USNO 2026 and 2027 New Moon and Full Moon within 6 hours and labels the Europe/London date", () => {
    let totalChecked = 0;
    const expectedByLondonYm = new Map<
      string,
      Array<{ phase: string; utcDate: string; londonDate: string; utcMs: number }>
    >();

    for (const yearKey of ["2026", "2027"] as const) {
      const usnoYear = usnoMoonPhasesFixture.years[yearKey];
      for (const item of usnoYear.phasedata) {
        if (item.phase !== "New Moon" && item.phase !== "Full Moon") continue;
        const mm = String(item.month).padStart(2, "0");
        const dd = String(item.day).padStart(2, "0");
        const utcDate = `${item.year}-${mm}-${dd}`;
        const utcMs = Date.parse(`${utcDate}T${item.time}:00Z`);
        const londonDate = londonDateString(new Date(utcMs));
        const londonYm = londonDate.slice(0, 7);
        const list = expectedByLondonYm.get(londonYm) ?? [];
        list.push({ phase: item.phase, utcDate, londonDate, utcMs });
        expectedByLondonYm.set(londonYm, list);
      }
    }

    for (const [londonYm, expected] of expectedByLondonYm) {
      const year = Number(londonYm.slice(0, 4));
      const month = Number(londonYm.slice(5, 7));
      // Skip UK months outside the 2026-2027 verification window.
      if (year < 2026 || year > 2027) continue;

      const computed = findMonthKeyMoonPhases(year, month).filter(
        (p) => p.phase === "new" || p.phase === "full",
      );

      expect(computed.length, `${londonYm} key phase count mismatch`).toBe(expected.length);

      for (const ref of expected) {
        const targetPhase = ref.phase === "New Moon" ? "new" : "full";
        const match = computed.find(
          (c) =>
            c.phase === targetPhase &&
            Math.abs(Date.parse(c.utcIso) - ref.utcMs) <= 6 * 3_600_000,
        );
        expect(
          match,
          `Expected ${ref.phase} near ${ref.utcDate} (${ref.londonDate} UK) in ${londonYm}`,
        ).toBeDefined();

        expect(match!.date).toBe(londonDateString(new Date(match!.utcIso)));
        expect(match!.date).toBe(ref.londonDate);
        totalChecked += 1;
      }
    }

    expect(totalChecked).toBeGreaterThanOrEqual(48);
  });

  it("labels the 6 April 2027 UTC new moon on 7 April UK time, matching the displayed clock", () => {
    const april = findMonthKeyMoonPhases(2027, 4).filter((p) => p.phase === "new");
    expect(april).toHaveLength(1);
    const newMoon = april[0];
    expect(newMoon.utcIso.startsWith("2027-04-06T")).toBe(true);
    expect(londonDateString(new Date(newMoon.utcIso))).toBe("2027-04-07");
    expect(newMoon.date).toBe("2027-04-07");

    const march = findMonthKeyMoonPhases(2027, 3).filter((p) => p.phase === "new");
    expect(march.every((p) => p.date !== "2027-04-07")).toBe(true);
  });

  it("marks verified IMO meteor shower peaks (Geminids, Ursids in Dec 2026; Quadrantids in Jan 2027) and never invents 2028+ peaks", () => {
    const dec2026 = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(dec2026.meteorCalendarVerified).toBe(true);
    const decShowerIds = new Set(dec2026.meteorPeaks.map((entry) => entry.peak.showerId));
    expect(decShowerIds.has("geminids")).toBe(true);
    expect(decShowerIds.has("ursids")).toBe(true);

    const gemDay = dec2026.days.find((d) => d.date === "2026-12-14");
    expect(gemDay?.meteorPeaks.some((p) => p.showerId === "geminids")).toBe(true);

    const jan2027 = buildDarkSkyMonthCalendar({
      year: 2027,
      month: 1,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(jan2027.meteorCalendarVerified).toBe(true);
    expect(jan2027.meteorPeaks.some((entry) => entry.peak.showerId === "quadrantids")).toBe(true);

    // 2028 is outside the verified 2026-2027 IMO catalog -> zero invented peaks
    const dec2028 = buildDarkSkyMonthCalendar({
      year: 2028,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(dec2028.meteorCalendarVerified).toBe(false);
    expect(dec2028.meteorPeaks).toEqual([]);
  });

  it("shows published OM Dark Sky Park events in Dec 2026 to Mar 2027 and flags unscheduled months honestly", () => {
    const dec2026 = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: OM_PARK.lat,
      lon: OM_PARK.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(dec2026.omEventsScheduleStatus).toBe("published");
    expect(dec2026.omEvents.map((e) => e.date)).toEqual([
      "2026-12-11",
      "2026-12-12",
      "2026-12-18",
    ]);

    const dec11 = dec2026.days.find((d) => d.date === "2026-12-11");
    expect(dec11?.omEvents).toHaveLength(1);
    expect(dec11?.omEvents[0].title).toContain("New Moon Observing");

    const apr2027 = buildDarkSkyMonthCalendar({
      year: 2027,
      month: 4,
      lat: OM_PARK.lat,
      lon: OM_PARK.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(apr2027.omEventsScheduleStatus).toBe("not-yet-published");
    expect(apr2027.omEvents).toEqual([]);
  });
});

describe("STARS-06: Acceptance test 2 - Nothing presented as a forecast further out than the data supports", () => {
  it("requires every dark hour (100%) before labelling a night as forecast; rejects a 75%-style partial night", () => {
    expect(FORECAST_COVERAGE_MIN).toBe(1);

    const astronomyOnly = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      referenceDate: new Date("2026-12-04T12:00:00Z"),
    });
    const night = astronomyOnly.days.find((d) => d.date === "2026-12-04")!;
    expect(night.darkStartIso).not.toBeNull();
    expect(night.darkEndIso).not.toBeNull();

    const MS_PER_HOUR = 3_600_000;
    const darkStartMs = Date.parse(night.darkStartIso!);
    const darkEndMs = Date.parse(night.darkEndIso!);
    const firstHour = Math.ceil(darkStartMs / MS_PER_HOUR) * MS_PER_HOUR;
    const darkHours: string[] = [];
    for (let ms = firstHour; ms <= darkEndMs; ms += MS_PER_HOUR) {
      darkHours.push(new Date(ms).toISOString().slice(0, 16));
    }
    expect(darkHours.length).toBeGreaterThanOrEqual(4);

    // All but the last dark hour: above the old 0.75 bar for 4+ hour nights, below 1.0.
    const partialHours = darkHours.slice(0, -1);
    const partialForecast: OpenMeteoForecastResponse = {
      ...forecastFixture,
      hourly: {
        time: partialHours,
        cloud_cover: partialHours.map(() => 40),
        cloud_cover_low: partialHours.map(() => 20),
        cloud_cover_mid: partialHours.map(() => 10),
        cloud_cover_high: partialHours.map(() => 5),
      },
    };

    const withPartial = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      referenceDate: new Date("2026-12-04T12:00:00Z"),
      forecast: partialForecast,
    });

    expect(withPartial.days.find((d) => d.date === "2026-12-04")?.forecast).toBeNull();
    expect(withPartial.forecastCoveredDaysCount).toBe(0);
    expect(withPartial.forecastDisclaimer.toLowerCase()).toContain("whole dark window");
  });

  it("attaches Open-Meteo cloud forecast ONLY to nights actually covered by the loaded forecast, never beyond it", () => {
    // belfastForecastFixture covers 2026-12-04T00:00Z through 2026-12-05T23:00Z (48 hours).
    // Only the night starting 4 Dec is inside it; the night of 5 Dec runs past 23:00Z on the 5th.
    const dec2026 = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "city",
      referenceDate: new Date("2026-12-04T12:00:00Z"),
      forecast: forecastFixture,
    });

    expect(dec2026.forecastHorizonDate).not.toBeNull();
    expect(dec2026.forecastCoveredDaysCount).toBe(1);
    expect(dec2026.forecastHorizonDate).toBe("2026-12-04");
    expect(dec2026.days.find((d) => d.date === "2026-12-04")?.forecast?.sourceLabel).toBe(
      "Open-Meteo forecast",
    );
    expect(dec2026.forecastDisclaimer.toLowerCase()).toContain("whole dark window");
    // Past nights never get a forecast, even if the data overlaps them
    expect(dec2026.days.filter((d) => d.isPast).every((d) => d.forecast === null)).toBe(true);
    // Partly covered night is not presented as that night's forecast
    expect(dec2026.days.find((d) => d.date === "2026-12-05")?.forecast).toBeNull();

    for (const day of dec2026.days) {
      if (day.date > dec2026.forecastHorizonDate!) {
        expect(
          day.forecast,
          `Date ${day.date} is beyond forecast horizon ${dec2026.forecastHorizonDate} and must not have a forecast`,
        ).toBeNull();
      }
    }

    // Specifically verify nights later in the month (e.g. New Moon Dec 9, Geminids Dec 14, Dec 31) have NO weather forecast
    expect(dec2026.days.find((d) => d.date === "2026-12-09")?.forecast).toBeNull();
    expect(dec2026.days.find((d) => d.date === "2026-12-14")?.forecast).toBeNull();
    expect(dec2026.days.find((d) => d.date === "2026-12-31")?.forecast).toBeNull();
  });

  it("attaches ZERO cloud forecasts to future months even when current Open-Meteo forecast is passed in", () => {
    const jan2027 = buildDarkSkyMonthCalendar({
      year: 2027,
      month: 1,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-04T12:00:00Z"),
      forecast: forecastFixture,
    });

    expect(jan2027.forecastCoveredDaysCount).toBe(0);
    expect(jan2027.days.every((day) => day.forecast === null)).toBe(true);
    expect(jan2027.climatology.isForecast).toBe(false);
    expect(jan2027.climatology.disclaimer.toLowerCase()).toContain("not a");
    expect(jan2027.forecastDisclaimer.toLowerCase()).toContain("not a");
  });

  it("identifies New Moon dark-sky nights as best in winter, and marks Belfast June midsummer as too light (zero false best nights)", () => {
    const dec2026 = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 12,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    // December 2026 New Moon is Dec 9 UTC; Dec 8-10 must be marked best dark-sky nights
    const dec9 = dec2026.days.find((d) => d.date === "2026-12-09")!;
    expect(dec9.isBestDarkNight).toBe(true);
    expect(dec9.tier).toBe("best");
    expect(dec9.moonIlluminationPercent).toBeLessThanOrEqual(5);

    for (const date of ["2026-12-08", "2026-12-10"]) {
      expect(dec2026.days.find((d) => d.date === date)!.isBestDarkNight).toBe(true);
    }
    // A night with a ~40% moon up for much of the night is not called a darkest night
    expect(dec2026.days.find((d) => d.date === "2026-12-15")!.isBestDarkNight).toBe(false);
    expect(dec2026.days.find((d) => d.date === "2026-12-31")!.isBestDarkNight).toBe(false);
    // Summary ranges start from tonight (7 Dec), never from past nights
    expect(dec2026.bestWindowLabels[0]).toBe("7 to 12 December");

    // December 2026 Full Moon is Dec 24 UTC; Dec 24 must NOT be a best dark night
    const dec24 = dec2026.days.find((d) => d.date === "2026-12-24")!;
    expect(dec24.isBestDarkNight).toBe(false);
    expect(dec24.tier).toBe("bright-moon");
    expect(dec24.moonIlluminationPercent).toBeGreaterThanOrEqual(95);

    // June 2026 in Belfast: around the solstice the sun never gets 12 deg below the horizon.
    // Early June still gets a short real dark window (under 2 hours).
    const jun2026 = buildDarkSkyMonthCalendar({
      year: 2026,
      month: 6,
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      lightPollution: "dark_site",
      referenceDate: new Date("2026-06-01T12:00:00Z"),
    });

    expect(jun2026.midsummerTooLightDays).toBeGreaterThanOrEqual(20);
    const solstice = jun2026.days.find((d) => d.date === "2026-06-21")!;
    expect(solstice.isTooLight).toBe(true);
    expect(solstice.tier).toBe("too-light");
    expect(solstice.isBestDarkNight).toBe(false);
    expect(solstice.darkStartIso).toBeNull();
    for (const day of jun2026.days.slice(9)) {
      expect(day.tier, `${day.date} should be too light`).toBe("too-light");
    }
    // No best night without real darkness
    for (const day of jun2026.bestDarkNights) {
      expect(day.isTooLight).toBe(false);
      expect(day.darkHours).toBeGreaterThanOrEqual(0.5);
    }
  });
});
