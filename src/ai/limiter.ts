/**
 * Global limit on simultaneous Claude requests, shared by every research run, chat and
 * organiser call. Waiters are served first in, first out. The limit is
 * `settings.maxParallel` (clamped to 1–12), read again on every acquire and whenever the
 * setting changes, so raising it starts queued requests straight away.
 */
import { useSyncExternalStore } from 'react';
import { HOSTED } from '@/lib/hosted';
import { getSettings, useSettings } from '@/stores/settings';

export const MIN_PARALLEL = 1;
/** Inside Claude about two requests run at once, however many are sent. */
export const MAX_PARALLEL = HOSTED ? 2 : 12;

export interface LimiterSnapshot {
  /** Requests holding a slot right now. */
  active: number;
  /** Requests waiting for a slot. */
  queued: number;
  /** The current limit. */
  limit: number;
}

interface Waiter {
  grant: () => void;
}

/** Frees a slot. Safe to call more than once. */
export type ReleaseSlot = () => void;

let active = 0;
const queue: Waiter[] = [];
const listeners = new Set<() => void>();
let snapshot: LimiterSnapshot = { active: 0, queued: 0, limit: currentLimit() };

/** settings.maxParallel as a whole number from 1 to MAX_PARALLEL. */
export function currentLimit(): number {
  const raw = Math.floor(Number(getSettings().maxParallel));
  if (!Number.isFinite(raw)) return MIN_PARALLEL;
  return Math.min(MAX_PARALLEL, Math.max(MIN_PARALLEL, raw));
}

function publish(): void {
  const next = { active, queued: queue.length, limit: currentLimit() };
  if (next.active === snapshot.active && next.queued === snapshot.queued && next.limit === snapshot.limit) return;
  snapshot = next;
  listeners.forEach((l) => l());
}

function pump(): void {
  while (queue.length > 0 && active < currentLimit()) {
    const waiter = queue.shift()!;
    active++;
    waiter.grant();
  }
  publish();
}

function abortError(): DOMException {
  return new DOMException('The request was cancelled.', 'AbortError');
}

/**
 * Wait for a free slot. Resolves with a function that frees it again. Rejects with an
 * AbortError if `signal` aborts while waiting (the waiter leaves the queue).
 * `onQueued` is called once if the request has to wait.
 */
export function acquireSlot(signal?: AbortSignal, onQueued?: () => void): Promise<ReleaseSlot> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<ReleaseSlot>((resolve, reject) => {
    let released = false;
    const release: ReleaseSlot = () => {
      if (released) return;
      released = true;
      active--;
      pump();
    };
    if (queue.length === 0 && active < currentLimit()) {
      active++;
      publish();
      resolve(release);
      return;
    }
    const onAbort = () => {
      const i = queue.indexOf(waiter);
      if (i === -1) return;
      queue.splice(i, 1);
      publish();
      reject(abortError());
    };
    const waiter: Waiter = {
      grant: () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(release);
      },
    };
    queue.push(waiter);
    signal?.addEventListener('abort', onAbort, { once: true });
    publish();
    onQueued?.();
  });
}

/** Run `fn` while holding a slot. */
export async function withSlot<T>(fn: () => Promise<T>, opts: { signal?: AbortSignal; onQueued?: () => void } = {}): Promise<T> {
  const release = await acquireSlot(opts.signal, opts.onQueued);
  try {
    return await fn();
  } finally {
    release();
  }
}

export function limiterSnapshot(): LimiterSnapshot {
  return snapshot;
}

export function subscribeLimiter(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook: `{ active, queued, limit }`, updated live. */
export function useLimiter(): LimiterSnapshot {
  return useSyncExternalStore(subscribeLimiter, limiterSnapshot, limiterSnapshot);
}

// A higher limit should start waiting requests now, not when the next one finishes.
useSettings.subscribe((state, prev) => {
  if (state.maxParallel !== prev.maxParallel) pump();
});
