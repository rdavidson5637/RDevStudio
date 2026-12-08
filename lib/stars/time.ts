import type { StarLocation } from "./types";
import { QUICK_LOCATIONS } from "./dark-sites";

/**
 * Checks whether a string is a valid IANA time zone identifier accepted by Intl.
 */
export function isValidTimeZone(timeZone: string | undefined): timeZone is string {
  if (typeof timeZone !== "string") return false;
  const trimmed = timeZone.trim();
  if (trimmed.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserTimeZone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(tz) ? tz : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the IANA time zone to display for a selected location.
 * Uses the location's stored IANA time zone when present, fills in Europe/London
 * for known NI presets stored before timeZone was persisted, and otherwise
 * falls back to undefined (device time zone).
 */
export function resolveLocationTimeZone(
  location: Pick<StarLocation, "lat" | "lon" | "timeZone">,
): string | undefined {
  if (isValidTimeZone(location.timeZone)) {
    return location.timeZone.trim();
  }
  const matchedPreset = QUICK_LOCATIONS.find(
    (preset) =>
      Math.abs(preset.lat - location.lat) < 0.01 &&
      Math.abs(preset.lon - location.lon) < 0.01 &&
      isValidTimeZone(preset.timeZone),
  );
  return matchedPreset?.timeZone;
}

/**
 * Formats a timestamp as 24-hour HH:MM in the specified IANA time zone
 * (or device time zone if omitted/invalid).
 */
export function formatClock(date: Date | null, timeZone?: string): string {
  if (!date || Number.isNaN(date.getTime())) return "None tonight";
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : undefined;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(tz ? { timeZone: tz } : {}),
  }).format(date);
}

/**
 * Formats the short time zone abbreviation (e.g. GMT, BST, GMT+11, EST) for
 * the given instant and IANA time zone.
 */
export function formatTimeZoneShort(date: Date, timeZone?: string): string {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : undefined;
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    ...(tz ? { timeZone: tz } : {}),
  }).formatToParts(date);
  const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? tz ?? "local time";
  if (raw === "GMT+0" || raw === "GMT-0") return "GMT";
  return raw;
}

/**
 * Builds a plain label describing which time zone displayed clocks use,
 * e.g. "GMT (Europe/London)" or "GMT+11 (Australia/Sydney)".
 */
export function formatLocationTimeZoneLabel(date: Date, timeZone?: string): string {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : undefined;
  const shortName = formatTimeZoneShort(date, tz);
  if (!tz) {
    return `device time (${shortName})`;
  }
  if (shortName === tz) {
    return shortName;
  }
  return `${shortName} (${tz})`;
}

/**
 * Returns YYYY-MM-DD for a Date in the specified IANA time zone.
 */
export function formatCalendarDayKey(date: Date, timeZone?: string): string {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : undefined;
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(tz ? { timeZone: tz } : {}),
  }).format(date);
}

function nextCalendarDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/**
 * Formats a pass start time as "Today HH:MM", "Tomorrow HH:MM", or
 * "Thu 12 Dec HH:MM" in the selected location's time zone.
 */
export function formatPassDayAndClock(
  date: Date,
  referenceDate: Date,
  timeZone?: string,
): string {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : undefined;
  const clock = formatClock(date, tz);
  const dateKey = formatCalendarDayKey(date, tz);
  const refKey = formatCalendarDayKey(referenceDate, tz);

  if (dateKey === refKey) {
    return `Today ${clock}`;
  }

  if (dateKey === nextCalendarDayKey(refKey)) {
    return `Tomorrow ${clock}`;
  }

  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(tz ? { timeZone: tz } : {}),
  }).format(date);
  return `${day} ${clock}`;
}
