/** Longest a visitor waits on any one source before the page carries on without it. */
export const SOURCE_TIMEOUT_MS = 8000;

export const EPA_UNAVAILABLE_TEXT = "Water quality unavailable, check beaches.ie";

/**
 * Loads one live source as JSON. Any failure (HTTP error, no network, bad JSON, or
 * more than `timeoutMs`) rejects with `failureText`, which is safe to show visitors.
 * The timeout covers reading the body as well as the headers.
 */
export async function fetchSource<T>(
  url: string,
  {
    failureText,
    signal,
    init,
    timeoutMs = SOURCE_TIMEOUT_MS,
  }: { failureText: string; signal?: AbortSignal; init?: RequestInit; timeoutMs?: number },
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch {
    throw new Error(failureText);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
