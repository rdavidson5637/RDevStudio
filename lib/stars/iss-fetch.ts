import {
  ARISS_ISS_TLE_URL,
  CELESTRAK_ISS_TLE_URL,
  ISS_CACHE_TTL_MS,
  ISS_NORAD_ID,
  isIssTleCacheFresh,
  parseIssTleText,
} from "./iss";
import type { IssTlePayload, IssTleSource } from "./types";

const UPSTREAM_TIMEOUT_MS = 2_500;

interface UpstreamSpec {
  source: IssTleSource;
  url: string;
}

const UPSTREAMS: readonly UpstreamSpec[] = [
  { source: "celestrak", url: CELESTRAK_ISS_TLE_URL },
  { source: "ariss-fallback", url: ARISS_ISS_TLE_URL },
];

let serverCache: IssTlePayload | null = null;

export function clearIssServerCacheForTests(): void {
  serverCache = null;
}

async function fetchTextWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        Accept: "text/plain",
      },
      // Revalidate once a day in Next.js Data Cache.
      next: { revalidate: 86_400 },
    } as RequestInit);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchIssTleFromSources(
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<IssTlePayload> {
  const errors: string[] = [];

  for (const upstream of UPSTREAMS) {
    try {
      const raw = await fetchTextWithTimeout(fetchImpl, upstream.url);
      const parsed = parseIssTleText(raw);
      return {
        name: parsed.name,
        noradId: ISS_NORAD_ID,
        line1: parsed.line1,
        line2: parsed.line2,
        epochIso: parsed.epochIso,
        fetchedAtIso: now.toISOString(),
        source: upstream.source,
        sourceUrl: upstream.url,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : "request failed";
      errors.push(`${upstream.source}: ${reason}`);
    }
  }

  throw new Error(`Could not load ISS orbital data (${errors.join("; ")})`);
}

export async function getCachedIssTle(options?: {
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<IssTlePayload> {
  const now = options?.now ?? new Date();
  const fetchImpl = options?.fetchImpl ?? fetch;

  if (serverCache && isIssTleCacheFresh(serverCache, now, ISS_CACHE_TTL_MS)) {
    return serverCache;
  }

  const fresh = await fetchIssTleFromSources(fetchImpl, now);
  serverCache = fresh;
  return fresh;
}
