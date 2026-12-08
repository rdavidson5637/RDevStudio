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
    id: "tailte-eireann",
    name: "Tailte Eireann open data",
    url: "https://data-osi.opendata.arcgis.com/",
    licence: "CC BY 4.0",
    description:
      "Counties (Generalised 20m), Lakes and Reservoirs (250k) and Water polygons used to work out which way each Ireland beach faces.",
  },
  {
    id: "osni",
    name: "OSNI open data (SpatialNI)",
    url: "https://www.spatialni.gov.uk/",
    licence: "UK Open Government Licence v3.0",
    description:
      "NI Outline and County Boundaries used to work out which way each Northern Ireland beach faces and which county it is in.",
  },
  {
    id: "daera-lakes",
    name: "DAERA Lakes of Northern Ireland",
    url: "https://www.arcgis.com/home/item.html?id=5acc99bfd09e432a9db6d72272b96174",
    licence: "UK Open Government Licence v3.0",
    description: "Lake polygons used for the facing of the Lough Neagh bathing site.",
  },
] as const;

function formatUtcDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

/** BEGIN_LIFE is only shown as "site record created", never as the data date. */
export function niSeedNote(siteRecordCreated: string | null): string {
  const base = "Time the DAERA bathing water layer was downloaded for this site list.";
  return siteRecordCreated
    ? `${base} Site record created ${formatUtcDate(siteRecordCreated)}.`
    : base;
}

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
      note:
        beach.authority === "EPA"
          ? "Time EPA last updated this beach record."
          : niSeedNote(beach.siteRecordCreated),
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
        asOf: epa?.dataAsOf.measurement ?? null,
        status: epa?.dataAsOf.measurement ? "ok" : "unavailable",
        note:
          epa && !epa.dataAsOf.measurement
            ? "No sample in the most recent EPA measurement pages, so there is no sample date. The annual classification is shown instead."
            : undefined,
      },
      {
        key: "alerts",
        label: "Pollution alerts and restrictions",
        sourceName: "EPA Bathing Water API (Alerts)",
        sourceUrl: "https://www.beaches.ie/",
        asOf: epa?.dataAsOf.alerts ?? null,
        status: epa?.dataAsOf.alerts ? "ok" : "unavailable",
        note:
          epa && !epa.dataAsOf.alerts
            ? "EPA did not send a response time with the alerts feed."
            : "Time EPA sent the alerts feed. All-season restrictions come from the beach record.",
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
