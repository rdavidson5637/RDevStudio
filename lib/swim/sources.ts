import type {
  EpaBeachSnapshot,
  ForecastConditions,
  MarineConditions,
  SourceFreshnessEntry,
  SwimBeach,
  SwimDataSourceCredit,
} from "./types";

export const SWIM_SAFETY_FOOTER_TEXT =
  "This is a guide, not a safety service. Always follow lifeguard flags and local signs. In an emergency call 999 or 112 and ask for the Coastguard.";

export const SWIM_DATA_SOURCES: readonly SwimDataSourceCredit[] = [
  {
    id: "epa-bathing-water",
    name: "EPA Ireland Bathing Water API (beaches.ie)",
    url: "https://data.epa.ie/bw/swagger/index.html",
    licence: "CC BY 4.0",
    description:
      "Official Ireland designated bathing water locations, water quality measurements and active alerts.",
  },
  {
    id: "opendatani-daera",
    name: "OpenDataNI / DAERA Bathing Water Areas",
    url: "https://find.opendatani.gov.uk/dataset/bathing-water-areas",
    licence: "UK Open Government Licence v3.0",
    description:
      "Official Northern Ireland designated bathing water boundaries and coordinates (33 sites).",
  },
  {
    id: "open-meteo-marine",
    name: "Open-Meteo Marine API",
    url: "https://open-meteo.com/en/docs/marine-weather-api",
    licence: "CC BY 4.0",
    description:
      "Wave height, swell and sea surface temperature using sea cell selection across coastal sites.",
  },
  {
    id: "open-meteo-forecast",
    name: "Open-Meteo Forecast API",
    url: "https://open-meteo.com/en/docs",
    licence: "CC BY 4.0",
    description:
      "Wind speed, gusts, direction, air temperature, weather code and 48-hour rainfall totals.",
  },
  {
    id: "osi-osni-coastline",
    name: "Tailte Eireann and OSNI Open Data Boundaries",
    url: "https://data-osi.opendata.arcgis.com/",
    licence: "CC BY 4.0 / UK Open Government Licence v3.0",
    description:
      "Official island coastline and lake polygons used to calculate each beach facing bearing.",
  },
] as const;

export function buildSourceFreshnessList(params: {
  beach: SwimBeach;
  marine: MarineConditions | null;
  forecast: ForecastConditions | null;
  epa: EpaBeachSnapshot | null;
}): SourceFreshnessEntry[] {
  const { beach, marine, forecast, epa } = params;

  const entries: SourceFreshnessEntry[] = [
    {
      key: "seed",
      label: "Beach coordinates and facing",
      sourceName:
        beach.authority === "EPA"
          ? "EPA Bathing Water API (Locations)"
          : "OpenDataNI / DAERA Bathing Water Areas",
      sourceUrl:
        beach.authority === "EPA"
          ? "https://data.epa.ie/bw/swagger/index.html"
          : "https://find.opendatani.gov.uk/dataset/bathing-water-areas",
      asOf: beach.seedAsOf,
      status: "ok",
    },
    {
      key: "marine",
      label: "Waves, swell and water temperature",
      sourceName: "Open-Meteo Marine API",
      sourceUrl: "https://open-meteo.com/en/docs/marine-weather-api",
      asOf: beach.marineCoverage ? (marine?.dataAsOf ?? null) : null,
      status: !beach.marineCoverage
        ? "not_applicable"
        : marine?.available
          ? "ok"
          : "unavailable",
      note: !beach.marineCoverage
        ? "Inland freshwater lake: ocean wave and sea surface temperature models do not cover inland lakes."
        : undefined,
    },
    {
      key: "forecast",
      label: "Wind, gusts, 48h rain and air temperature",
      sourceName: "Open-Meteo Forecast API",
      sourceUrl: "https://open-meteo.com/en/docs",
      asOf: forecast?.dataAsOf ?? null,
      status: forecast?.available ? "ok" : "unavailable",
    },
  ];

  if (beach.authority === "EPA") {
    entries.push(
      {
        key: "waterQuality",
        label: "Water quality measurements",
        sourceName: "EPA Bathing Water API (Measurements)",
        sourceUrl: "https://www.beaches.ie/",
        asOf: epa?.dataAsOf.measurement ?? epa?.dataAsOf.location ?? null,
        status: epa ? "ok" : "unavailable",
        note:
          epa && !epa.latestMeasurement
            ? "No sample in the most recent EPA measurement pages; showing annual classification."
            : undefined,
      },
      {
        key: "alerts",
        label: "Pollution alerts and restrictions",
        sourceName: "EPA Bathing Water API (Alerts)",
        sourceUrl: "https://www.beaches.ie/",
        asOf: epa?.dataAsOf.alerts ?? null,
        status: epa ? "ok" : "unavailable",
      },
    );
  } else {
    entries.push({
      key: "waterQuality",
      label: "Water quality results (NI)",
      sourceName: "DAERA Bathing Water Quality",
      sourceUrl: "https://www.daera-ni.gov.uk/articles/bathing-water-quality",
      asOf: null,
      status: "pending",
      note: "NI water quality feed or manual seasonal update is wired in SWIM-DATA-02.",
    });
  }

  return entries;
}
