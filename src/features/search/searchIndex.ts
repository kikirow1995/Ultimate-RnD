// STUB — to be replaced by the home/search agent (E1). Keep the export names and signatures.
import type { ID } from '@/types';

export interface SearchHit {
  kind: 'doc' | 'folder' | 'tag';
  id: ID;
  title: string;
  /** Text around the match, for result previews. */
  snippet?: string;
  emoji?: string;
  /** Folder path label for docs and folders. */
  path?: string;
  score: number;
}

/** Full-text search (MiniSearch, kept in sync with IndexedDB). Fuzzy and prefix matching. */
export function useSearchResults(query: string, opts?: { limit?: number; kinds?: SearchHit['kind'][] }): SearchHit[] {
  void query;
  void opts;
  return [];
}
