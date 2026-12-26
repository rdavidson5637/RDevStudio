import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/swim/epa/route";
import { getBeachBySlug } from "../beaches";
import { EPA_USER_AGENT } from "../epa";
import { EPA_UNAVAILABLE_TEXT, fetchSource } from "../fetch-source";
import { rateSwim } from "../rating";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("fetchSource", () => {
  it("gives up after 8 seconds with the visitor message", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    let message: string | null = null;
    void fetchSource("/slow", { failureText: EPA_UNAVAILABLE_TEXT }).catch((err: Error) => {
      message = err.message;
    });
    await vi.advanceTimersByTimeAsync(7900);
    expect(message).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(message).toBe(EPA_UNAVAILABLE_TEXT);
  });

  it("uses the visitor message for an HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("no", { status: 502 }));
    await expect(fetchSource("/bad", { failureText: "Weather unavailable" })).rejects.toThrow(
      "Weather unavailable",
    );
  });
});

describe("/api/swim/epa when EPA refuses", () => {
  it("names the studio upstream and keeps the EPA address and status out of the reply", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const upstream = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("Forbidden", { status: 403 }));
    const beach = getBeachBySlug("ardmore-beach")!;
    const res = await GET(
      new NextRequest(`http://localhost/api/swim/epa?beachId=${encodeURIComponent(beach.id)}`),
    );
    const text = await res.text();

    expect(res.status).toBe(502);
    expect(text).not.toMatch(/epa\.ie|403|https?:/i);
    expect(log).toHaveBeenCalled();
    expect(new Headers(upstream.mock.calls[0][1]?.headers).get("user-agent")).toBe(EPA_USER_AGENT);
  });
});

describe("rating with water quality missing", () => {
  it("is Unknown, not Green, when everything else is fine", () => {
    const result = rateSwim({
      facingBearing: 0,
      now: new Date("2026-07-01T12:00:00Z"),
      waterQuality: null,
      marine: { covered: true, waveHeightM: 0.2, waterTempC: 15 },
      weather: {
        windGustsKmh: 5,
        windSpeedKmh: 5,
        windFromDeg: 0,
        next3HoursWeatherCodes: [0, 0, 0],
        next3HoursComplete: true,
        maxHourlyRainLast48hMm: 0,
        rainHistoryComplete: true,
      },
    });
    expect(result.rating).toBe("unknown");
  });
});
