import { NextRequest, NextResponse } from "next/server";
import { getBeachById, getBeachBySlug } from "@/lib/swim/beaches";
import { fetchAdmiraltyTidesForBeach } from "@/lib/swim/tides-admiralty";
import { fetchErddapTidesForBeach } from "@/lib/swim/tides-erddap";
import type { TideSnapshot } from "@/lib/swim/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Mandatory headers for every Northern Ireland (ADMIRALTY Discovery) response.
 * Caching NI tide data is forbidden on the ADMIRALTY free tier.
 */
const NI_NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
} as const;

const IE_TIDE_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=7200",
} as const;

function parseReferenceTime(rawAt: string | null): Date {
  if (!rawAt) return new Date();
  const ms = Date.parse(rawAt);
  return Number.isNaN(ms) ? new Date() : new Date(ms);
}

export async function GET(request: NextRequest) {
  const beachId = request.nextUrl.searchParams.get("beachId")?.trim();
  const slug = request.nextUrl.searchParams.get("slug")?.trim();

  if (!beachId && !slug) {
    return NextResponse.json(
      { error: "Missing beachId or slug query parameter." },
      { status: 400, headers: NI_NO_STORE_HEADERS },
    );
  }

  const beach = beachId ? getBeachById(beachId) : slug ? getBeachBySlug(slug) : undefined;
  if (!beach) {
    return NextResponse.json(
      { error: "Unknown designated beach." },
      { status: 404, headers: NI_NO_STORE_HEADERS },
    );
  }

  if (beach.waterType === "lake") {
    const lakeSnapshot: TideSnapshot = {
      beachId: beach.id,
      available: false,
      status: "not_applicable",
      provider: null,
      dataset: null,
      stationId: null,
      stationName: null,
      stationDistanceKm: null,
      datum: null,
      nextHigh: null,
      nextLow: null,
      upcomingEvents: [],
      dataAsOf: null,
      cacheable: false,
      note: "Inland freshwater lake: no ocean tide.",
    };
    return NextResponse.json(lakeSnapshot, {
      status: 200,
      headers: NI_NO_STORE_HEADERS,
    });
  }

  const now = parseReferenceTime(request.nextUrl.searchParams.get("at"));

  if (beach.jurisdiction === "NI") {
    try {
      const snapshot = await fetchAdmiraltyTidesForBeach(beach, { now });
      return NextResponse.json(snapshot, {
        status: 200,
        headers: NI_NO_STORE_HEADERS,
      });
    } catch {
      // Never echo raw upstream error text so secrets can never leak.
      return NextResponse.json(
        { error: "Could not reach ADMIRALTY UK Tidal API." },
        { status: 502, headers: NI_NO_STORE_HEADERS },
      );
    }
  }

  try {
    const snapshot = await fetchErddapTidesForBeach(beach, now);
    return NextResponse.json(snapshot, {
      status: 200,
      headers: snapshot.available ? IE_TIDE_CACHE_HEADERS : NI_NO_STORE_HEADERS,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not reach Marine Institute ERDDAP tide predictions." },
      { status: 502, headers: NI_NO_STORE_HEADERS },
    );
  }
}
