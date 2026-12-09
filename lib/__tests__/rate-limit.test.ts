import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientIp, limitRequest, rateLimit, resetMemoryLimits } from "@/lib/rate-limit";

const KV_VARS = [
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

function request(ip = "203.0.113.7"): Request {
  return new Request("https://www.rdevstudio.co.uk/api/test", {
    headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  });
}

describe("rate-limit", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of KV_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    resetMemoryLimits();
  });

  afterEach(() => {
    for (const name of KV_VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads the first x-forwarded-for address", () => {
    expect(clientIp(request("198.51.100.4"))).toBe("198.51.100.4");
    expect(clientIp(new Request("https://x.test"))).toBe("unknown");
  });

  it("allows up to max in memory, then blocks with a retry time", async () => {
    const limit = { windowMs: 60_000, max: 3 };
    const now = 1_000_000;
    for (let i = 0; i < 3; i++) {
      expect((await rateLimit("k", limit, now + i)).ok).toBe(true);
    }
    const blocked = await rateLimit("k", limit, now + 10);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);
  });

  it("keeps keys separate and frees up once the window passes", async () => {
    const limit = { windowMs: 1_000, max: 1 };
    expect((await rateLimit("a", limit, 0)).ok).toBe(true);
    expect((await rateLimit("b", limit, 0)).ok).toBe(true);
    expect((await rateLimit("a", limit, 500)).ok).toBe(false);
    expect((await rateLimit("a", limit, 1_000)).ok).toBe(true);
  });

  it("returns a 429 with Retry-After from limitRequest", async () => {
    const opts = { perIp: { windowMs: 60_000, max: 1 } };
    expect(await limitRequest(request(), "route", opts)).toBeNull();
    const res = await limitRequest(request(), "route", opts, "Slow down.");
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await res?.json()).toEqual({ error: "Slow down." });
    // A different IP is not affected by the first one's count.
    expect(await limitRequest(request("198.51.100.9"), "route", opts)).toBeNull();
  });

  it("applies the shared limit across IPs", async () => {
    const opts = {
      perIp: { windowMs: 60_000, max: 10 },
      global: { windowMs: 60_000, max: 2 },
    };
    expect(await limitRequest(request("192.0.2.1"), "shared", opts)).toBeNull();
    expect(await limitRequest(request("192.0.2.2"), "shared", opts)).toBeNull();
    const res = await limitRequest(request("192.0.2.3"), "shared", opts);
    expect(res?.status).toBe(429);
  });

  it("uses the Redis count when Upstash is configured", async () => {
    process.env.KV_REST_API_URL = "https://kv.example.test/";
    process.env.KV_REST_API_TOKEN = "token";
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify([{ result: 6 }, { result: 1 }]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await rateLimit("redis-key", { windowMs: 60_000, max: 5 }, 30_000);
    expect(result.ok).toBe(false);
    expect(result.retryAfterSeconds).toBe(30);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://kv.example.test/pipeline");
    expect(JSON.parse(String(init.body))).toEqual([
      ["INCR", "rl:redis-key:0"],
      ["PEXPIRE", "rl:redis-key:0", 60_000],
    ]);
  });

  it("falls back to memory when Redis fails", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://kv.example.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const limit = { windowMs: 60_000, max: 1 };
    expect((await rateLimit("fallback", limit, 0)).ok).toBe(true);
    expect((await rateLimit("fallback", limit, 1)).ok).toBe(false);
  });
});
