import { describe, expect, it } from "vitest";
import catalogJson from "@/data/stars/constellations.json";
import rawSampleFixture from "../__fixtures__/d3-celestial-constellations-sample.json";
import usnoFixture from "../__fixtures__/usno-reference-skies.json";
import {
  CONSTELLATION_CATALOG,
  CONSTELLATION_CATALOG_META,
  getConstellationsForTonight,
  getVisibleConstellationsAtInstant,
  gmstDegrees,
  lmstDegrees,
  parseD3CelestialConstellations,
  raDecToAltAz,
} from "../constellations";

const BELFAST = { lat: 54.5973, lon: -5.9301 };
const SYDNEY = { lat: -33.8688, lon: 151.2093 };
const TROMSO = { lat: 69.6492, lon: 18.9553 };

function hmsToDegrees(hms: string): number {
  const [h, m, s] = hms.split(":").map(Number);
  return (h + m / 60 + s / 3600) * 15;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

describe("STARS-03: Verified IAU constellation catalog", () => {
  it("contains all 88 unique IAU constellations with verified J2000 coordinates and brightest stars", () => {
    expect(CONSTELLATION_CATALOG_META.count).toBe(88);
    expect(CONSTELLATION_CATALOG).toHaveLength(88);
    expect(CONSTELLATION_CATALOG_META.epoch).toBe("J2000.0");
    expect(CONSTELLATION_CATALOG_META.sourceUrls.length).toBeGreaterThanOrEqual(1);

    const ids = new Set<string>();
    for (const item of CONSTELLATION_CATALOG) {
      expect(item.id).toMatch(/^[A-Za-z]{3}$/);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.commonName.length).toBeGreaterThan(0);
      expect([1, 2, 3]).toContain(item.rank);
      expect(item.raDeg).toBeGreaterThanOrEqual(0);
      expect(item.raDeg).toBeLessThan(360);
      expect(item.decDeg).toBeGreaterThanOrEqual(-90);
      expect(item.decDeg).toBeLessThanOrEqual(90);
      expect(item.brightestStarName.length).toBeGreaterThan(0);
      expect(Number.isFinite(item.brightestStarMag)).toBe(true);
    }
  });

  it("parses raw d3-celestial GeoJSON fixture, normalizing Unicode spaces and merging Serpens", () => {
    const parsed = parseD3CelestialConstellations(rawSampleFixture);
    // Sample has Ori, UMa, Cas, Cru, plus Serpens Caput & Serpens Cauda -> 5 unique IAU constellations
    expect(parsed).toHaveLength(5);

    const uma = parsed.find((c) => c.id === "UMa");
    expect(uma?.name).toBe("Ursa Major");
    expect(uma?.commonName).toBe("Big Dipper"); // normalized from U+2005 thin space

    const cru = parsed.find((c) => c.id === "Cru");
    expect(cru?.raDeg).toBeCloseTo(186.7479, 2);
    expect(cru?.decDeg).toBeCloseTo(-60.1864, 2);

    const ser = parsed.find((c) => c.id === "Ser");
    expect(ser?.name).toBe("Serpens");
  });

  it("contains astronomy data only (no horoscope, zodiac, or birth-chart wording)", () => {
    const serialized = JSON.stringify(catalogJson).toLowerCase();
    expect(serialized).not.toMatch(/horoscope|zodiac|astrology|birth chart|sun sign/);
  });
});

describe("STARS-03: Sidereal time & alt/az accuracy against USNO fixtures (3 dates/locations)", () => {
  it.each(usnoFixture.cases)(
    "matches USNO GMST, LMST, and navigational star altitudes/azimuths for $label ($iso)",
    (refCase) => {
      const date = new Date(refCase.iso);
      const expectedGmst = hmsToDegrees(refCase.siderealtime.gmst);
      const expectedLmst = hmsToDegrees(refCase.siderealtime.lmst);
      const expectedGast = hmsToDegrees(refCase.siderealtime.gast);

      expect(angularDiffDeg(gmstDegrees(date), expectedGmst)).toBeLessThan(0.02);
      expect(angularDiffDeg(lmstDegrees(date, refCase.lon), expectedLmst)).toBeLessThan(0.02);

      // Verify spherical trigonometry against every USNO navigational star above 5 deg
      // (below 5 deg USNO applies atmospheric refraction corrections up to 0.5 deg).
      const checkedStars = refCase.navStars.filter((s) => s.altitudeDeg >= 5);
      expect(checkedStars.length).toBeGreaterThanOrEqual(15);

      for (const star of checkedStars) {
        const raOfDateDeg = (((expectedGast - star.ghaDeg) % 360) + 360) % 360;
        const pos = raDecToAltAz(raOfDateDeg, star.decDeg, refCase.lat, refCase.lon, date);
        expect(Math.abs(pos.altitudeDeg - star.altitudeDeg)).toBeLessThan(0.25);
        // Azimuth tolerance is slightly wider very close to zenith (alt > 80 deg)
        const azTol = star.altitudeDeg > 80 ? 1.5 : 0.3;
        expect(angularDiffDeg(pos.azimuthDeg, star.azimuthDeg)).toBeLessThan(azTol);
      }
    },
  );
});

describe("STARS-03: Acceptance tests - visible constellations match reference for 3 dates/locations", () => {
  const validIds = new Set(CONSTELLATION_CATALOG.map((c) => c.id));

  it("Case 1: Belfast Winter (2026-01-18) shows winter northern constellations and excludes southern ones", () => {
    const instantDate = new Date("2026-01-18T22:00:00Z");
    const instant = getVisibleConstellationsAtInstant({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      date: instantDate,
      minAltitudeDeg: 20,
    });

    const instantById = new Map(instant.map((c) => [c.id, c]));
    // At 22:00 UTC in Belfast on Jan 18, USNO confirms Orion (Betelgeuse/Rigel/Alnilam) is due South (~41 deg),
    // Taurus (Aldebaran ~51 deg SSW), Auriga (Capella ~81 deg), Perseus (Mirfak ~71 deg W), Cassiopeia (Schedar NW).
    expect(instantById.has("Ori")).toBe(true);
    expect(instantById.get("Ori")?.direction).toBe("S");
    expect(instantById.get("Ori")?.altitudeDeg).toBeGreaterThan(35);
    expect(instantById.has("Tau")).toBe(true);
    expect(instantById.has("Aur")).toBe(true);
    expect(instantById.has("Per")).toBe(true);
    expect(instantById.has("Cas")).toBe(true);
    expect(instantById.has("Gem")).toBe(true);
    expect(instantById.has("UMa")).toBe(true);

    // Southern constellations cannot be seen from Belfast
    expect(instantById.has("Cru")).toBe(false);
    expect(instantById.has("Car")).toBe(false);
    expect(instantById.has("Cen")).toBe(false);

    const tonight = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-01-18T12:00:00Z"),
    });
    expect(tonight.noDarkness).toBe(false);
    expect(tonight.isTwilightFallback).toBe(false);

    const highlightIds = new Set(tonight.highlights.map((c) => c.id));
    const allIds = new Set(tonight.allVisible.map((c) => c.id));

    expect(highlightIds.has("Ori")).toBe(true);
    expect(highlightIds.has("Tau")).toBe(true);
    expect(highlightIds.has("Gem")).toBe(true);
    expect(highlightIds.has("Aur")).toBe(true);
    expect(highlightIds.has("Cas")).toBe(true);
    expect(highlightIds.has("UMa")).toBe(true);
    expect(allIds.has("Cru")).toBe(false);
    expect(allIds.has("Cen")).toBe(false);

    const orion = tonight.highlights.find((c) => c.id === "Ori");
    expect(orion?.direction).toBe("S");
    // Orion culminates around 22:00 UTC on Jan 18 in Belfast
    const orionPeakHourUtc = new Date(orion!.bestTimeMs).getUTCHours();
    expect(orionPeakHourUtc).toBeGreaterThanOrEqual(21);
    expect(orionPeakHourUtc).toBeLessThanOrEqual(23);

    for (const item of tonight.allVisible) {
      expect(validIds.has(item.id)).toBe(true);
    }
  });

  it("Case 2: Belfast Autumn (2026-09-15) shows Summer Triangle and autumn sky; Orion is not up at 22:00 UTC", () => {
    const instantDate = new Date("2026-09-15T22:00:00Z");
    const instant = getVisibleConstellationsAtInstant({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      date: instantDate,
      minAltitudeDeg: 15,
    });
    const instantById = new Map(instant.map((c) => [c.id, c]));

    // USNO confirms Cygnus, Lyra, Aquila, Pegasus, Andromeda, Cassiopeia, Perseus, Ursa Major are up
    expect(instantById.has("Cyg")).toBe(true);
    expect(instantById.has("Lyr")).toBe(true);
    expect(instantById.has("Aql")).toBe(true);
    expect(instantById.has("Peg")).toBe(true);
    expect(instantById.has("And")).toBe(true);
    expect(instantById.has("Cas")).toBe(true);
    expect(instantById.has("UMa")).toBe(true);

    // Orion has not risen yet at 22:00 UTC in mid-September
    expect(instantById.has("Ori")).toBe(false);
    expect(instantById.has("Cru")).toBe(false);

    const tonight = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-09-15T12:00:00Z"),
    });
    expect(tonight.noDarkness).toBe(false);
    const highlightIds = new Set(tonight.highlights.map((c) => c.id));
    expect(highlightIds.has("Cyg")).toBe(true);
    expect(highlightIds.has("Lyr")).toBe(true);
    expect(highlightIds.has("Aql")).toBe(true);
    expect(highlightIds.has("Peg")).toBe(true);
    expect(highlightIds.has("And")).toBe(true);
    expect(highlightIds.has("Cas")).toBe(true);
    expect(tonight.allVisible.some((c) => c.id === "Cru")).toBe(false);

    for (const item of tonight.allVisible) {
      expect(validIds.has(item.id)).toBe(true);
    }
  });

  it("Case 3: Sydney Winter (2026-07-15) shows southern winter constellations and excludes northern circumpolar ones", () => {
    const instantDate = new Date("2026-07-15T12:00:00Z"); // 22:00 AEST
    const instant = getVisibleConstellationsAtInstant({
      lat: SYDNEY.lat,
      lon: SYDNEY.lon,
      date: instantDate,
      minAltitudeDeg: 20,
    });
    const instantById = new Map(instant.map((c) => [c.id, c]));

    // USNO confirms Scorpius, Sagittarius, Centaurus, Crux (SW ~35 deg), Aquila, Virgo are visible
    expect(instantById.has("Sco")).toBe(true);
    expect(instantById.has("Sgr")).toBe(true);
    expect(instantById.has("Cen")).toBe(true);
    expect(instantById.has("Cru")).toBe(true);
    expect(instantById.get("Cru")?.direction).toBe("SW");
    expect(instantById.get("Cru")?.altitudeDeg).toBeGreaterThan(30);
    expect(instantById.has("Aql")).toBe(true);

    // Northern circumpolar constellations are never visible from Sydney
    expect(instantById.has("UMa")).toBe(false);
    expect(instantById.has("UMi")).toBe(false);
    expect(instantById.has("Cas")).toBe(false);
    expect(instantById.has("Cep")).toBe(false);
    expect(instantById.has("Dra")).toBe(false);

    const tonight = getConstellationsForTonight({
      lat: SYDNEY.lat,
      lon: SYDNEY.lon,
      referenceDate: new Date("2026-07-15T02:00:00Z"), // local midday in Sydney
    });
    expect(tonight.noDarkness).toBe(false);
    const highlightIds = new Set(tonight.highlights.map((c) => c.id));
    const allIds = new Set(tonight.allVisible.map((c) => c.id));

    expect(highlightIds.has("Sco")).toBe(true);
    expect(highlightIds.has("Sgr")).toBe(true);
    expect(highlightIds.has("Cen")).toBe(true);
    expect(highlightIds.has("Cru")).toBe(true);
    expect(highlightIds.has("Car")).toBe(true);

    expect(allIds.has("UMa")).toBe(false);
    expect(allIds.has("UMi")).toBe(false);
    expect(allIds.has("Cas")).toBe(false);
    expect(allIds.has("Cep")).toBe(false);
    expect(allIds.has("Dra")).toBe(false);

    for (const item of tonight.allVisible) {
      expect(validIds.has(item.id)).toBe(true);
    }
  });
});

describe("STARS-03: Seasonal edge cases", () => {
  it("handles Belfast midsummer twilight by using the civil twilight window with a clear flag", () => {
    const tonight = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-06-21T12:00:00Z"),
    });

    expect(tonight.isTwilightFallback).toBe(true);
    expect(tonight.noDarkness).toBe(false);
    expect(tonight.highlights.length).toBeGreaterThanOrEqual(6);
    const ids = new Set(tonight.highlights.map((c) => c.id));
    expect(ids.has("Lyr")).toBe(true);
    expect(ids.has("Cyg")).toBe(true);
    expect(ids.has("Boo")).toBe(true);
  });

  it("returns noDarkness=true and empty lists under Arctic midnight sun", () => {
    const tonight = getConstellationsForTonight({
      lat: TROMSO.lat,
      lon: TROMSO.lon,
      referenceDate: new Date("2026-06-21T12:00:00Z"),
    });

    expect(tonight.noDarkness).toBe(true);
    expect(tonight.highlights).toEqual([]);
    expect(tonight.allVisible).toEqual([]);
  });

  it("reports only the contiguous visibility window around peak time when a constellation dips below 15 deg mid-night", () => {
    // On Dec 7 in Belfast, Cygnus starts high in the evening, dips below 15 deg
    // around 01:00-05:00 UTC, and climbs back above 15 deg before dawn.
    const tonight = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    const cygnus = tonight.allVisible.find((c) => c.id === "Cyg");
    expect(cygnus).toBeDefined();
    expect(cygnus?.aboveHorizonAllNight).toBe(false);
    // Its contiguous evening window ends well before dawn (not stretched across the whole night)
    expect(cygnus!.visibleUntilMs).toBeLessThan(tonight.windowEndMs! - 2 * 3_600_000);
  });
});
