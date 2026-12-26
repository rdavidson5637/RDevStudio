"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  OFFSHORE_HALF_CONE_DEG,
  bearingToCompass,
  classifyWindRelativeToBeach,
  normalizeBearing,
} from "@/lib/swim/coordinates";
import { formatDaeraStaleAgeText } from "@/lib/swim/daera";
import { resolveEpaAllSeasonRestriction } from "@/lib/swim/epa";
import { buildSwimForecastUrl, parseSwimForecastResponse } from "@/lib/swim/open-meteo-forecast";
import { buildMarineUrl, parseMarineResponse } from "@/lib/swim/open-meteo-marine";
import { buildSwimRatingInput, exposureLabel, rateSwim } from "@/lib/swim/rating";
import { EPA_UNAVAILABLE_TEXT, fetchSource } from "@/lib/swim/fetch-source";
import { buildSourceFreshnessList } from "@/lib/swim/sources";
import { TIDES_NOT_AVAILABLE_TEXT } from "@/lib/swim/tides-admiralty";
import type {
  DaeraBeachSnapshot,
  EpaBeachSnapshot,
  ForecastConditions,
  MarineConditions,
  OpenMeteoMarineResponse,
  OpenMeteoSwimForecastResponse,
  SwimBeach,
  TideEvent,
  TideSnapshot,
} from "@/lib/swim/types";
import { SwimRatingBadge } from "./SwimRatingBadge";
import { WindArrow } from "./WindArrow";

interface SwimBeachDetailClientProps {
  beach: SwimBeach;
}

function formatAsOf(iso: string | null): string {
  if (!iso) return "Not available";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date) + " UTC"
  );
}

function formatMetric(value: number | null, unit: string, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "Unknown";
  return `${value.toFixed(digits)} ${unit}`;
}

function formatDateOnly(iso: string | null): string {
  if (!iso) return "date unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

function formatTideEvent(event: TideEvent | null, datum: string | null): string {
  if (!event) return "Unknown";
  const timeText = formatAsOf(event.timeIso);
  if (event.heightM === null) return timeText;
  const datumSuffix = datum ? ` (${datum})` : "";
  return `${timeText}, ${event.heightM.toFixed(2)} m${datumSuffix}`;
}

function formatExposureLabel(exposure: "offshore" | "onshore" | "cross-shore"): string {
  if (exposure === "offshore") return "Offshore (blowing from land)";
  if (exposure === "onshore") return "Onshore (blowing from sea)";
  return "Cross-shore";
}

export function SwimBeachDetailClient({ beach }: SwimBeachDetailClientProps) {
  const [marine, setMarine] = useState<MarineConditions | null>(null);
  const [forecast, setForecast] = useState<ForecastConditions | null>(null);
  const [epa, setEpa] = useState<EpaBeachSnapshot | null>(null);
  const [daera, setDaera] = useState<DaeraBeachSnapshot | null>(null);
  const [tides, setTides] = useState<TideSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      const nextErrors: string[] = [];
      const fetchedAtIso = new Date().toISOString();

      const tasks: Array<Promise<void>> = [];

      if (beach.marineCoverage) {
        tasks.push(
          fetchSource<OpenMeteoMarineResponse>(buildMarineUrl(beach.lat, beach.lon), {
            signal,
            failureText: "Waves and water temperature unavailable",
          })
            .then((json) => setMarine(parseMarineResponse(json, fetchedAtIso)))
            .catch((err) => {
              if (signal?.aborted) return;
              setMarine(null);
              nextErrors.push(err instanceof Error ? err.message : "Waves and water temperature unavailable");
            }),
        );
      } else {
        setMarine(null);
      }

      tasks.push(
        fetchSource<OpenMeteoSwimForecastResponse>(buildSwimForecastUrl(beach.lat, beach.lon), {
          signal,
          failureText: "Weather unavailable",
        })
          .then((json) => setForecast(parseSwimForecastResponse(json, fetchedAtIso)))
          .catch((err) => {
            if (signal?.aborted) return;
            setForecast(null);
            nextErrors.push(err instanceof Error ? err.message : "Weather unavailable");
          }),
      );

      if (beach.waterType !== "lake") {
        tasks.push(
          fetchSource<TideSnapshot>(`/api/swim-tides?beachId=${encodeURIComponent(beach.id)}`, {
            signal,
            failureText: "Tide times unavailable",
            init: { cache: "no-store" },
          })
            .then((json) => setTides(json))
            .catch((err) => {
              if (signal?.aborted) return;
              setTides(null);
              nextErrors.push(err instanceof Error ? err.message : "Tide times unavailable");
            }),
        );
      } else {
        setTides(null);
      }

      if (beach.authority === "EPA") {
        setDaera(null);
        tasks.push(
          fetchSource<EpaBeachSnapshot>(`/api/swim/epa?beachId=${encodeURIComponent(beach.id)}`, {
            signal,
            failureText: EPA_UNAVAILABLE_TEXT,
          })
            .then((json) => setEpa(json))
            .catch((err) => {
              if (signal?.aborted) return;
              setEpa(null);
              nextErrors.push(err instanceof Error ? err.message : EPA_UNAVAILABLE_TEXT);
            }),
        );
      } else {
        setEpa(null);
        tasks.push(
          fetchSource<DaeraBeachSnapshot>(`/api/swim/daera?beachId=${encodeURIComponent(beach.id)}`, {
            signal,
            failureText: "Water quality unavailable, check the DAERA page",
          })
            .then((json) => setDaera(json))
            .catch((err) => {
              if (signal?.aborted) return;
              setDaera(null);
              nextErrors.push(err instanceof Error ? err.message : "Water quality unavailable, check the DAERA page");
            }),
        );
      }

      await Promise.all(tasks);
      if (!signal?.aborted) {
        setErrors(nextErrors);
        setLoading(false);
      }
    },
    [beach],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const windRelative = useMemo(() => {
    if (forecast?.windDirectionDeg === null || forecast?.windDirectionDeg === undefined) {
      return null;
    }
    return classifyWindRelativeToBeach(forecast.windDirectionDeg, beach.facingBearing);
  }, [forecast?.windDirectionDeg, beach.facingBearing]);

  const landwardBearing = normalizeBearing(beach.facingBearing + 180);
  const offshoreMin = normalizeBearing(landwardBearing - OFFSHORE_HALF_CONE_DEG);
  const offshoreMax = normalizeBearing(landwardBearing + OFFSHORE_HALF_CONE_DEG);

  const rating = useMemo(
    () =>
      loading
        ? null
        : rateSwim(buildSwimRatingInput({ beach, marine, forecast, epa, daera, now: new Date() })),
    [loading, beach, marine, forecast, epa, daera],
  );

  // The seed record carries the EPA all-season restriction, so it shows even before
  // live EPA loads or if the live call fails. Once the live snapshot loads, it is used.
  const restriction = resolveEpaAllSeasonRestriction(beach, epa);

  const freshnessEntries = useMemo(
    () => buildSourceFreshnessList({ beach, marine, forecast, epa, daera, tides }),
    [beach, marine, forecast, epa, daera, tides],
  );

  return (
    <div className="mb-shell mb-page-intro max-w-6xl pb-12 sm:px-6 sm:pb-16">
      <Link
        href="/swim"
        className="mb-text-link inline-flex min-h-[44px] items-center text-sm"
      >
        Back to all 187 beaches
      </Link>

      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-kicker">
            Co. {beach.county} ({beach.authority}, {beach.jurisdiction})
          </p>
          <h1 className="mb-h1 mt-2 text-[var(--mb-ink)]">{beach.name}</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="mb-btn-primary self-start disabled:opacity-60 sm:self-auto"
        >
          {loading ? "Loading sources..." : "Refresh data"}
        </button>
      </div>

      {restriction && (
        <div
          role="region"
          aria-label="EPA all-season bathing restriction"
          className="mt-6 border-l-2 border-[var(--mb-ochre)] bg-[var(--mb-surface)] p-5"
        >
          <p className="font-bold text-[var(--mb-ink)]">
            EPA all-season bathing restriction in place
          </p>
          <p className="mt-2 text-[var(--mb-muted)]">
            {restriction.reason ?? "No reason listed on the EPA beach record."}
          </p>
          <p className="mb-caption mt-2">
            Shown from the EPA beach record regardless of recent sample results or short-term
            alerts.
          </p>
        </div>
      )}

      {errors.length > 0 && (
        <div
          role="status"
          className="mt-6 border border-[var(--mb-line-strong)] bg-[var(--mb-surface)] p-4 text-[var(--mb-muted)]"
        >
          <p className="font-bold text-[var(--mb-ink)]">Some live sources did not respond</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {errors.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="rating-heading" className="mt-10">
        <h2 id="rating-heading" className="mb-h2 text-[var(--mb-ink)]">
          Swim rating
        </h2>
        <div className="mt-4" role="status" aria-live="polite">
          {rating ? (
            <SwimRatingBadge rating={rating.rating} size="lg" />
          ) : (
            <span className="text-[var(--mb-muted)]">Checking the sources...</span>
          )}
        </div>
        <p className="mb-caption mt-3">
          Starting thresholds, not signed off yet.{" "}
          <Link href="/swim#rating-rules" className="mb-text-link inline-flex min-h-[44px] items-center">
            How the rating works
          </Link>
        </p>
        {rating && (
          <>
            <h3 className="mb-step-title mt-6 text-[var(--mb-ink)]">
              {rating.reasons.length === 0 ? "Nothing flagged" : "Reasons"}
            </h3>
            <ul className="mt-3 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
              {[...rating.reasons, ...rating.factors.filter((f) => !rating.reasons.includes(f))].map(
                (f) => (
                  <li
                    key={f.key}
                    className="grid gap-1 py-3 sm:grid-cols-[16rem_7rem_minmax(0,1fr)] sm:gap-6"
                  >
                    <span className="text-[var(--mb-tertiary)]">{f.label}</span>
                    <span className="font-bold text-[var(--mb-ink)]">
                      {f.level === "red"
                        ? "Red"
                        : f.level === "amber"
                          ? "Amber"
                          : f.level === "unknown"
                            ? "Unknown"
                            : f.level === "ok"
                              ? "Fine"
                              : "Not checked"}
                    </span>
                    <span className="text-[var(--mb-muted)]">{f.detail}</span>
                  </li>
                ),
              )}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="beach-geometry-heading" className="mt-10">
        <h2 id="beach-geometry-heading" className="mb-h2 text-[var(--mb-ink)]">
          Location and facing
        </h2>
        <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Coordinates (WGS84)</dt>
            <dd className="text-[var(--mb-ink)]">
              {beach.lat.toFixed(5)} N, {Math.abs(beach.lon).toFixed(5)} W
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Beach facing bearing</dt>
            <dd className="text-[var(--mb-ink)]">
              {beach.facingBearing} deg ({bearingToCompass(beach.facingBearing)}) out to water
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Offshore wind sector</dt>
            <dd className="text-[var(--mb-ink)]">
              Wind blowing from {offshoreMin} deg to {offshoreMax} deg (within +/-60 deg of
              landward {landwardBearing} deg {bearingToCompass(landwardBearing)})
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Official record</dt>
            <dd className="text-[var(--mb-ink)]">
              <a
                href={beach.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-text-link inline-flex min-h-[44px] items-center"
              >
                {beach.authority === "EPA" ? "View on beaches.ie" : "View DAERA bathing water page"}
              </a>{" "}
              <span className="text-[var(--mb-tertiary)]">({beach.sourceId})</span>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="live-readings-heading" className="mt-10">
        <h2 id="live-readings-heading" className="mb-h2 text-[var(--mb-ink)]">
          Current readings
        </h2>
        <p className="mb-caption mt-2">
          Readings from each source, next tides and the latest water quality result.
        </p>

        <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Wave height and swell</dt>
            <dd className="text-[var(--mb-ink)]">
              {!beach.marineCoverage
                ? "Not applicable (inland freshwater lake)"
                : loading && !marine
                  ? "Loading..."
                  : marine?.available
                    ? `${formatMetric(marine.waveHeightM, "m")} total wave, ${formatMetric(marine.swellWaveHeightM, "m")} swell`
                    : "Unknown"}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Sea surface temperature</dt>
            <dd className="text-[var(--mb-ink)]">
              {!beach.marineCoverage
                ? "Not applicable (inland freshwater lake)"
                : loading && !marine
                  ? "Loading..."
                  : marine?.available
                    ? formatMetric(marine.seaSurfaceTemperatureC, "C")
                    : "Unknown"}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Wind and gusts</dt>
            <dd className="text-[var(--mb-ink)]">
              {loading && !forecast
                ? "Loading..."
                : forecast?.available
                  ? `${formatMetric(forecast.windSpeedKmh, "km/h")} (gusts ${formatMetric(forecast.windGustsKmh, "km/h")}) from ${forecast.windDirectionDeg ?? "?"} deg ${forecast.windDirectionDeg !== null ? bearingToCompass(forecast.windDirectionDeg) : ""}`
                  : "Unknown"}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Wind relative to beach</dt>
            <dd className="text-[var(--mb-ink)]">
              {loading && !forecast ? (
                "Loading..."
              ) : windRelative && forecast?.windDirectionDeg != null ? (
                <span className="flex items-center gap-4">
                  <WindArrow
                    fromDeg={forecast.windDirectionDeg}
                    facingBearing={beach.facingBearing}
                  />
                  <span>
                    {formatExposureLabel(windRelative.exposure)}
                    <span className="mb-caption mt-1 block">
                      Solid arrow: the way the wind blows. Dashed line: the beach facing out to
                      sea. {exposureLabel(windRelative.exposure)} wind{" "}
                      {windRelative.exposure === "offshore"
                        ? "pushes swimmers away from the shore."
                        : windRelative.exposure === "onshore"
                          ? "blows in from the sea."
                          : "blows along the shore."}
                    </span>
                  </span>
                </span>
              ) : (
                "Unknown"
              )}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Rain in last 48 hours</dt>
            <dd className="text-[var(--mb-ink)]">
              {loading && !forecast
                ? "Loading..."
                : forecast?.available
                  ? formatMetric(forecast.rainLast48hMm, "mm")
                  : "Unknown"}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Air temperature</dt>
            <dd className="text-[var(--mb-ink)]">
              {loading && !forecast
                ? "Loading..."
                : forecast?.available
                  ? formatMetric(forecast.airTempC, "C")
                  : "Unknown"}
            </dd>
          </div>
          {beach.authority === "EPA" && (
            <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
              <dt className="text-[var(--mb-tertiary)]">EPA bathing restriction</dt>
              <dd className="text-[var(--mb-ink)]">
                {restriction ? (
                  <>
                    <span className="font-bold">All-season bathing restriction in place</span>
                    <span className="mt-1 block text-[var(--mb-muted)]">
                      Reason given by EPA: {restriction.reason ?? "No reason listed."}
                    </span>
                  </>
                ) : (
                  "None listed on the EPA beach record"
                )}
              </dd>
            </div>
          )}
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Next high tide</dt>
            <dd className="text-[var(--mb-ink)]">
              {beach.waterType === "lake"
                ? "Not applicable (inland freshwater lake)"
                : loading && !tides
                  ? "Loading..."
                  : tides?.status === "unconfigured"
                    ? TIDES_NOT_AVAILABLE_TEXT
                    : tides?.available && tides.nextHigh
                      ? formatTideEvent(tides.nextHigh, tides.datum)
                      : "Unknown"}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Next low tide</dt>
            <dd className="text-[var(--mb-ink)]">
              {beach.waterType === "lake"
                ? "Not applicable (inland freshwater lake)"
                : loading && !tides
                  ? "Loading..."
                  : tides?.status === "unconfigured"
                    ? TIDES_NOT_AVAILABLE_TEXT
                    : tides?.available && tides.nextLow
                      ? formatTideEvent(tides.nextLow, tides.datum)
                      : "Unknown"}
              {tides?.available && tides.stationName && (
                <span className="mb-caption mt-1 block">
                  Station: {tides.stationName}
                  {tides.stationDistanceKm !== null ? ` (${tides.stationDistanceKm} km away)` : ""}
                  {tides.provider === "admiralty-discovery" ? " - live only, never cached" : ""}
                </span>
              )}
            </dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-[var(--mb-tertiary)]">Water quality</dt>
            <dd className="text-[var(--mb-ink)]">
              {beach.authority === "DAERA" ? (
                loading && !daera ? (
                  "Loading..."
                ) : daera ? (
                  <div>
                    <span>
                      {daera.overrideActive && daera.indicatorSource !== "sample" ? (
                        <>
                          {daera.indicatorLabel} (DAERA override; sample{" "}
                          {formatDateOnly(daera.dataAsOf.sample)})
                        </>
                      ) : (
                        <>
                          {daera.indicatorLabel} (sample {formatDateOnly(daera.dataAsOf.sample)}
                          {daera.indicatorSource !== "site" &&
                          daera.latestSample &&
                          daera.latestSample.sampledAtIso === daera.dataAsOf.sample &&
                          daera.latestSample.eColiCfuPer100ml !== null &&
                          daera.latestSample.eColiCfuPer100ml !== undefined
                            ? `; E. coli ${daera.latestSample.eColiCfuPer100ml}, intestinal enterococci ${daera.latestSample.intestinalEnterococciCfuPer100ml ?? "?"}`
                            : ""}
                          )
                        </>
                      )}
                    </span>
                    {daera.overrideActive && (
                      <span className="mb-caption mt-1 block">
                        {daera.indicatorSource === "sample" ? (
                          <>
                            DAERA site record has an override last edited{" "}
                            {formatDateOnly(daera.dataAsOf.overrideEditedAt)}. The worse latest
                            sample result is shown instead, and the edit date is not a sample date.
                          </>
                        ) : (
                          <>
                            Status set by a DAERA override, last edited{" "}
                            {formatDateOnly(daera.dataAsOf.overrideEditedAt)}. The edit date is not
                            a sample date.
                          </>
                        )}
                      </span>
                    )}
                    {daera.blueGreenAlgaePresent && (
                      <span className="mt-1 block font-bold text-[var(--mb-accent)]">
                        Blue-green algae reported on latest DAERA sample.
                      </span>
                    )}
                    {daera.isStale && (
                      <span className="mb-caption mt-1 block">
                        Latest sample is {formatDaeraStaleAgeText(daera.sampleAgeDays)} (outside
                        active weekly monitoring). Do not treat as a current reading.
                      </span>
                    )}
                    {daera.profileUrl && (
                      <a
                        href={daera.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mb-text-link mt-1 inline-flex min-h-[44px] items-center text-sm"
                      >
                        View DAERA bathing water profile (PDF)
                      </a>
                    )}
                  </div>
                ) : (
                  "Unknown (DAERA feed unavailable; weekly manual update in season, 1 June to 15 September)"
                )
              ) : loading && !epa ? (
                "Loading..."
              ) : !epa ? (
                <>
                  <a
                    href={beach.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mb-text-link inline-flex min-h-[44px] items-center"
                  >
                    {EPA_UNAVAILABLE_TEXT}
                  </a>
                  {beach.epaAnnualClassification && (
                    <span className="mb-caption mt-1 block">
                      Last annual rating we hold: {beach.epaAnnualClassification} (
                      {beach.epaClassificationYear ?? "year unknown"}). Not a current reading.
                    </span>
                  )}
                </>
              ) : epa.latestMeasurement ? (
                `${epa.latestMeasurement.status} (sample ${epa.latestMeasurement.resultDate}; annual: ${epa.annualClassification ?? "Not classified"})`
              ) : beach.epaAnnualClassification ? (
                `${beach.epaAnnualClassification} (${beach.epaClassificationYear ?? "latest annual"}; no sample in recent pages)`
              ) : (
                "Unknown"
              )}
            </dd>
          </div>
          {beach.authority === "EPA" && (
            <div className="grid gap-1 py-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
              <dt className="text-[var(--mb-tertiary)]">EPA alerts</dt>
              <dd className="text-[var(--mb-ink)]">
                {loading && !epa
                  ? "Loading..."
                  : !epa
                    ? "Unknown"
                    : epa.activeAlerts.length === 0
                      ? restriction
                        ? "No active short-term alerts. The all-season restriction above still applies."
                        : "No active EPA alerts"
                      : epa.activeAlerts.map((a) => `${a.type}: ${a.title}`).join("; ")}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="data-as-of-heading" className="mt-10">
        <h2 id="data-as-of-heading" className="mb-h2 text-[var(--mb-ink)]">
          Data as of
        </h2>
        <p className="mb-caption mt-2">
          Timestamp reported by each data source for this beach.
        </p>

        <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          {freshnessEntries.map((entry) => (
            <div
              key={entry.key}
              className="grid gap-1 py-3 sm:grid-cols-[18rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
            >
              <dt className="font-bold text-[var(--mb-ink)]">{entry.label}</dt>
              <dd className="text-[var(--mb-muted)]">
                <span className="text-[var(--mb-ink)]">
                  {entry.status === "ok"
                    ? formatAsOf(entry.asOf)
                    : entry.status === "not_applicable"
                      ? "Not applicable"
                      : entry.status === "pending"
                        ? "Not available yet"
                        : "Unavailable"}
                </span>{" "}
                <span>from {entry.sourceName}</span>
                {entry.note && (
                  <span className="mb-caption mt-1 block">{entry.note}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
