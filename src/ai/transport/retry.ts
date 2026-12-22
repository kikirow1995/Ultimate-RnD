/**
 * Timing helpers for automatic retries: backoff with jitter, the server's retry-after
 * hint, abortable waits, and waiting for the app to be visible and online again (a PWA
 * that was backgrounded loses its connections; retrying while hidden just fails again).
 */

/** Tunable so tests can use tiny waits. */
export const retryPolicy = {
  /** Total tries per request, the first one included. */
  maxAttempts: 4,
  /**
   * Total tries for a research request that can't get through at all. Nothing is billed for
   * those, so a run waits out a couple of minutes without signal (a tunnel, a lift).
   */
  maxUnreachable: 8,
  baseDelayMs: 2_000,
  maxDelayMs: 30_000,
  /** Cap on how long we honour a retry-after header. */
  maxRetryAfterMs: 120_000,
};

/** The error every cancelled wait or request rejects with. */
export function abortError(): DOMException {
  return new DOMException('The request was cancelled.', 'AbortError');
}

/** How long the server asked us to wait (retry-after-ms, or retry-after in seconds or as a date). */
export function retryAfterMs(headers: Headers | null | undefined): number | undefined {
  if (!headers) return undefined;
  const ms = headers.get('retry-after-ms');
  if (ms !== null && ms.trim() !== '') {
    const n = Number(ms);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  const after = headers.get('retry-after');
  if (after === null || after.trim() === '') return undefined;
  const seconds = Number(after);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(after);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
}

/**
 * Wait before retry number `retry` (1 = first retry): the server's hint when it gave one,
 * otherwise exponential backoff with ±25% jitter.
 */
export function retryDelay(retry: number, serverHintMs?: number): number {
  if (serverHintMs !== undefined) return Math.min(serverHintMs, retryPolicy.maxRetryAfterMs);
  const exp = Math.min(retryPolicy.baseDelayMs * 2 ** Math.max(0, retry - 1), retryPolicy.maxDelayMs);
  return Math.round(exp * (0.75 + Math.random() * 0.5));
}

/** setTimeout as a promise that rejects with an AbortError when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Resolve on the first `type` event from `target` (or reject on abort). */
function nextEvent(target: EventTarget, type: string, done: () => boolean, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      target.removeEventListener(type, onEvent);
      signal?.removeEventListener('abort', onAbort);
    };
    const onEvent = () => {
      if (!done()) return;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    target.addEventListener(type, onEvent);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * After a network failure: wait until the page is visible and the device is online.
 * Returns true if it had to wait.
 */
export async function waitUntilReachable(signal?: AbortSignal): Promise<boolean> {
  let waited = false;
  if (isHidden()) {
    waited = true;
    await nextEvent(document, 'visibilitychange', () => !isHidden(), signal);
  }
  if (isOffline() && typeof window !== 'undefined') {
    waited = true;
    await nextEvent(window, 'online', () => !isOffline(), signal);
  }
  return waited;
}
