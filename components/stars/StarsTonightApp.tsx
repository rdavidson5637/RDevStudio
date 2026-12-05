"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_LOCATION,
  QUICK_LOCATIONS,
  getDarkSitesWithDistance,
} from "@/lib/stars/dark-sites";
import {
  buildForecastUrl,
  buildGeocodingUrl,
  parseGeocodingResponse,
} from "@/lib/stars/open-meteo";
import { LIGHT_POLLUTION_OPTIONS, scoreStargazingNight } from "@/lib/stars/scoring";
import { loadSavedLocation, saveLocation } from "@/lib/stars/storage";
import type {
  LightPollutionLevel,
  OpenMeteoForecastResponse,
  OpenMeteoGeocodingResponse,
  PlaceSuggestion,
  StarLocation,
} from "@/lib/stars/types";

function formatClock(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return "None tonight";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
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

export function StarsTonightApp() {
  const [location, setLocation] = useState<StarLocation>(DEFAULT_LOCATION);
  const [hydrated, setHydrated] = useState(false);

  const [forecast, setForecast] = useState<OpenMeteoForecastResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(true);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);

  // Load saved location on mount (client-only).
  useEffect(() => {
    const saved = loadSavedLocation();
    if (saved) {
      setLocation(saved);
    }
    setHydrated(true);
  }, []);

  // Persist changes once hydrated.
  useEffect(() => {
    if (!hydrated) return;
    saveLocation(location);
  }, [hydrated, location]);

  const fetchForecast = useCallback(async (lat: number, lon: number, signal?: AbortSignal) => {
    setLoadingForecast(true);
    setForecastError(null);
    try {
      const response = await fetch(buildForecastUrl(lat, lon), { signal });
      if (!response.ok) {
        throw new Error(`Open-Meteo returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as OpenMeteoForecastResponse;
      if (!data.hourly || !Array.isArray(data.hourly.time)) {
        throw new Error("Open-Meteo response was missing hourly cloud data.");
      }
      setForecast(data);
      setFetchedAt(new Date());
    } catch (err) {
      if (signal?.aborted) return;
      setForecast(null);
      setForecastError(
        err instanceof Error
          ? `Could not load cloud forecast (${err.message}).`
          : "Could not load cloud forecast right now.",
      );
    } finally {
      if (!signal?.aborted) {
        setLoadingForecast(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();
    void fetchForecast(location.lat, location.lon, controller.signal);
    return () => controller.abort();
  }, [hydrated, location.lat, location.lon, fetchForecast]);

  const result = useMemo(() => {
    if (!forecast) return null;
    return scoreStargazingNight({
      lat: location.lat,
      lon: location.lon,
      lightPollution: location.lightPollution,
      forecast,
      referenceDate: fetchedAt ?? new Date(),
    });
  }, [forecast, location.lat, location.lon, location.lightPollution, fetchedAt]);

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
        }));
        setSuggestions([]);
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
    });
    setSuggestions([]);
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
          Cloud layers from Open-Meteo and sun and moon calculations on your device. Scored over the
          darkest hours while the sun is at least 12 degrees below the horizon.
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
              {fetchedAt ? (
                <p className="mb-caption">Updated {formatClock(fetchedAt)}</p>
              ) : null}
            </div>

            {loadingForecast && !result ? (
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

                {result.twilight.darkStart && result.twilight.darkEnd && !result.isTooLight ? (
                  <p className="mb-caption mt-4">
                    Darkest hours tonight: {formatClock(result.twilight.darkStart)} to{" "}
                    {formatClock(result.twilight.darkEnd)} (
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
                  {result && !result.isTooLight ? `${result.breakdown.cloud} / 50` : "- / 50"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="mb-step-title">Moon</dt>
                <dd className="mb-fact-value">
                  {result && !result.isTooLight ? `${result.breakdown.moon} / 20` : "- / 20"}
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
                    <dd className="mb-fact-value">{formatClock(result.twilight.sunset)}</dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Dark hours start (sun -12 deg)</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight
                        ? "Never reaches -12 deg"
                        : formatClock(result.twilight.darkStart)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Dark hours end (sun -12 deg)</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight
                        ? "Never reaches -12 deg"
                        : formatClock(result.twilight.darkEnd)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Sunrise</dt>
                    <dd className="mb-fact-value">{formatClock(result.twilight.sunrise)}</dd>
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
                          : formatClock(result.moon.rise)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Moonset</dt>
                    <dd className="mb-fact-value">
                      {result.moon.alwaysUp
                        ? "Up all night"
                        : result.moon.alwaysDown
                          ? "Below horizon"
                          : formatClock(result.moon.set)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3.5">
                    <dt className="mb-kicker-muted">Moon score tonight</dt>
                    <dd className="mb-fact-value">
                      {result.isTooLight ? "Not scored" : `${result.breakdown.moon} / 20`}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>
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
                <div className="hidden grid-cols-[5rem_5rem_minmax(0,1fr)_5.5rem_5rem] gap-4 py-3 sm:grid">
                  <span className="mb-kicker-muted">Time</span>
                  <span className="mb-kicker-muted">Total</span>
                  <span className="mb-kicker-muted">Low / mid / high</span>
                  <span className="mb-kicker-muted">Moon</span>
                  <span className="mb-kicker-muted text-right">Score</span>
                </div>
                {result.hourly.map((hour) => (
                  <div
                    key={hour.timeIso}
                    className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-baseline gap-x-3 gap-y-1 py-3.5 sm:grid-cols-[5rem_5rem_minmax(0,1fr)_5.5rem_5rem] sm:gap-4"
                  >
                    <span className="mb-fact-value">
                      {formatClock(new Date(hour.timestampMs))}
                    </span>
                    <span className="mb-fact-value hidden sm:inline">{hour.cloudTotal}%</span>
                    <span className="mb-caption sm:text-sm sm:text-[var(--mb-muted)]">
                      <span className="font-bold text-[var(--mb-ink)] sm:hidden">
                        {hour.cloudTotal}% total -{" "}
                      </span>
                      Low {hour.cloudLow}%, mid {hour.cloudMid}%, high {hour.cloudHigh}%
                    </span>
                    <span className="mb-caption hidden sm:inline">
                      {hour.moonAboveHorizon ? "Up" : "Below"}
                    </span>
                    <span className="mb-fact-value text-right">{hour.hourScore} / 100</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="dark-sites-heading" className="border-t border-[var(--mb-line)]">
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
                  className="mb-panel border border-[var(--mb-line)]"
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
            Free sources only. Cloud and place lookups run straight from your browser; sun and moon
            positions are calculated on your device.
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
