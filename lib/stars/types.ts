export type LightPollutionLevel = "city" | "town" | "countryside" | "dark_site";

export interface StarLocation {
  name: string;
  region?: string;
  lat: number;
  lon: number;
  lightPollution: LightPollutionLevel;
}

export interface DarkSite {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  note: string;
}

export interface DarkSiteWithDistance extends DarkSite {
  distanceKm: number;
  distanceMiles: number;
}

export interface OpenMeteoForecastResponse {
  latitude: number;
  longitude: number;
  utc_offset_seconds: number;
  timezone: string;
  hourly: {
    time: string[];
    cloud_cover: number[];
    cloud_cover_low: number[];
    cloud_cover_mid: number[];
    cloud_cover_high: number[];
  };
}

export interface OpenMeteoGeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  country_code?: string;
  admin1?: string;
  admin2?: string;
  population?: number;
}

export interface OpenMeteoGeocodingResponse {
  results?: OpenMeteoGeocodingResult[];
}

export interface PlaceSuggestion {
  id: number;
  name: string;
  region: string;
  lat: number;
  lon: number;
  suggestedLightPollution: LightPollutionLevel;
}

export interface HourlyCloudPoint {
  timeIso: string;
  timestampMs: number;
  total: number;
  low: number;
  mid: number;
  high: number;
  effective: number;
}

export interface TwilightInfo {
  windowStart: Date;
  windowEnd: Date;
  sunset: Date | null;
  civilDusk: Date | null;
  nauticalDusk: Date | null;
  astronomicalDusk: Date | null;
  astronomicalDawn: Date | null;
  nauticalDawn: Date | null;
  civilDawn: Date | null;
  sunrise: Date | null;
  darkStart: Date | null;
  darkEnd: Date | null;
  darkHours: number;
  minSunAltitudeDeg: number;
  isTooLight: boolean;
}

export interface MoonInfo {
  phase: number;
  phaseName: string;
  illuminationFraction: number;
  illuminationPercent: number;
  waxing: boolean;
  rise: Date | null;
  set: Date | null;
  alwaysUp: boolean;
  alwaysDown: boolean;
}

export interface HourlyNightScore {
  timeIso: string;
  timestampMs: number;
  cloudTotal: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  cloudEffective: number;
  sunAltitudeDeg: number;
  moonAltitudeDeg: number;
  moonAboveHorizon: boolean;
  cloudPoints: number;
  moonPoints: number;
  hourScore: number;
}

export type StargazingVerdict = "Yes" | "Maybe" | "No" | "Too light";

export interface StargazingScoreBreakdown {
  cloud: number;
  moon: number;
  lightPollution: number;
  darkness: number;
  total: number;
}

export interface StargazingResult {
  verdict: StargazingVerdict;
  score: number | null;
  headline: string;
  summary: string;
  cloudOverride: boolean;
  isTooLight: boolean;
  breakdown: StargazingScoreBreakdown;
  twilight: TwilightInfo;
  moon: MoonInfo;
  avgEffectiveCloud: number | null;
  avgTotalCloud: number | null;
  hourly: HourlyNightScore[];
  nightAnchorIso: string;
}
