import { NextRequest, NextResponse } from "next/server";
import { getBeachById } from "@/lib/swim/beaches";
import { fetchEpaBeachSnapshot } from "@/lib/swim/epa";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const beachId = request.nextUrl.searchParams.get("beachId")?.trim();
  if (!beachId) {
    return NextResponse.json({ error: "Missing beachId query parameter." }, { status: 400 });
  }

  const beach = getBeachById(beachId);
  if (!beach || beach.authority !== "EPA") {
    return NextResponse.json(
      { error: "Unknown EPA designated beach ID." },
      { status: 404 },
    );
  }

  try {
    const snapshot = await fetchEpaBeachSnapshot(beach.id);
    return NextResponse.json(snapshot, {
      headers: {
        "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reach EPA Bathing Water API.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
