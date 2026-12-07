"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  fetchBeachConditions,
  nearestBeaches,
  rateBeachConditions,
  type NearbyBeach,
} from "@/lib/swim/conditions";
import type { SwimRatingResult } from "@/lib/swim/rating";
import type { SwimBeach } from "@/lib/swim/types";
import { SwimRatingBadge } from "./SwimRatingBadge";

interface SwimNearMeProps {
  beaches: readonly SwimBeach[];
}

type Status = "idle" | "locating" | "loading" | "done" | "denied" | "unsupported";

interface Row extends NearbyBeach {
  result: SwimRatingResult | null;
}

export function SwimNearMe({ beaches }: SwimNearMeProps) {
  const [status, setStatus] = useState<Status>("idle");
  const [rows, setRows] = useState<Row[]>([]);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function rateNearby(lat: number, lon: number) {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    const nearby = nearestBeaches(beaches, lat, lon, 5);
    setRows(nearby.map((n) => ({ ...n, result: null })));
    setStatus("loading");

    await Promise.all(
      nearby.map(async (n) => {
        const conditions = await fetchBeachConditions(n.beach, controller.signal);
        if (controller.signal.aborted) return;
        const result = rateBeachConditions(n.beach, conditions);
        setRows((prev) => prev.map((r) => (r.beach.id === n.beach.id ? { ...r, result } : r)));
      }),
    );
    if (!controller.signal.aborted) setStatus("done");
  }

  function locate() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus("unsupported");
      return;
    }
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => void rateNearby(pos.coords.latitude, pos.coords.longitude),
      () => setStatus("denied"),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
  }

  const busy = status === "locating" || status === "loading";

  return (
    <section aria-labelledby="near-me-heading" className="mt-10">
      <h2 id="near-me-heading" className="mb-h2 text-[var(--mb-ink)]">
        Near me
      </h2>
      <p className="mb-prose mt-3 text-[var(--mb-muted)]">
        The 5 closest designated beaches with a rating for right now. Your location stays in your
        browser; only the beach coordinates go to the weather and sea APIs.
      </p>
      <button
        type="button"
        onClick={locate}
        disabled={busy}
        className="mb-btn-primary mt-5 disabled:opacity-60"
      >
        {status === "locating"
          ? "Finding you..."
          : status === "loading"
            ? "Checking beaches..."
            : rows.length > 0
              ? "Check again"
              : "Find beaches near me"}
      </button>

      <div role="status" aria-live="polite" className="mt-4 text-[var(--mb-muted)]">
        {status === "denied" &&
          "Location was blocked or timed out. Allow location for this site, or search the list below."}
        {status === "unsupported" &&
          "This browser cannot share a location. Search the list below instead."}
      </div>

      {rows.length > 0 && (
        <ol className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          {rows.map((row) => (
            <li key={row.beach.id}>
              <Link
                href={`/swim/${row.beach.slug}`}
                className="grid min-h-[44px] gap-2 py-4 transition-colors hover:bg-[var(--mb-surface)] sm:grid-cols-[minmax(0,1.3fr)_8rem_minmax(0,1.5fr)] sm:items-center sm:gap-4 sm:px-2"
              >
                <span>
                  <span className="font-bold text-[var(--mb-ink)]">{row.beach.name}</span>
                  <span className="mt-0.5 block text-sm text-[var(--mb-muted)]">
                    {row.distanceKm.toFixed(1)} km away, Co. {row.beach.county}
                  </span>
                </span>
                <span>
                  {row.result ? (
                    <SwimRatingBadge rating={row.result.rating} />
                  ) : (
                    <span className="text-[var(--mb-tertiary)]">Checking...</span>
                  )}
                </span>
                <span className="text-sm text-[var(--mb-muted)]">
                  {row.result
                    ? row.result.reasons.length === 0
                      ? "Nothing flagged."
                      : row.result.reasons[0].detail +
                        (row.result.reasons.length > 1
                          ? ` Plus ${row.result.reasons.length - 1} more.`
                          : "")
                    : ""}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
