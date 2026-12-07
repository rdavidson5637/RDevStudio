"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { bearingToCompass } from "@/lib/swim/coordinates";
import { SwimNearMe } from "./SwimNearMe";
import type { SwimAuthority, SwimBeach, SwimSeedMetadata } from "@/lib/swim/types";

interface SwimBeachDirectoryProps {
  beaches: readonly SwimBeach[];
  metadata: SwimSeedMetadata;
}

type AuthorityFilter = "ALL" | SwimAuthority;

function formatWaterType(waterType: SwimBeach["waterType"]): string {
  if (waterType === "lake") return "Inland lake";
  if (waterType === "transitional") return "Estuary";
  return "Coastal";
}

function formatIsoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date) + " UTC";
}

export function SwimBeachDirectory({ beaches, metadata }: SwimBeachDirectoryProps) {
  const [authority, setAuthority] = useState<AuthorityFilter>("ALL");
  const [county, setCounty] = useState<string>("ALL");
  const [query, setQuery] = useState("");

  const counties = useMemo(() => {
    const set = new Set<string>();
    for (const b of beaches) {
      if (authority === "ALL" || b.authority === authority) {
        set.add(b.county);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "en-GB"));
  }, [beaches, authority]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return beaches.filter((beach) => {
      if (authority !== "ALL" && beach.authority !== authority) return false;
      if (county !== "ALL" && beach.county !== county) return false;
      if (!needle) return true;
      return (
        beach.name.toLowerCase().includes(needle) ||
        beach.county.toLowerCase().includes(needle) ||
        beach.localAuthority.toLowerCase().includes(needle)
      );
    });
  }, [beaches, authority, county, query]);

  const epaCount = metadata.sources.epaLocations.count;
  const daeraCount = metadata.sources.openDataNi.count;
  const marineCount = metadata.sources.openMeteoMarineVerification.coveredCount;

  return (
    <section className="mb-shell mb-page-intro max-w-6xl pb-12 sm:px-6 sm:pb-16">
      <p className="mb-kicker">Sea swim data</p>
      <h1 className="mb-h1 mt-2 text-[var(--mb-ink)]">Sea swim beach directory</h1>
      <p className="mb-lede mt-4">
        Official designated bathing waters across Ireland and Northern Ireland. Open a beach for
        a Red, Amber or Green rating with the reasons, tides, sea and wind, or find the 5 nearest
        to you below. The thresholds are starting values and not signed off yet.
      </p>

      <dl className="mt-8 grid gap-6 border-y border-[var(--mb-line)] py-6 sm:grid-cols-3">
        <div>
          <dt className="mb-caption">Designated sites loaded</dt>
          <dd className="mb-h2 mt-1 text-[var(--mb-ink)]">{beaches.length}</dd>
          <p className="mb-caption mt-1">
            {epaCount} EPA Ireland and {daeraCount} DAERA Northern Ireland
          </p>
        </div>
        <div>
          <dt className="mb-caption">Open-Meteo Marine coverage</dt>
          <dd className="mb-h2 mt-1 text-[var(--mb-ink)]">{marineCount} coastal sites</dd>
          <p className="mb-caption mt-1">
            All coastal and estuary sites verified; {beaches.length - marineCount} inland lakes
            flagged honestly
          </p>
        </div>
        <div>
          <dt className="mb-caption">Seed data as of</dt>
          <dd className="mt-2 font-bold text-[var(--mb-ink)]">
            {formatIsoDate(metadata.generatedAt)}
          </dd>
          <p className="mb-caption mt-1">
            EPA records updated {formatIsoDate(metadata.sources.epaLocations.asOf)}; DAERA
            layer downloaded {formatIsoDate(metadata.sources.openDataNi.retrievedAt)}
          </p>
        </div>
      </dl>

      <SwimNearMe beaches={beaches} />

      <h2 className="mb-h2 mt-12 text-[var(--mb-ink)]">All beaches</h2>

      <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by authority">
          {(
            [
              { value: "ALL", label: `All (${beaches.length})` },
              { value: "EPA", label: `Ireland EPA (${epaCount})` },
              { value: "DAERA", label: `Northern Ireland DAERA (${daeraCount})` },
            ] as const
          ).map((option) => {
            const active = authority === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setAuthority(option.value);
                  setCounty("ALL");
                }}
                aria-pressed={active}
                className={
                  active
                    ? "min-h-[44px] border border-[var(--mb-accent)] bg-[var(--mb-accent)] px-4 py-2 font-bold text-[var(--mb-on-accent)] transition-colors hover:bg-[var(--mb-accent-hover)]"
                    : "min-h-[44px] border border-[var(--mb-line-strong)] bg-[var(--mb-surface)] px-4 py-2 text-[var(--mb-ink)] transition-colors hover:bg-[var(--mb-raised)]"
                }
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-1 flex-col gap-3 sm:flex-row">
          <label className="flex flex-1 flex-col gap-1 text-sm text-[var(--mb-muted)]">
            <span>Search beach or county</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Portrush, Dollymount, Galway..."
              className="mb-input min-h-[44px] w-full border border-[var(--mb-line-strong)] px-3 py-2 text-[var(--mb-ink)]"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm text-[var(--mb-muted)] sm:w-52">
            <span>County</span>
            <select
              value={county}
              onChange={(e) => setCounty(e.target.value)}
              className="mb-input min-h-[44px] w-full border border-[var(--mb-line-strong)] px-3 py-2 text-[var(--mb-ink)]"
            >
              <option value="ALL">All counties ({counties.length})</option>
              {counties.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <p className="mb-caption mt-6">
        Showing {filtered.length} of {beaches.length} designated sites. Pick a beach to inspect
        live marine, wind, tides, water quality and source timestamps.
      </p>

      {filtered.length === 0 ? (
        <p className="mt-6 border-y border-[var(--mb-line)] py-8 text-[var(--mb-muted)]">
          No designated beaches match that filter.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          {filtered.map((beach) => {
            const compass = bearingToCompass(beach.facingBearing);
            return (
              <li key={beach.id}>
                <Link
                  href={`/swim/${beach.slug}`}
                  className="grid min-h-[44px] gap-2 py-4 transition-colors hover:bg-[var(--mb-surface)] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-4 sm:px-2"
                >
                  <div>
                    <span className="font-bold text-[var(--mb-ink)]">{beach.name}</span>
                    <span className="mt-0.5 block text-sm text-[var(--mb-muted)]">
                      Co. {beach.county} ({beach.authority})
                    </span>
                  </div>
                  <div className="text-sm text-[var(--mb-muted)]">
                    <span>
                      Faces {beach.facingBearing} deg ({compass})
                    </span>
                    <span className="block text-[var(--mb-tertiary)]">
                      {formatWaterType(beach.waterType)}
                    </span>
                  </div>
                  <div className="text-sm text-[var(--mb-tertiary)] sm:text-right">
                    {beach.lat.toFixed(4)} N, {Math.abs(beach.lon).toFixed(4)} W
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
