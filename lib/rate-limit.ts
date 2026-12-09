// Rate limiting for routes that cost money (Claude calls) or hit outside APIs.
//
// Counts live in Upstash Redis when KV_REST_API_URL / UPSTASH_REDIS_REST_URL is
// set, so every Vercel instance shares them. Without Redis, or if Redis errors,
// counts fall back to this process's memory. That still stops a single script
// hammering one warm instance, which is the common case.
import "server-only";
import { NextResponse } from "next/server";

export type Limit = {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per window. */
  max: number;
};

export type LimitResult = {
  ok: boolean;
  /** Seconds until the current window resets. 0 when ok. */
  retryAfterSeconds: number;
};

const KEY_PREFIX = "rl:";
const MEMORY_MAX_KEYS = 5000;
const memory = new Map<string, number[]>();

/** Client IP from the proxy headers. Vercel sets x-forwarded-for itself. */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function kvCredentials(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.trim() || !token?.trim()) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function memoryHit(key: string, { windowMs, max }: Limit, now: number): LimitResult {
  if (memory.size > MEMORY_MAX_KEYS) {
    for (const [k, times] of memory) {
      if (times.every((t) => now - t >= windowMs)) memory.delete(k);
    }
  }
  const recent = (memory.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    memory.set(key, recent);
    const resetAt = recent[0] + windowMs;
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
  }
  recent.push(now);
  memory.set(key, recent);
  return { ok: true, retryAfterSeconds: 0 };
}

// Fixed window in Redis: INCR a key named after the window, expire it with the window.
async function redisHit(
  creds: { url: string; token: string },
  key: string,
  { windowMs, max }: Limit,
  now: number,
): Promise<LimitResult> {
  const window = Math.floor(now / windowMs);
  const redisKey = `${KEY_PREFIX}${key}:${window}`;
  const response = await fetch(`${creds.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", redisKey],
      ["PEXPIRE", redisKey, windowMs],
    ]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Rate limit store failed (${response.status})`);
  const data = (await response.json()) as { result?: unknown; error?: string }[];
  const count = Number(data[0]?.result);
  if (!Number.isFinite(count)) throw new Error("Rate limit store returned no count");
  if (count > max) {
    const resetAt = (window + 1) * windowMs;
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
  }
  return { ok: true, retryAfterSeconds: 0 };
}

/** Count one request against `key`. Returns ok: false once `max` is used up. */
export async function rateLimit(key: string, limit: Limit, now = Date.now()): Promise<LimitResult> {
  const creds = kvCredentials();
  if (creds) {
    try {
      return await redisHit(creds, key, limit, now);
    } catch (error) {
      console.error("[rate-limit] Redis failed, using memory:", error);
    }
  }
  return memoryHit(key, limit, now);
}

export const TOO_MANY_REQUESTS = "Too many requests. Give it a few minutes and try again.";

/**
 * Per-IP limit, then an optional limit shared by everyone, for one route.
 * Returns a 429 response to send back, or null when the request can go ahead.
 */
export async function limitRequest(
  req: Request,
  name: string,
  { perIp, global }: { perIp: Limit; global?: Limit },
  message = TOO_MANY_REQUESTS,
): Promise<NextResponse | null> {
  const checks: [string, Limit][] = [[`${name}:ip:${clientIp(req)}`, perIp]];
  if (global) checks.push([`${name}:all`, global]);

  for (const [key, limit] of checks) {
    const result = await rateLimit(key, limit);
    if (!result.ok) {
      return NextResponse.json(
        { error: message },
        { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
      );
    }
  }
  return null;
}

/** Test hook: clears the in-memory counts. */
export function resetMemoryLimits(): void {
  memory.clear();
}
