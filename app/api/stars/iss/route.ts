import { NextResponse } from "next/server";
import { getCachedIssTle } from "@/lib/stars/iss-fetch";

// Refresh ISS orbital elements at most once a day.
export const revalidate = 86400;

export async function GET() {
  try {
    const payload = await getCachedIssTle();
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=3600",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "ISS orbital elements are temporarily unavailable." },
      {
        status: 502,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
