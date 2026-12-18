/**
 * Recent searches, kept on this device (localStorage) and shared by the search page and
 * the command palette. Newest first, case-insensitive duplicates collapse.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'urnd-recent-searches';
export const MAX_RECENT_SEARCHES = 8;

const listeners = new Set<() => void>();

function read(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

let current = read();

function write(next: string[]) {
  current = next;
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: keep them for this session only */
  }
  listeners.forEach((l) => l());
}

/** Pure: the list after searching for `query`. */
export function withRecent(list: string[], query: string): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (q.length < 2) return list;
  return [q, ...list.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
}

export function addRecentSearch(query: string): void {
  const next = withRecent(current, query);
  if (next !== current) write(next);
}

export function removeRecentSearch(query: string): void {
  write(current.filter((x) => x !== query));
}

export function clearRecentSearches(): void {
  write([]);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    current = read();
    cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function useRecentSearches(): string[] {
  return useSyncExternalStore(subscribe, () => current, () => current);
}
