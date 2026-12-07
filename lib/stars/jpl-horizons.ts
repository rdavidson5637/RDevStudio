import type {
  PlanetElementsCatalogFile,
  PlanetHorizonEventType,
  PlanetId,
  SolarSystemBodyId,
} from "./types";

export interface RawHorizonsApiPayload {
  signature?: {
    version?: string;
    source?: string;
  };
  result?: string;
  error?: string;
}

export interface ParsedHorizonsEvent {
  type: PlanetHorizonEventType;
  rawFlag: "r" | "t" | "e" | "s";
  solarPresence: string;
  utcIso: string;
  timestampMs: number;
  azimuthDeg: number;
  elevationDeg: number;
  apMag: number | null;
  surfaceBrightness: number | null;
  elongationDeg: number | null;
}

export interface ParsedHorizonsResponse {
  signatureSource: string;
  signatureVersion: string;
  targetName: string;
  targetCommand: string;
  observerEastLonDeg: number;
  observerLatDeg: number;
  observerElevKm: number;
  startTimeRaw: string;
  stopTimeRaw: string;
  refractionEnabled: boolean;
  rtsOnlyPrint: string;
  events: ParsedHorizonsEvent[];
}

export interface ParsedJplTable1Row {
  id: SolarSystemBodyId;
  a: number;
  aRate: number;
  e: number;
  eRate: number;
  iDeg: number;
  iRate: number;
  lDeg: number;
  lRate: number;
  longPeriDeg: number;
  longPeriRate: number;
  longNodeDeg: number;
  longNodeRate: number;
}

export const HORIZONS_PLANET_COMMANDS: Readonly<Record<PlanetId, string>> = {
  mercury: "199",
  venus: "299",
  mars: "499",
  jupiter: "599",
  saturn: "699",
  uranus: "799",
  neptune: "899",
};

const MONTH_MAP: Record<string, string> = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

const TABLE1_NAME_TO_ID: Record<string, SolarSystemBodyId> = {
  Mercury: "mercury",
  Venus: "venus",
  "EM Bary": "earth",
  Mars: "mars",
  Jupiter: "jupiter",
  Saturn: "saturn",
  Uranus: "uranus",
  Neptune: "neptune",
};

function parseOptionalNumber(token: string): number | null {
  if (!token || token.toLowerCase() === "n.a.") return null;
  const val = Number(token);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parses an unmodified NASA/JPL Horizons API v1.2 JSON response (format=json,
 * R_T_S_ONLY='TVH', QUANTITIES='4,9,23', APPARENT='REFRACTED').
 */
export function parseHorizonsApiResponse(rawJsonText: string): ParsedHorizonsResponse {
  const payload = JSON.parse(rawJsonText) as RawHorizonsApiPayload;
  if (payload.error) {
    throw new Error(`Horizons API response contains error: ${payload.error}`);
  }
  const signatureSource = payload.signature?.source ?? "";
  const signatureVersion = payload.signature?.version ?? "";
  if (signatureSource !== "NASA/JPL Horizons API") {
    throw new Error(`Unexpected Horizons signature source: "${signatureSource}"`);
  }
  if (!payload.result || typeof payload.result !== "string") {
    throw new Error("Horizons API response is missing result text");
  }

  const text = payload.result;

  const targetMatch = text.match(/Target body name:\s+(.+?)\s+\((\d+)\)/);
  if (!targetMatch) {
    throw new Error("Horizons response missing Target body name header");
  }
  const targetName = targetMatch[1].trim();
  const targetCommand = targetMatch[2].trim();

  const geodeticMatch = text.match(
    /Center geodetic\s*:\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)/,
  );
  if (!geodeticMatch) {
    throw new Error("Horizons response missing Center geodetic header");
  }
  const observerEastLonDeg = Number(geodeticMatch[1]);
  const observerLatDeg = Number(geodeticMatch[2]);
  const observerElevKm = Number(geodeticMatch[3]);

  const startMatch = text.match(/Start time\s*:\s*([^\r\n]+)/);
  const stopMatch = text.match(/Stop\s+time\s*:\s*([^\r\n]+)/);
  if (!startMatch || !stopMatch) {
    throw new Error("Horizons response missing Start/Stop time headers");
  }

  const refractionEnabled = /Atmos refraction:\s*YES\b/.test(text);
  const rtsMatch = text.match(/RTS-only print\s*:\s*(\S+)/);
  const rtsOnlyPrint = rtsMatch ? rtsMatch[1].trim() : "";

  const soeMatch = text.match(/\$\$SOE\r?\n([\s\S]*?)\r?\n\$\$EOE/);
  if (!soeMatch) {
    throw new Error("Horizons response missing $$SOE..$$EOE block");
  }

  const events: ParsedHorizonsEvent[] = [];
  const lines = soeMatch[1].split(/\r?\n/).filter((line) => line.trim().length > 0);

  // Example line:
  //  2026-Jan-18 15:28 *r   48.030920   0.077261   -2.666   5.405  170.4522 /T
  const rowPattern =
    /^\s*(\d{4})-([A-Za-z]{3})-(\d{2})\s+(\d{2}):(\d{2})\s([*CNA ])([rtes])\s+([-\d.]+)\s+([-\d.]+)\s+(\S+)\s+(\S+)\s+(\S+)/;

  for (const line of lines) {
    const match = line.match(rowPattern);
    if (!match) {
      throw new Error(`Could not parse Horizons ephemeris line: "${line}"`);
    }
    const [, year, monAbbr, day, hour, minute, solarPresence, rawFlagStr, azStr, elStr, magStr, sbrtStr, sotStr] =
      match;
    const month = MONTH_MAP[monAbbr];
    if (!month) {
      throw new Error(`Unknown Horizons month abbreviation "${monAbbr}"`);
    }
    const rawFlag = rawFlagStr as "r" | "t" | "e" | "s";
    const type: PlanetHorizonEventType =
      rawFlag === "r" ? "rise" : rawFlag === "s" ? "set" : "transit";

    const utcIso = `${year}-${month}-${day}T${hour}:${minute}:00Z`;
    const timestampMs = Date.parse(utcIso);
    if (Number.isNaN(timestampMs)) {
      throw new Error(`Invalid UTC timestamp parsed from Horizons: "${utcIso}"`);
    }

    events.push({
      type,
      rawFlag,
      solarPresence: solarPresence.trim(),
      utcIso,
      timestampMs,
      azimuthDeg: Number(azStr),
      elevationDeg: Number(elStr),
      apMag: parseOptionalNumber(magStr),
      surfaceBrightness: parseOptionalNumber(sbrtStr),
      elongationDeg: parseOptionalNumber(sotStr),
    });
  }

  return {
    signatureSource,
    signatureVersion,
    targetName,
    targetCommand,
    observerEastLonDeg,
    observerLatDeg,
    observerElevKm,
    startTimeRaw: startMatch[1].trim(),
    stopTimeRaw: stopMatch[1].trim(),
    refractionEnabled,
    rtsOnlyPrint,
    events,
  };
}

/**
 * Parses NASA/JPL Solar System Dynamics Table 1 (1800 AD - 2050 AD) directly
 * from the raw HTML of https://ssd.jpl.nasa.gov/planets/approx_pos.html.
 */
export function parseJplTable1Html(
  html: string,
): Record<SolarSystemBodyId, ParsedJplTable1Row> {
  const table1Match = html.match(/<h4>Table 1<\/h4>[\s\S]*?<pre>([\s\S]*?)<\/pre>/i);
  if (!table1Match) {
    throw new Error("Could not locate Table 1 <pre> block in JPL approx_pos.html");
  }

  const lines = table1Match[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""));

  const rows: Partial<Record<SolarSystemBodyId, ParsedJplTable1Row>> = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const bodyMatch = line.match(
      /^(Mercury|Venus|EM Bary|Mars|Jupiter|Saturn|Uranus|Neptune)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)$/,
    );
    if (!bodyMatch) continue;

    const rateLine = lines[i + 1] ?? "";
    const rateMatch = rateLine.match(
      /^\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)$/,
    );
    if (!rateMatch) {
      throw new Error(`Missing century rate row for ${bodyMatch[1]} in JPL Table 1`);
    }

    const id = TABLE1_NAME_TO_ID[bodyMatch[1]];
    rows[id] = {
      id,
      a: Number(bodyMatch[2]),
      e: Number(bodyMatch[3]),
      iDeg: Number(bodyMatch[4]),
      lDeg: Number(bodyMatch[5]),
      longPeriDeg: Number(bodyMatch[6]),
      longNodeDeg: Number(bodyMatch[7]),
      aRate: Number(rateMatch[1]),
      eRate: Number(rateMatch[2]),
      iRate: Number(rateMatch[3]),
      lRate: Number(rateMatch[4]),
      longPeriRate: Number(rateMatch[5]),
      longNodeRate: Number(rateMatch[6]),
    };
  }

  const requiredIds: SolarSystemBodyId[] = [
    "mercury",
    "venus",
    "earth",
    "mars",
    "jupiter",
    "saturn",
    "uranus",
    "neptune",
  ];
  for (const id of requiredIds) {
    if (!rows[id]) {
      throw new Error(`Missing body "${id}" when parsing JPL Table 1 HTML`);
    }
  }

  return rows as Record<SolarSystemBodyId, ParsedJplTable1Row>;
}

const ELEMENT_NUMERIC_FIELDS = [
  "a",
  "aRate",
  "e",
  "eRate",
  "iDeg",
  "iRate",
  "lDeg",
  "lRate",
  "longPeriDeg",
  "longPeriRate",
  "longNodeDeg",
  "longNodeRate",
] as const;

/**
 * Compares data/stars/planet-elements.json against parsed JPL Table 1 HTML.
 * Returns an array of mismatch descriptions (empty array means exact match).
 */
export function verifyPlanetElementsAgainstJplTable1(
  catalog: PlanetElementsCatalogFile,
  html: string,
): string[] {
  const parsed = parseJplTable1Html(html);
  const mismatches: string[] = [];

  for (const id of Object.keys(parsed) as SolarSystemBodyId[]) {
    const expected = parsed[id];
    const actual = catalog.bodies[id];
    if (!actual) {
      mismatches.push(`Missing body ${id} in catalog`);
      continue;
    }
    for (const field of ELEMENT_NUMERIC_FIELDS) {
      if (actual[field] !== expected[field]) {
        mismatches.push(
          `${id}.${field}: catalog=${actual[field]} vs JPL Table 1=${expected[field]}`,
        );
      }
    }
  }

  return mismatches;
}
