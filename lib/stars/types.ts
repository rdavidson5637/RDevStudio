export type LightPollutionLevel = "city" | "town" | "countryside" | "dark_site";

export interface StarLocation {
  name: string;
  region?: string;
  lat: number;
  lon: number;
  lightPollution: LightPollutionLevel;
  timeZone?: string;
}

export interface DarkSite {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  note: string;
  timeZone: string;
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
    // Open-Meteo returns null for hours it has no data for.
    cloud_cover: Array<number | null>;
    cloud_cover_low: Array<number | null>;
    cloud_cover_mid: Array<number | null>;
    cloud_cover_high: Array<number | null>;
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
  timezone?: string;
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
  timeZone?: string;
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

export interface BestWindow {
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  score: number;
  avgTotalCloud: number;
  avgEffectiveCloud: number;
  moonAboveHorizon: boolean;
  hours: HourlyNightScore[];
}

export type StargazingVerdict = "Yes" | "Maybe" | "No" | "Too light" | "Not enough data";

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
  /** True when every whole hour of tonight's dark window has usable cloud data. */
  forecastComplete: boolean;
  /**
   * Whole dark hours tonight with no usable cloud data (0 when complete). On a
   * short night with no whole hour inside the dark window, this counts the
   * bracketing hours either side that are missing or null.
   */
  missingDarkHours: number;
  /**
   * True when the dark window falls between two forecast hours and its cloud
   * is interpolated from both of those (real, non-null) hours.
   */
  cloudInterpolated: boolean;
  breakdown: StargazingScoreBreakdown;
  twilight: TwilightInfo;
  moon: MoonInfo;
  avgEffectiveCloud: number | null;
  avgTotalCloud: number | null;
  hourly: HourlyNightScore[];
  bestWindow: BestWindow | null;
  nightAnchorIso: string;
}

export type CompassDirection =
  | "N"
  | "NNE"
  | "NE"
  | "ENE"
  | "E"
  | "ESE"
  | "SE"
  | "SSE"
  | "S"
  | "SSW"
  | "SW"
  | "WSW"
  | "W"
  | "WNW"
  | "NW"
  | "NNW";

export type IssTleSource = "celestrak" | "ariss-fallback";

export interface IssTlePayload {
  name: string;
  noradId: number;
  line1: string;
  line2: string;
  epochIso: string;
  fetchedAtIso: string;
  source: IssTleSource;
  sourceUrl: string;
}

export interface IssVisiblePass {
  startTimeIso: string;
  startTimeMs: number;
  startAzimuthDeg: number;
  startDirection: CompassDirection;
  startElevationDeg: number;
  maxTimeIso: string;
  maxTimeMs: number;
  maxElevationDeg: number;
  maxAzimuthDeg: number;
  maxDirection: CompassDirection;
  endTimeIso: string;
  endTimeMs: number;
  endAzimuthDeg: number;
  endDirection: CompassDirection;
  endElevationDeg: number;
  durationSeconds: number;
  directionSummary: string;
}

export type ConstellationRank = 1 | 2 | 3;

export interface ConstellationCatalogEntry {
  id: string;
  name: string;
  commonName: string;
  rank: ConstellationRank;
  raDeg: number;
  decDeg: number;
  brightestStarName: string;
  brightestStarMag: number;
  brightestStarHipId: number;
}

export interface ConstellationCatalogFile {
  source: string;
  sourceCommit?: string;
  sourceUrls: string[];
  sourceSha256?: Record<string, string>;
  license: string;
  epoch: string;
  verifiedAtIso: string;
  count: number;
  constellations: ConstellationCatalogEntry[];
}

export interface ConstellationPosition {
  altitudeDeg: number;
  azimuthDeg: number;
  direction: CompassDirection;
}

export interface TonightConstellation {
  id: string;
  name: string;
  commonName: string;
  rank: ConstellationRank;
  brightestStarName: string;
  brightestStarMag: number;
  bestTimeMs: number;
  bestTimeIso: string;
  maxAltitudeDeg: number;
  bestAzimuthDeg: number;
  direction: CompassDirection;
  directionLabel: string;
  visibleFromMs: number;
  visibleFromIso: string;
  visibleUntilMs: number;
  visibleUntilIso: string;
  visibleHours: number;
  aboveHorizonAllNight: boolean;
}

export interface ConstellationsTonightResult {
  windowStartMs: number | null;
  windowStartIso: string | null;
  windowEndMs: number | null;
  windowEndIso: string | null;
  isTwilightFallback: boolean;
  noDarkness: boolean;
  highlights: TonightConstellation[];
  allVisible: TonightConstellation[];
}

export type MeteorPeakBroadness = "narrow" | "moderate" | "broad";
export type MeteorHemisphereHint = "north" | "south" | "both";
export type MoonInterferenceLevel = "none" | "low" | "moderate" | "high";

export interface MeteorShowerYearPeak {
  peakDate: string;
  peakUtcIso: string | null;
  peakTimeLabel: string | null;
  solarLongitudeDeg: number;
  zhr: number;
  zhrLabel: string;
}

export interface MeteorShowerCatalogEntry {
  id: string;
  iauCode: string;
  name: string;
  radiantConstellation: string;
  radiantRaDeg: number;
  radiantDecDeg: number;
  radiantRaLabel: string;
  radiantDecLabel: string;
  activityStart: string;
  activityEnd: string;
  velocityKmSec: number;
  parentObject: string;
  peakBroadness: MeteorPeakBroadness;
  hemisphereHint: MeteorHemisphereHint;
  viewingNote: string;
  peaksByYear: Record<string, MeteorShowerYearPeak>;
}

export interface MeteorShowerCatalogFile {
  source: string;
  sourceUrls: string[];
  license: string;
  sourceSha256?: Record<string, string>;
  verifiedYears: number[];
  verifiedAtIso: string;
  count: number;
  showers: MeteorShowerCatalogEntry[];
}

export interface ShowerMoonInterference {
  level: MoonInterferenceLevel;
  label: string;
  washedOut: boolean;
  phaseName: string;
  illuminationPercent: number;
  moonUpPercent: number;
  effectiveGlare: number;
  moonRiseIso: string | null;
  moonSetIso: string | null;
  summary: string;
}

export interface UpcomingMeteorShower {
  id: string;
  iauCode: string;
  name: string;
  peakYear: number;
  peakDate: string;
  peakUtcIso: string | null;
  peakTimeLabel: string | null;
  peakSortMs: number;
  activityStart: string;
  activityEnd: string;
  zhr: number;
  zhrLabel: string;
  velocityKmSec: number;
  parentObject: string;
  radiantConstellation: string;
  radiantRaDeg: number;
  radiantDecDeg: number;
  radiantRaLabel: string;
  radiantDecLabel: string;
  radiantRises: boolean;
  maxRadiantAltitudeDeg: number;
  bestRadiantDirection: CompassDirection;
  bestNightEveningDate: string;
  bestNightMorningDate: string;
  bestNightLabel: string;
  bestNightStartMs: number;
  bestNightDarkEndMs: number;
  bestNightEndMs: number;
  peakCutoffMs: number;
  bestNightCall: string;
  daysUntilPeak: number;
  isPeakTonight: boolean;
  isActiveTonight: boolean;
  moonInterference: ShowerMoonInterference;
  viewingNote: string;
}

export interface MeteorShowersResult {
  referenceDateIso: string;
  verifiedYears: number[];
  calendarExpired: boolean;
  upcoming: UpcomingMeteorShower[];
}

export type PlanetId =
  | "mercury"
  | "venus"
  | "mars"
  | "jupiter"
  | "saturn"
  | "uranus"
  | "neptune";

export type SolarSystemBodyId = PlanetId | "earth";

export type PlanetViewingEquipment = "naked-eye" | "binoculars";

export type PlanetVisibilityWindow =
  | "all-night"
  | "evening"
  | "late-night"
  | "pre-dawn"
  | "twilight"
  | "not-visible";

export interface PlanetOrbitalElements {
  id: SolarSystemBodyId;
  name: string;
  orderFromSun: number;
  viewingEquipment: PlanetViewingEquipment;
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

export interface PlanetElementsCatalogFile {
  source: string;
  sourceUrl: string;
  sourceSha256?: string;
  validRange: string;
  frame: string;
  verifiedAtIso: string;
  obliquityJ2000Deg: number;
  bodies: Record<SolarSystemBodyId, PlanetOrbitalElements>;
}

export interface PlanetEphemerisState {
  id: PlanetId;
  name: string;
  raDeg: number;
  decDeg: number;
  altitudeDeg: number;
  azimuthDeg: number;
  direction: CompassDirection;
  magnitude: number;
  elongationDeg: number;
  phaseAngleDeg: number;
  distanceAu: number;
  helioDistanceAu: number;
}

export type PlanetHorizonEventType = "rise" | "transit" | "set";

export interface PlanetHorizonEvent {
  type: PlanetHorizonEventType;
  timestampMs: number;
  utcIso: string;
  azimuthDeg: number;
  direction: CompassDirection;
  altitudeDeg: number;
  magnitude: number;
  elongationDeg: number;
}

export interface TonightPlanet {
  id: PlanetId;
  name: string;
  viewingEquipment: PlanetViewingEquipment;
  visible: boolean;
  visibilityWindow: PlanetVisibilityWindow;
  visibilityLabel: string;
  notVisibleReason: string | null;
  riseTimeMs: number | null;
  riseTimeIso: string | null;
  riseDirection: CompassDirection | null;
  transitTimeMs: number | null;
  transitTimeIso: string | null;
  setTimeMs: number | null;
  setTimeIso: string | null;
  setDirection: CompassDirection | null;
  alwaysUp: boolean;
  alwaysDown: boolean;
  bestTimeMs: number | null;
  bestTimeIso: string | null;
  maxAltitudeDeg: number;
  bestAzimuthDeg: number;
  direction: CompassDirection;
  directionLabel: string;
  visibleFromMs: number | null;
  visibleFromIso: string | null;
  visibleUntilMs: number | null;
  visibleUntilIso: string | null;
  visibleHours: number;
  magnitude: number;
  brightnessLabel: string;
  elongationDeg: number;
  viewingScore: number;
}

export interface BestPlanetTonightCall {
  planetId: PlanetId;
  planetName: string;
  viewingEquipment: PlanetViewingEquipment;
  magnitude: number;
  brightnessLabel: string;
  visibilityLabel: string;
  bestTimeMs: number;
  bestTimeIso: string;
  maxAltitudeDeg: number;
  direction: CompassDirection;
  directionLabel: string;
  riseTimeMs: number | null;
  riseDirection: CompassDirection | null;
  setTimeMs: number | null;
  setDirection: CompassDirection | null;
  visibleHours: number;
  summary: string;
}

export interface PlanetsTonightResult {
  windowStartMs: number;
  windowStartIso: string;
  windowEndMs: number;
  windowEndIso: string;
  sunsetMs: number | null;
  sunriseMs: number | null;
  isTwilightFallback: boolean;
  noDarkness: boolean;
  visible: TonightPlanet[];
  notVisible: TonightPlanet[];
  allPlanets: TonightPlanet[];
  bestPlanet: BestPlanetTonightCall | null;
}

export type OmDarkSkyEventCategory = "observing" | "family" | "guided-walk" | "club";

export interface OmDarkSkyEvent {
  id: string;
  title: string;
  date: string;
  timeLabel: string;
  location: string;
  category: OmDarkSkyEventCategory;
  summary: string;
  sourceUrl: string;
}

export interface OmDarkSkyEventsCatalogFile {
  source: string;
  sourceUrl: string;
  verifiedAtIso: string;
  publishedFrom: string;
  publishedThrough: string;
  count: number;
  events: OmDarkSkyEvent[];
}

export interface MonthlyCloudClimatology {
  month: number;
  monthName: string;
  meanNightCloudPercent: number;
  lowCloudNightsPercent: number;
  sampleNights: number;
}

export interface NiCloudClimatologyFile {
  source: string;
  sourceUrl: string;
  apiQueryUrl: string;
  model: string;
  referenceSite: string;
  latitude: number;
  longitude: number;
  gridLatitude: number;
  gridLongitude: number;
  period: string;
  nightHoursUtc: string;
  lowCloudThresholdPercent: number;
  isForecast: false;
  note: string;
  verifiedAtIso: string;
  months: MonthlyCloudClimatology[];
}

export type MoonKeyPhase = "new" | "first-quarter" | "full" | "last-quarter";

export interface MoonPhaseDateEntry {
  phase: MoonKeyPhase;
  label: string;
  date: string;
  utcIso: string;
}

export interface CalendarMeteorPeak {
  showerId: string;
  iauCode: string;
  name: string;
  peakDate: string;
  peakTimeLabel: string | null;
  zhr: number;
  zhrLabel: string;
  isPeakDate: boolean;
  isBestNight: boolean;
}

export interface CalendarNightForecast {
  verdict: StargazingVerdict;
  score: number | null;
  avgTotalCloud: number | null;
  cloudOverride: boolean;
  sourceLabel: "Open-Meteo forecast";
}

export type DarkSkyNightTier = "best" | "good" | "bright-moon" | "too-light";

export interface DarkSkyCalendarDay {
  date: string;
  dayOfMonth: number;
  weekdayIndex: number;
  isToday: boolean;
  isPast: boolean;
  darkHours: number;
  darkStartIso: string | null;
  darkEndIso: string | null;
  isTooLight: boolean;
  moonPhase: number;
  moonPhaseName: string;
  moonIlluminationPercent: number;
  moonUpPercent: number;
  moonRiseIso: string | null;
  moonSetIso: string | null;
  moonKeyPhase: MoonKeyPhase | null;
  moonPoints: number;
  darknessPoints: number;
  astronomyScore: number;
  tier: DarkSkyNightTier;
  isBestDarkNight: boolean;
  forecast: CalendarNightForecast | null;
  meteorPeaks: CalendarMeteorPeak[];
  omEvents: OmDarkSkyEvent[];
}

export interface DarkSkyMonthClimatology {
  month: number;
  monthName: string;
  referenceSite: string;
  period: string;
  meanNightCloudPercent: number;
  lowCloudNightsPercent: number;
  lowCloudThresholdPercent: number;
  sampleNights: number;
  isForecast: false;
  disclaimer: string;
}

export interface DarkSkyMonthCalendar {
  year: number;
  month: number;
  monthLabel: string;
  firstWeekdayIndex: number;
  daysInMonth: number;
  days: DarkSkyCalendarDay[];
  bestDarkNights: DarkSkyCalendarDay[];
  bestWindowLabels: string[];
  keyMoonPhases: MoonPhaseDateEntry[];
  meteorPeaks: Array<{ date: string; peak: CalendarMeteorPeak }>;
  meteorCalendarVerified: boolean;
  omEvents: OmDarkSkyEvent[];
  omEventsScheduleStatus: "published" | "not-yet-published";
  omEventsVerifiedAtIso: string;
  omEventsPublishedThrough: string;
  forecastHorizonDate: string | null;
  forecastCoveredDaysCount: number;
  midsummerTooLightDays: number;
  allMonthTooLight: boolean;
  climatology: DarkSkyMonthClimatology;
  forecastDisclaimer: string;
}
