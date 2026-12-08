"use client";

import { useMemo, useState } from "react";
import {
  NI_CLOUD_CLIMATOLOGY_META,
  OM_DARK_SKY_EVENTS_META,
  addMonths,
  buildDarkSkyMonthCalendar,
  londonDateString,
} from "@/lib/stars/calendar";
import type {
  DarkSkyCalendarDay,
  LightPollutionLevel,
  OpenMeteoForecastResponse,
} from "@/lib/stars/types";

const MONTHS_AHEAD = 11;
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const TIER_LABEL: Record<DarkSkyCalendarDay["tier"], string> = {
  best: "Darkest night",
  good: "Some moonlight",
  "bright-moon": "Bright moon",
  "too-light": "Too light",
};

function formatDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

function formatClock(iso: string | null): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(new Date(iso));
}

function formatVerifiedDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  }).format(new Date(iso));
}

function cellClass(day: DarkSkyCalendarDay): string {
  const base =
    "flex min-h-[3.25rem] flex-col items-start justify-between rounded-[var(--mb-radius-sm)] border p-1.5 sm:min-h-[4.5rem] sm:p-2";
  if (day.tier === "best") {
    return `${base} border-[var(--mb-accent)] bg-[var(--mb-accent-subtle)] text-[var(--mb-ink)]`;
  }
  if (day.tier === "too-light" || day.tier === "bright-moon") {
    return `${base} border-dashed border-[var(--mb-line)] text-[var(--mb-muted)]`;
  }
  return `${base} border-[var(--mb-line)] text-[var(--mb-ink)]`;
}

function cellAriaLabel(day: DarkSkyCalendarDay): string {
  const parts = [formatDayLabel(day.date), TIER_LABEL[day.tier]];
  if (!day.isTooLight) parts.push(`moon ${day.moonIlluminationPercent}% lit`);
  if (day.moonKeyPhase === "new") parts.push("new moon");
  if (day.moonKeyPhase === "full") parts.push("full moon");
  for (const peak of day.meteorPeaks) {
    parts.push(peak.isPeakDate ? `${peak.name} peak` : `${peak.name} best night`);
  }
  for (const event of day.omEvents) parts.push(`OM Dark Sky Park: ${event.title}`);
  if (day.forecast) parts.push(`forecast ${day.forecast.verdict}`);
  return parts.join(", ");
}

interface DarkSkyCalendarProps {
  lat: number;
  lon: number;
  locationName: string;
  lightPollution: LightPollutionLevel;
  forecast: OpenMeteoForecastResponse | null;
  referenceDate: Date;
}

export function DarkSkyCalendar({
  lat,
  lon,
  locationName,
  lightPollution,
  forecast,
  referenceDate,
}: DarkSkyCalendarProps) {
  const [offset, setOffset] = useState(0);

  const todayIso = londonDateString(referenceDate);
  const [baseYear, baseMonth] = todayIso.split("-").map(Number);
  const { year, month } = addMonths(baseYear, baseMonth, offset);

  const calendar = useMemo(
    () =>
      buildDarkSkyMonthCalendar({
        year,
        month,
        lat,
        lon,
        lightPollution,
        referenceDate,
        forecast,
      }),
    [year, month, lat, lon, lightPollution, referenceDate, forecast],
  );

  const prevLabel = offset > 0 ? addMonths(baseYear, baseMonth, offset - 1) : null;
  const nextLabel = offset < MONTHS_AHEAD ? addMonths(baseYear, baseMonth, offset + 1) : null;
  const monthShort = (m: number) =>
    new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(2000, m - 1, 15)),
    );

  const notableDays = calendar.days.filter(
    (day) =>
      !day.isPast &&
      (day.moonKeyPhase === "new" ||
        day.moonKeyPhase === "full" ||
        day.meteorPeaks.length > 0 ||
        day.omEvents.length > 0 ||
        day.forecast !== null),
  );

  const futureBest = calendar.bestDarkNights.filter((d) => !d.isPast);

  return (
    <section
      aria-labelledby="dark-sky-calendar-heading"
      className="border-t border-[var(--mb-line)]"
      data-testid="stars-dark-sky-calendar"
    >
      <div className="mb-shell mb-section-pad max-w-6xl sm:px-6">
        <h2 id="dark-sky-calendar-heading" className="mb-h2 text-[var(--mb-ink)]">
          Dark-sky calendar
        </h2>
        <p className="mb-prose mt-2">
          The darkest nights each month for {locationName}, worked out from the moon and the
          length of real darkness (sun 12 degrees below the horizon). Meteor shower peaks and
          OM Dark Sky Park events are marked where they have been published. Cloud is only shown
          for nights the forecast actually covers.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className="mb-btn-secondary"
            onClick={() => setOffset((o) => Math.max(0, o - 1))}
            disabled={prevLabel === null}
            aria-label={prevLabel ? `Show ${monthShort(prevLabel.month)} ${prevLabel.year}` : "No earlier month"}
            data-testid="stars-calendar-prev"
          >
            Previous
          </button>
          <h3 className="mb-h3 text-[var(--mb-ink)]" aria-live="polite">
            {calendar.monthLabel}
          </h3>
          <button
            type="button"
            className="mb-btn-secondary"
            onClick={() => setOffset((o) => Math.min(MONTHS_AHEAD, o + 1))}
            disabled={nextLabel === null}
            aria-label={nextLabel ? `Show ${monthShort(nextLabel.month)} ${nextLabel.year}` : "No later month"}
            data-testid="stars-calendar-next"
          >
            Next
          </button>
        </div>

        <div className="mt-5 border-y border-[var(--mb-line)] py-4">
          {calendar.allMonthTooLight ? (
            <p className="mb-body text-[var(--mb-ink)]">
              Too light all month. The sun never gets 12 degrees below the horizon here, so there
              is no proper darkness until later in the summer.
            </p>
          ) : futureBest.length > 0 && calendar.bestWindowLabels.length > 0 ? (
            <p className="mb-body text-[var(--mb-ink)]">
              <span className="font-bold">Darkest nights:</span>{" "}
              {calendar.bestWindowLabels.join(", ")}
              {calendar.midsummerTooLightDays > 0
                ? `. ${calendar.midsummerTooLightDays} nights this month are too light for proper darkness.`
                : "."}
            </p>
          ) : (
            <p className="mb-body text-[var(--mb-ink)]">
              No moon-free nights left this month. Try next month.
            </p>
          )}
          {calendar.keyMoonPhases.length > 0 ? (
            <p className="mb-caption mt-2">
              {calendar.keyMoonPhases
                .map((p) => `${p.label} ${formatDayLabel(p.date)} ${formatClock(p.utcIso)}`)
                .join(" - ")}
            </p>
          ) : null}
        </div>

        <div className="mt-5" role="group" aria-label={`${calendar.monthLabel} nights`}>
          <div className="grid grid-cols-7 gap-1 sm:gap-2" aria-hidden="true">
            {WEEKDAY_LABELS.map((label) => (
              <span key={label} className="mb-kicker-muted text-center">
                {label}
              </span>
            ))}
          </div>
          <ol className="mt-2 grid grid-cols-7 gap-1 sm:gap-2" data-testid="stars-calendar-grid">
            {calendar.days.map((day, index) => (
              <li
                key={day.date}
                className={cellClass(day)}
                style={index === 0 ? { gridColumnStart: calendar.firstWeekdayIndex + 1 } : undefined}
                aria-label={cellAriaLabel(day)}
                aria-current={day.isToday ? "date" : undefined}
                data-tier={day.tier}
              >
                <span
                  className={`mb-caption ${day.isToday ? "font-bold text-[var(--mb-ink)] underline" : ""} ${day.isPast ? "opacity-60" : ""}`}
                >
                  {day.dayOfMonth}
                </span>
                <span className="mb-caption leading-none" aria-hidden="true">
                  {day.moonKeyPhase === "new" ? "NM" : day.moonKeyPhase === "full" ? "FM" : ""}
                  {day.meteorPeaks.some((p) => p.isPeakDate) ? " M" : ""}
                  {day.omEvents.length > 0 ? " OM" : ""}
                </span>
              </li>
            ))}
          </ol>
          <p className="mb-caption mt-3">
            Coral outline: darkest nights (moon down nearly all night or no more than 15% lit).
            Dashed outline: bright moon or too light. NM new moon, FM full moon, M meteor shower peak, OM event at OM Dark Sky Park.
            Dates are the evening the night starts. Times are UK time.
          </p>
        </div>

        <h3 className="mb-h3 mt-8 text-[var(--mb-ink)]">Nights to note</h3>
        {notableDays.length === 0 ? (
          <p className="mb-prose mt-2">Nothing marked for the rest of this month.</p>
        ) : (
          <ul
            className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]"
            data-testid="stars-calendar-notes"
          >
            {notableDays.map((day) => (
              <li
                key={day.date}
                className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6"
              >
                <p className="mb-fact-value">{formatDayLabel(day.date)}</p>
                <div className="space-y-1">
                  <p className="mb-body text-[var(--mb-ink)]">
                    {TIER_LABEL[day.tier]}
                    {day.isTooLight
                      ? ""
                      : ` - moon ${day.moonIlluminationPercent}% lit, dark ${formatClock(day.darkStartIso)} to ${formatClock(day.darkEndIso)}`}
                  </p>
                  {day.moonKeyPhase === "new" || day.moonKeyPhase === "full" ? (
                    <p className="mb-caption">
                      {day.moonKeyPhase === "new" ? "New moon" : "Full moon"}
                    </p>
                  ) : null}
                  {day.meteorPeaks.map((peak) => (
                    <p key={`${peak.showerId}-${peak.peakDate}`} className="mb-caption">
                      {peak.isPeakDate
                        ? `${peak.name} peak (IMO), ZHR ${peak.zhrLabel} / hr${peak.peakTimeLabel ? `, ${peak.peakTimeLabel}` : ""}`
                        : `${peak.name} best night to watch (peak ${formatDayLabel(peak.peakDate)})`}
                    </p>
                  ))}
                  {day.omEvents.map((event) => (
                    <p key={event.id} className="mb-caption">
                      OM Dark Sky Park:{" "}
                      <a
                        href={event.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mb-text-link"
                      >
                        {event.title}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                      , {event.timeLabel}, {event.location}
                    </p>
                  ))}
                  {day.forecast ? (
                    <p className="mb-caption">
                      Open-Meteo forecast for the whole dark window: {day.forecast.verdict}
                      {day.forecast.avgTotalCloud !== null
                        ? `, ${day.forecast.avgTotalCloud}% average cloud`
                        : ""}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        <dl className="mt-8 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
            <dt className="mb-step-title">Cloud forecast</dt>
            <dd className="mb-prose">
              {calendar.forecastCoveredDaysCount > 0 && calendar.forecastHorizonDate
                ? `Forecast cloud is shown for ${calendar.forecastCoveredDaysCount} night${calendar.forecastCoveredDaysCount === 1 ? "" : "s"} up to ${formatDayLabel(calendar.forecastHorizonDate)}. `
                : "No night in this month is inside the forecast yet. "}
              {calendar.forecastDisclaimer}
            </dd>
          </div>
          <div
            className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
            data-testid="stars-calendar-climatology"
          >
            <dt className="mb-step-title">Typical {calendar.climatology.monthName} cloud</dt>
            <dd className="mb-prose">
              At {calendar.climatology.referenceSite}, {calendar.climatology.monthName} nights
              averaged {calendar.climatology.meanNightCloudPercent}% cloud over{" "}
              {calendar.climatology.period}, and{" "}
              {calendar.climatology.lowCloudNightsPercent}% of nights had under{" "}
              {calendar.climatology.lowCloudThresholdPercent}% cloud (ERA5,{" "}
              {NI_CLOUD_CLIMATOLOGY_META.nightHoursUtc}). {calendar.climatology.disclaimer}
            </dd>
          </div>
          <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
            <dt className="mb-step-title">Meteor showers</dt>
            <dd className="mb-prose">
              {calendar.meteorCalendarVerified
                ? calendar.meteorPeaks.some((m) => m.peak.isPeakDate)
                  ? "Peak dates from the IMO calendar."
                  : "No major shower peaks in the IMO calendar this month."
                : `IMO peak dates on this page only cover the published calendars. Nothing is marked for ${calendar.year}.`}
            </dd>
          </div>
          <div className="grid gap-1 py-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-baseline sm:gap-6">
            <dt className="mb-step-title">OM Dark Sky Park events</dt>
            <dd className="mb-prose">
              {calendar.omEventsScheduleStatus === "published"
                ? calendar.omEvents.length > 0
                  ? `${calendar.omEvents.length} event${calendar.omEvents.length === 1 ? "" : "s"} listed this month. `
                  : "No events listed this month. "
                : "OM Dark Sky Park had not published events for this month when we checked. "}
              Checked {formatVerifiedDate(calendar.omEventsVerifiedAtIso)}. Book and check times on{" "}
              <a
                href={OM_DARK_SKY_EVENTS_META.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-text-link"
              >
                omdarksky.com
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              .
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
