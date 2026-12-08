/**
 * Provenance check for the committed NASA/JPL Horizons fixtures.
 *
 * Re-requests every URL listed in lib/stars/__fixtures__/jpl-horizons/manifest.json
 * from the public Horizons API (read-only GET, no key, one request at a time with a
 * pause) and compares the live response with the committed file.
 *
 * Horizons stamps each response with the time it was generated
 * ("Ephemeris / API_USER <weekday> <date> <time> Pasadena, USA"). That one line is
 * the only line of the result text allowed to differ; the rest must match exactly.
 * The "signature" object is compared by value because Horizons varies its key order.
 *
 * Not part of CI or the build (it needs the network). Run by hand:
 *   npx tsx scripts/check-horizons-provenance.ts
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

interface Entry {
  filename: string;
  requestUrl: string;
  bytes: number;
  sha256: string;
}

interface Manifest {
  fetchedAtIso: string;
  cases: { id: string; planets: Record<string, Entry> }[];
}

const HORIZONS_DIR = path.join(process.cwd(), "lib", "stars", "__fixtures__", "jpl-horizons");
const STAMP_LINE = /^Ephemeris \/ API_USER .*$/m;
const PAUSE_MS = 1500;

function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function stripStamp(raw: string): string {
  const parsed = JSON.parse(raw) as { result: string; signature: Record<string, string> };
  // Horizons does not keep a fixed key order inside "signature" between
  // responses, so compare it by value with sorted keys.
  const signature = Object.fromEntries(
    Object.entries(parsed.signature).sort(([a], [b]) => a.localeCompare(b)),
  );
  return JSON.stringify({
    result: parsed.result.replace(STAMP_LINE, "Ephemeris / API_USER <stamp>"),
    signature,
  });
}

async function main() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(HORIZONS_DIR, "manifest.json"), "utf8"),
  ) as Manifest;

  let checked = 0;
  const failures: string[] = [];

  for (const refCase of manifest.cases) {
    for (const entry of Object.values(refCase.planets)) {
      const committed = fs.readFileSync(path.join(HORIZONS_DIR, entry.filename));
      if (sha256Hex(committed) !== entry.sha256 || committed.length !== entry.bytes) {
        failures.push(`${entry.filename}: committed file does not match manifest sha256/bytes`);
        continue;
      }

      const response = await fetch(entry.requestUrl);
      if (!response.ok) {
        failures.push(`${entry.filename}: live request returned HTTP ${response.status}`);
        continue;
      }
      const live = await response.text();
      const same = stripStamp(live) === stripStamp(committed.toString("utf8"));
      const liveStamp = live.match(/Ephemeris \/ API_USER ([^\\]*?)\s+Pasadena/)?.[1] ?? "?";
      console.log(
        `${same ? "MATCH" : "DIFF "} ${entry.filename} sha256=${entry.sha256.slice(0, 12)} live-stamp="${liveStamp.trim()}"`,
      );
      if (!same) failures.push(`${entry.filename}: live response differs beyond the timestamp line`);
      checked += 1;
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  }

  console.log(
    `\n${checked} committed Horizons responses re-requested live (captured ${manifest.fetchedAtIso}); ${failures.length} failure(s).`,
  );
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
