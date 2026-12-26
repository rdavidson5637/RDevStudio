import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { unauthorized } from "@/lib/draft/cron-auth";
import { ingestNewsLayer, lastNewsStoredAt, newsIsStale } from "@/lib/draft/news/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (unauthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  try {
    const result = await ingestNewsLayer();
    revalidateTag("fpl-players");
    const lastStoredAt = await lastNewsStoredAt();
    const stale = newsIsStale(lastStoredAt);
    const summary = { ...result, lastStoredAt, stale };
    // One line in the Vercel log per run, so a quiet feed can be explained later.
    console[stale ? "error" : "log"]("[draft-news]", JSON.stringify(summary));
    return NextResponse.json(
      {
        ok: !stale && result.skipped.every((s) => s.startsWith("fetch failed")),
        durationMs: Date.now() - started,
        ...summary,
      },
      { status: stale ? 500 : 200 },
    );
  } catch (err) {
    console.error("[draft-news] run failed", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err), durationMs: Date.now() - started },
      { status: 500 },
    );
  }
}
