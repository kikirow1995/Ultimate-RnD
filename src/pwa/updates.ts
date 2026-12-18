/**
 * App updates. PwaHost registers the service worker and connects it here, so any screen (for
 * example Settings → About) can show whether a new version is ready, check for one, or apply it.
 */
import { useSyncExternalStore } from 'react';

export interface UpdateState {
  /** A new version is downloaded and waiting: reload to use it. */
  needRefresh: boolean;
  /** The app is cached and opens without a connection. */
  offlineReady: boolean;
  /** Updates can be checked here (false in development, in browsers without service workers, or when registration failed). */
  supported: boolean;
  /** Checking for a new version right now. */
  checking: boolean;
  /** When the last check finished (ms). */
  lastChecked?: number;
}

export type CheckResult = 'update-ready' | 'up-to-date' | 'offline' | 'unsupported' | 'failed';

interface Driver {
  /** Ask the server for a new service worker. */
  check: () => Promise<void>;
  /** Activate the waiting version and reload. */
  apply: () => Promise<void>;
}

let state: UpdateState = { needRefresh: false, offlineReady: false, supported: false, checking: false };
let driver: Driver | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Called by PwaHost. */
export function connectUpdates(d: Driver | null): void {
  driver = d;
  set({ supported: !!d });
}

/** Called by PwaHost when the service worker reports a state change. */
export function reportUpdateState(patch: Partial<Pick<UpdateState, 'needRefresh' | 'offlineReady'>>): void {
  set(patch);
}

export function getUpdateState(): UpdateState {
  return state;
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}

/** Look for a new version now. */
export async function checkForUpdate(): Promise<CheckResult> {
  if (state.needRefresh) return 'update-ready';
  if (!driver) return 'unsupported';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  set({ checking: true });
  try {
    await driver.check();
    // A found update installs in the background; give it a moment to report "waiting".
    await new Promise((r) => setTimeout(r, 1500));
    return state.needRefresh ? 'update-ready' : 'up-to-date';
  } catch {
    return 'failed';
  } finally {
    set({ checking: false, lastChecked: Date.now() });
  }
}

/** Reload into the waiting version (no-op when none is waiting). */
export async function applyUpdate(): Promise<void> {
  if (!driver || !state.needRefresh) return;
  await driver.apply();
}
