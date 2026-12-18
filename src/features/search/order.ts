import type { SearchHit, SearchKind } from './core/engine';
import { foldPhrase } from './core/terms';

const ORDER: readonly SearchKind[] = ['doc', 'folder', 'tag'];

/**
 * The order result groups appear in: documents, folders, tags, except that a group holding
 * something named exactly what was typed (the "Work" folder for "work") moves to the front.
 */
export function kindOrder(hits: SearchHit[], query: string): SearchKind[] {
  const wanted = foldPhrase(query);
  const exact = (kind: SearchKind) => hits.some((h) => h.kind === kind && foldPhrase(h.title) === wanted);
  return [...ORDER].sort((a, b) => Number(exact(b)) - Number(exact(a)));
}
