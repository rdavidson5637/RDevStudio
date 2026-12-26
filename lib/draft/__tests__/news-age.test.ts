import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: {} }));

import { newsIsStale } from "../news/ingest";
import { isShowable } from "../news/queries";

const NOW = Date.parse("2026-12-26T12:00:00Z");

describe("news age", () => {
  it("counts the feed as failing after three days with nothing stored", () => {
    expect(newsIsStale("2026-12-24T12:00:00Z", NOW)).toBe(false);
    expect(newsIsStale("2026-12-23T11:59:00Z", NOW)).toBe(true);
    expect(newsIsStale(null, NOW)).toBe(true);
  });

  it("shows nothing older than 14 days", () => {
    expect(isShowable("2026-12-13T12:00:00Z", NOW)).toBe(true);
    expect(isShowable("2026-11-03T12:00:00Z", NOW)).toBe(false);
    expect(isShowable("", NOW)).toBe(false);
  });
});
