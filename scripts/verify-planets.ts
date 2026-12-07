import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  HORIZONS_PLANET_COMMANDS,
  parseHorizonsApiResponse,
  verifyPlanetElementsAgainstJplTable1,
} from "../lib/stars/jpl-horizons";
import { OBSERVABLE_PLANET_IDS, findPlanetRiseTransitSet } from "../lib/stars/planets";
import type { PlanetElementsCatalogFile, PlanetId } from "../lib/stars/types";

interface JplSsdManifest {
  source: string;
  url: string;
  fetchedAtIso: string;
  filename: string;
  bytes: number;
  sha256: string;
  lastModified: string | null;
  etag: string | null;
}

interface HorizonsPlanetFixtureEntry {
  command: string;
  filename: string;
  requestUrl: string;
  bytes: number;
  sha256: string;
}

interface HorizonsCaseEntry {
  id: string;
  label: string;
  referenceIso: string;
  start: string;
  stop: string;
  planets: Record<PlanetId, HorizonsPlanetFixtureEntry>;
}

interface HorizonsManifest {
  source: string;
  endpoint: string;
  observer: {
    name: string;
    lat: number;
    lon: number;
    elevationKm: number;
  };
  fetchedAtIso: string;
  cases: HorizonsCaseEntry[];
}

const ROOT = process.cwd();
const CATALOG_PATH = path.join(ROOT, "data", "stars", "planet-elements.json");
const SSD_DIR = path.join(ROOT, "lib", "stars", "__fixtures__", "jpl-ssd");
const HORIZONS_DIR = path.join(ROOT, "lib", "stars", "__fixtures__", "jpl-horizons");

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function angularDiffDeg(a: number, b: number): number {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const fetchLive = process.argv.includes("--fetch");

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")) as PlanetElementsCatalogFile;
  const ssdManifest = JSON.parse(
    fs.readFileSync(path.join(SSD_DIR, "manifest.json"), "utf8"),
  ) as JplSsdManifest;
  const horizonsManifest = JSON.parse(
    fs.readFileSync(path.join(HORIZONS_DIR, "manifest.json"), "utf8"),
  ) as HorizonsManifest;

  // 1. Verify NASA/JPL Table 1 orbital elements against approx_pos.html
  const ssdBuf = fetchLive
    ? await fetchBuffer(ssdManifest.url)
    : fs.readFileSync(path.join(SSD_DIR, ssdManifest.filename));

  if (!fetchLive) {
    const actualSsdSha = sha256Hex(ssdBuf);
    if (actualSsdSha !== ssdManifest.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${ssdManifest.filename}: expected ${ssdManifest.sha256}, got ${actualSsdSha}`,
      );
    }
    if (catalog.sourceSha256 !== ssdManifest.sha256) {
      throw new Error(
        `Catalog sourceSha256 mismatch: expected ${ssdManifest.sha256}, got ${catalog.sourceSha256 ?? "missing"}`,
      );
    }
  }

  const table1Mismatches = verifyPlanetElementsAgainstJplTable1(catalog, ssdBuf.toString("utf8"));
  if (table1Mismatches.length > 0) {
    throw new Error(
      `NASA/JPL Table 1 verification failed (${table1Mismatches.length} mismatches):\n${table1Mismatches.join("\n")}`,
    );
  }

  // 2. Verify all 21 raw NASA/JPL Horizons API v1.2 responses across 3 Belfast dates
  const expectedEastLon = ((horizonsManifest.observer.lon % 360) + 360) % 360;
  let totalResponses = 0;
  let totalEvents = 0;
  let maxTimeDiffMin = 0;
  let maxAzDiffDeg = 0;
  let maxMagDiff = 0;

  for (const refCase of horizonsManifest.cases) {
    const startMs = Date.parse(refCase.start.replace(" ", "T") + ":00Z");
    const stopMs = Date.parse(refCase.stop.replace(" ", "T") + ":00Z");

    for (const planetId of OBSERVABLE_PLANET_IDS) {
      const entry = refCase.planets[planetId];
      if (!entry) {
        throw new Error(`Missing Horizons manifest entry for ${refCase.id} ${planetId}`);
      }
      const rawBuf = fetchLive
        ? await fetchBuffer(entry.requestUrl)
        : fs.readFileSync(path.join(HORIZONS_DIR, entry.filename));

      if (!fetchLive) {
        const actualSha = sha256Hex(rawBuf);
        if (actualSha !== entry.sha256) {
          throw new Error(
            `SHA-256 mismatch for ${entry.filename}: expected ${entry.sha256}, got ${actualSha}`,
          );
        }
      }

      const parsed = parseHorizonsApiResponse(rawBuf.toString("utf8"));
      totalResponses += 1;

      if (parsed.targetCommand !== HORIZONS_PLANET_COMMANDS[planetId]) {
        throw new Error(
          `${entry.filename}: target command ${parsed.targetCommand} !== expected ${HORIZONS_PLANET_COMMANDS[planetId]}`,
        );
      }
      if (!parsed.refractionEnabled || parsed.rtsOnlyPrint !== "TVH") {
        throw new Error(
          `${entry.filename}: expected Atmos refraction YES & RTS-only TVH, got refraction=${parsed.refractionEnabled}, rts=${parsed.rtsOnlyPrint}`,
        );
      }
      if (
        Math.abs(parsed.observerLatDeg - horizonsManifest.observer.lat) > 0.001 ||
        Math.abs(parsed.observerEastLonDeg - expectedEastLon) > 0.001
      ) {
        throw new Error(
          `${entry.filename}: observer coordinates (${parsed.observerLatDeg}, ${parsed.observerEastLonDeg}) do not match Belfast`,
        );
      }

      const calculated = findPlanetRiseTransitSet({
        id: planetId,
        startMs,
        endMs: stopMs,
        lat: horizonsManifest.observer.lat,
        lon: horizonsManifest.observer.lon,
      });

      for (const eventType of ["rise", "set", "transit"] as const) {
        const refs = parsed.events.filter((e) => e.type === eventType);
        const calcs = calculated.filter((e) => e.type === eventType);

        if (calcs.length !== refs.length) {
          throw new Error(
            `${refCase.id} ${planetId} ${eventType}: expected ${refs.length} events from Horizons, calculated ${calcs.length}`,
          );
        }

        for (let i = 0; i < refs.length; i++) {
          const ref = refs[i];
          const calc = calcs[i];
          const diffMin = Math.abs(calc.timestampMs - ref.timestampMs) / 60_000;
          const azDiff = angularDiffDeg(calc.azimuthDeg, ref.azimuthDeg);
          maxTimeDiffMin = Math.max(maxTimeDiffMin, diffMin);
          maxAzDiffDeg = Math.max(maxAzDiffDeg, azDiff);

          if (diffMin > 2.0) {
            throw new Error(
              `${refCase.id} ${planetId} ${eventType}: time diff ${diffMin.toFixed(2)}m exceeds 2.0m (ref=${ref.utcIso}, calc=${calc.utcIso})`,
            );
          }
          if (azDiff >= 1.0) {
            throw new Error(
              `${refCase.id} ${planetId} ${eventType}: azimuth diff ${azDiff.toFixed(2)} deg exceeds 1.0 deg`,
            );
          }
          if (ref.apMag !== null) {
            const magDiff = Math.abs(calc.magnitude - ref.apMag);
            maxMagDiff = Math.max(maxMagDiff, magDiff);
            if (magDiff >= 0.15) {
              throw new Error(
                `${refCase.id} ${planetId} ${eventType}: mag diff ${magDiff.toFixed(3)} exceeds 0.15 (ref=${ref.apMag}, calc=${calc.magnitude})`,
              );
            }
          }
          totalEvents += 1;
        }
      }
    }
  }

  console.log(
    `Verified NASA/JPL Table 1 (8 bodies, 0 mismatches) and ${totalResponses} raw Horizons API v1.2 responses (${totalEvents} rise/transit/set events, max diff ${maxTimeDiffMin.toFixed(2)} min / ${maxAzDiffDeg.toFixed(2)} deg / ${maxMagDiff.toFixed(3)} mag) [${fetchLive ? "live --fetch" : "offline fixtures"}].`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
