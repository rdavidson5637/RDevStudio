import type { LightPollutionLevel, StarLocation } from "./types";

export const STARS_STORAGE_KEY = "rdev-stars-location-v1";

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
    (record.region === undefined || typeof record.region === "string")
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
