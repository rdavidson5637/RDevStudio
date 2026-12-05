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

  let currentAsOf: string | null = null;
  if (data.current?.time) {
    const ms = parseOpenMeteoTimeMs(data.current.time, offset);
    if (!Number.isNaN(ms)) {
      currentAsOf = new Date(ms).toISOString();
    }
  }

  const firstPopulatedHour = hourly.find(
    (pt) => pt.waveHeightM !== null || pt.seaSurfaceTemperatureC !== null,
  );

  const waveHeightM =
    finiteOrNull(data.current?.wave_height) ?? firstPopulatedHour?.waveHeightM ?? null;
  const waveDirectionDeg =
    finiteOrNull(data.current?.wave_direction) ?? firstPopulatedHour?.waveDirectionDeg ?? null;
  const wavePeriodS =
    finiteOrNull(data.current?.wave_period) ?? firstPopulatedHour?.wavePeriodS ?? null;
  const swellWaveHeightM =
    finiteOrNull(data.current?.swell_wave_height) ?? firstPopulatedHour?.swellWaveHeightM ?? null;
  const swellWaveDirectionDeg =
    finiteOrNull(data.current?.swell_wave_direction) ??
    firstPopulatedHour?.swellWaveDirectionDeg ??
    null;
  const swellWavePeriodS =
    finiteOrNull(data.current?.swell_wave_period) ?? firstPopulatedHour?.swellWavePeriodS ?? null;
  const seaSurfaceTemperatureC =
    finiteOrNull(data.current?.sea_surface_temperature) ??
    firstPopulatedHour?.seaSurfaceTemperatureC ??
    null;

  const available = waveHeightM !== null || seaSurfaceTemperatureC !== null;

  return {
    available,
    dataAsOf: available ? (currentAsOf ?? firstPopulatedHour?.timeIso ?? fetchedAtIso ?? null) : null,
    gridLat: data.latitude,
    gridLon: data.longitude,
    waveHeightM,
    waveDirectionDeg,
    wavePeriodS,
    swellWaveHeightM,
    swellWaveDirectionDeg,
    swellWavePeriodS,
    seaSurfaceTemperatureC,
    hourly,
  };
}
