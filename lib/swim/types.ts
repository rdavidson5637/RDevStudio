export type SwimJurisdiction = "IE" | "NI";
export type SwimAuthority = "EPA" | "DAERA";
export type SwimWaterType = "coastal" | "transitional" | "lake";
export type WindExposure = "offshore" | "onshore" | "cross-shore";

export interface SwimBeach {
  id: string;
  slug: string;
  name: string;
  county: string;
  localAuthority: string;
  jurisdiction: SwimJurisdiction;
  authority: SwimAuthority;
  sourceId: string;
  lat: number;
  lon: number;
  /** Compass bearing in degrees [0, 360) facing out from the shore toward open water. */
  facingBearing: number;
  waterType: SwimWaterType;
  /** True for all coastal/transitional beaches verified against Open-Meteo Marine; false for inland lakes. */
  marineCoverage: boolean;
  epaAnnualClassification: string | null;
  epaClassificationYear: number | null;
  hasAllSeasonRestriction: boolean;
  /** EPA reason_for_all_season_bathing_restriction, when a restriction is in place. */
  restrictionReason: string | null;
  isBlueFlag: boolean;
  sourceUrl: string;
  /**
   * ISO UTC "data as of" time for this record: EPA last_updated for Ireland, the time the
   * DAERA Bathing Water Areas layer was downloaded for Northern Ireland.
   */
  seedAsOf: string;
  /** Verified Marine Institute ERDDAP imiTidePredictionEpa station ID (coastal/transitional EPA beaches only). */
  erddapTideStationId: string | null;
  /** Nearest Marine Institute ERDDAP IMI_TidePrediction_HighLow station ID (coastal/transitional EPA beaches only). */
  erddapHighLowStationId: string | null;
  /** Verified DAERA ArcGIS Monitoring Points Unique_Site_ID_Code (NI DAERA beaches only). */
  daeraSiteId: number | null;
  /** Which source field seedAsOf comes from. */
  seedAsOfField: "EPA last_updated" | "DAERA layer retrieved";
  /**
   * NI only: DAERA BEGIN_LIFE, the date the site record was created. Not when its
   * coordinates or facing were last updated. Null for EPA beaches.
   */
  siteRecordCreated: string | null;
}

export interface SwimGeometrySourceCredit {
  name: string;
  publisher: string;
  url: string;
  licence: string;
  retrievedAt: string;
}

export interface SwimSeedMetadata {
  generatedAt: string;
  sources: {
    epaLocations: {
      name: string;
      url: string;
      licence: string;
      asOf: string;
      retrievedAt: string;
      count: number;
    };
    openDataNi: {
      name: string;
      url: string;
      licence: string;
      /** Same as retrievedAt: the time the DAERA layer was downloaded. */
      asOf: string;
      retrievedAt: string;
      count: number;
    };
    openMeteoMarineVerification: {
      name: string;
      url: string;
      licence: string;
      verifiedAt: string;
      coveredCount: number;
      inlandLakeExcludedCount: number;
    };
    geometry: SwimGeometrySourceCredit[];
    marineInstituteErddapTides: {
      name: string;
      url: string;
      licence: string;
      mappedCoastalEpaCount: number;
      inlandLakesExcludedCount: number;
    };
    daeraWaterQuality: {
      name: string;
      url: string;
      dashboardUrl: string;
      licence: string;
      matchedNiSitesCount: number;
      bathingSeason: string;
      fallbackPolicy: string;
    };
  };
}

export interface SwimBeachSeedFile extends SwimSeedMetadata {
  beaches: SwimBeach[];
}

export interface WindRelativeResult {
  exposure: WindExposure;
  /** Bearing [0, 360) pointing inland (opposite of beach facingBearing). */
  landwardBearing: number;
  /** Smallest angular difference in degrees [0, 180] between windFromDeg and landwardBearing. */
  angleFromOffshoreDeg: number;
  /** Smallest angular difference in degrees [0, 180] between windFromDeg and facingBearing. */
  angleFromOnshoreDeg: number;
}

export interface OpenMeteoMarineResponse {
  latitude: number;
  longitude: number;
  utc_offset_seconds: number;
  timezone?: string;
  current?: {
    time: string;
    wave_height?: number | null;
    wave_direction?: number | null;
    wave_period?: number | null;
    swell_wave_height?: number | null;
    swell_wave_direction?: number | null;
    swell_wave_period?: number | null;
    sea_surface_temperature?: number | null;
  };
  hourly?: {
    time: string[];
    wave_height?: Array<number | null>;
    wave_direction?: Array<number | null>;
    wave_period?: Array<number | null>;
    swell_wave_height?: Array<number | null>;
    swell_wave_direction?: Array<number | null>;
    swell_wave_period?: Array<number | null>;
    sea_surface_temperature?: Array<number | null>;
  };
}

export interface HourlyMarinePoint {
  timeIso: string;
  timestampMs: number;
  waveHeightM: number | null;
  waveDirectionDeg: number | null;
  wavePeriodS: number | null;
  swellWaveHeightM: number | null;
  swellWaveDirectionDeg: number | null;
  swellWavePeriodS: number | null;
  seaSurfaceTemperatureC: number | null;
}

export interface MarineConditions {
  available: boolean;
  dataAsOf: string | null;
  gridLat: number;
  gridLon: number;
  waveHeightM: number | null;
  waveDirectionDeg: number | null;
  wavePeriodS: number | null;
  swellWaveHeightM: number | null;
  swellWaveDirectionDeg: number | null;
  swellWavePeriodS: number | null;
  seaSurfaceTemperatureC: number | null;
  hourly: HourlyMarinePoint[];
}

export interface OpenMeteoSwimForecastResponse {
  latitude: number;
  longitude: number;
  utc_offset_seconds: number;
  timezone?: string;
  current?: {
    time: string;
    temperature_2m?: number | null;
    precipitation?: number | null;
    wind_speed_10m?: number | null;
    wind_gusts_10m?: number | null;
    wind_direction_10m?: number | null;
    weather_code?: number | null;
  };
  hourly?: {
    time: string[];
    temperature_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
    weather_code?: Array<number | null>;
  };
}

export interface HourlySwimForecastPoint {
  timeIso: string;
  timestampMs: number;
  airTempC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  windDirectionDeg: number | null;
  weatherCode: number | null;
}

export interface ForecastConditions {
  available: boolean;
  dataAsOf: string | null;
  airTempC: number | null;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  windDirectionDeg: number | null;
  weatherCode: number | null;
  /** Sum of hourly precipitation (mm) over the 48 hours leading up to dataAsOf. */
  rainLast48hMm: number | null;
  /** WMO weather codes for the next 3 hours (including current hour) for thunder checks. */
  next3HoursWeatherCodes: number[];
  hourly: HourlySwimForecastPoint[];
}

export interface EpaLocationRaw {
  location_id: number;
  beach_id: string;
  beach_name: string;
  county_name: string;
  local_authority_name: string;
  easting: number;
  northing: number;
  beach_type: string;
  current_annual_water_quality_classification?: string | null;
  current_annual_classification_year?: number | null;
  has_all_season_bathing_restriction_in_place?: string | null;
  reason_for_all_season_bathing_restriction?: string | null;
  is_blue_flag?: string | null;
  last_updated?: string | null;
}

export interface EpaLocationsResponse {
  count: number;
  length: number;
  page: number;
  list: EpaLocationRaw[];
}

export interface EpaMeasurementRaw {
  monitoring_result_id: number;
  beach_id: string;
  beach_name: string;
  county_name: string;
  local_authority_name: string;
  sample_code: string;
  result_date: string;
  e_coli_result: string;
  intestinal_enterococci_result: string;
  sample_water_quality_status: string;
}

export interface EpaMeasurementsResponse {
  count: number;
  length: number;
  page: number;
  list: EpaMeasurementRaw[];
}

export interface EpaAlertRaw {
  alert_id?: number;
  id?: number;
  beach_id?: string;
  beach_name?: string;
  alert_type?: string;
  alert_category?: string;
  restriction_type?: string;
  title?: string;
  description?: string;
  message?: string;
  date_issued?: string;
  start_date?: string;
  end_date?: string | null;
  last_updated?: string;
  status?: string;
}

export interface EpaAlertsResponse {
  count: number;
  length: number;
  page: number;
  list: EpaAlertRaw[];
}

export interface EpaMeasurement {
  id: number;
  beachId: string;
  resultDate: string;
  eColi: string;
  intestinalEnterococci: string;
  status: string;
}

export interface EpaAlert {
  id: number | null;
  beachId: string;
  type: string;
  title: string;
  description: string | null;
  issuedAt: string | null;
  endDate: string | null;
  active: boolean;
}

export interface EpaBeachSnapshot {
  beachId: string;
  annualClassification: string | null;
  annualClassificationYear: number | null;
  hasAllSeasonRestriction: boolean;
  restrictionReason: string | null;
  latestMeasurement: EpaMeasurement | null;
  activeAlerts: EpaAlert[];
  dataAsOf: {
    location: string | null;
    measurement: string | null;
    /** EPA alerts response time (HTTP Date header), not our fetch time. */
    alerts: string | null;
  };
}

export interface OpenDataNiFeatureRaw {
  type: "Feature";
  properties: {
    OBJECTID_1?: number;
    Name: string;
    PA_CD: string | null;
    MS_CD: string | null;
    HYPERLINK: string | null;
    DESIG_DATE: string | null;
    BEGIN_LIFE: string | null;
    centroidX: number;
    centroidY: number;
    GlobalID: string;
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: unknown;
  };
}

export interface OpenDataNiGeoJson {
  type: "FeatureCollection";
  features: OpenDataNiFeatureRaw[];
}

export type SourceFreshnessStatus = "ok" | "not_applicable" | "pending" | "unavailable";

export interface SourceFreshnessEntry {
  key: "seed" | "marine" | "forecast" | "tides" | "waterQuality" | "alerts";
  label: string;
  sourceName: string;
  sourceUrl: string;
  asOf: string | null;
  status: SourceFreshnessStatus;
  note?: string;
}

export interface SwimDataSourceCredit {
  id: string;
  name: string;
  url: string;
  licence: string;
  description: string;
}

export type TideEventType = "HIGH" | "LOW";
export type TideProvider = "marine-institute-erddap" | "admiralty-discovery";
export type TideStatus = "ok" | "not_applicable" | "unconfigured" | "unavailable";

export interface TideEvent {
  type: TideEventType;
  timeIso: string;
  heightM: number | null;
  approximate?: boolean;
}

export interface TideSnapshot {
  beachId: string;
  available: boolean;
  status: TideStatus;
  provider: TideProvider | null;
  dataset: string | null;
  stationId: string | null;
  stationName: string | null;
  stationDistanceKm: number | null;
  datum: string | null;
  nextHigh: TideEvent | null;
  nextLow: TideEvent | null;
  upcomingEvents: TideEvent[];
  dataAsOf: string | null;
  /** Strictly false for NI ADMIRALTY data (free tier forbids all caching). */
  cacheable: boolean;
  note?: string;
}

export interface ErddapTableResponse {
  table: {
    columnNames: string[];
    columnTypes?: string[];
    columnUnits?: Array<string | null>;
    rows: Array<Array<string | number | null>>;
  };
}

export interface AdmiraltyStationFeature {
  type: "Feature";
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: {
    Id: string;
    Name: string;
    Country?: string;
    ContinuousHeightsAvailable?: boolean;
    Footnote?: string;
  };
}

export interface AdmiraltyStationsGeoJson {
  type: "FeatureCollection";
  features: AdmiraltyStationFeature[];
}

export interface AdmiraltyTidalEventRaw {
  EventType: "HighWater" | "LowWater" | string;
  DateTime: string;
  IsApproximateTime?: boolean;
  Height?: number | null;
  IsApproximateHeight?: boolean;
  Filtered?: boolean;
  Date?: string;
}

export interface DaeraArcGisQueryResponse<T> {
  features?: Array<{
    attributes: T;
    geometry?: {
      x: number;
      y: number;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
  };
}

export interface DaeraMonitoringPointRaw {
  Unique_Site_ID_Code: number;
  Site_name: string | null;
  Bathing_Water_Site: string | null;
  Region: string | null;
  Type: string | null;
  Status: string | null;
  Bathing_Water_Operator: string | null;
  Profile__URL: string | null;
  Poster_URL: string | null;
  Activity: string | null;
  water_quality_indicator: string | null;
  Sampling_datetime: number | null;
  WQI_Override: string | null;
  last_edited_date: number | null;
}

export interface DaeraSampleResultRaw {
  OBJECTID: number;
  wqa_location_id: number;
  result_numeric_value_ec: number | null;
  result_numeric_value_ie: number | null;
  water_quality_indicator: string | null;
  invalid_result: string | null;
  parent_site_active: string | null;
  bga_present: string | null;
  sampling_datetime: number | null;
  Publish_To_Viewer: string | null;
  last_edited_date: number | null;
}

export interface DaeraSiteSummary {
  siteId: number;
  name: string;
  region: string | null;
  siteType: string | null;
  status: string | null;
  operator: string | null;
  profileUrl: string | null;
  indicator: string | null;
  sampledAtIso: string | null;
  lastEditedAtIso: string | null;
  overrideActive: boolean;
}

export interface DaeraSampleResult {
  objectId: number;
  siteId: number;
  sampledAtIso: string;
  indicator: string | null;
  eColiCfuPer100ml: number | null;
  intestinalEnterococciCfuPer100ml: number | null;
  blueGreenAlgaePresent: boolean;
}

export interface DaeraBeachSnapshot {
  beachId: string;
  siteId: number;
  siteName: string;
  operator: string | null;
  designationStatus: string | null;
  profileUrl: string | null;
  indicator: string | null;
  indicatorLabel: string;
  /** Which record supplied `indicator`: the active DAERA override, the latest Table 1 sample, or the Layer 0 site record. */
  indicatorSource?: "override" | "sample" | "site" | null;
  /** True when DAERA's WQI_Override flag is active on the site record. */
  overrideActive: boolean;
  blueGreenAlgaePresent: boolean;
  latestSample: DaeraSampleResult | null;
  siteSampledAtIso: string | null;
  sampleAgeDays: number | null;
  isStale: boolean;
  inBathingSeason: boolean;
  dataAsOf: {
    site: string | null;
    /** Sample date paired with the active indicator. Never a record edit time. Drives the 14-day stale check. */
    sample: string | null;
    /** When an active override was last edited on the DAERA site record, else null. */
    overrideEditedAt: string | null;
    fetchedAt: string;
  };
  fallbackPolicy: string;
}
