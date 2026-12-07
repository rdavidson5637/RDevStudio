import type { HourlyMarinePoint, MarineConditions, OpenMeteoMarineResponse } from "./types";

export const OPEN_METEO_MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

const MARINE_VARIABLES = [
  "wave_height",
  "wave_direction",
  "wave_period",
  "swell_wave_height",
  "swell_wave_direction",
  "swell_wave_period",
  "sea_surface_temperature",
].join(",");

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseOpenMeteoTimeMs(raw: string, utcOffsetSeconds: number): number {
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(raw)) {
    return Date.parse(raw);
  }
  const normalized = raw.length === 16 ? `${raw}:00Z` : `${raw}Z`;
  const asUtcMs = Date.parse(normalized);
  return asUtcMs - utcOffsetSeconds * 1000;
}

/**
 * Builds an Open-Meteo Marine API request URL for a beach coordinate.
 *
 * Uses `cell_selection=sea` with default multi-model matching (no single-model override):
 * empirical verification across all 187 designated sites showed that pinning a single
 * wave model such as `ecmwf_wam025` or `meteofrance_wave` returns null for
 * `sea_surface_temperature` everywhere and drops 24 coastal Irish beaches, whereas
 * `cell_selection=sea` with default multi-model matching returns 100% coverage across
 * all 176 coastal and transitional beaches (the 11 inland lakes have no ocean grid cell).
 */
export function buildMarineUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(5),
    longitude: lon.toFixed(5),
    hourly: MARINE_VARIABLES,
    current: MARINE_VARIABLES,
    cell_selection: "sea",
    forecast_days: "2",
    timezone: "UTC",
  });
  return `${OPEN_METEO_MARINE_URL}?${params.toString()}`;
}

export function parseMarineResponse(
  data: OpenMeteoMarineResponse,
  fetchedAtIso?: string,
): MarineConditions {
  const offset = Number.isFinite(data.utc_offset_seconds) ? data.utc_offset_seconds : 0;
  const hourly: HourlyMarinePoint[] = [];

  if (data.hourly && Array.isArray(data.hourly.time)) {
    for (let i = 0; i < data.hourly.time.length; i++) {
      const timestampMs = parseOpenMeteoTimeMs(data.hourly.time[i], offset);
      if (Number.isNaN(timestampMs)) continue;
      hourly.push({
        timeIso: new Date(timestampMs).toISOString(),
        timestampMs,
        waveHeightM: finiteOrNull(data.hourly.wave_height?.[i]),
        waveDirectionDeg: finiteOrNull(data.hourly.wave_direction?.[i]),
        wavePeriodS: finiteOrNull(data.hourly.wave_period?.[i]),
        swellWaveHeightM: finiteOrNull(data.hourly.swell_wave_height?.[i]),
        swellWaveDirectionDeg: finiteOrNull(data.hourly.swell_wave_direction?.[i]),
        swellWavePeriodS: finiteOrNull(data.hourly.swell_wave_period?.[i]),
        seaSurfaceTemperatureC: finiteOrNull(data.hourly.sea_surface_temperature?.[i]),
      });
    }
  }

  let currentAsOfMs: number | null = null;
  if (data.current?.time) {
    const ms = parseOpenMeteoTimeMs(data.current.time, offset);
    if (!Number.isNaN(ms)) currentAsOfMs = ms;
  }

  const fromCurrent: Omit<HourlyMarinePoint, "timeIso" | "timestampMs"> = {
    waveHeightM: finiteOrNull(data.current?.wave_height),
    waveDirectionDeg: finiteOrNull(data.current?.wave_direction),
    wavePeriodS: finiteOrNull(data.current?.wave_period),
    swellWaveHeightM: finiteOrNull(data.current?.swell_wave_height),
    swellWaveDirectionDeg: finiteOrNull(data.current?.swell_wave_direction),
    swellWavePeriodS: finiteOrNull(data.current?.swell_wave_period),
    seaSurfaceTemperatureC: finiteOrNull(data.current?.sea_surface_temperature),
  };
  const isPopulated = (pt: Omit<HourlyMarinePoint, "timeIso" | "timestampMs">) =>
    pt.waveHeightM !== null ||
    pt.swellWaveHeightM !== null ||
    pt.seaSurfaceTemperatureC !== null;

  // Every value shown comes from one reading, and dataAsOf is that reading's own time.
  // Use the current block when it has values and a time. Otherwise use the populated
  // hourly point closest to the reference time (current time, else fetch time), and
  // label it with that hour, never with the current timestamp.
  let reading: Omit<HourlyMarinePoint, "timeIso" | "timestampMs"> | null = null;
  let readingAsOf: string | null = null;
  if (currentAsOfMs !== null && isPopulated(fromCurrent)) {
    reading = fromCurrent;
    readingAsOf = new Date(currentAsOfMs).toISOString();
  } else {
    const fetchedMs = fetchedAtIso ? Date.parse(fetchedAtIso) : NaN;
    const referenceMs = currentAsOfMs ?? (Number.isNaN(fetchedMs) ? null : fetchedMs);
    const populated = hourly.filter((pt) => isPopulated(pt));
    const chosen =
      referenceMs === null
        ? (populated[0] ?? null)
        : populated.reduce<HourlyMarinePoint | null>(
            (best, pt) =>
              best === null ||
              Math.abs(pt.timestampMs - referenceMs) < Math.abs(best.timestampMs - referenceMs)
                ? pt
                : best,
            null,
          );
    if (chosen) {
      reading = chosen;
      readingAsOf = chosen.timeIso;
    }
  }

  const available = reading !== null;

  return {
    available,
    dataAsOf: readingAsOf,
    gridLat: data.latitude,
    gridLon: data.longitude,
    waveHeightM: reading?.waveHeightM ?? null,
    waveDirectionDeg: reading?.waveDirectionDeg ?? null,
    wavePeriodS: reading?.wavePeriodS ?? null,
    swellWaveHeightM: reading?.swellWaveHeightM ?? null,
    swellWaveDirectionDeg: reading?.swellWaveDirectionDeg ?? null,
    swellWavePeriodS: reading?.swellWavePeriodS ?? null,
    seaSurfaceTemperatureC: reading?.seaSurfaceTemperatureC ?? null,
    hourly,
  };
}
