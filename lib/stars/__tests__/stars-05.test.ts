import { describe, expect, it } from "vitest";
import elementsJson from "@/data/stars/planet-elements.json";
import horizonsFixture from "../__fixtures__/jpl-horizons-belfast-planets.json";
import {
  OBSERVABLE_PLANET_IDS,
  PLANET_ELEMENTS_META,
  PLANET_ORBITAL_ELEMENTS,
  describePlanetBrightness,
  findPlanetRiseTransitSet,
  getPlanetsForTonight,
} from "../planets";
import type { PlanetId } from "../types";

const BELFAST = { lat: 54.5973, lon: -5.9301 };
const SYDNEY = { lat: -33.8688, lon: 151.2093 };
const TROMSO = { lat: 69.6492, lon: 18.9553 };

function angularDiffDeg(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

describe("STARS-05: Verified NASA/JPL planetary orbital elements catalog", () => {
  it("contains all 8 solar system bodies (Earth + 7 observable planets) with NASA/JPL metadata", () => {
    expect(PLANET_ELEMENTS_META.sourceUrl).toBe(
      "https://ssd.jpl.nasa.gov/planets/approx_pos.html",
    );
    expect(PLANET_ELEMENTS_META.frame).toContain("J2000");
    expect(OBSERVABLE_PLANET_IDS).toHaveLength(7);

    expect(PLANET_ORBITAL_ELEMENTS.earth.a).toBeCloseTo(1.0, 4);
    for (const id of OBSERVABLE_PLANET_IDS) {
      const el = PLANET_ORBITAL_ELEMENTS[id];
      expect(el).toBeDefined();
      expect(el.a).toBeGreaterThan(0);
      expect(el.e).toBeGreaterThanOrEqual(0);
      expect(el.e).toBeLessThan(1);
    }
  });

  it("contains astronomy data only (no horoscope, zodiac, astrology, or em dashes)", () => {
    const serialized = JSON.stringify(elementsJson);
    expect(serialized.toLowerCase()).not.toMatch(/horoscope|zodiac|astrology|birth chart|sun sign/);
    expect(serialized).not.toContain("—");
  });
});

describe("STARS-05: Acceptance test - Rise/set times match NASA/JPL Horizons for 3 Belfast dates", () => {
  it.each(horizonsFixture.cases)(
    "matches NASA/JPL Horizons rise, transit, set, direction, and magnitude for all 7 planets on $label",
    (refCase) => {
      const startMs = Date.parse(refCase.start.replace(" ", "T") + ":00Z");
      const stopMs = Date.parse(refCase.stop.replace(" ", "T") + ":00Z");

      let totalRiseSetChecked = 0;

      for (const planetId of OBSERVABLE_PLANET_IDS) {
        const refEvents = refCase.planets[planetId as PlanetId];
        expect(refEvents.length).toBeGreaterThanOrEqual(2);

        const calculated = findPlanetRiseTransitSet({
          id: planetId,
          startMs,
          endMs: stopMs,
          lat: horizonsFixture.observer.lat,
          lon: horizonsFixture.observer.lon,
        });

        for (const eventType of ["rise", "set", "transit"] as const) {
          const refs = refEvents.filter((e) => e.type === eventType);
          const calcs = calculated.filter((e) => e.type === eventType);

          expect(
            calcs.length,
            `${refCase.id} ${planetId} ${eventType} count mismatch`,
          ).toBe(refs.length);

          for (let i = 0; i < refs.length; i++) {
            const ref = refs[i];
            const calc = calcs[i];
            const refMs = Date.parse(ref.utcIso);
            const diffMin = Math.abs(calc.timestampMs - refMs) / 60_000;

            // NASA/JPL Horizons outputs 1-minute rounded timestamps; JPL Table 1
            // elements + IAU 1976 precession match within 2 minutes on every event.
            expect(
              diffMin,
              `${refCase.id} ${planetId} ${eventType} time diff ${diffMin.toFixed(2)}m (ref=${ref.utcIso}, calc=${calc.utcIso})`,
            ).toBeLessThanOrEqual(2.0);

            expect(
              angularDiffDeg(calc.azimuthDeg, ref.azimuthDeg),
              `${refCase.id} ${planetId} ${eventType} azimuth diff`,
            ).toBeLessThan(1.0);

            if (ref.apMag !== null) {
              expect(
                Math.abs(calc.magnitude - ref.apMag),
                `${refCase.id} ${planetId} ${eventType} mag diff (ref=${ref.apMag}, calc=${calc.magnitude})`,
              ).toBeLessThan(0.15);
            }

            if (eventType === "rise" || eventType === "set") {
              totalRiseSetChecked += 1;
            }
          }
        }
      }

      // Every Belfast test date verifies at least 14 rise/set events across all 7 planets.
      expect(totalRiseSetChecked).toBeGreaterThanOrEqual(14);
    },
  );
});

describe("STARS-05: Planet visibility tonight and 'best planet tonight' call over Belfast", () => {
  it("Case 1: Belfast Winter (18 Jan 2026) - Jupiter near opposition is best planet; conjunction planets hidden", () => {
    const res = getPlanetsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });

    expect(res.noDarkness).toBe(false);
    expect(res.isTwilightFallback).toBe(false);
    expect(res.bestPlanet?.planetId).toBe("jupiter");
    expect(res.bestPlanet?.magnitude).toBeCloseTo(-2.7, 1);
    expect(res.bestPlanet?.direction).toBe("S");
    expect(res.bestPlanet?.maxAltitudeDeg).toBeGreaterThanOrEqual(55);

    const visibleIds = new Set(res.visible.map((p) => p.id));
    expect(visibleIds.has("jupiter")).toBe(true);
    expect(visibleIds.has("saturn")).toBe(true);
    expect(visibleIds.has("uranus")).toBe(true);
    expect(visibleIds.has("neptune")).toBe(true);

    // Mercury, Venus, Mars are within ~3 deg of the Sun on 18 Jan 2026
    expect(visibleIds.has("mercury")).toBe(false);
    expect(visibleIds.has("venus")).toBe(false);
    expect(visibleIds.has("mars")).toBe(false);

    const jupiter = res.visible.find((p) => p.id === "jupiter")!;
    expect(jupiter.visibilityWindow).toBe("all-night");
    // Horizons ref: rise 15:28 UTC, set 08:18 UTC
    expect(
      Math.abs(jupiter.riseTimeMs! - Date.parse("2026-01-18T15:28:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
    expect(
      Math.abs(jupiter.setTimeMs! - Date.parse("2026-01-19T08:18:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    const saturn = res.visible.find((p) => p.id === "saturn")!;
    expect(saturn.visibilityWindow).toBe("evening");
    // Horizons ref: set 22:12 UTC
    expect(
      Math.abs(saturn.setTimeMs! - Date.parse("2026-01-18T22:12:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
  });

  it("Case 2: Belfast Autumn (15 Sep 2026) - Saturn near opposition is best planet; Mars & Jupiter rise later", () => {
    const res = getPlanetsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-09-15T12:00:00Z"),
    });

    expect(res.noDarkness).toBe(false);
    expect(res.bestPlanet?.planetId).toBe("saturn");

    const visibleIds = new Set(res.visible.map((p) => p.id));
    expect(visibleIds.has("saturn")).toBe(true);
    expect(visibleIds.has("jupiter")).toBe(true);
    expect(visibleIds.has("mars")).toBe(true);
    expect(visibleIds.has("uranus")).toBe(true);
    expect(visibleIds.has("neptune")).toBe(true);

    // Venus and Mercury set ~15 min after sunset in Belfast on 15 Sep 2026
    expect(visibleIds.has("venus")).toBe(false);
    expect(visibleIds.has("mercury")).toBe(false);

    const saturn = res.visible.find((p) => p.id === "saturn")!;
    expect(saturn.visibilityWindow).toBe("all-night");
    expect(
      Math.abs(saturn.riseTimeMs! - Date.parse("2026-09-15T19:18:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
    expect(
      Math.abs(saturn.setTimeMs! - Date.parse("2026-09-16T07:52:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    const jupiter = res.visible.find((p) => p.id === "jupiter")!;
    expect(jupiter.visibilityWindow).toBe("pre-dawn");
    expect(
      Math.abs(jupiter.riseTimeMs! - Date.parse("2026-09-16T02:20:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    const mars = res.visible.find((p) => p.id === "mars")!;
    expect(
      Math.abs(mars.riseTimeMs! - Date.parse("2026-09-15T23:57:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
  });

  it("Case 3: Belfast December (7 Dec 2026) - Jupiter is best planet; Saturn evening, Mars late night, Venus pre-dawn", () => {
    const res = getPlanetsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    expect(res.noDarkness).toBe(false);
    expect(res.bestPlanet?.planetId).toBe("jupiter");
    expect(res.bestPlanet?.magnitude).toBeCloseTo(-2.2, 1);

    const visibleIds = new Set(res.visible.map((p) => p.id));
    expect(visibleIds.has("jupiter")).toBe(true);
    expect(visibleIds.has("saturn")).toBe(true);
    expect(visibleIds.has("mars")).toBe(true);
    expect(visibleIds.has("venus")).toBe(true);
    expect(visibleIds.has("uranus")).toBe(true);
    expect(visibleIds.has("neptune")).toBe(true);

    const jupiter = res.visible.find((p) => p.id === "jupiter")!;
    // Must pick tonight's apparition (rises Dec 7 21:53, sets Dec 8 12:35), NOT the daytime set at Dec 7 12:39
    expect(
      Math.abs(jupiter.riseTimeMs! - Date.parse("2026-12-07T21:53:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
    expect(
      Math.abs(jupiter.setTimeMs! - Date.parse("2026-12-08T12:35:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    const saturn = res.visible.find((p) => p.id === "saturn")!;
    expect(saturn.visibilityWindow).toBe("evening");
    expect(
      Math.abs(saturn.riseTimeMs! - Date.parse("2026-12-07T13:44:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);
    expect(
      Math.abs(saturn.setTimeMs! - Date.parse("2026-12-08T01:58:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    const venus = res.visible.find((p) => p.id === "venus")!;
    expect(venus.visibilityWindow).toBe("pre-dawn");
    expect(venus.magnitude).toBeLessThan(-4.5);
    expect(
      Math.abs(venus.riseTimeMs! - Date.parse("2026-12-08T04:16:00Z")) / 60_000,
    ).toBeLessThanOrEqual(2.0);

    // Every generated string avoids em dashes and astrology terms
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain("—");
    expect(serialized.toLowerCase()).not.toMatch(/horoscope|zodiac|astrology|birth chart/);
  });
});

describe("STARS-05: Seasonal, brightness, and latitude edge cases", () => {
  it("labels brightness tiers cleanly from Venus down to Neptune", () => {
    expect(describePlanetBrightness(-4.5)).toBe("Very bright");
    expect(describePlanetBrightness(-2.2)).toBe("Very bright");
    expect(describePlanetBrightness(0.3)).toBe("Bright");
    expect(describePlanetBrightness(1.2)).toBe("Moderate");
    expect(describePlanetBrightness(5.6)).toBe("Faint");
    expect(describePlanetBrightness(7.8)).toBe("Very faint");
  });

  it("handles Belfast midsummer twilight (21 Jun 2026) honestly with twilight fallback", () => {
    const res = getPlanetsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-06-21T12:00:00Z"),
    });

    expect(res.noDarkness).toBe(false);
    expect(res.isTwilightFallback).toBe(true);
    // Bright naked-eye planets can still be seen in Belfast midsummer twilight
    expect(res.visible.length).toBeGreaterThanOrEqual(1);
    expect(res.bestPlanet).not.toBeNull();
  });

  it("returns noDarkness=true and no visible planets under Arctic midnight sun (Tromso, 21 Jun 2026)", () => {
    const res = getPlanetsForTonight({
      lat: TROMSO.lat,
      lon: TROMSO.lon,
      referenceDate: new Date("2026-06-21T12:00:00Z"),
    });

    expect(res.noDarkness).toBe(true);
    expect(res.visible).toEqual([]);
    expect(res.bestPlanet).toBeNull();
  });

  it("computes southern hemisphere planet directions correctly (Sydney, 18 Jan 2026)", () => {
    const res = getPlanetsForTonight({
      lat: SYDNEY.lat,
      lon: SYDNEY.lon,
      referenceDate: new Date("2026-01-18T02:00:00Z"),
    });

    expect(res.noDarkness).toBe(false);
    expect(res.bestPlanet?.planetId).toBe("jupiter");
    // From Sydney (33.9 deg S), northern-declination Jupiter culminates toward the North
    expect(["N", "NNE", "NNW"]).toContain(res.bestPlanet?.direction);
  });
});
