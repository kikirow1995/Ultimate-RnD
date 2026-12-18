import { create } from 'zustand';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import type { SearchHit, SearchKind } from '../core/engine';

export type SearchFilter = 'all' | SearchKind;

interface SearchPageState {
  query: string;
  filter: SearchFilter;
  setQuery: (query: string) => void;
  setFilter: (filter: SearchFilter) => void;
}

/**
 * The search page's field and filter live here (not in the URL: hash routes carry no
 * query strings), so opening a result and coming back shows the same results.
 */
export const useSearchPage = create<SearchPageState>()((set) => ({
  query: '',
  filter: 'all',
  setQuery: (query) => set(query.trim() ? { query } : { query, filter: 'all' }),
  setFilter: (filter) => set({ filter }),
}));

export type KindCounts = Record<SearchKind, number>;

export function countByKind(hits: SearchHit[]): KindCounts {
  const counts: KindCounts = { doc: 0, folder: 0, tag: 0 };
  for (const h of hits) counts[h.kind]++;
  return counts;
}

/** Documents not in the trash, counted without loading them. */
export function useLiveDocCount(): number | undefined {
  return useLiveQuery(async () => (await db.docs.count()) - (await db.docs.where('deletedAt').above(0).count()), []);
}
