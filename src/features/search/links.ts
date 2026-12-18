import { paths } from '@/app/paths';
import type { SearchHit } from './core/engine';

/** Where a search result leads. */
export const hitHref = (hit: Pick<SearchHit, 'kind' | 'id'>): string =>
  hit.kind === 'doc' ? paths.doc(hit.id) : hit.kind === 'folder' ? paths.library(hit.id) : paths.tag(hit.id);
