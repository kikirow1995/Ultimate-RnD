/**
 * Full-text search over the library (MiniSearch, kept in sync with IndexedDB).
 *
 * The index is built lazily on first use (or when the browser is idle after start-up) and
 * updated incrementally from a Dexie liveQuery while any search UI is open. Matching is
 * fuzzy and prefix-based; every word must match, falling back to any word when nothing does.
 */
import { useDeferredValue, useEffect, useMemo, useSyncExternalStore } from 'react';
import { liveQuery, type Subscription } from 'dexie';
import { db } from '@/db/db';
import type { Doc, Folder } from '@/types';
import { SearchEngine, type EngineSearchOptions, type MatchMode, type SearchHit, type SearchKind } from './core/engine';

export type { SearchHit, SearchKind, MatchMode } from './core/engine';
export type { TextRange } from './core/snippet';

export type IndexStatus = 'idle' | 'building' | 'ready' | 'error';

interface Snapshot {
  status: IndexStatus;
  /** Bumped whenever results could change. */
  version: number;
}

interface LibrarySnapshot {
  docs: Doc[];
  folders: Folder[];
}

/** The most documents indexed before anyone searches. */
export const WARM_UP_TO = 150;

const readLibrary = async (): Promise<LibrarySnapshot> => {
  const [docs, folders] = await Promise.all([db.docs.toArray(), db.folders.toArray()]);
  return { docs, folders };
};

/** One engine for the whole app, fed by IndexedDB. Exported for tests. */
export class SearchStore {
  readonly engine = new SearchEngine();
  private snapshot: Snapshot = { status: 'idle', version: 0 };
  private listeners = new Set<() => void>();
  private consumers = 0;
  private subscription: Subscription | null = null;
  private applying: Promise<void> | null = null;
  private queued: LibrarySnapshot | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Snapshot => this.snapshot;

  private set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Start live updates while something is searching. Returns the release function. */
  acquire = (): (() => void) => {
    this.consumers++;
    if (this.consumers === 1) this.watch();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.consumers--;
      if (this.consumers === 0) this.unwatch();
    };
  };

  /**
   * Build the index ahead of time without staying subscribed (idle warm-up). Not for a big
   * library: that takes seconds of a phone's time each time the app opens, searching or not.
   */
  async warm(): Promise<void> {
    if (this.snapshot.status !== 'idle') return;
    try {
      if ((await db.docs.count()) > WARM_UP_TO) return;
      await this.apply(await readLibrary());
    } catch (err) {
      this.fail(err);
    }
  }

  /** Resolves once queued updates have been applied (tests, and awaiting a first build). */
  async settled(): Promise<void> {
    while (this.applying) await this.applying;
  }

  private watch() {
    this.subscription = liveQuery(readLibrary).subscribe({
      next: (lib) => void this.apply(lib),
      error: (err: unknown) => this.fail(err),
    });
  }

  private unwatch() {
    this.subscription?.unsubscribe();
    this.subscription = null;
  }

  private fail(err: unknown) {
    console.error('[search] could not read the library', err);
    this.set({ status: 'error' });
  }

  /** Apply a library snapshot; snapshots arriving mid-update are coalesced. */
  private apply(lib: LibrarySnapshot): Promise<void> {
    if (this.applying) {
      this.queued = lib;
      return this.applying;
    }
    this.applying = (async () => {
      let next: LibrarySnapshot | null = lib;
      while (next) {
        this.queued = null;
        if (this.snapshot.status !== 'ready') this.set({ status: 'building' });
        try {
          const changed = await this.engine.sync(next.docs, next.folders);
          if (changed || this.snapshot.status !== 'ready') this.set({ status: 'ready', version: this.snapshot.version + 1 });
        } catch (err) {
          this.fail(err);
        }
        next = this.queued;
      }
      this.applying = null;
    })();
    return this.applying;
  }

  search(query: string, opts?: EngineSearchOptions) {
    return this.engine.search(query, opts);
  }
}

export const searchStore = new SearchStore();

/** Build the index when the browser is idle, so the first ⌘K is instant (in all but a big library). */
export function warmSearchIndex(): () => void {
  const run = () => void searchStore.warm();
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 4000 });
    return () => window.cancelIdleCallback(id);
  }
  const t = setTimeout(run, 1500);
  return () => clearTimeout(t);
}

export interface UseSearchOptions {
  limit?: number;
  kinds?: SearchKind[];
  perKind?: Partial<Record<SearchKind, number>>;
}

export interface SearchOutcome {
  hits: SearchHit[];
  mode: MatchMode;
  status: IndexStatus;
  /** The query these results are for (lags behind typing while a big index searches). */
  query: string;
}

/** Search with match details (AND/OR mode, index status). Re-runs when the library changes. */
export function useSearch(query: string, opts: UseSearchOptions = {}): SearchOutcome {
  const snap = useSyncExternalStore(searchStore.subscribe, searchStore.getSnapshot, searchStore.getSnapshot);
  useEffect(() => searchStore.acquire(), []);
  const deferred = useDeferredValue(query);
  // Options are compared by value so callers can pass inline arrays and objects.
  const kindsKey = opts.kinds?.join(',') ?? '';
  const perKindKey = opts.perKind ? JSON.stringify(opts.perKind) : '';
  const limit = opts.limit;
  return useMemo(() => {
    const kinds = kindsKey ? (kindsKey.split(',') as SearchKind[]) : undefined;
    const perKind = perKindKey ? (JSON.parse(perKindKey) as UseSearchOptions['perKind']) : undefined;
    const res = snap.status === 'ready' ? searchStore.search(deferred, { limit, kinds, perKind }) : null;
    return { hits: res?.hits ?? [], mode: res?.mode ?? 'none', status: snap.status, query: deferred };
  }, [deferred, snap, limit, kindsKey, perKindKey]);
}

/** Full-text search (MiniSearch, kept in sync with IndexedDB). Fuzzy and prefix matching. */
export function useSearchResults(query: string, opts?: { limit?: number; kinds?: SearchHit['kind'][] }): SearchHit[] {
  return useSearch(query, { limit: opts?.limit, kinds: opts?.kinds }).hits;
}
