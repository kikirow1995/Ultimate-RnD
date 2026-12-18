/**
 * Coordination between tabs of the app.
 *
 * Web Locks keep each research run in exactly one tab. The tab that runs a job holds the
 * lock "urnd-job:<id>" for as long as the run lasts; the browser releases it when the run
 * ends or the tab closes. Another tab can therefore tell a live run from an abandoned one,
 * and can wait for the lock to learn the moment the running tab goes away.
 *
 * A BroadcastChannel carries "stop this job" requests, so cancelling or deleting a job in
 * one tab stops it at once in the tab that is running it.
 *
 * Where these APIs are unavailable every helper degrades to "single tab" behaviour.
 */
import type { StopReason } from './errors';

const PREFIX = 'urnd-job:';
const CHANNEL = 'urnd-jobs';

/** Returned instead of running when another tab holds the job's lock. */
export const LOCKED: unique symbol = Symbol('locked');

function lockManager(): LockManager | null {
  // happy-dom and some older browsers expose `navigator.locks` as null.
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
}

/** Run `fn` while holding the job's lock, or resolve to LOCKED at once if another tab holds it. */
export async function withJobLock<T>(id: string, fn: () => Promise<T>): Promise<T | typeof LOCKED> {
  const locks = lockManager();
  if (!locks) return fn();
  let entered = false;
  try {
    return await locks.request(PREFIX + id, { ifAvailable: true }, async (lock): Promise<T | typeof LOCKED> => {
      entered = true;
      return lock ? fn() : LOCKED;
    });
  } catch (err) {
    if (entered) throw err;
    return fn(); // the Locks API itself failed (e.g. a sandboxed frame): run without it
  }
}

/**
 * Wait until nobody holds the job's lock (its run ended or its tab closed), then run `fn`
 * while holding it. Resolves to undefined without running `fn` when Web Locks are
 * unavailable or the wait is aborted.
 */
export async function whenJobLockFree<T>(id: string, fn: () => Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
  const locks = lockManager();
  if (!locks) return undefined;
  try {
    return await locks.request(PREFIX + id, signal ? { signal } : {}, async () => fn());
  } catch (err) {
    if (signal?.aborted) return undefined;
    throw err;
  }
}

/* ───────────── Stop requests ───────────── */

interface StopMessage {
  type: 'stop';
  id: string;
  reason: StopReason;
}

const isStopMessage = (v: unknown): v is StopMessage =>
  typeof v === 'object' &&
  v !== null &&
  (v as StopMessage).type === 'stop' &&
  typeof (v as StopMessage).id === 'string' &&
  ((v as StopMessage).reason === 'cancelled' || (v as StopMessage).reason === 'deleted');

let channel: BroadcastChannel | null | undefined;

function stopChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    try {
      channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
    } catch {
      channel = null;
    }
  }
  return channel;
}

/** Ask the other tabs to stop a job if they are running it. */
export function broadcastStop(id: string, reason: StopReason): void {
  try {
    stopChannel()?.postMessage({ type: 'stop', id, reason } satisfies StopMessage);
  } catch {
    /* the channel is closed: the other tab notices at its next save */
  }
}

/** Call `fn` when another tab asks for a job to stop. */
export function onStopRequest(fn: (id: string, reason: StopReason) => void): void {
  stopChannel()?.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (isStopMessage(event.data)) fn(event.data.id, event.data.reason);
  });
}
