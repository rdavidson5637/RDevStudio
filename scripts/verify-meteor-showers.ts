import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  formatImoExtractText,
  parseImoCalendarPdf,
  parseImoExtractText,
  verifyCatalogAgainstImoData,
  type ImoCalendarExtractData,
} from "../lib/stars/imo-calendar-pdf";
import type { MeteorShowerCatalogFile } from "../lib/stars/types";

interface ImoCalendarSourceSpec {
  year: number;
  filename: string;
  extractFile: string;
  url: string;
}

interface ImoManifestEntry {
  year: number;
  edition: string;
  url: string;
  pdfFilename: string;
  pdfBytes: number;
  pdfSha256: string;
  pdfLastModified: string | null;
  pdfEtag: string | null;
  extractFile: string;
  extractSha256: string;
}

interface ImoManifest {
  source: string;
  policyUrl: string;
  note: string;
  verifiedAtIso: string;
  calendars: Record<string, ImoManifestEntry>;
}

const SOURCES: readonly ImoCalendarSourceSpec[] = [
  {
    year: 2026,
    filename: "cal2026.pdf",
    extractFile: "cal2026-extract.txt",
    url: "https://www.imo.net/files/meteor-shower/cal2026.pdf",
  },
  {
    year: 2027,
    filename: "cal2027.pdf",
    extractFile: "cal2027-extract.txt",
    url: "https://www.imo.net/files/meteor-shower/cal2027.pdf",
  },
];

const REPO_ROOT = process.cwd();
const CATALOG_PATH = path.join(REPO_ROOT, "data/stars/meteor-showers.json");
const FIXTURE_DIR = path.join(REPO_ROOT, "lib/stars/__fixtures__/imo");
const MANIFEST_PATH = path.join(FIXTURE_DIR, "manifest.json");

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function getArgValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return null;
  return process.argv[idx + 1];
}

async function fetchPdf(url: string): Promise<{
  buffer: Buffer;
  lastModified: string | null;
  etag: string | null;
}> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    lastModified: response.headers.get("last-modified"),
    etag: response.headers.get("etag"),
  };
}

async function main() {
  const fetchLive = process.argv.includes("--fetch");
  const writeExtracts = process.argv.includes("--write-extracts");
  const pdfDir = getArgValue("--pdf-dir");

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")) as MeteorShowerCatalogFile;
  const orderedCodes = catalog.showers.map((s) => s.iauCode);

  const imoByYear: Record<string, ImoCalendarExtractData> = {};

  if (fetchLive || pdfDir) {
    const manifestEntries: Record<string, ImoManifestEntry> = {};
    const existingManifest: ImoManifest | null = fs.existsSync(MANIFEST_PATH)
      ? (JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as ImoManifest)
      : null;

    for (const src of SOURCES) {
      let pdfBuffer: Buffer;
      let lastModified: string | null = null;
      let etag: string | null = null;

      if (pdfDir) {
        const localPath = path.join(pdfDir, src.filename);
        pdfBuffer = fs.readFileSync(localPath);
      } else {
        const fetched = await fetchPdf(src.url);
        pdfBuffer = fetched.buffer;
        lastModified = fetched.lastModified;
        etag = fetched.etag;
      }

      const pdfHash = sha256(pdfBuffer);
      const parsed = parseImoCalendarPdf(pdfBuffer, src.year, orderedCodes);
      imoByYear[String(src.year)] = parsed;

      const extractText = formatImoExtractText(parsed, orderedCodes, src.url);
      const extractHash = sha256(extractText);

      if (writeExtracts) {
        fs.mkdirSync(FIXTURE_DIR, { recursive: true });
        fs.writeFileSync(path.join(FIXTURE_DIR, src.extractFile), extractText, "utf8");
      } else {
        const existingExtractPath = path.join(FIXTURE_DIR, src.extractFile);
        if (!fs.existsSync(existingExtractPath)) {
          throw new Error(`Missing committed extract: ${existingExtractPath}`);
        }
        const committedExtract = fs.readFileSync(existingExtractPath, "utf8");
        if (committedExtract !== extractText) {
          throw new Error(
            `Committed extract ${src.extractFile} does not match parsed ${src.filename} verbatim.`,
          );
        }

        const expectedPdfSha = existingManifest?.calendars[String(src.year)]?.pdfSha256;
        if (expectedPdfSha && expectedPdfSha !== pdfHash) {
          console.warn(
            `Warning: ${src.filename} SHA-256 changed (${pdfHash} vs manifest ${expectedPdfSha}); verifying parsed values.`,
          );
        }
      }

      manifestEntries[String(src.year)] = {
        year: src.year,
        edition: parsed.edition,
        url: src.url,
        pdfFilename: src.filename,
        pdfBytes: pdfBuffer.length,
        pdfSha256: pdfHash,
        pdfLastModified:
          lastModified ?? existingManifest?.calendars[String(src.year)]?.pdfLastModified ?? null,
        pdfEtag: etag ?? existingManifest?.calendars[String(src.year)]?.pdfEtag ?? null,
        extractFile: src.extractFile,
        extractSha256: extractHash,
      };

      console.log(
        `Verified ${src.filename} (${parsed.edition}, ${pdfBuffer.length} bytes, sha256=${pdfHash.slice(0, 12)}...): 13 Table 5 rows and 13 peak excerpts parsed.`,
      );
    }

    if (writeExtracts) {
      const manifest: ImoManifest = {
        source: "International Meteor Organization (IMO) - www.imo.net",
        policyUrl: "https://www.imo.net/about/using-imo-data/",
        note: "Short verbatim extracts only (13 Table 5 rows and 13 peak sentences per year) to comply with IMO's policy against republishing full Meteor Shower Calendar PDFs. Run `npm run verify:meteor-showers -- --fetch` to download and verify the full PDFs directly from www.imo.net.",
        verifiedAtIso: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        calendars: manifestEntries,
      };
      fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
      console.log(`Wrote verbatim IMO extracts and manifest to ${FIXTURE_DIR}`);
    }
  } else {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as ImoManifest;

    for (const src of SOURCES) {
      const yearKey = String(src.year);
      const entry = manifest.calendars[yearKey];
      if (!entry) {
        throw new Error(`Missing manifest entry for ${yearKey}`);
      }

      const extractPath = path.join(FIXTURE_DIR, entry.extractFile);
      const extractText = fs.readFileSync(extractPath, "utf8");
      const actualExtractHash = sha256(extractText);
      if (actualExtractHash !== entry.extractSha256) {
        throw new Error(
          `SHA-256 mismatch for ${entry.extractFile}: expected ${entry.extractSha256}, got ${actualExtractHash}`,
        );
      }

      const catalogSha = catalog.sourceSha256?.[src.filename];
      if (catalogSha && catalogSha !== entry.pdfSha256) {
        throw new Error(
          `Catalog sourceSha256 mismatch for ${src.filename}: catalog=${catalogSha}, manifest=${entry.pdfSha256}`,
        );
      }

      imoByYear[yearKey] = parseImoExtractText(extractText, src.year, orderedCodes);
    }
  }

  const mismatches = verifyCatalogAgainstImoData(catalog.showers, imoByYear);
  if (mismatches.length > 0) {
    console.error("Meteor shower catalog verification FAILED:");
    for (const m of mismatches) {
      console.error(
        `  - ${m.showerId} (${m.year}) ${m.field}: expected ${String(m.expected)}, got ${String(m.actual)}`,
      );
    }
    process.exit(1);
  }

  const mode = pdfDir ? `local PDFs (${pdfDir})` : fetchLive ? "live IMO PDFs" : "verbatim IMO extracts";
  console.log(
    `Verified all ${catalog.showers.length} showers x ${SOURCES.length} years (26 entries) against ${mode}: 0 mismatches.`,
  );
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
