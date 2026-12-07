import { inflateSync } from "node:zlib";
import type { MeteorShowerCatalogEntry } from "./types";

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export interface ParsedImoTable5Row {
  year: number;
  iauCode: string;
  activityStart: string;
  activityEnd: string;
  peakDate: string;
  solarLongitudeDeg: number;
  radiantRaDeg: number;
  radiantDecDeg: number;
  velocityKmSec: number;
  zhr: number;
  zhrRaw: string;
  rawLine: string;
}

export interface ParsedImoPeakTime {
  year: number;
  iauCode: string;
  peakDate: string;
  peakUtcIso: string | null;
  peakTimeLabel: string | null;
  sourcePage: number;
  excerpt: string;
}

export interface ImoCalendarExtractData {
  year: number;
  edition: string;
  table5Page: number;
  table5Rows: Record<string, ParsedImoTable5Row>;
  peakTimes: Record<string, ParsedImoPeakTime>;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseMonthDay(monthText: string, dayText: string): string {
  const month = MONTH_NAME_TO_NUMBER[monthText.toLowerCase()];
  const day = Number.parseInt(dayText, 10);
  if (!month || !Number.isFinite(day) || day < 1 || day > 31) {
    throw new Error(`Invalid IMO calendar month/day: "${monthText} ${dayText}"`);
  }
  return `${pad2(month)}-${pad2(day)}`;
}

/**
 * Decodes FlateDecode text streams from an IMO pdflatex PDF using Node's
 * built-in zlib (zero external dependencies). Returns one string per PDF page
 * that contains text operators.
 */
export function extractImoPdfPages(pdfBuffer: Buffer): string[] {
  const latin1 = pdfBuffer.toString("latin1");
  const pages: string[] = [];
  let searchPos = 0;

  while (true) {
    const streamIndex = latin1.indexOf("stream", searchPos);
    if (streamIndex === -1) break;
    if (streamIndex >= 3 && latin1.slice(streamIndex - 3, streamIndex) === "end") {
      searchPos = streamIndex + 6;
      continue;
    }

    let dataStart = streamIndex + 6;
    if (pdfBuffer[dataStart] === 0x0d && pdfBuffer[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (pdfBuffer[dataStart] === 0x0a) {
      dataStart += 1;
    }

    const endStreamIndex = latin1.indexOf("endstream", dataStart);
    if (endStreamIndex === -1) break;

    const rawSlice = pdfBuffer.subarray(dataStart, endStreamIndex);
    try {
      const decoded = inflateSync(rawSlice).toString("latin1");
      if (decoded.includes("BT") && (decoded.includes("TJ") || decoded.includes("Tj"))) {
        pages.push(decodePdfTextStream(decoded));
      }
    } catch {
      // Non-FlateDecode or non-text streams (embedded images/fonts) are skipped.
    }

    searchPos = endStreamIndex + 9;
  }

  return pages;
}

function decodePdfTextStream(streamText: string): string {
  let out = "";
  let i = 0;
  while (i < streamText.length) {
    const ch = streamText[i];
    if (ch === "(") {
      i += 1;
      let depth = 1;
      let chunk = "";
      while (i < streamText.length && depth > 0) {
        const cur = streamText[i];
        if (cur === "\\" && i + 1 < streamText.length) {
          const next = streamText[i + 1];
          if (next === "(" || next === ")" || next === "\\") {
            chunk += next;
            i += 2;
          } else if (/[0-7]/.test(next)) {
            const oct = streamText.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? "";
            if (oct.length > 0) {
              chunk += String.fromCharCode(Number.parseInt(oct, 8));
              i += 1 + oct.length;
            } else {
              i += 2;
            }
          } else {
            i += 2;
          }
        } else if (cur === "(") {
          depth += 1;
          chunk += "(";
          i += 1;
        } else if (cur === ")") {
          depth -= 1;
          if (depth > 0) chunk += ")";
          i += 1;
        } else {
          chunk += cur;
          i += 1;
        }
      }
      out += chunk;
      continue;
    }

    if (ch === "-" && /\d/.test(streamText[i + 1] ?? "")) {
      const kerning = streamText.slice(i).match(/^-(\d+(?:\.\d+)?)/);
      if (kerning) {
        if (Number(kerning[1]) >= 200) {
          out += " ";
        }
        i += kerning[0].length;
        continue;
      }
    }

    const op = streamText.slice(i, i + 2);
    if (op === "Td" || op === "TD" || op === "T*") {
      out += "\n";
      i += 2;
      continue;
    }

    i += 1;
  }

  return out;
}

function normalizePdfWhitespace(text: string): string {
  return text
    .replace(/[\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses Table 5 ("Working List of Visual Meteor Showers") rows for the given
 * IAU shower codes directly from the extracted text of page 25 (or from a
 * short verbatim Table 5 excerpt file).
 */
export function parseImoTable5Rows(
  table5Text: string,
  year: number,
  targetIauCodes: readonly string[],
): Record<string, ParsedImoTable5Row> {
  const flat = normalizePdfWhitespace(table5Text);
  const rows: Record<string, ParsedImoTable5Row> = {};

  for (const iauCode of targetIauCodes) {
    const [numPart, alphaPart] = iauCode.split(/\s+/);
    // In IMO pdflatex Table 5:
    //   "Quadrantids (010 QUA) Dec 28{Jan 12 Jan 03 283 : 15 230 +49 41 2.1 80"
    // Negative declinations use a TeX minus glyph (0x00 -> space in ASCII),
    // whereas positive declinations always carry an explicit "+".
    const pattern = new RegExp(
      `\\(${numPart}\\s*${alphaPart}\\)\\s+` +
        `([A-Z][a-z]{2})\\s*(\\d{1,2})\\s*[{–-]\\s*([A-Z][a-z]{2})\\s*(\\d{1,2})\\s+` +
        `([A-Z][a-z]{2})\\s*(\\d{1,2})\\s+` +
        `(\\d{1,3})(?:\\s*[:.]\\s*(\\d+))?\\s+` +
        `(\\d{1,3})\\s+` +
        `([+-]?)\\s*(\\d{1,2})\\s+` +
        `(\\d{2})\\s+` +
        `(\\d+\\.\\d+)\\s+` +
        `(\\d+\\+?|Var)`,
    );

    const match = flat.match(pattern);
    if (!match) {
      throw new Error(`Could not locate Table 5 row for ${iauCode} in ${year} IMO calendar text.`);
    }

    const activityStart = parseMonthDay(match[1], match[2]);
    const activityEnd = parseMonthDay(match[3], match[4]);
    const peakMmDd = parseMonthDay(match[5], match[6]);
    const peakDate = `${year}-${peakMmDd}`;
    const solarLongitudeDeg = Number(
      match[8] !== undefined ? `${match[7]}.${match[8]}` : match[7],
    );
    const radiantRaDeg = Number.parseInt(match[9], 10);
    const decSign = match[10] === "+" ? 1 : -1;
    const radiantDecDeg = decSign * Number.parseInt(match[11], 10);
    const velocityKmSec = Number.parseInt(match[12], 10);
    const zhrRaw = match[14];
    const zhr = Number.parseInt(zhrRaw.replace(/\+$/, ""), 10);

    rows[iauCode] = {
      year,
      iauCode,
      activityStart,
      activityEnd,
      peakDate,
      solarLongitudeDeg,
      radiantRaDeg,
      radiantDecDeg,
      velocityKmSec,
      zhr,
      zhrRaw,
      rawLine: match[0],
    };
  }

  return rows;
}

/**
 * Extracts a shower's published peak UTC time (if any) from a short verbatim
 * sentence/excerpt from the IMO calendar body text.
 */
export function parseImoPeakTimeFromExcerpt(params: {
  year: number;
  iauCode: string;
  sourcePage: number;
  excerpt: string;
}): ParsedImoPeakTime {
  const { year, iauCode, sourcePage, excerpt } = params;
  const flat = normalizePdfWhitespace(excerpt);
  const maxIndex = flat.search(/Maximum\s*:/i);
  const target = maxIndex >= 0 ? flat.slice(maxIndex) : flat;

  // Pattern 1: range in UT, e.g. "August 13, 02 h to 04 h UT"
  const rangeMatch = target.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{1,2})\s*h\s+to\s+(\d{1,2})\s*h\s+UT/i,
  );
  if (rangeMatch) {
    const mmdd = parseMonthDay(rangeMatch[1], rangeMatch[2]);
    const startHour = Number.parseInt(rangeMatch[3], 10);
    const endHour = Number.parseInt(rangeMatch[4], 10);
    const midHour = Math.round((startHour + endHour) / 2);
    const peakDate = `${year}-${mmdd}`;
    return {
      year,
      iauCode,
      peakDate,
      peakUtcIso: `${peakDate}T${pad2(midHour)}:00:00Z`,
      peakTimeLabel: `${pad2(startHour)}:00-${pad2(endHour)}:00 UTC`,
      sourcePage,
      excerpt: flat,
    };
  }

  // Pattern 2: exact hour and minute in UT, e.g. "April 22, 19 h 40 m UT" or "January 4, 03 h 25 m UT"
  const hmMatch = target.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,|\s+at)?\s+(\d{1,2})\s*h\s+(\d{1,2})\s*m\s+UT/i,
  );
  if (hmMatch) {
    const mmdd = parseMonthDay(hmMatch[1], hmMatch[2]);
    const hour = Number.parseInt(hmMatch[3], 10);
    const minute = Number.parseInt(hmMatch[4], 10);
    const peakDate = `${year}-${mmdd}`;
    return {
      year,
      iauCode,
      peakDate,
      peakUtcIso: `${peakDate}T${pad2(hour)}:${pad2(minute)}:00Z`,
      peakTimeLabel: `${pad2(hour)}:${pad2(minute)} UTC`,
      sourcePage,
      excerpt: flat,
    };
  }

  // Pattern 3: hour only in UT, e.g. "January 3 close to 21 h UT", "December 14, 14 h UT",
  // "December 14 (centred around 20 h UT)"
  const hourOnlyMatch = target.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,\s*|\s+close\s+to\s+|\s*\(centred\s+around\s+)(\d{1,2})\s*h\s+UT/i,
  );
  if (hourOnlyMatch) {
    const mmdd = parseMonthDay(hourOnlyMatch[1], hourOnlyMatch[2]);
    const hour = Number.parseInt(hourOnlyMatch[3], 10);
    const peakDate = `${year}-${mmdd}`;
    return {
      year,
      iauCode,
      peakDate,
      peakUtcIso: `${peakDate}T${pad2(hour)}:00:00Z`,
      peakTimeLabel: `${pad2(hour)}:00 UTC`,
      sourcePage,
      excerpt: flat,
    };
  }

  // Pattern 4: date only (broad peak with no specific UT hour)
  const dateOnlyMatch = target.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})/i,
  );
  if (dateOnlyMatch) {
    const mmdd = parseMonthDay(dateOnlyMatch[1], dateOnlyMatch[2]);
    return {
      year,
      iauCode,
      peakDate: `${year}-${mmdd}`,
      peakUtcIso: null,
      peakTimeLabel: null,
      sourcePage,
      excerpt: flat,
    };
  }

  // Pattern 5: Table 5 row fallback (broad shower with no separate UT peak time in prose)
  const table5Fallback = parseImoTable5Rows(flat, year, [iauCode])[iauCode];
  if (table5Fallback) {
    return {
      year,
      iauCode,
      peakDate: table5Fallback.peakDate,
      peakUtcIso: null,
      peakTimeLabel: null,
      sourcePage,
      excerpt: flat,
    };
  }

  throw new Error(
    `Could not parse peak date/time for ${iauCode} (${year}) from IMO excerpt: "${flat}"`,
  );
}

/**
 * Extracts Table 5 and per-shower peak-time excerpts directly from a raw IMO
 * calendar PDF buffer (`cal2026.pdf` or `cal2027.pdf`).
 */
export function parseImoCalendarPdf(
  pdfBuffer: Buffer,
  year: number,
  targetIauCodes: readonly string[],
): ImoCalendarExtractData {
  const pages = extractImoPdfPages(pdfBuffer);
  if (pages.length < 25) {
    throw new Error(`Expected >= 25 text pages in IMO ${year} PDF, found ${pages.length}`);
  }

  const editionMatch = normalizePdfWhitespace(pages[0]).match(/IMOINFO\([^)]+\)/);
  const edition = editionMatch ? editionMatch[0] : `IMO-${year}`;

  const table5Index = pages.findIndex((p) => {
    const flat = normalizePdfWhitespace(p);
    return flat.includes("Table 5.") && flat.includes("Working List of Visual Meteor Showers");
  });
  if (table5Index === -1) {
    throw new Error(`Table 5 not found in IMO ${year} calendar PDF.`);
  }

  const table5Rows = parseImoTable5Rows(pages[table5Index], year, targetIauCodes);
  const peakTimes: Record<string, ParsedImoPeakTime> = {};

  for (const iauCode of targetIauCodes) {
    const [numPart, alphaPart] = iauCode.split(/\s+/);
    const codePattern = new RegExp(`\\(${numPart}\\s*${alphaPart}\\)`);

    let found: ParsedImoPeakTime | null = null;
    // Search body pages (pages 1..table5Index) for the shower's detail box or prose peak mention.
    for (let pIdx = 0; pIdx < table5Index; pIdx += 1) {
      const flat = normalizePdfWhitespace(pages[pIdx]);
      // Prefer the structured "Active: ... Maximum: ..." header when present.
      const structuredRe = new RegExp(
        `\\(${numPart}\\s*${alphaPart}\\)\\s*Active:[^;]+;\\s*Maximum:[^;]{5,120}`,
      );
      const structured = flat.match(structuredRe);
      if (structured) {
        found = parseImoPeakTimeFromExcerpt({
          year,
          iauCode,
          sourcePage: pIdx + 1,
          excerpt: structured[0],
        });
        break;
      }
    }

    // Fallback: prose summary mention (used by IMO when moonlight washes out a shower).
    if (!found) {
      for (let pIdx = 0; pIdx < table5Index; pIdx += 1) {
        const flat = normalizePdfWhitespace(pages[pIdx]);
        if (!codePattern.test(flat)) continue;
        const proseRe = new RegExp(
          `\\(${numPart}\\s*${alphaPart}\\)[^.]{0,160}`,
          "g",
        );
        for (const match of flat.matchAll(proseRe)) {
          const snippet = match[0];
          if (
            /(peak|maximum|due)\s+(on|at)|expected\s+on|centred\s+around/i.test(snippet) &&
            /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}/i.test(
              snippet,
            )
          ) {
            found = parseImoPeakTimeFromExcerpt({
              year,
              iauCode,
              sourcePage: pIdx + 1,
              excerpt: snippet,
            });
            break;
          }
        }
        if (found) break;
      }
    }

    if (!found) {
      // Broad shower mentioned only by Table 5 date (e.g. Eta Aquariids 2026).
      const row = table5Rows[iauCode];
      found = {
        year,
        iauCode,
        peakDate: row.peakDate,
        peakUtcIso: null,
        peakTimeLabel: null,
        sourcePage: table5Index + 1,
        excerpt: row.rawLine,
      };
    }

    peakTimes[iauCode] = found;
  }

  return {
    year,
    edition,
    table5Page: table5Index + 1,
    table5Rows,
    peakTimes,
  };
}

export interface CatalogVerificationMismatch {
  showerId: string;
  year: number;
  field: string;
  expected: string | number | null;
  actual: string | number | null;
}

/**
 * Verifies every entry in `data/stars/meteor-showers.json` against parsed IMO
 * Table 5 rows and body-text UTC peak times.
 */
export function verifyCatalogAgainstImoData(
  catalog: readonly MeteorShowerCatalogEntry[],
  imoByYear: Readonly<Record<string, ImoCalendarExtractData>>,
): CatalogVerificationMismatch[] {
  const mismatches: CatalogVerificationMismatch[] = [];

  for (const [yearKey, imo] of Object.entries(imoByYear)) {
    const year = Number(yearKey);
    for (const shower of catalog) {
      const peak = shower.peaksByYear[yearKey];
      const row = imo.table5Rows[shower.iauCode];
      const peakTime = imo.peakTimes[shower.iauCode];

      if (!peak) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "peaksByYear",
          expected: row?.peakDate ?? "present",
          actual: null,
        });
        continue;
      }

      if (!row) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "table5Row",
          expected: shower.iauCode,
          actual: null,
        });
        continue;
      }

      if (peak.peakDate !== row.peakDate) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "peakDate",
          expected: row.peakDate,
          actual: peak.peakDate,
        });
      }

      if (peak.zhr !== row.zhr) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "zhr",
          expected: row.zhr,
          actual: peak.zhr,
        });
      }

      if (peak.solarLongitudeDeg !== row.solarLongitudeDeg) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "solarLongitudeDeg",
          expected: row.solarLongitudeDeg,
          actual: peak.solarLongitudeDeg,
        });
      }

      if (shower.activityStart !== row.activityStart) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "activityStart",
          expected: row.activityStart,
          actual: shower.activityStart,
        });
      }

      if (shower.activityEnd !== row.activityEnd) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "activityEnd",
          expected: row.activityEnd,
          actual: shower.activityEnd,
        });
      }

      if (shower.velocityKmSec !== row.velocityKmSec) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "velocityKmSec",
          expected: row.velocityKmSec,
          actual: shower.velocityKmSec,
        });
      }

      if (Math.abs(shower.radiantRaDeg - row.radiantRaDeg) > 1) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "radiantRaDeg",
          expected: row.radiantRaDeg,
          actual: shower.radiantRaDeg,
        });
      }

      if (Math.abs(shower.radiantDecDeg - row.radiantDecDeg) > 2) {
        mismatches.push({
          showerId: shower.id,
          year,
          field: "radiantDecDeg",
          expected: row.radiantDecDeg,
          actual: shower.radiantDecDeg,
        });
      }

      if (peakTime) {
        if (peakTime.peakDate !== peak.peakDate) {
          mismatches.push({
            showerId: shower.id,
            year,
            field: "peakTime.peakDate",
            expected: peakTime.peakDate,
            actual: peak.peakDate,
          });
        }
        if (peakTime.peakUtcIso !== peak.peakUtcIso) {
          mismatches.push({
            showerId: shower.id,
            year,
            field: "peakUtcIso",
            expected: peakTime.peakUtcIso,
            actual: peak.peakUtcIso,
          });
        }
        if (peakTime.peakTimeLabel !== peak.peakTimeLabel) {
          mismatches.push({
            showerId: shower.id,
            year,
            field: "peakTimeLabel",
            expected: peakTime.peakTimeLabel,
            actual: peak.peakTimeLabel,
          });
        }
      }
    }
  }

  return mismatches;
}

/**
 * Formats a short, license-compliant verbatim excerpt file containing only the
 * 13 tracked showers' Table 5 rows and peak-time sentences from an IMO PDF.
 */
export function formatImoExtractText(
  extracted: ImoCalendarExtractData,
  orderedIauCodes: readonly string[],
  sourceUrl: string,
): string {
  const lines: string[] = [
    `# Verbatim short extract from International Meteor Organization (IMO) ${extracted.year} Meteor Shower Calendar`,
    `# Source: International Meteor Organization (IMO) - www.imo.net (${extracted.edition})`,
    `# URL: ${sourceUrl}`,
    `# Policy: Short extracts only per https://www.imo.net/about/using-imo-data/ (full PDF is not republished).`,
    "",
    `[TABLE_5 page=${extracted.table5Page}]`,
  ];

  for (const iauCode of orderedIauCodes) {
    const row = extracted.table5Rows[iauCode];
    if (!row) {
      throw new Error(`Missing Table 5 row for ${iauCode} (${extracted.year})`);
    }
    lines.push(row.rawLine);
  }

  lines.push("", "[PEAK_EXCERPTS]");
  for (const iauCode of orderedIauCodes) {
    const peak = extracted.peakTimes[iauCode];
    if (!peak) {
      throw new Error(`Missing peak excerpt for ${iauCode} (${extracted.year})`);
    }
    lines.push(`${iauCode} | page=${peak.sourcePage} | ${peak.excerpt}`);
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Parses a short verbatim IMO extract file produced by `formatImoExtractText`
 * using the exact same Table 5 and peak-time parsers used on raw IMO PDFs.
 */
export function parseImoExtractText(
  extractText: string,
  year: number,
  targetIauCodes: readonly string[],
): ImoCalendarExtractData {
  const editionMatch = extractText.match(/IMOINFO\([^)]+\)/);
  const edition = editionMatch ? editionMatch[0] : `IMO-${year}`;
  const pageMatch = extractText.match(/\[TABLE_5 page=(\d+)\]/);
  const table5Page = pageMatch ? Number.parseInt(pageMatch[1], 10) : 25;

  const table5Start = extractText.indexOf("[TABLE_5");
  const peakStart = extractText.indexOf("[PEAK_EXCERPTS]");
  if (table5Start === -1 || peakStart === -1 || peakStart <= table5Start) {
    throw new Error(`Malformed IMO extract file for ${year}: missing sections.`);
  }

  const table5Section = extractText.slice(table5Start, peakStart);
  const peakSection = extractText.slice(peakStart + "[PEAK_EXCERPTS]".length);

  const table5Rows = parseImoTable5Rows(table5Section, year, targetIauCodes);
  const peakTimes: Record<string, ParsedImoPeakTime> = {};

  for (const rawLine of peakSection.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(\d{3}\s+[A-Z]{3})\s*\|\s*page=(\d+)\s*\|\s*(.+)$/);
    if (!match) continue;
    const [, iauCode, pageStr, excerpt] = match;
    peakTimes[iauCode] = parseImoPeakTimeFromExcerpt({
      year,
      iauCode,
      sourcePage: Number.parseInt(pageStr, 10),
      excerpt,
    });
  }

  for (const iauCode of targetIauCodes) {
    if (!peakTimes[iauCode]) {
      throw new Error(`Missing peak excerpt for ${iauCode} in ${year} IMO extract.`);
    }
  }

  return {
    year,
    edition,
    table5Page,
    table5Rows,
    peakTimes,
  };
}
