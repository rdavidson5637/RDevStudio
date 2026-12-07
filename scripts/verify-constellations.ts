import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildConstellationCatalogFromD3Celestial,
  type RawD3CelestialCollection,
  type RawD3CelestialStarNamesMap,
  type RawD3CelestialStarsCollection,
} from "../lib/stars/constellations";
import type { ConstellationCatalogFile } from "../lib/stars/types";

interface SourceFileManifestEntry {
  url: string;
  sha256: string;
}

interface SourceManifest {
  repository: string;
  commit: string;
  commitDateIso: string;
  license: string;
  files: Record<"constellations.json" | "starnames.json" | "stars.6.json", SourceFileManifestEntry>;
}

const ROOT = process.cwd();
const FIXTURES_DIR = path.join(ROOT, "lib", "stars", "__fixtures__", "d3-celestial");
const MANIFEST_PATH = path.join(FIXTURES_DIR, "manifest.json");
const CATALOG_PATH = path.join(ROOT, "data", "stars", "constellations.json");

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function loadSourceBuffer(
  filename: keyof SourceManifest["files"],
  entry: SourceFileManifestEntry,
  fetchLive: boolean,
): Promise<Buffer> {
  if (fetchLive) {
    const response = await fetch(entry.url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${entry.url}: HTTP ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  const localPath = path.join(FIXTURES_DIR, filename);
  return fs.readFileSync(localPath);
}

async function main() {
  const fetchLive = process.argv.includes("--fetch");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as SourceManifest;
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")) as ConstellationCatalogFile;

  const filenames: Array<keyof SourceManifest["files"]> = [
    "constellations.json",
    "starnames.json",
    "stars.6.json",
  ];

  const buffers = {} as Record<keyof SourceManifest["files"], Buffer>;
  for (const filename of filenames) {
    const spec = manifest.files[filename];
    const buf = await loadSourceBuffer(filename, spec, fetchLive);
    const actualSha = sha256Hex(buf);
    if (actualSha !== spec.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${filename}: expected ${spec.sha256}, got ${actualSha}`,
      );
    }
    if (catalog.sourceSha256?.[filename] !== spec.sha256) {
      throw new Error(
        `Catalog metadata SHA-256 mismatch for ${filename}: expected ${spec.sha256}, got ${catalog.sourceSha256?.[filename] ?? "missing"}`,
      );
    }
    buffers[filename] = buf;
  }

  const rawConstellations = JSON.parse(
    buffers["constellations.json"].toString("utf8"),
  ) as RawD3CelestialCollection;
  const rawStarnames = JSON.parse(
    buffers["starnames.json"].toString("utf8"),
  ) as RawD3CelestialStarNamesMap;
  const rawStars = JSON.parse(
    buffers["stars.6.json"].toString("utf8"),
  ) as RawD3CelestialStarsCollection;

  const derived = buildConstellationCatalogFromD3Celestial({
    constellations: rawConstellations,
    starnames: rawStarnames,
    stars: rawStars,
  });

  if (derived.length !== 88) {
    throw new Error(`Expected 88 IAU constellations, derived ${derived.length}`);
  }
  if (catalog.count !== 88 || catalog.constellations.length !== 88) {
    throw new Error(
      `Expected 88 entries in data/stars/constellations.json, found count=${catalog.count}, length=${catalog.constellations.length}`,
    );
  }
  if (catalog.sourceCommit !== manifest.commit) {
    throw new Error(
      `Catalog sourceCommit (${catalog.sourceCommit ?? "missing"}) does not match manifest (${manifest.commit})`,
    );
  }

  for (let i = 0; i < derived.length; i++) {
    const expected = derived[i];
    const actual = catalog.constellations[i];
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(
        `Mismatch at index ${i} (${expected.id}):\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`,
      );
    }
  }

  const modeLabel = fetchLive ? "live pinned upstream URLs" : "committed raw d3-celestial fixtures";
  console.log(
    `Verified all 88 IAU constellations and Hipparcos brightest-star mappings against ${modeLabel} (commit ${manifest.commit.slice(0, 10)}).`,
  );
}

main().catch((err) => {
  console.error("Constellation catalog verification failed:", err);
  process.exit(1);
});
