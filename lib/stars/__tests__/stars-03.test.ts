import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import catalogJson from "@/data/stars/constellations.json";
import rawD3Constellations from "../__fixtures__/d3-celestial/constellations.json";
import d3Manifest from "../__fixtures__/d3-celestial/manifest.json";
import rawD3Starnames from "../__fixtures__/d3-celestial/starnames.json";
import rawD3Stars6 from "../__fixtures__/d3-celestial/stars.6.json";
import rawSampleFixture from "../__fixtures__/d3-celestial-constellations-sample.json";
import belfastGeoFixture from "../__fixtures__/open-meteo-geocoding-belfast.json";
import usnoNightCases from "../__fixtures__/usno-night-reference-cases.json";
import usnoFixture from "../__fixtures__/usno-reference-skies.json";
import { getNightWindow, getTwilightInfo } from "../astronomy";
import {
  CONSTELLATION_CATALOG,
  CONSTELLATION_CATALOG_META,
  buildConstellationCatalogFromD3Celestial,
  getConstellationsForTonight,
  getVisibleConstellationsAtInstant,
  gmstDegrees,
  lmstDegrees,
  parseD3CelestialConstellations,
  raDecToAltAz,
  type RawD3CelestialCollection,
  type RawD3CelestialStarNamesMap,
  type RawD3CelestialStarsCollection,
} from "../constellations";
import { azimuthToCompass } from "../iss";
import { parseGeocodingResponse } from "../open-meteo";
import {
  formatClock,
  formatLocationTimeZoneLabel,
  formatPassDayAndClock,
  isValidTimeZone,
  resolveLocationTimeZone,
} from "../time";
import type { OpenMeteoGeocodingResponse } from "../types";

const BELFAST = { lat: 54.5973, lon: -5.9301, timeZone: "Europe/London" };
const SYDNEY = { lat: -33.8688, lon: 151.2093, timeZone: "Australia/Sydney" };
const TROMSO = { lat: 69.6492, lon: 18.9553 };

// Official IAU constellation abbreviations for the 57 USNO Nautical Almanac
// navigational stars plus Polaris (used to cross-check displayed lists against
// independent USNO celnav hourly snapshots).
const USNO_NAV_STAR_TO_IAU: Record<string, string> = {
  alpheratz: "And",
  ankaa: "Phe",
  schedar: "Cas",
  diphda: "Cet",
  achernar: "Eri",
  hamal: "Ari",
  acamar: "Eri",
  menkar: "Cet",
  mirfak: "Per",
  aldebaran: "Tau",
  rigel: "Ori",
  capella: "Aur",
  bellatrix: "Ori",
  elnath: "Tau",
  alnilam: "Ori",
  betelgeuse: "Ori",
  canopus: "Car",
  sirius: "CMa",
  adhara: "CMa",
  procyon: "CMi",
  pollux: "Gem",
  avior: "Car",
  suhail: "Vel",
  miaplacidus: "Car",
  alphard: "Hya",
  regulus: "Leo",
  dubhe: "UMa",
  denebola: "Leo",
  gienah: "Crv",
  acrux: "Cru",
  gacrux: "Cru",
  alioth: "UMa",
  spica: "Vir",
  alkaid: "UMa",
  hadar: "Cen",
  menkent: "Cen",
  arcturus: "Boo",
  "rigil kent.": "Cen",
  "rigil kentaurus": "Cen",
  zubenelgenubi: "Lib",
  kochab: "UMi",
  alphecca: "CrB",
  antares: "Sco",
  atria: "TrA",
  sabik: "Oph",
  shaula: "Sco",
  rasalhague: "Oph",
  eltanin: "Dra",
  "kaus australis": "Sgr",
  vega: "Lyr",
  nunki: "Sgr",
  altair: "Aql",
  peacock: "Pav",
  deneb: "Cyg",
  enif: "Peg",
  "al na'ir": "Gru",
  alnair: "Gru",
  fomalhaut: "PsA",
  markab: "Peg",
  polaris: "UMi",
};

// Naming differences between USNO Nautical Almanac abbreviations and d3-celestial proper names.
const USNO_TO_D3_STAR_NAME: Record<string, string> = {
  "rigil kent.": "rigil kentaurus",
  "al na'ir": "alnair",
  schedar: "shedir",
  diphda: "deneb kaitos",
};

const COMPASS_16 = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
] as const;

function compassStepDiff(a: string, b: string): number {
  const ia = COMPASS_16.indexOf(a as (typeof COMPASS_16)[number]);
  const ib = COMPASS_16.indexOf(b as (typeof COMPASS_16)[number]);
  if (ia === -1 || ib === -1) return 99;
  const diff = Math.abs(ia - ib);
  return Math.min(diff, 16 - diff);
}

function hmsToDegrees(hms: string): number {
  const [h, m, s] = hms.split(":").map(Number);
  return (h + m / 60 + s / 3600) * 15;
}

function angularDiffDeg(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

function parseUsnoUtcTimeMs(dateYmd: string, hhmm: string): number {
  return Date.parse(`${dateYmd}T${hhmm}:00Z`);
}

interface ExpectedHighlightRow {
  id: string;
  name: string;
  directionLabel: string;
  bestTimeLocal: string;
}

// Complete expected displayed highlight lists (all 12 rows: constellation,
// direction, and local best time in the location's IANA time zone) for the
// three reference dates/locations. Every row is also independently cross-checked
// against the raw USNO hourly celnav snapshots below.
const EXPECTED_DISPLAYED_HIGHLIGHTS: Record<
  string,
  {
    windowLocal: [string, string];
    allVisibleCount: number;
    highlights: readonly ExpectedHighlightRow[];
  }
> = {
  "belfast-winter": {
    windowLocal: ["18:06", "07:02"],
    allVisibleCount: 44,
    highlights: [
      { id: "Cas", name: "Cassiopeia", directionLabel: "Overhead", bestTimeLocal: "18:06" },
      { id: "And", name: "Andromeda", directionLabel: "SW", bestTimeLocal: "18:06" },
      { id: "Per", name: "Perseus", directionLabel: "S", bestTimeLocal: "19:46" },
      { id: "Tau", name: "Taurus", directionLabel: "S", bestTimeLocal: "21:06" },
      { id: "Ori", name: "Orion", directionLabel: "S", bestTimeLocal: "22:06" },
      { id: "Aur", name: "Auriga", directionLabel: "S", bestTimeLocal: "22:36" },
      { id: "Gem", name: "Gemini", directionLabel: "S", bestTimeLocal: "23:36" },
      { id: "CMi", name: "Canis Minor", directionLabel: "S", bestTimeLocal: "00:06" },
      { id: "Leo", name: "Leo", directionLabel: "S", bestTimeLocal: "03:06" },
      { id: "UMa", name: "Ursa Major", directionLabel: "Overhead", bestTimeLocal: "03:46" },
      { id: "Boo", name: "Boötes", directionLabel: "S", bestTimeLocal: "07:02" },
      { id: "UMi", name: "Ursa Minor", directionLabel: "N", bestTimeLocal: "07:02" },
    ],
  },
  "belfast-autumn": {
    windowLocal: ["21:04", "05:32"],
    allVisibleCount: 39,
    highlights: [
      { id: "Lyr", name: "Lyra", directionLabel: "SSW", bestTimeLocal: "21:04" },
      { id: "UMi", name: "Ursa Minor", directionLabel: "NNW", bestTimeLocal: "21:04" },
      { id: "Aql", name: "Aquila", directionLabel: "S", bestTimeLocal: "21:24" },
      { id: "Cyg", name: "Cygnus", directionLabel: "S", bestTimeLocal: "22:14" },
      { id: "Peg", name: "Pegasus", directionLabel: "S", bestTimeLocal: "00:24" },
      { id: "Cep", name: "Cepheus", directionLabel: "N", bestTimeLocal: "00:34" },
      { id: "And", name: "Andromeda", directionLabel: "S", bestTimeLocal: "02:24" },
      { id: "Cas", name: "Cassiopeia", directionLabel: "Overhead", bestTimeLocal: "03:04" },
      { id: "Ari", name: "Aries", directionLabel: "S", bestTimeLocal: "04:24" },
      { id: "Per", name: "Perseus", directionLabel: "S", bestTimeLocal: "04:54" },
      { id: "Aur", name: "Auriga", directionLabel: "ESE", bestTimeLocal: "05:32" },
      { id: "Tau", name: "Taurus", directionLabel: "SSE", bestTimeLocal: "05:32" },
    ],
  },
  "sydney-winter": {
    windowLocal: ["18:05", "05:57"],
    allVisibleCount: 72,
    highlights: [
      { id: "Cen", name: "Centaurus", directionLabel: "SSW", bestTimeLocal: "18:05" },
      { id: "Vir", name: "Virgo", directionLabel: "N", bestTimeLocal: "18:05" },
      { id: "Car", name: "Carina", directionLabel: "SSW", bestTimeLocal: "18:05" },
      { id: "Cru", name: "Crux", directionLabel: "SSW", bestTimeLocal: "18:05" },
      { id: "Sco", name: "Scorpius", directionLabel: "Overhead", bestTimeLocal: "21:15" },
      { id: "Oph", name: "Ophiuchus", directionLabel: "N", bestTimeLocal: "21:45" },
      { id: "Sgr", name: "Sagittarius", directionLabel: "Overhead", bestTimeLocal: "23:25" },
      { id: "Pav", name: "Pavo", directionLabel: "S", bestTimeLocal: "23:55" },
      { id: "Aql", name: "Aquila", directionLabel: "N", bestTimeLocal: "00:05" },
      { id: "PsA", name: "Piscis Austrinus", directionLabel: "Overhead", bestTimeLocal: "02:35" },
      { id: "Eri", name: "Eridanus", directionLabel: "E", bestTimeLocal: "05:57" },
      { id: "CMa", name: "Canis Major", directionLabel: "ESE", bestTimeLocal: "05:57" },
    ],
  },
};

describe("STARS-03: Reproducible build-time verification of all 88 IAU constellations", () => {
  it("verifies SHA-256 checksums of all 3 pinned raw d3-celestial source fixtures", () => {
    const fixtureDir = path.join(process.cwd(), "lib", "stars", "__fixtures__", "d3-celestial");
    const files = ["constellations.json", "starnames.json", "stars.6.json"] as const;

    expect(CONSTELLATION_CATALOG_META.sourceCommit).toBe(d3Manifest.commit);
    for (const filename of files) {
      const buf = fs.readFileSync(path.join(fixtureDir, filename));
      const actualSha = createHash("sha256").update(buf).digest("hex");
      expect(actualSha).toBe(d3Manifest.files[filename].sha256);
      expect(CONSTELLATION_CATALOG_META.sourceSha256?.[filename]).toBe(actualSha);
    }
  });

  it("rebuilds all 88 catalog entries and Hipparcos brightest-star mappings bit-for-bit from the complete raw source fixtures", () => {
    const rebuilt = buildConstellationCatalogFromD3Celestial({
      constellations: rawD3Constellations as RawD3CelestialCollection,
      starnames: rawD3Starnames as RawD3CelestialStarNamesMap,
      stars: rawD3Stars6 as RawD3CelestialStarsCollection,
    });

    expect(rebuilt).toHaveLength(88);
    expect(CONSTELLATION_CATALOG_META.count).toBe(88);
    expect(CONSTELLATION_CATALOG).toHaveLength(88);
    expect(CONSTELLATION_CATALOG_META.epoch).toBe("J2000.0");
    expect(rebuilt).toEqual(CONSTELLATION_CATALOG);

    // Independently verify every brightestStarHipId resolves in both starnames.json and stars.6.json
    const starMagByHip = new Map<number, number>();
    for (const f of (rawD3Stars6 as RawD3CelestialStarsCollection).features) {
      starMagByHip.set(Number(f.id), f.properties.mag);
    }
    const starnamesMap = rawD3Starnames as RawD3CelestialStarNamesMap;

    const ids = new Set<string>();
    for (const item of CONSTELLATION_CATALOG) {
      expect(item.id).toMatch(/^[A-Za-z]{3}$/);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const hipMeta = starnamesMap[String(item.brightestStarHipId)];
      expect(hipMeta).toBeDefined();
      expect(hipMeta?.c).toBe(item.id);
      expect(starMagByHip.get(item.brightestStarHipId)).toBe(item.brightestStarMag);
    }
  });

  it("parses raw d3-celestial GeoJSON fixture, normalizing Unicode spaces and merging Serpens", () => {
    const parsed = parseD3CelestialConstellations(rawSampleFixture);
    expect(parsed).toHaveLength(5);

    const uma = parsed.find((c) => c.id === "UMa");
    expect(uma?.name).toBe("Ursa Major");
    expect(uma?.commonName).toBe("Big Dipper");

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

describe("STARS-03: Independent USNO validation of sidereal time, catalog stars, and twilight", () => {
  it.each(usnoFixture.cases)(
    "matches USNO GMST, LMST, and navigational star math for $label ($iso)",
    (refCase) => {
      const date = new Date(refCase.iso);
      const expectedGmst = hmsToDegrees(refCase.siderealtime.gmst);
      const expectedLmst = hmsToDegrees(refCase.siderealtime.lmst);
      const expectedGast = hmsToDegrees(refCase.siderealtime.gast);

      expect(angularDiffDeg(gmstDegrees(date), expectedGmst)).toBeLessThan(0.02);
      expect(angularDiffDeg(lmstDegrees(date, refCase.lon), expectedLmst)).toBeLessThan(0.02);

      const checkedStars = refCase.navStars.filter((s) => s.altitudeDeg >= 5);
      expect(checkedStars.length).toBeGreaterThanOrEqual(15);

      for (const star of checkedStars) {
        const raOfDateDeg = (((expectedGast - star.ghaDeg) % 360) + 360) % 360;
        const pos = raDecToAltAz(raOfDateDeg, star.decDeg, refCase.lat, refCase.lon, date);
        expect(Math.abs(pos.altitudeDeg - star.altitudeDeg)).toBeLessThan(0.25);
        const azTol = star.altitudeDeg > 80 ? 1.5 : 0.3;
        expect(angularDiffDeg(pos.azimuthDeg, star.azimuthDeg)).toBeLessThan(azTol);
      }
    },
  );

  it("validates d3-celestial J2000 star catalog coordinates directly against independent USNO celnav observations across all 3 nights", () => {
    const starsGeomByHip = new Map<string, [number, number]>();
    for (const f of (rawD3Stars6 as RawD3CelestialStarsCollection).features) {
      const ra = ((f.geometry.coordinates[0] % 360) + 360) % 360;
      const dec = f.geometry.coordinates[1];
      starsGeomByHip.set(String(f.id), [ra, dec]);
    }

    const d3StarByLowerName = new Map<string, { ra: number; dec: number; constellationId: string }>();
    for (const [hip, meta] of Object.entries(rawD3Starnames as RawD3CelestialStarNamesMap)) {
      if (!meta.name || !meta.c) continue;
      const coords = starsGeomByHip.get(hip);
      if (!coords) continue;
      d3StarByLowerName.set(meta.name.toLowerCase(), {
        ra: coords[0],
        dec: coords[1],
        constellationId: meta.c,
      });
    }

    let checkedObservations = 0;
    for (const nightCase of usnoNightCases.cases) {
      for (const snapshot of nightCase.hourlyCelnav) {
        const dt = new Date(snapshot.iso);
        for (const star of snapshot.stars) {
          if (star.altitudeDeg < 5) continue;
          const lower = star.name.toLowerCase();
          const d3Key = USNO_TO_D3_STAR_NAME[lower] ?? lower;
          const d3Star = d3StarByLowerName.get(d3Key);
          if (!d3Star) continue;

          // Compute alt/az purely from d3-celestial J2000 catalog coordinates (NOT USNO's GHA/Dec)
          const pos = raDecToAltAz(d3Star.ra, d3Star.dec, nightCase.lat, nightCase.lon, dt);
          // Tolerance covers 26 years of J2000->2026 precession (~0.36 deg) + refraction
          expect(Math.abs(pos.altitudeDeg - star.altitudeDeg)).toBeLessThan(0.5);
          if (star.altitudeDeg < 80) {
            expect(angularDiffDeg(pos.azimuthDeg, star.azimuthDeg)).toBeLessThan(2.0);
          }
          expect(d3Star.constellationId).toBe(USNO_NAV_STAR_TO_IAU[lower]);
          checkedObservations += 1;
        }
      }
    }

    expect(checkedObservations).toBeGreaterThanOrEqual(800);
  });

  it.each(usnoNightCases.cases)(
    "matches USNO rstt/oneday sunset and sunrise times for $label",
    (nightCase) => {
      const twilight = getTwilightInfo(
        new Date(nightCase.referenceIso),
        nightCase.lat,
        nightCase.lon,
      );
      expect(twilight.sunset).not.toBeNull();
      expect(twilight.sunrise).not.toBeNull();

      const eveningDay = nightCase.rstt[0];
      const morningDay = nightCase.rstt[nightCase.rstt.length - 1];
      const usnoSet = eveningDay.sundata.find((s) => s.phen === "Set");
      const usnoRise = morningDay.sundata.find((s) => s.phen === "Rise");
      expect(usnoSet).toBeDefined();
      expect(usnoRise).toBeDefined();

      const setDiffMin =
        Math.abs(twilight.sunset!.getTime() - parseUsnoUtcTimeMs(eveningDay.date, usnoSet!.time)) /
        60_000;
      const riseDiffMin =
        Math.abs(twilight.sunrise!.getTime() - parseUsnoUtcTimeMs(morningDay.date, usnoRise!.time)) /
        60_000;

      expect(setDiffMin).toBeLessThanOrEqual(3);
      expect(riseDiffMin).toBeLessThanOrEqual(3);
    },
  );
});

describe("STARS-03: Complete displayed lists, directions, and best times for 3 reference cases", () => {
  const validIds = new Set(CONSTELLATION_CATALOG.map((c) => c.id));
  const allMappedUsnoConstellations = Array.from(new Set(Object.values(USNO_NAV_STAR_TO_IAU)));

  it.each(usnoNightCases.cases)(
    "matches complete displayed highlight list, directions, local best times, and independent USNO hourly peaks for $label",
    (nightCase) => {
      const expected = EXPECTED_DISPLAYED_HIGHLIGHTS[nightCase.id];
      expect(expected).toBeDefined();

      const tonight = getConstellationsForTonight({
        lat: nightCase.lat,
        lon: nightCase.lon,
        referenceDate: new Date(nightCase.referenceIso),
      });

      expect(tonight.noDarkness).toBe(false);
      expect(tonight.isTwilightFallback).toBe(false);
      expect(tonight.windowStartMs).not.toBeNull();
      expect(tonight.windowEndMs).not.toBeNull();

      // 1. Check displayed dark window in the location's IANA time zone
      expect([
        formatClock(new Date(tonight.windowStartMs!), nightCase.timeZone),
        formatClock(new Date(tonight.windowEndMs!), nightCase.timeZone),
      ]).toEqual(expected.windowLocal);

      // 2. Compare the ENTIRE displayed highlights list (all 12 rows: ID, name, direction, local best time)
      const actualHighlights: ExpectedHighlightRow[] = tonight.highlights.map((item) => ({
        id: item.id,
        name: item.name,
        directionLabel: item.directionLabel,
        bestTimeLocal: formatClock(new Date(item.bestTimeMs), nightCase.timeZone),
      }));
      expect(actualHighlights).toEqual(expected.highlights);

      // 3. Verify complete allVisible list invariants (count, valid IAU IDs, chronological order)
      expect(tonight.allVisible).toHaveLength(expected.allVisibleCount);
      for (let i = 0; i < tonight.allVisible.length; i++) {
        const item = tonight.allVisible[i];
        expect(validIds.has(item.id)).toBe(true);
        expect(item.maxAltitudeDeg).toBeGreaterThanOrEqual(15);
        if (i > 0) {
          expect(item.bestTimeMs).toBeGreaterThanOrEqual(tonight.allVisible[i - 1].bestTimeMs);
        }
      }

      // 4. Independently cross-check EVERY USNO-tracked constellation against raw hourly USNO celnav data
      const usnoPeakByConstellation = new Map<
        string,
        { maxAlt: number; peakMs: number; peakAz: number; starName: string }
      >();
      const usnoAboveHorizon = new Set<string>();
      const usnoHigh = new Set<string>();

      for (const snap of nightCase.hourlyCelnav) {
        const snapMs = Date.parse(snap.iso);
        for (const star of snap.stars) {
          const iau = USNO_NAV_STAR_TO_IAU[star.name.toLowerCase()];
          if (!iau) continue;
          usnoAboveHorizon.add(iau);
          if (star.altitudeDeg >= 25) {
            usnoHigh.add(iau);
          }
          const prev = usnoPeakByConstellation.get(iau);
          if (!prev || star.altitudeDeg > prev.maxAlt) {
            usnoPeakByConstellation.set(iau, {
              maxAlt: star.altitudeDeg,
              peakMs: snapMs,
              peakAz: star.azimuthDeg,
              starName: star.name,
            });
          }
        }
      }

      const allVisibleIds = new Set(tonight.allVisible.map((c) => c.id));
      // Every constellation whose USNO navigational star rises >= 25 deg MUST appear in allVisible
      for (const highId of usnoHigh) {
        expect(allVisibleIds.has(highId)).toBe(true);
      }
      // Every constellation whose USNO navigational stars stay below the horizon all night MUST be excluded
      for (const mappedId of allMappedUsnoConstellations) {
        if (!usnoAboveHorizon.has(mappedId)) {
          expect(allVisibleIds.has(mappedId)).toBe(false);
        }
      }

      // Every displayed highlight tracked by USNO (12/12 Belfast Winter, 11/12 Belfast Autumn,
      // 12/12 Sydney Winter) must agree with USNO's independent peak hour and compass direction.
      let usnoCheckedHighlights = 0;
      for (const item of tonight.highlights) {
        const usnoPeak = usnoPeakByConstellation.get(item.id);
        if (!usnoPeak) continue;

        usnoCheckedHighlights += 1;
        // Peak time matches USNO hourly peak within 75 min (accounts for hourly snap + centroid-to-star RA span)
        const peakDiffMin = Math.abs(item.bestTimeMs - usnoPeak.peakMs) / 60_000;
        expect(peakDiffMin).toBeLessThanOrEqual(75);

        // Direction matches USNO azimuth at peak (within 1 compass point, or both high near zenith)
        const usnoDir = azimuthToCompass(usnoPeak.peakAz);
        const bothNearZenith =
          (item.directionLabel === "Overhead" || usnoPeak.maxAlt >= 82) &&
          item.maxAltitudeDeg >= 75 &&
          usnoPeak.maxAlt >= 75;
        if (!bothNearZenith) {
          expect(compassStepDiff(item.direction, usnoDir)).toBeLessThanOrEqual(1);
        }
      }
      expect(usnoCheckedHighlights).toBeGreaterThanOrEqual(11);
    },
  );

  it("verifies instant sky orientation in Belfast Winter, Belfast Autumn, and Sydney Winter", () => {
    const belfastWinter = new Map(
      getVisibleConstellationsAtInstant({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        date: new Date("2026-01-18T22:00:00Z"),
        minAltitudeDeg: 20,
      }).map((c) => [c.id, c]),
    );
    expect(belfastWinter.get("Ori")?.direction).toBe("S");
    expect(belfastWinter.get("Ori")?.altitudeDeg).toBeGreaterThan(35);
    expect(belfastWinter.has("Cru")).toBe(false);

    const belfastAutumn = new Map(
      getVisibleConstellationsAtInstant({
        lat: BELFAST.lat,
        lon: BELFAST.lon,
        date: new Date("2026-09-15T22:00:00Z"),
        minAltitudeDeg: 15,
      }).map((c) => [c.id, c]),
    );
    expect(belfastAutumn.has("Cyg")).toBe(true);
    expect(belfastAutumn.has("Lyr")).toBe(true);
    expect(belfastAutumn.has("Ori")).toBe(false);

    const sydneyWinter = new Map(
      getVisibleConstellationsAtInstant({
        lat: SYDNEY.lat,
        lon: SYDNEY.lon,
        date: new Date("2026-07-15T12:00:00Z"),
        minAltitudeDeg: 20,
      }).map((c) => [c.id, c]),
    );
    expect(sydneyWinter.get("Cru")?.direction).toBe("SW");
    expect(sydneyWinter.get("Cru")?.altitudeDeg).toBeGreaterThan(30);
    expect(sydneyWinter.has("UMa")).toBe(false);
    expect(sydneyWinter.has("Cas")).toBe(false);
  });
});

describe("STARS-03: Location time zones and open-page night rollover", () => {
  it("formats clock times in the selected location's IANA time zone rather than the device time zone", () => {
    // 2026-07-15T11:15:00Z is 12:15 BST in Belfast, 21:15 AEST (GMT+10) in Sydney, 07:15 EDT in New York
    const winterSydneyNight = new Date("2026-07-15T11:15:00Z");
    expect(formatClock(winterSydneyNight, "Europe/London")).toBe("12:15");
    expect(formatClock(winterSydneyNight, "Australia/Sydney")).toBe("21:15");
    expect(formatClock(winterSydneyNight, "America/New_York")).toBe("07:15");

    // Midnight formats as 00:00 (h23), never 24:00
    expect(formatClock(new Date("2026-01-18T00:00:00Z"), "UTC")).toBe("00:00");
    expect(formatClock(null, "Europe/London")).toBe("None tonight");

    expect(isValidTimeZone("Australia/Sydney")).toBe(true);
    expect(isValidTimeZone("Not/A_Zone")).toBe(false);
    expect(formatLocationTimeZoneLabel(winterSydneyNight, "Australia/Sydney")).toContain(
      "Australia/Sydney",
    );
  });

  it("computes Today / Tomorrow labels using the selected location's calendar day", () => {
    // 2026-12-07T10:00:00Z = 10:00 GMT in Belfast (7 Dec), 21:00 GMT+11 in Sydney (7 Dec)
    // 2026-12-07T14:30:00Z = 14:30 GMT in Belfast (7 Dec -> Today), 01:30 GMT+11 in Sydney (8 Dec -> Tomorrow)
    const ref = new Date("2026-12-07T10:00:00Z");
    const pass = new Date("2026-12-07T14:30:00Z");

    expect(formatPassDayAndClock(pass, ref, "Europe/London")).toBe("Today 14:30");
    expect(formatPassDayAndClock(pass, ref, "Australia/Sydney")).toBe("Tomorrow 01:30");
  });

  it("preserves IANA timeZone from Open-Meteo geocoding responses and fills NI presets", () => {
    const places = parseGeocodingResponse(belfastGeoFixture as OpenMeteoGeocodingResponse);
    expect(places[0].timeZone).toBe("Europe/London");
    expect(places[1].timeZone).toBe("America/New_York");
    expect(places[2].timeZone).toBe("Africa/Johannesburg");

    // Legacy saved Belfast location without stored timeZone still resolves to Europe/London
    expect(
      resolveLocationTimeZone({ lat: BELFAST.lat, lon: BELFAST.lon, timeZone: undefined }),
    ).toBe("Europe/London");
    expect(
      resolveLocationTimeZone({ lat: SYDNEY.lat, lon: SYDNEY.lon, timeZone: "Australia/Sydney" }),
    ).toBe("Australia/Sydney");
  });

  it("keeps the same night until sunrise, then rolls over to the next night when left open", () => {
    const evening = new Date("2026-01-18T22:00:00Z");
    const preSunrise = new Date("2026-01-19T06:10:00Z");
    const nextDay = new Date("2026-01-19T14:00:00Z");

    const night1a = getNightWindow(evening, BELFAST.lat, BELFAST.lon);
    const night1b = getNightWindow(preSunrise, BELFAST.lat, BELFAST.lon);
    const night2 = getNightWindow(nextDay, BELFAST.lat, BELFAST.lon);

    expect(night1a.windowStart.getTime()).toBe(night1b.windowStart.getTime());
    expect(night2.windowStart.getTime()).toBeGreaterThan(night1a.windowStart.getTime() + 20 * 3_600_000);

    const listNight1 = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(night1a.windowStart.getTime() + 60_000),
    });
    const listNight2 = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date(night2.windowStart.getTime() + 60_000),
    });

    expect(listNight1.windowStartIso?.slice(0, 10)).toBe("2026-01-18");
    expect(listNight2.windowStartIso?.slice(0, 10)).toBe("2026-01-19");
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
    const tonight = getConstellationsForTonight({
      lat: BELFAST.lat,
      lon: BELFAST.lon,
      referenceDate: new Date("2026-12-07T12:00:00Z"),
    });

    const cygnus = tonight.allVisible.find((c) => c.id === "Cyg");
    expect(cygnus).toBeDefined();
    expect(cygnus?.aboveHorizonAllNight).toBe(false);
    expect(cygnus!.visibleUntilMs).toBeLessThan(tonight.windowEndMs! - 2 * 3_600_000);
  });
});
