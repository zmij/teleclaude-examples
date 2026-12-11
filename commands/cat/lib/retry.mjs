// Polite fetching: Wikimedia (and others) answer 429 Too Many Requests when asked too fast.
// politeFetch wraps a fetch so 429 and 503 answers are retried after a pause: the server's
// Retry-After when it gives one (capped), else a growing back-off.

const RETRY = new Set([429, 503]);

/** Seconds or an HTTP date in Retry-After, as milliseconds; undefined if absent or unreadable. */
export function retryAfterMs(value, now = Date.now()) {
  if (!value) return undefined;
  const s = Number(value);
  if (Number.isFinite(s) && s >= 0) return s * 1000;
  const t = Date.parse(value);
  return Number.isNaN(t) ? undefined : Math.max(0, t - now);
}

/**
 * Returns a fetch that retries 429/503 answers. Options: delays (the back-off, in ms, one per
 * retry), maxWaitMs (a cap on any one pause), sleep (for tests), log.
 */
export function politeFetch(
  fetchImpl,
  { delays = [2_000, 5_000, 10_000], maxWaitMs = 30_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log } = {},
) {
  return async (url, init) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, init);
      if (!RETRY.has(res.status) || attempt >= delays.length) return res;
      const wait = Math.min(retryAfterMs(res.headers?.get?.("retry-after")) ?? delays[attempt], maxWaitMs);
      log?.(`${new URL(url).host} answered ${res.status}; retrying in ${Math.round(wait / 1000)}s`);
      await res.body?.cancel?.().catch(() => {});
      await sleep(wait);
    }
  };
}
