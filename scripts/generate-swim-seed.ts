/**
 * Builds data/swim/beaches.json from inputs committed in the repo. No network calls.
 *
 * Inputs (captured by scripts/capture-swim-sources.ts, provenance in
 * data/swim/sources/manifest.json):
 * - data/swim/sources/epa-locations.json: EPA Bathing Water API Locations (CC BY 4.0)
 * - data/swim/sources/raw/daera-bathing-water-areas.geojson: DAERA Bathing Water Areas
 *   layer, raw response (UK OGL)
 * - data/swim/sources/geometry/*.json: derived from the raw responses in
 *   data/swim/sources/raw/ by lib/swim/seed-sources.ts. Tailte Eireann counties and lakes (CC BY 4.0),
 *   Tailte Eireann Water (high value dataset, areas over 10 ha), OSNI NI outline and
 *   counties (UK OGL), DAERA Lakes of Northern Ireland (UK OGL)
 * - data/swim/sources/marine-audit.json: Open-Meteo Marine coverage audit (CC BY 4.0)
 * - data/swim/sources/tide-station-map.json: Marine Institute ERDDAP tide station and DAERA
 *   monitoring site IDs per beach (SWIM-DATA-02)
 *
 * Run with:
 *   npx tsx scripts/generate-swim-seed.ts
 * The seed tests recompute every bearing from the same inputs, so a stale seed fails CI.
 */

import fs from "node:fs";
import path from "node:path";
import { irishGridToWgs84 } from "../lib/swim/coordinates";
import { buildSwimSeed, type SwimSeedInputs } from "../lib/swim/seed-build";

const ROOT = process.cwd();

function readJson<T>(rel: string): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")) as T;
}

function main() {
  const inputs: SwimSeedInputs = {
    manifest: readJson("data/swim/sources/manifest.json"),
    epaLocations: readJson("data/swim/sources/epa-locations.json"),
    daeraBathingWaterAreas: readJson("data/swim/sources/raw/daera-bathing-water-areas.geojson"),
    geometry: {
      ieCounties: readJson("data/swim/sources/geometry/ie-counties-20m.json"),
      niOutline: readJson("data/swim/sources/geometry/ni-outline.json"),
      niCounties: readJson("data/swim/sources/geometry/ni-counties.json"),
      ieLakes: readJson("data/swim/sources/geometry/ie-lakes-250k.json"),
      niLakes: readJson("data/swim/sources/geometry/ni-lakes.json"),
      ieWater: readJson("data/swim/sources/geometry/ie-water-hvd.json"),
    },
    marineAudit: readJson("data/swim/sources/marine-audit.json"),
    stationMap: readJson("data/swim/sources/tide-station-map.json"),
  };

  const seed = buildSwimSeed(inputs, irishGridToWgs84);
  const outPath = path.join(ROOT, "data/swim/beaches.json");
  fs.writeFileSync(outPath, `${JSON.stringify(seed, null, 2)}\n`);

  const b = seed.beaches;
  console.log(`Wrote ${b.length} beaches to ${outPath}`);
  console.log(
    `EPA: ${b.filter((x) => x.authority === "EPA").length}, DAERA: ${b.filter((x) => x.authority === "DAERA").length}`,
  );
  console.log(
    `Marine coverage: ${b.filter((x) => x.marineCoverage).length}/${b.length} (no coverage: ${b
      .filter((x) => !x.marineCoverage)
      .map((x) => x.name)
      .join(", ")})`,
  );
}

main();
