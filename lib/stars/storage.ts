import type { IssTlePayload, LightPollutionLevel, StarLocation } from "./types";

export const STARS_STORAGE_KEY = "rdev-stars-location-v1";
export const ISS_TLE_STORAGE_KEY = "rdev-stars-iss-tle-v1";

const VALID_LIGHT_POLLUTION = new Set<LightPollutionLevel>([
  "city",
  "town",
  "countryside",
  "dark_site",
]);

function isValidStarLocation(value: unknown): value is StarLocation {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === "string" &&
    record.name.trim().length > 0 &&
    typeof record.lat === "number" &&
    Number.isFinite(record.lat) &&
    record.lat >= -90 &&
    record.lat <= 90 &&
    typeof record.lon === "number" &&
    Number.isFinite(record.lon) &&
    record.lon >= -180 &&
    record.lon <= 180 &&
    typeof record.lightPollution === "string" &&
    VALID_LIGHT_POLLUTION.has(record.lightPollution as LightPollutionLevel) &&
    (record.region === undefined || typeof record.region === "string") &&
    (record.timeZone === undefined || typeof record.timeZone === "string")
  );
}

export function loadSavedLocation(
  storage?: Pick<Storage, "getItem">,
): StarLocation | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(STARS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidStarLocation(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLocation(
  location: StarLocation,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(STARS_STORAGE_KEY, JSON.stringify(location));
  } catch {
    // Ignore private-browsing quota errors.
  }
}

const VALID_ISS_SOURCES = new Set(["celestrak", "ariss-fallback"]);

function isValidIssTlePayload(value: unknown): value is IssTlePayload {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === "string" &&
    record.name.trim().length > 0 &&
    typeof record.noradId === "number" &&
    Number.isFinite(record.noradId) &&
    typeof record.line1 === "string" &&
    record.line1.startsWith("1 ") &&
    typeof record.line2 === "string" &&
    record.line2.startsWith("2 ") &&
    typeof record.epochIso === "string" &&
    !Number.isNaN(Date.parse(record.epochIso)) &&
    typeof record.fetchedAtIso === "string" &&
    !Number.isNaN(Date.parse(record.fetchedAtIso)) &&
    typeof record.source === "string" &&
    VALID_ISS_SOURCES.has(record.source) &&
    typeof record.sourceUrl === "string" &&
    record.sourceUrl.startsWith("https://")
  );
}

export function loadCachedIssTle(
  storage?: Pick<Storage, "getItem">,
): IssTlePayload | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(ISS_TLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidIssTlePayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedIssTle(
  payload: IssTlePayload,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(ISS_TLE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore private-browsing quota errors.
  }
}
