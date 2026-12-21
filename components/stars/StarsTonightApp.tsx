"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getNightWindow } from "@/lib/stars/astronomy";
import {
  DEFAULT_LOCATION,
  QUICK_LOCATIONS,
  getDarkSitesWithDistance,
} from "@/lib/stars/dark-sites";
import { DarkSkyCalendar } from "@/components/stars/DarkSkyCalendar";
import { getConstellationsForTonight } from "@/lib/stars/constellations";
import {
  ISS_PREDICTION_WINDOW_HOURS,
  isIssTleCacheFresh,
  issPredictionAnchorMs,
  predictVisibleIssPasses,
  selectUpcomingIssPasses,
} from "@/lib/stars/iss";
import {
  formatShortUtcDate,
  getUpcomingMeteorShowers,
  scheduleMeteorShowerRefresh,
  selectUnpassedMeteorShowers,
} from "@/lib/stars/meteor-showers";
import { getPlanetsForTonight } from "@/lib/stars/planets";
import {
  buildForecastUrl,
  buildGeocodingUrl,
  forecastForLocation,
  parseGeocodingResponse,
  type LoadedForecast,
} from "@/lib/stars/open-meteo";
import { LIGHT_POLLUTION_OPTIONS, scoreStargazingNight } from "@/lib/stars/scoring";
import {
  loadCachedIssTle,
  loadSavedLocation,
  saveCachedIssTle,
  saveLocation,
} from "@/lib/stars/storage";
import {
  formatClock,
  formatLocationTimeZoneLabel,
  formatPassDayAndClock,
  formatTimeZoneShort,
  getBrowserTimeZone,
  resolveLocationTimeZone,
} from "@/lib/stars/time";
import type {
  IssTlePayload,
  LightPollutionLevel,
  OpenMeteoForecastResponse,
  OpenMeteoGeocodingResponse,
  PlaceSuggestion,
  StarLocation,
} from "@/lib/stars/types";

function formatPassDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  const mins = Math.round(seconds / 60);
  return `${mins} min`;
}

function formatDarkDuration(hours: number): string {
  if (hours <= 0) return "0h 0m";
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m`;
}

function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)} deg ${ns}, ${Math.abs(lon).toFixed(4)} deg ${ew}`;
}

const SHORT_MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatMmDd(mmdd: string): string {
  const [m, d] = mmdd.split("-").map(Number);
  const month = SHORT_MONTH_LABELS[m - 1] ?? "";
  return `${d} ${month}`;
}

function formatDaysUntilPeak(
  daysUntilPeak: number,
  isPeakTonight: boolean,
  peakUtcIso: string | null,
  bestNightStartMs: number,
): string {
  if (isPeakTonight || daysUntilPeak === 0) {
    if (peakUtcIso !== null && Date.parse(peakUtcIso) < bestNightStartMs) {
      return "Peak today";
    }
    return "Peak tonight";
  }
  if (daysUntilPeak === 1) return "Peak tomorrow night";
  return `Peak in ${daysUntilPeak} days`;
}

function formatMagnitude(magnitude: number): string {
  return `${magnitude > 0 ? "+" : ""}${magnitude.toFixed(1)}`;
}

export function StarsTonightApp() {
  const [location, setLocation] = useState<StarLocation>(DEFAULT_LOCATION);
  const [hydrated, setHydrated] = useState(false);

  // The forecast is stored with the coordinates it was fetched for, so a place
  // change can never score the previous place's cloud under the new name.
  const [loadedForecast, setLoadedForecast] = useState<LoadedForecast | null>(null);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const [issTle, setIssTle] = useState<IssTlePayload | null>(null);
  const [loadingIss, setLoadingIss] = useState(true);
  const [issError, setIssError] = useState<string | null>(null);

  // Wall clock for a page left open: passes, the 24-hour ISS window, the
  // best dark window, tonight's constellations, planets tonight, and upcoming
  // meteor showers all move forward with it. Initialized on mount so static
  // prerendered HTML never mismatches a later visit date or browser ICU formatting.
  const [nowMs, setNowMs] = useState<number | null>(null);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [showAllConstellations, setShowAllConstellations] = useState(false);
  const [showHiddenPlanets, setShowHiddenPlanets] = useState(false);
  const [showAllShowers, setShowAllShowers] = useState(false);
  // The month calendar is the slowest thing on the page and sits below the
  // fold. Build it once the browser is idle so the top of the page is usable first.
  const [calendarReady, setCalendarReady] = useState(false);

  // Load saved location and initialize live wall clock on mount (client-only).
  useEffect(() => {
    const saved = loadSavedLocation();
    if (saved) {
      setLocation(saved);
    }
    setNowMs(Date.now());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const markReady = () => setCalendarReady(true);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(markReady, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(markReady, 200);
    return () => window.clearTimeout(id);
  }, [hydrated]);

  // Persist changes once hydrated.
  useEffect(() => {
    if (!hydrated) return;
    saveLocation(location);
  }, [hydrated, location]);

  const fetchForecast = useCallback(async (lat: number, lon: number, signal?: AbortSignal) => {
    setForecastError(null);
    setLoadedForecast((prev) => forecastForLocation(prev, lat, lon));
    try {
      const response = await fetch(buildForecastUrl(lat, lon), { signal });
      if (!response.ok) {
        throw new Error(`Open-Meteo returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as OpenMeteoForecastResponse;
      if (!data.hourly || !Array.isArray(data.hourly.time)) {
        throw new Error("Open-Meteo response was missing hourly cloud data.");
      }
      setLoadedForecast({ data, lat, lon, fetchedAt: new Date() });
    } catch (err) {
      if (signal?.aborted) return;
      setLoadedForecast(null);
      setForecastError(
        err instanceof Error
          ? `Could not load cloud forecast (${err.message}).`
          : "Could not load cloud forecast right now.",
      );
    }
  }, []);

  const fetchIssTle = useCallback(async (forceRefresh = false, signal?: AbortSignal) => {
    if (!forceRefresh) {
      const cached = loadCachedIssTle();
      if (cached && isIssTleCacheFresh(cached)) {
        setIssTle(cached);
        setIssError(null);
        setLoadingIss(false);
        return;
      }
    }

    setLoadingIss(true);
    setIssError(null);
    try {
      const response = await fetch("/api/stars/iss", { signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as IssTlePayload;
      if (!data.line1 || !data.line2) {
        throw new Error("ISS response was missing orbital elements.");
      }
      saveCachedIssTle(data);
      setIssTle(data);
    } catch (err) {
      if (signal?.aborted) return;
      setIssTle(null);
      setIssError(
        err instanceof Error
          ? `Could not load ISS orbital data (${err.message}).`
          : "Could not load ISS orbital data right now.",
      );
    } finally {
      if (!signal?.aborted) {
        setLoadingIss(false);
      }
    }
  }, []);

  // Anchor the active observing night to the live wall clock (not the forecast
  // fetch timestamp) so a page left open past sunrise rolls over to the new
  // night automatically and re-fetches cloud data for it.
  const currentNightStartMs = useMemo(
    () =>
      nowMs === null
        ? null
        : getNightWindow(new Date(nowMs), location.lat, location.lon).windowStart.getTime(),
    [nowMs, location.lat, location.lon],
  );
  const nightReferenceDate = useMemo(
    () => (currentNightStartMs === null ? null : new Date(currentNightStartMs + 60_000)),
    [currentNightStartMs],
  );

  const displayTimeZone = useMemo(() => resolveLocationTimeZone(location), [location]);
  const timeZoneShort = useMemo(
    () => (nightReferenceDate ? formatTimeZoneShort(nightReferenceDate, displayTimeZone) : null),
    [nightReferenceDate, displayTimeZone],
  );
  const timeZoneLabel = useMemo(
    () =>
      nightReferenceDate
        ? formatLocationTimeZoneLabel(nightReferenceDate, displayTimeZone)
        : displayTimeZone ?? "local time",
    [nightReferenceDate, displayTimeZone],
  );

  useEffect(() => {
    if (!hydrated || currentNightStartMs === null) return;
    const controller = new AbortController();
    void fetchForecast(location.lat, location.lon, controller.signal);
    return () => controller.abort();
  }, [hydrated, location.lat, location.lon, currentNightStartMs, fetchForecast]);

  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();
    void fetchIssTle(false, controller.signal);
    return () => controller.abort();
  }, [hydrated, fetchIssTle]);

  // Tick once a minute, and straight away when the tab comes back into view
  // (background tabs throttle timers).
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const timer = window.setInterval(tick, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Orbital elements are refreshed once a day. On a page left open, fetch new
  // ones once the loaded copy is more than a day old.
  const issTleStale = Boolean(
    issTle && nowMs !== null && !isIssTleCacheFresh(issTle, new Date(nowMs)),
  );
  useEffect(() => {
    if (!hydrated || !issTleStale) return;
    const controller = new AbortController();
    void fetchIssTle(false, controller.signal);
    return () => controller.abort();
  }, [hydrated, issTleStale, fetchIssTle]);

  // Only use a forecast fetched for the location on screen.
  const currentForecast = forecastForLocation(loadedForecast, location.lat, location.lon);
  const forecast = currentForecast?.data ?? null;
  const fetchedAt = currentForecast?.fetchedAt ?? null;

  const result = useMemo(() => {
    if (!forecast || !nightReferenceDate || nowMs === null) return null;
    return scoreStargazingNight({
      lat: location.lat,
      lon: location.lon,
      lightPollution: location.lightPollution,
      forecast,
      referenceDate: nightReferenceDate,
      now: new Date(nowMs),
    });
  }, [forecast, location.lat, location.lon, location.lightPollution, nightReferenceDate, nowMs]);
  const isScored = Boolean(result && !result.isTooLight && result.forecastComplete);

  // Propagate from the current 15-minute step, not from the forecast fetch
  // time, then keep only passes that have not ended yet.
  const issAnchorMs = nowMs === null ? null : issPredictionAnchorMs(nowMs);
  const issPredicted = useMemo(() => {
    if (!issTle || issAnchorMs === null) return [];
    return predictVisibleIssPasses({
      tle: issTle,
      lat: location.lat,
      lon: location.lon,
      startDate: new Date(issAnchorMs),
      windowHours: ISS_PREDICTION_WINDOW_HOURS,
    });
  }, [issTle, location.lat, location.lon, issAnchorMs]);
  const issPasses = useMemo(
    () => (nowMs === null ? [] : selectUpcomingIssPasses(issPredicted, nowMs)),
    [issPredicted, nowMs],
  );

  const constellationsTonight = useMemo(
    () =>
      nightReferenceDate
        ? getConstellationsForTonight({
            lat: location.lat,
            lon: location.lon,
            referenceDate: nightReferenceDate,
            twilight: result?.twilight,
          })
        : null,
    [location.lat, location.lon, nightReferenceDate, result?.twilight],
  );

  const displayedConstellations = constellationsTonight
    ? showAllConstellations
      ? constellationsTonight.allVisible
      : constellationsTonight.highlights
    : [];

  const planetsTonight = useMemo(
    () =>
      nightReferenceDate
        ? getPlanetsForTonight({
            lat: location.lat,
            lon: location.lon,
            referenceDate: nightReferenceDate,
            twilight: result?.twilight,
          })
        : null,
    [location.lat, location.lon, nightReferenceDate, result?.twilight],
  );

  const meteorShowers = useMemo(() => {
    if (nowMs === null) return null;
    return getUpcomingMeteorShowers({
      lat: location.lat,
      lon: location.lon,
      referenceDate: new Date(nowMs),
    });
  }, [location.lat, location.lon, nowMs]);

  // Wake exactly when the next listed peak passes (or a peak night starts),
  // not on the next minute tick, so a passed peak never lingers on screen.
  // Measure the delay from Date.now(), not nowMs: a location change can
  // rearm this effect while nowMs is still the last minute tick (up to ~60s
  // stale), which would push the timer past the real peak cutoff.
  useEffect(() => {
    if (!meteorShowers || nowMs === null) return;
    return scheduleMeteorShowerRefresh(meteorShowers.upcoming, Date.now(), () =>
      setNowMs(Date.now()),
    );
  }, [meteorShowers, nowMs]);

  // Re-filter against the real clock at render too, so a render between ticks
  // (any other state change) never shows a peak that has already passed.
  const liveShowers =
    meteorShowers && nowMs !== null
      ? selectUnpassedMeteorShowers(meteorShowers.upcoming, Math.max(nowMs, Date.now()))
      : [];

  const INITIAL_SHOWER_COUNT = 5;
  const displayedShowers = showAllShowers
    ? liveShowers
    : liveShowers.slice(0, INITIAL_SHOWER_COUNT);

  const bestWindowHourSet = useMemo(() => {
    const set = new Set<string>();
    if (result?.bestWindow) {
      for (const hour of result.bestWindow.hours) {
        set.add(hour.timeIso);
      }
    }
    return set;
  }, [result]);

  // One Date per clock tick. A fresh Date on every render broke the calendar's
  // useMemo, so it rebuilt the whole month on every keystroke in place search.
  const calendarReferenceDate = useMemo(
    () => (nowMs === null ? null : new Date(nowMs)),
    [nowMs],
  );

  const darkSites = useMemo(
    () => getDarkSitesWithDistance(location.lat, location.lon),
    [location.lat, location.lon],
  );

  const handleUseBrowserLocation = () => {
    setGeoError(null);
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGeoError("Browser location is not available here. Use the place search below.");
      return;
    }

    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(5));
        const lon = Number(position.coords.longitude.toFixed(5));
        setLocation((prev) => ({
          name: "Your location",
          region: formatCoords(lat, lon),
          lat,
          lon,
          lightPollution: prev.lightPollution,
          timeZone: getBrowserTimeZone(),
        }));
        setSuggestions([]);
        setShowAllConstellations(false);
        setGeoLoading(false);
      },
      (err) => {
        setGeoLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError("Location permission was blocked. Search for a town or pick a preset below.");
        } else {
          setGeoError("Could not read your device location. Try searching by place name instead.");
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300_000 },
    );
  };

  const handlePlaceSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchError("Type at least two letters to search.");
      return;
    }

    setSearching(true);
    setSearchError(null);
    try {
      const response = await fetch(buildGeocodingUrl(trimmed));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as OpenMeteoGeocodingResponse;
      const parsed = parseGeocodingResponse(data);
      setSuggestions(parsed);
      if (parsed.length === 0) {
        setSearchError(`No places found for "${trimmed}". Try a nearby town.`);
      }
    } catch {
      setSearchError("Place search failed. Check your connection and try again.");
    } finally {
      setSearching(false);
    }
  };

  const handlePickSuggestion = (place: PlaceSuggestion) => {
    setLocation({
      name: place.name,
      region: place.region,
      lat: place.lat,
      lon: place.lon,
      lightPollution: place.suggestedLightPollution,
      timeZone: place.timeZone,
    });
    setSuggestions([]);
    setShowAllConstellations(false);
    setSearchQuery("");
    setSearchError(null);
    setGeoError(null);
  };

  const handleLightPollutionChange = (level: LightPollutionLevel) => {
    setLocation((prev) => ({ ...prev, lightPollution: level }));
  };

  const handlePickLocation = (next: StarLocation) => {
    setLocation(next);
    setSuggestions([]);
    setShowAllConstellations(false);
    setGeoError(null);
    setSearchError(null);
  };

  const isOchreVerdict = Boolean(result && (result.isTooLight || result.cloudOverride));

  return (
    <div>
      <section className="mb-shell mb-page-intro max-w-6xl sm:px-6">
        <p className="mb-kicker">Stargazing tonight</p>
        <h1 className="mb-h1 mt-2 text-[var(--mb-ink)]">Is it worth going out tonight?</h1>
        <p className="mb-lede mt-4">
          One clear answer for tonight: hourly cloud layers from Open-Meteo, best 2-hour window,
          moon and twilight, visible ISS passes, constellations, planets tonight, and upcoming
          meteor showers on your device.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
          <div className={isOchreVerdict ? "mb-alert" : "mb-panel"}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--mb-line)] pb-4">
              <div>
                <p className="mb-step-title">{location.name}</p>
                <p className="mb-caption mt-0.5">
                  {location.region ? `${location.region} - ` : ""}
                  {formatCoords(location.lat, location.lon)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="mb-caption" data-testid="stars-timezone">
                  Times in {timeZoneLabel}
                </p>
                {fetchedAt ? (
                  <p className="mb-caption">
                    Updated {formatClock(fetchedAt, displayTimeZone)} {timeZoneShort}
                  </p>
                ) : null}
              </div>
            </div>

            {!result && !forecastError ? (
              <div className="py-8" role="status" aria-live="polite">
                <p className="mb-h2 text-[var(--mb-ink)]">Checking tonight&apos;s sky</p>
                <p className="mb-body mt-2">Fetching hourly cloud cover from Open-Meteo.</p>
              </div>
            ) : forecastError ? (
              <div className="py-6" role="alert">
                <p className="mb-h2 text-[var(--mb-ink)]">Forecast unavailable</p>
                <p className="mb-body mt-2">{forecastError}</p>
                <div className="mt-5">
                  <button
                    type="button"
                    onClick={() => void fetchForecast(location.lat, location.lon)}
                    className="mb-btn-primary"
                  >
                    Try again
                  </button>
                </div>
              </div>
            ) : result ? (
              <div className="pt-6">
                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                  <p className="mb-h1 text-[var(--mb-ink)]" data-testid="stars-verdict">
                    {result.headline}
                  </p>
                  {result.score !== null ? (
                    <p className="mb-num mb-num-lg" data-testid="stars-score">
                      {result.score} / 100
                    </p>
                  ) : null}
                </div>

                <p className="mb-prose mt-4">{result.summary}</p>

                <div
                  className="mt-5 border-t border-[var(--mb-line)] pt-4"
                  data-testid="stars-best-window"
                >
                  {result.isTooLight ? (
                    <>
                      <p className="mb-kicker-muted">Best 2-hour window</p>
                      <p className="mb-step-title mt-1">No dark window tonight</p>
                      <p className="mb-caption mt-1">
                        The sun stays above -12 degrees all night at this latitude.
                      </p>
                    </>
                  ) : !result.forecastComplete ? (
                    <>
                      <p className="mb-kicker-muted">Best 2-hour window</p>
                      <p className="mb-caption mt-1">
                        Needs cloud data for every dark hour tonight.
                      </p>
                    </>
                  ) : result.bestWindow ? (
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                      <div>
                        <p className="mb-kicker-muted">
                          {result.cloudOverride
                            ? "Least cloudy 2-hour window"
                            : result.bestWindow.durationMinutes >= 120
                              ? "Best 2-hour window"
                              : "Best dark window"}
                        </p>
                        <p className="mb-h3 mt-1 text-[var(--mb-ink)]">
                          {formatClock(new Date(result.bestWindow.startMs), displayTimeZone)} to{" "}
                          {formatClock(new Date(result.bestWindow.endMs), displayTimeZone)}
                        </p>
                      </div>
                      <div className="sm:text-right">
                        <p className="mb-fact-value">
                          {result.bestWindow.score} / 100 in this window
                        </p>
                        <p className="mb-caption">
                          {result.bestWindow.avgTotalCloud}% cloud -{" "}
                          {result.bestWindow.moonAboveHorizon ? "moon up" : "moon below horizon"}
                        </p>
                      </div>
                    </div>
                  ) : result.hourly.length > 0 ? (
                    <>
                      <p className="mb-kicker-muted">Best 2-hour window</p>
                      <p className="mb-step-title mt-1">No window left tonight</p>
                      <p className="mb-caption mt-1">
                        Every dark hour in tonight&apos;s forecast has already started.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mb-kicker-muted">Best 2-hour window</p>
                      <p className="mb-caption mt-1">
                        Waiting for hourly cloud points inside tonight&apos;s dark window.
                      </p>
                    </>
                  )}
                </div>

                {result.twilight.darkStart && result.twilight.darkEnd && !result.isTooLight ? (
                  <p className="mb-caption mt-4">
                    Darkest hours tonight:{" "}
                    {formatClock(result.twilight.darkStart, displayTimeZone)} to{" "}
                    {formatClock(result.twilight.darkEnd, displayTimeZone)} {timeZoneShort} (
                    {formatDarkDuration(result.twilight.darkHours)}).
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="mb-panel">
            <h2 className="mb-h3 text-[var(--mb-ink)]">Score breakdown</h2>
            <p className="mb-caption mt-1">
              70+ Yes, 45 to 69 Maybe, under 45 No. Cloud above 80% all night is always No.
            </p>

            <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="mb-step-title">Cloud cover</dt>
                <dd className="mb-fact-value">
                  {result && isScored ? `${result.breakdown.cloud} / 50` : "- / 50"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="mb-step-title">Moon</dt>
                <dd className="mb-fact-value">
                  {result && isScored ? `${result.breakdown.moon} / 20` : "- / 20"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="mb-step-title">Light pollution</dt>
                <dd className="mb-fact-value">
                  {result ? `${result.breakdown.lightPollution} / 20` : "- / 20"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="mb-step-title">Length of darkness</dt>
                <dd className="mb-fact-value">
                  {result && !result.isTooLight ? `${result.breakdown.darkness} / 10` : "0 / 10"}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="location-controls-heading"
        className="border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="location-controls-heading" className="mb-h2 text-[var(--mb-ink)]">
            Location and sky type
          </h2>

          <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-12">
            <div>
              <h3 className="mb-h3 text-[var(--mb-ink)]">Where you are watching from</h3>
              <p className="mb-prose mt-2">
                Use your device location or search for a town. Your choice stays saved on this
                device.
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleUseBrowserLocation}
                  disabled={geoLoading}
                  className="mb-btn-primary w-full sm:w-auto"
                >
                  {geoLoading ? "Finding location..." : "Use my location"}
                </button>
              </div>

              {geoError ? (
                <p className="mb-field-error" role="alert">
                  {geoError}
                </p>
              ) : null}

              <form onSubmit={handlePlaceSearch} className="mt-6">
                <label htmlFor="stars-place-search" className="mb-label">
                  Search for a place
                </label>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                  <input
                    id="stars-place-search"
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Belfast, Omagh, Newcastle..."
                    className="mb-input min-h-[44px] w-full flex-1 rounded-[var(--mb-radius)] border border-[var(--mb-line-strong)] px-3.5 py-2.5 text-sm text-[var(--mb-ink)] placeholder:text-[var(--mb-tertiary)]"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="mb-btn-secondary w-full shrink-0 sm:w-auto"
                  >
                    {searching ? "Searching..." : "Search"}
                  </button>
                </div>
                {searchError ? (
                  <p className="mb-field-error" role="alert">
                    {searchError}
                  </p>
                ) : null}
              </form>

              {suggestions.length > 0 ? (
                <ul
                  aria-label="Matching places"
                  className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]"
                >
                  {suggestions.map((place) => (
                    <li key={place.id}>
                      <button
                        type="button"
                        onClick={() => handlePickSuggestion(place)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:text-[var(--mb-link)]"
                      >
                        <span>
                          <span className="mb-step-title block">{place.name}</span>
                          {place.region ? (
                            <span className="mb-caption block">{place.region}</span>
                          ) : null}
                        </span>
                        <span className="mb-caption shrink-0">Select</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-6">
                <p className="mb-kicker-muted">Quick picks</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {QUICK_LOCATIONS.map((preset) => {
                    const active =
                      preset.name === location.name &&
                      Math.abs(preset.lat - location.lat) < 0.001 &&
                      Math.abs(preset.lon - location.lon) < 0.001;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => handlePickLocation(preset)}
                        aria-pressed={active}
                        className={
                          active
                            ? "min-h-[44px] rounded-[var(--mb-radius)] border border-[var(--mb-accent)] bg-[var(--mb-accent-subtle)] px-3.5 py-2 text-sm font-bold text-[var(--mb-ink)] transition-colors"
                            : "mb-btn-secondary"
                        }
                      >
                        {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-h3 text-[var(--mb-ink)]">Light pollution</h3>
              <p className="mb-prose mt-2">
                Pick the option that best matches where you are standing. This fallback stays in
                place until the Falchi light-pollution atlas data request is granted.
              </p>

              <fieldset className="mt-5">
                <legend className="sr-only">Sky light pollution type</legend>
                <div className="divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                  {LIGHT_POLLUTION_OPTIONS.map((option) => {
                    const selected = location.lightPollution === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleLightPollutionChange(option.value)}
                        aria-pressed={selected}
                        className={
                          selected
                            ? "flex min-h-[52px] w-full items-center justify-between gap-4 bg-[var(--mb-raised)] px-3.5 py-3 text-left transition-colors"
                            : "flex min-h-[52px] w-full items-center justify-between gap-4 px-3.5 py-3 text-left transition-colors hover:bg-[var(--mb-raised)]"
                        }
                      >
                        <span className="min-w-0">
                          <span className="mb-step-title block">
                            {option.label}
                            {selected ? " (selected)" : ""}
                          </span>
                          <span className="mb-caption block">{option.hint}</span>
                        </span>
                        <span className="mb-fact-value shrink-0">{option.points} / 20</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          </div>
        </div>
      </section>

      {result ? (
        <section aria-labelledby="moon-twilight-heading" className="border-t border-[var(--mb-line)]">
          <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
            <h2 id="moon-twilight-heading" className="mb-h2 text-[var(--mb-ink)]">
              Twilight and moon tonight
            </h2>

            <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-12">
              <div>
                <h3 className="mb-h3 text-[var(--mb-ink)]">Darkness window</h3>
                <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Sunset</dt>
                    <dd className="mb-fact-value">
                      {formatClock(result.twilight.sunset, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Dark hours start (sun -12 deg)</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight
                        ? "Never reaches -12 deg"
                        : formatClock(result.twilight.darkStart, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Dark hours end (sun -12 deg)</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight
                        ? "Never reaches -12 deg"
                        : formatClock(result.twilight.darkEnd, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Sunrise</dt>
                    <dd className="mb-fact-value">
                      {formatClock(result.twilight.sunrise, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Length of darkness</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight
                        ? "Too light"
                        : formatDarkDuration(result.twilight.darkHours)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Lowest sun angle</dt>
                    <dd className="mb-fact-value">
                      {result.twilight.minSunAltitudeDeg.toFixed(1)} deg
                    </dd>
                  </div>
                </dl>
              </div>

              <div>
                <h3 className="mb-h3 text-[var(--mb-ink)]">Moon</h3>
                <dl className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Phase</dt>
                    <dd className="mb-fact-value">{result.moon.phaseName}</dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Illumination</dt>
                    <dd className="mb-fact-value">{result.moon.illuminationPercent}%</dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Moonrise</dt>
                    <dd className="mb-fact-value">
                      {result.moon.alwaysUp
                        ? "Up all night"
                        : result.moon.alwaysDown
                          ? "Below horizon"
                          : formatClock(result.moon.rise, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Moonset</dt>
                    <dd className="mb-fact-value">
                      {result.moon.alwaysUp
                        ? "Up all night"
                        : result.moon.alwaysDown
                          ? "Below horizon"
                          : formatClock(result.moon.set, displayTimeZone)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Moon score tonight</dt>
                    <dd className="mb-fact-value">
                      {isScored ? `${result.breakdown.moon} / 20` : "Not scored"}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby="iss-passes-heading"
        className="border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
        data-testid="stars-iss-section"
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="iss-passes-heading" className="mb-h2 text-[var(--mb-ink)]">
            ISS passes in the next 24 hours
          </h2>
          <p className="mb-prose mt-2">
            Only passes while the sky at {location.name} is dark and the space station is sunlit
            above 10 degrees count. Propagated on your device from daily-cached orbital data.
          </p>

          {loadingIss && !issTle ? (
            <p className="mb-body mt-6" role="status" aria-live="polite">
              Checking visible ISS passes for {location.name}.
            </p>
          ) : issError ? (
            <div className="mt-6" role="alert">
              <p className="mb-body">{issError}</p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => void fetchIssTle(true)}
                  className="mb-btn-secondary"
                >
                  Try again
                </button>
              </div>
            </div>
          ) : issPasses.length === 0 ? (
            <div className="mt-6 border-y border-[var(--mb-line)] py-5">
              <p className="mb-step-title">No visible ISS passes in the next 24 hours</p>
              <p className="mb-prose mt-1">
                Over the next 24 hours the station only crosses {location.name} in daylight or
                inside Earth&apos;s shadow.
              </p>
            </div>
          ) : (
            <div className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
              <div className="hidden grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1fr)] gap-4 py-3 sm:grid">
                <span className="mb-kicker-muted">Start time</span>
                <span className="mb-kicker-muted">Max height</span>
                <span className="mb-kicker-muted sm:text-right">Direction</span>
              </div>
              {issPasses.map((pass) => (
                <div
                  key={pass.startTimeIso}
                  className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1fr)] sm:items-baseline sm:gap-4"
                  data-testid="stars-iss-pass-row"
                >
                  <div>
                    <p className="mb-fact-value">
                      {formatPassDayAndClock(
                        new Date(pass.startTimeMs),
                        new Date(nowMs ?? pass.startTimeMs),
                        displayTimeZone,
                      )}
                    </p>
                    <p className="mb-caption">
                      Visible for {formatPassDuration(pass.durationSeconds)} (ends{" "}
                      {formatClock(new Date(pass.endTimeMs), displayTimeZone)})
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:contents">
                    <div>
                      <p className="mb-caption sm:hidden">Max height</p>
                      <p className="mb-fact-value">{pass.maxElevationDeg} deg</p>
                      <p className="mb-caption">
                        Peak at {formatClock(new Date(pass.maxTimeMs), displayTimeZone)}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="mb-caption sm:hidden">Direction</p>
                      <p className="mb-fact-value">{pass.directionSummary}</p>
                      <p className="mb-caption">Highest in {pass.maxDirection}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {issTle ? (
            <p className="mb-caption mt-4">
              Orbital elements cached once a day (
              {issTle.source === "celestrak"
                ? "CelesTrak GP/TLE"
                : "ARISS NORAD TLE mirror fallback"}
              , refreshed {formatClock(new Date(issTle.fetchedAtIso), displayTimeZone)}{" "}
              {timeZoneShort}).
            </p>
          ) : null}
        </div>
      </section>

      <section
        aria-labelledby="constellations-heading"
        className="border-t border-[var(--mb-line)]"
        data-testid="stars-constellations-section"
        data-night-start={constellationsTonight?.windowStartIso ?? ""}
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="constellations-heading" className="mb-h2 text-[var(--mb-ink)]">
            What to look for tonight
          </h2>
          {!constellationsTonight ? (
            <p className="mb-body mt-6" role="status" aria-live="polite">
              Calculating constellations visible from {location.name}.
            </p>
          ) : constellationsTonight.noDarkness ? (
            <p className="mb-prose mt-2">
              The sun stays above the horizon all night at {location.name}, so constellations are
              not visible tonight.
            </p>
          ) : constellationsTonight.isTwilightFallback &&
            constellationsTonight.windowStartMs !== null &&
            constellationsTonight.windowEndMs !== null ? (
            <p className="mb-prose mt-2" data-testid="stars-constellations-window">
              Midsummer twilight at {location.name} (
              {formatClock(new Date(constellationsTonight.windowStartMs), displayTimeZone)} to{" "}
              {formatClock(new Date(constellationsTonight.windowEndMs), displayTimeZone)}{" "}
              {timeZoneShort}). Only brighter constellations stand out while the sun stays above
              -12 degrees.
            </p>
          ) : constellationsTonight.windowStartMs !== null &&
            constellationsTonight.windowEndMs !== null ? (
            <p className="mb-prose mt-2" data-testid="stars-constellations-window">
              Named constellations visible from {location.name} between{" "}
              {formatClock(new Date(constellationsTonight.windowStartMs), displayTimeZone)} and{" "}
              {formatClock(new Date(constellationsTonight.windowEndMs), displayTimeZone)}{" "}
              {timeZoneShort}. Best time is when each reaches its highest point during
              tonight&apos;s dark hours.
            </p>
          ) : null}

          {!constellationsTonight ? null : displayedConstellations.length === 0 ? (
            <div className="mt-6 border-y border-[var(--mb-line)] py-5">
              <p className="mb-step-title">No constellations visible tonight</p>
              <p className="mb-prose mt-1">
                Check back once the sun drops below the horizon at this latitude.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                <div className="hidden grid-cols-[minmax(0,1.35fr)_9rem_minmax(0,1fr)] gap-4 py-3 sm:grid">
                  <span className="mb-kicker-muted">Constellation</span>
                  <span className="mb-kicker-muted">Direction</span>
                  <span className="mb-kicker-muted sm:text-right">Best time</span>
                </div>
                {displayedConstellations.map((item) => (
                  <div
                    key={item.id}
                    className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1.35fr)_9rem_minmax(0,1fr)] sm:items-baseline sm:gap-4"
                    data-testid="stars-constellation-row"
                  >
                    <div>
                      <p className="mb-fact-value">{item.name}</p>
                      <p className="mb-caption">
                        {item.commonName !== item.name ? `${item.commonName} - ` : ""}
                        Brightest star: {item.brightestStarName} (mag{" "}
                        {item.brightestStarMag.toFixed(1)})
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-4 sm:contents">
                      <div>
                        <p className="mb-caption sm:hidden">Direction</p>
                        <p className="mb-fact-value">{item.directionLabel}</p>
                        <p className="mb-caption">
                          {item.directionLabel === "Overhead"
                            ? `${item.maxAltitudeDeg} deg high (${item.direction})`
                            : `${item.maxAltitudeDeg} deg high`}
                        </p>
                      </div>
                      <div className="sm:text-right">
                        <p className="mb-caption sm:hidden">Best time</p>
                        <p className="mb-fact-value">
                          {formatClock(new Date(item.bestTimeMs), displayTimeZone)}
                        </p>
                        <p className="mb-caption">
                          {item.aboveHorizonAllNight
                            ? "Up all dark window"
                            : `Visible ${formatClock(new Date(item.visibleFromMs), displayTimeZone)} to ${formatClock(new Date(item.visibleUntilMs), displayTimeZone)}`}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {constellationsTonight.allVisible.length > constellationsTonight.highlights.length ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setShowAllConstellations((prev) => !prev)}
                    aria-expanded={showAllConstellations}
                    className="mb-btn-secondary w-full sm:w-auto"
                    data-testid="stars-constellations-toggle"
                  >
                    {showAllConstellations
                      ? `Show top ${constellationsTonight.highlights.length} constellations`
                      : `Show all ${constellationsTonight.allVisible.length} visible constellations`}
                  </button>
                  <p className="mb-caption">
                    Showing {displayedConstellations.length} of{" "}
                    {constellationsTonight.allVisible.length} IAU constellations rising above 15
                    degrees tonight.
                  </p>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section
        aria-labelledby="planets-tonight-heading"
        className="border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
        data-testid="stars-planets-section"
        data-night-start={planetsTonight?.windowStartIso ?? ""}
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="planets-tonight-heading" className="mb-h2 text-[var(--mb-ink)]">
            Planets tonight
          </h2>
          {!planetsTonight ? (
            <p className="mb-body mt-6" role="status" aria-live="polite">
              Calculating planets visible from {location.name}.
            </p>
          ) : (
            <>
              {planetsTonight.noDarkness ? (
                <p className="mb-prose mt-2" data-testid="stars-planets-window">
                  The sun stays above the horizon all night at {location.name}, so planets are lost
                  in daylight tonight. Times in {timeZoneLabel}.
                </p>
              ) : planetsTonight.isTwilightFallback ? (
                <p className="mb-prose mt-2" data-testid="stars-planets-window">
                  Midsummer twilight at {location.name}. Bright naked-eye planets can still stand
                  out while fainter outer planets are washed out by the bright sky. Calculated
                  locally on your device. Times in {timeZoneLabel}.
                </p>
              ) : (
                <p className="mb-prose mt-2" data-testid="stars-planets-window">
                  Which solar system planets are visible from {location.name} tonight, with rise and
                  set times, compass direction and apparent brightness calculated locally on your
                  device. Lower magnitudes are brighter. Times in {timeZoneLabel}.
                </p>
              )}

              {planetsTonight.bestPlanet ? (
                <div
                  className="mt-6 border border-[var(--mb-line-strong)] bg-[var(--mb-base)] p-5 sm:p-6"
                  data-testid="stars-best-planet"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="mb-kicker-muted">Best planet tonight</p>
                      <h3 className="mb-h3 mt-1 text-[var(--mb-ink)]">
                        {planetsTonight.bestPlanet.planetName}
                      </h3>
                      <p className="mb-prose mt-2">
                        {planetsTonight.bestPlanet.brightnessLabel} (mag{" "}
                        {formatMagnitude(planetsTonight.bestPlanet.magnitude)}).{" "}
                        {planetsTonight.bestPlanet.visibilityLabel} from {location.name}, reaching{" "}
                        {planetsTonight.bestPlanet.directionLabel === "Overhead"
                          ? `${planetsTonight.bestPlanet.maxAltitudeDeg} deg near overhead`
                          : `${planetsTonight.bestPlanet.maxAltitudeDeg} deg ${planetsTonight.bestPlanet.direction}`}{" "}
                        around{" "}
                        {formatClock(
                          new Date(planetsTonight.bestPlanet.bestTimeMs),
                          displayTimeZone,
                        )}
                        {timeZoneShort ? ` ${timeZoneShort}` : ""}.
                      </p>
                    </div>
                    <div className="shrink-0 sm:text-right">
                      <p className="mb-num mb-num-lg">
                        mag {formatMagnitude(planetsTonight.bestPlanet.magnitude)}
                      </p>
                      <p className="mb-caption">
                        {planetsTonight.bestPlanet.riseTimeMs !== null
                          ? `Rises ${formatClock(new Date(planetsTonight.bestPlanet.riseTimeMs), displayTimeZone)}${planetsTonight.bestPlanet.riseDirection ? ` ${planetsTonight.bestPlanet.riseDirection}` : ""}`
                          : "Up all night"}
                        {planetsTonight.bestPlanet.setTimeMs !== null
                          ? ` - sets ${formatClock(new Date(planetsTonight.bestPlanet.setTimeMs), displayTimeZone)}`
                          : ""}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {planetsTonight.visible.length === 0 ? (
                <div className="mt-6 border-y border-[var(--mb-line)] py-5">
                  <p className="mb-step-title">No planets visible tonight</p>
                  <p className="mb-prose mt-1">
                    {planetsTonight.noDarkness
                      ? `The sun does not set at ${location.name} tonight.`
                      : "Every planet is either below the horizon or too close to the sun during dark hours."}
                  </p>
                </div>
              ) : (
                <div className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                  <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)] gap-4 py-3 md:grid">
                    <span className="mb-kicker-muted">Planet</span>
                    <span className="mb-kicker-muted">Rise and set</span>
                    <span className="mb-kicker-muted">Direction and height</span>
                    <span className="mb-kicker-muted md:text-right">Brightness</span>
                  </div>
                  {planetsTonight.visible.map((planet) => (
                    <div
                      key={planet.id}
                      className="grid gap-3 py-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)] md:items-baseline md:gap-4"
                      data-testid="stars-planet-row"
                    >
                      <div>
                        <p className="mb-fact-value">
                          {planet.name}
                          {planetsTonight.bestPlanet?.planetId === planet.id
                            ? " (best tonight)"
                            : ""}
                        </p>
                        <p className="mb-caption">
                          {planet.visibilityLabel}
                          {planet.viewingEquipment === "binoculars"
                            ? " - Binoculars or telescope"
                            : ""}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-4 md:contents">
                        <div>
                          <p className="mb-caption md:hidden">Rise and set</p>
                          {planet.alwaysUp ? (
                            <p className="mb-fact-value">Up all night</p>
                          ) : (
                            <>
                              <p className="mb-fact-value">
                                Rise{" "}
                                {planet.riseTimeMs !== null
                                  ? `${formatClock(new Date(planet.riseTimeMs), displayTimeZone)}${planet.riseDirection ? ` ${planet.riseDirection}` : ""}`
                                  : "-"}
                              </p>
                              <p className="mb-caption">
                                Set{" "}
                                {planet.setTimeMs !== null
                                  ? `${formatClock(new Date(planet.setTimeMs), displayTimeZone)}${planet.setDirection ? ` ${planet.setDirection}` : ""}`
                                  : "-"}
                              </p>
                            </>
                          )}
                        </div>
                        <div>
                          <p className="mb-caption md:hidden">Direction and height</p>
                          <p className="mb-fact-value">
                            {planet.directionLabel} - {planet.maxAltitudeDeg} deg
                          </p>
                          <p className="mb-caption">
                            {planet.bestTimeMs !== null
                              ? `Best at ${formatClock(new Date(planet.bestTimeMs), displayTimeZone)}`
                              : "Low on horizon"}
                          </p>
                        </div>
                      </div>
                      <div className="md:text-right">
                        <p className="mb-caption md:hidden">Brightness</p>
                        <p className="mb-fact-value">mag {formatMagnitude(planet.magnitude)}</p>
                        <p className="mb-caption">{planet.brightnessLabel}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {planetsTonight.notVisible.length > 0 ? (
                <div className="mt-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => setShowHiddenPlanets((prev) => !prev)}
                      aria-expanded={showHiddenPlanets}
                      className="mb-btn-secondary w-full sm:w-auto"
                      data-testid="stars-planets-not-visible-toggle"
                    >
                      {showHiddenPlanets
                        ? "Hide planets not visible tonight"
                        : `Show ${planetsTonight.notVisible.length} ${planetsTonight.notVisible.length === 1 ? "planet" : "planets"} not visible tonight`}
                    </button>
                    <p className="mb-caption">
                      Not visible tonight:{" "}
                      {planetsTonight.notVisible.map((planet) => planet.name).join(", ")}.
                    </p>
                  </div>

                  {showHiddenPlanets ? (
                    <div className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                      {planetsTonight.notVisible.map((planet) => (
                        <div
                          key={planet.id}
                          className="grid gap-2 py-3.5 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-4"
                          data-testid="stars-planet-hidden-row"
                        >
                          <p className="mb-step-title">{planet.name}</p>
                          <p className="mb-caption">
                            {planet.notVisibleReason ?? "Not visible tonight"}
                          </p>
                          <p className="mb-caption sm:text-right">
                            {planet.riseTimeMs !== null
                              ? `Rises ${formatClock(new Date(planet.riseTimeMs), displayTimeZone)}`
                              : "Does not rise"}
                            {planet.setTimeMs !== null
                              ? ` - sets ${formatClock(new Date(planet.setTimeMs), displayTimeZone)}`
                              : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section
        aria-labelledby="meteor-showers-heading"
        className="border-t border-[var(--mb-line)]"
        data-testid="stars-meteor-showers-section"
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="meteor-showers-heading" className="mb-h2 text-[var(--mb-ink)]">
            Upcoming meteor showers
          </h2>
          <p className="mb-prose mt-2">
            Verified peak dates from the International Meteor Organization (IMO) calendar, paired
            with moonlight interference and radiant height for {location.name}. Past showers are
            hidden automatically. ZHR is the zenithal hourly rate under ideal dark skies.
          </p>

          {meteorShowers === null ? (
            <p className="mb-body mt-6" role="status" aria-live="polite">
              Checking upcoming meteor showers for {location.name}.
            </p>
          ) : meteorShowers.calendarExpired || displayedShowers.length === 0 ? (
            <div className="mt-6 border-y border-[var(--mb-line)] py-5">
              <p className="mb-step-title">No verified upcoming showers in the loaded calendar</p>
              <p className="mb-prose mt-1">
                This page holds verified IMO peak dates for{" "}
                {meteorShowers.verifiedYears.join(" and ")}. Check{" "}
                <a
                  href="https://www.imo.net"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  imo.net
                </a>{" "}
                for newer predictions.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                <div className="hidden grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1fr)] gap-4 py-3 md:grid">
                  <span className="mb-kicker-muted">Shower</span>
                  <span className="mb-kicker-muted">Peak date</span>
                  <span className="mb-kicker-muted">Expected rate</span>
                  <span className="mb-kicker-muted md:text-right">Moon interference</span>
                </div>

                {displayedShowers.map((shower) => {
                  const moonSetMs = shower.moonInterference.moonSetIso
                    ? Date.parse(shower.moonInterference.moonSetIso)
                    : null;
                  const moonRiseMs = shower.moonInterference.moonRiseIso
                    ? Date.parse(shower.moonInterference.moonRiseIso)
                    : null;
                  const moonSetInDark =
                    moonSetMs !== null &&
                    moonSetMs > shower.bestNightStartMs &&
                    moonSetMs < shower.bestNightDarkEndMs;
                  const moonRiseInDark =
                    moonRiseMs !== null &&
                    moonRiseMs > shower.bestNightStartMs &&
                    moonRiseMs < shower.bestNightDarkEndMs;

                  return (
                    <article
                      key={`${shower.id}-${shower.peakYear}`}
                      className="py-5"
                      data-testid="stars-meteor-shower-row"
                    >
                      <div className="grid gap-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1fr)] md:items-baseline md:gap-4">
                        <div>
                          <p className="mb-fact-value">{shower.name}</p>
                          <p className="mb-caption">
                            {shower.iauCode} -{" "}
                            {shower.isActiveTonight && !shower.isPeakTonight
                              ? `Active now - ${formatDaysUntilPeak(
                                  shower.daysUntilPeak,
                                  false,
                                  shower.peakUtcIso,
                                  shower.bestNightStartMs,
                                )}`
                              : formatDaysUntilPeak(
                                  shower.daysUntilPeak,
                                  shower.isPeakTonight,
                                  shower.peakUtcIso,
                                  shower.bestNightStartMs,
                                )}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-4 md:contents">
                          <div>
                            <p className="mb-caption md:hidden">Peak date</p>
                            <p className="mb-fact-value">
                              {formatShortUtcDate(shower.peakDate, true)}
                            </p>
                            <p className="mb-caption">
                              {shower.peakTimeLabel ? shower.peakTimeLabel : "Broad peak"}
                            </p>
                          </div>

                          <div>
                            <p className="mb-caption md:hidden">Expected rate</p>
                            <p className="mb-fact-value">ZHR {shower.zhrLabel} / hr</p>
                            <p className="mb-caption">{shower.velocityKmSec} km/s</p>
                          </div>
                        </div>

                        <div className="md:text-right">
                          <p className="mb-caption md:hidden">Moon interference</p>
                          <p className="mb-fact-value">{shower.moonInterference.label}</p>
                          <p className="mb-caption">
                            {shower.moonInterference.phaseName} (
                            {shower.moonInterference.illuminationPercent}% lit)
                            {moonSetInDark && moonSetMs !== null
                              ? ` - sets ${formatClock(new Date(moonSetMs), displayTimeZone)}`
                              : moonRiseInDark && moonRiseMs !== null
                                ? ` - rises ${formatClock(new Date(moonRiseMs), displayTimeZone)}`
                                : ""}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 space-y-1">
                        <p className="mb-body text-[var(--mb-ink)]">
                          <span className="font-bold">Best night:</span> {shower.bestNightCall}
                        </p>
                        <p className="mb-caption">
                          Radiant: {shower.radiantConstellation} ({shower.radiantRaLabel},{" "}
                          {shower.radiantDecLabel}) -{" "}
                          {shower.radiantRises
                            ? `up to ${shower.maxRadiantAltitudeDeg} deg ${shower.bestRadiantDirection} from ${location.name}`
                            : `stays below the horizon from ${location.name}`}{" "}
                          - Active {formatMmDd(shower.activityStart)} to{" "}
                          {formatMmDd(shower.activityEnd)}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>

              {liveShowers.length > INITIAL_SHOWER_COUNT ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setShowAllShowers((prev) => !prev)}
                    aria-expanded={showAllShowers}
                    className="mb-btn-secondary w-full sm:w-auto"
                    data-testid="stars-meteor-showers-toggle"
                  >
                    {showAllShowers
                      ? `Show next ${INITIAL_SHOWER_COUNT} upcoming showers`
                      : `Show all ${liveShowers.length} upcoming showers`}
                  </button>
                  <p className="mb-caption">
                    Showing {displayedShowers.length} of {liveShowers.length} verified
                    upcoming showers ({meteorShowers.verifiedYears.join(" and ")} IMO calendar).
                  </p>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      {calendarReady && calendarReferenceDate ? (
        <DarkSkyCalendar
          lat={location.lat}
          lon={location.lon}
          locationName={location.name}
          lightPollution={location.lightPollution}
          forecast={forecast}
          referenceDate={calendarReferenceDate}
        />
      ) : null}

      {result ? (
        <section
          aria-labelledby="hourly-cloud-heading"
          className="border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
        >
          <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
            <h2 id="hourly-cloud-heading" className="mb-h2 text-[var(--mb-ink)]">
              Hourly cloud cover
            </h2>
            <p className="mb-prose mt-2">
              Only the darkest hours (sun 12 degrees or more below the horizon) count toward
              tonight&apos;s score. Low cloud blocks the sky completely; thin high cloud lets
              brighter stars through.
            </p>

            {result.isTooLight ? (
              <p className="mb-body mt-6">
                No hours reach -12 degrees tonight at this latitude, so hourly scoring is paused for
                midsummer.
              </p>
            ) : result.hourly.length === 0 ? (
              <p className="mb-body mt-6">
                No hourly forecast points overlapped tonight&apos;s dark window.
              </p>
            ) : (
              <div className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
                <div className="hidden grid-cols-[5.5rem_5rem_minmax(0,1fr)_5.5rem_5rem] gap-4 py-3 sm:grid">
                  <span className="mb-kicker-muted">Time</span>
                  <span className="mb-kicker-muted">Total</span>
                  <span className="mb-kicker-muted">Low / mid / high</span>
                  <span className="mb-kicker-muted">Moon</span>
                  <span className="mb-kicker-muted text-right">Score</span>
                </div>
                {result.hourly.map((hour) => {
                  const inBestWindow = bestWindowHourSet.has(hour.timeIso);
                  return (
                    <div
                      key={hour.timeIso}
                      className={
                        inBestWindow
                          ? "grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-baseline gap-x-3 gap-y-1 bg-[var(--mb-raised)] px-2 py-3.5 sm:grid-cols-[5.5rem_5rem_minmax(0,1fr)_5.5rem_5rem] sm:gap-4"
                          : "grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-baseline gap-x-3 gap-y-1 px-2 py-3.5 sm:grid-cols-[5.5rem_5rem_minmax(0,1fr)_5.5rem_5rem] sm:gap-4"
                      }
                    >
                      <span className="mb-fact-value">
                        {formatClock(new Date(hour.timestampMs), displayTimeZone)}
                      </span>
                      <span className="mb-fact-value hidden sm:inline">{hour.cloudTotal}%</span>
                      <span className="mb-caption sm:text-sm sm:text-[var(--mb-muted)]">
                        <span className="font-bold text-[var(--mb-ink)] sm:hidden">
                          {hour.cloudTotal}% total -{" "}
                        </span>
                        Low {hour.cloudLow}%, mid {hour.cloudMid}%, high {hour.cloudHigh}%
                        {inBestWindow ? " (best window)" : ""}
                      </span>
                      <span className="mb-caption hidden sm:inline">
                        {hour.moonAboveHorizon ? "Up" : "Below"}
                      </span>
                      <span className="mb-fact-value text-right">{hour.hourScore} / 100</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby="dark-sites-heading"
        className="border-t border-[var(--mb-line)]"
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="dark-sites-heading" className="mb-h2 text-[var(--mb-ink)]">
            Dark sky sites
          </h2>
          <p className="mb-prose mt-2">
            If your sky is bright with town or city glare, heading to a darker site adds up to 16
            points on the score.
          </p>

          <div className="mt-6 space-y-4">
            {darkSites.map((site) => {
              const osmUrl = `https://www.openstreetmap.org/?mlat=${site.lat}&mlon=${site.lon}#map=13/${site.lat}/${site.lon}`;
              return (
                <article
                  key={site.id}
                  className="border border-[var(--mb-line)] bg-[var(--mb-surface)] p-5 sm:p-8"
                  data-testid={`dark-site-${site.id}`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <h3 className="mb-h3 text-[var(--mb-ink)]">{site.name}</h3>
                      <p className="mb-caption mt-1">
                        {site.region} - {site.lat.toFixed(5)}, {site.lon.toFixed(5)}
                      </p>
                      <p className="mb-prose mt-3">{site.note}</p>
                    </div>
                    <div className="shrink-0 lg:text-right">
                      <p className="mb-num mb-num-lg">{Math.round(site.distanceMiles)} mi</p>
                      <p className="mb-caption">
                        {Math.round(site.distanceKm)} km from {location.name}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-[var(--mb-line)] pt-4">
                    <button
                      type="button"
                      onClick={() =>
                        handlePickLocation({
                          name: site.name,
                          region: site.region,
                          lat: site.lat,
                          lon: site.lon,
                          lightPollution: "dark_site",
                          timeZone: site.timeZone,
                        })
                      }
                      className="mb-btn-secondary w-full sm:w-auto"
                    >
                      Check sky at {site.name}
                    </button>
                    <a
                      href={osmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mb-text-link"
                    >
                      View on OpenStreetMap
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="data-sources-heading"
        className="border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
      >
        <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
          <h2 id="data-sources-heading" className="mb-h2 text-[var(--mb-ink)]">
            Data from
          </h2>
          <p className="mb-prose mt-2">
            Free sources only. Cloud and place lookups run straight from your browser; sun, moon,
            ISS passes, constellations, planet positions, meteor shower moon interference and the dark-sky
            calendar are calculated on your device.
          </p>

          <dl className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://open-meteo.com/en/docs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  Open-Meteo Forecast API
                </a>
              </dt>
              <dd className="mb-prose">
                Hourly total, low, mid and high cloud cover fetched directly from the browser.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://open-meteo.com/en/docs/geocoding-api"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  Open-Meteo Geocoding API
                </a>
              </dt>
              <dd className="mb-prose">Manual town and city search fallback.</dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://celestrak.org/NORAD/elements/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  CelesTrak GP/TLE
                </a>
              </dt>
              <dd className="mb-prose">
                Primary ISS orbital elements (NORAD 25544), refreshed once a day and cached.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://live.ariss.org/iss.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  ARISS NORAD TLE
                </a>
              </dt>
              <dd className="mb-prose">
                Fallback ISS orbital elements mirror used only if CelesTrak is temporarily
                unavailable.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://github.com/shashwatak/satellite-js"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  satellite.js
                </a>
              </dt>
              <dd className="mb-prose">
                SGP4 orbital propagation and Earth-shadow sunlight check calculated locally on your
                device.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://github.com/mourner/suncalc"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  SunCalc
                </a>
              </dt>
              <dd className="mb-prose">
                Sun altitude, nautical twilight (-12 degrees), moon phase, moonrise and moonset
                calculated locally on your device.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://github.com/ofrohn/d3-celestial"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  d3-celestial (IAU / Hipparcos)
                </a>
              </dt>
              <dd className="mb-prose">
                Verified J2000 coordinates for all 88 IAU constellations and Hipparcos brightest
                star magnitudes (BSD 3-Clause), with tonight&apos;s altitudes and directions
                calculated locally on your device.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://aa.usno.navy.mil/data/api"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  U.S. Naval Observatory (USNO)
                </a>
              </dt>
              <dd className="mb-prose">
                Sidereal time and celestial navigation API used to verify constellation visibility
                and direction calculations in our test fixtures.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://ssd.jpl.nasa.gov/planets/approx_pos.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  NASA/JPL Solar System Dynamics
                </a>
              </dt>
              <dd className="mb-prose">
                Standish and Williams Table 1 Keplerian orbital elements (1800 to 2050 AD) used to
                calculate planet positions, rise/set times and directions locally on your device.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://arxiv.org/abs/1808.01973"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  Mallama and Hilton (2018)
                </a>
              </dt>
              <dd className="mb-prose">
                Computing Apparent Planetary Magnitudes for The Astronomical Almanac
                (arXiv:1808.01973), used for planet visual brightness and Saturn ring tilt
                calculations locally on your device.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://ssd.jpl.nasa.gov/horizons/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  NASA/JPL Horizons System
                </a>
              </dt>
              <dd className="mb-prose">
                Authoritative planetary ephemeris API used to verify Belfast planet rise/set times,
                azimuths and apparent visual magnitudes in our test fixtures.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://www.imo.net"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  International Meteor Organization (IMO)
                </a>
              </dt>
              <dd className="mb-prose">
                Source: International Meteor Organization (IMO) - www.imo.net (IMO Meteor Shower
                Calendars 2026 and 2027, Table 5 Working List of Visual Meteor Showers). Moon
                interference, radiant height and best-night calls are calculated locally on your
                device from IMO peak data and SunCalc.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://open-meteo.com/en/docs/historical-weather-api"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  Open-Meteo Historical Weather API (ERA5)
                </a>
              </dt>
              <dd className="mb-prose">
                Dark-sky calendar cloud averages: hourly ERA5 reanalysis cloud cover for OM Dark Sky Park,
                2016 to 2025, nights 21:00 to 04:00 UTC (CC BY 4.0). A historical average, not a forecast.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://omdarksky.com/whats-on/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  OM Dark Sky Park and Observatory
                </a>
              </dt>
              <dd className="mb-prose">
                Published event dates and times for the dark-sky calendar, copied from the official programme
                and checked by hand. Always check omdarksky.com before you travel.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://aa.usno.navy.mil/data/MoonPhases"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  USNO Phases of the Moon
                </a>
              </dt>
              <dd className="mb-prose">
                2026 and 2027 new moon and full moon times used to check the calendar&apos;s moon phase dates
                in our test fixtures.
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
              <dt className="mb-step-title">
                <a
                  href="https://www.openstreetmap.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  OpenStreetMap
                </a>
              </dt>
              <dd className="mb-prose">
                External map links for dark sky sites. Light pollution uses your selected sky type
                until the Falchi world atlas data request is granted.
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
