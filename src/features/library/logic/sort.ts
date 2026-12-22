/** Ordering for library views (settings.librarySort). Pure, so it is unit tested. */
import type { DocSummary, Folder, ID } from '@/types';

export type LibrarySort = 'updated' | 'created' | 'name';

export const SORT_LABELS: Record<LibrarySort, string> = {
  updated: 'Last updated',
  created: 'Date created',
  name: 'Name',
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const compareNames = (a: string, b: string): number => collator.compare(a, b);

/**
 * Sort documents. Pinned documents come first (like pinned notes) unless `pinnedFirst`
 * is false; ties fall back to the title so the order is stable between renders.
 */
export function sortDocs(docs: readonly DocSummary[], sort: LibrarySort, opts: { pinnedFirst?: boolean } = {}): DocSummary[] {
  const pinnedFirst = opts.pinnedFirst ?? true;
  return [...docs].sort((a, b) => {
    if (pinnedFirst && !!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    let d = 0;
    if (sort === 'name') d = compareNames(a.title, b.title);
    else if (sort === 'created') d = b.createdAt - a.createdAt;
    else d = b.updatedAt - a.updatedAt;
    return d || compareNames(a.title, b.title) || a.id.localeCompare(b.id);
  });
}

/**
 * Sort folders. "updated" uses the latest activity inside the folder (its own edits or
 * any document below it) when `activity` is given, so busy folders float up.
 */
export function sortFolders(folders: readonly Folder[], sort: LibrarySort, activity?: ReadonlyMap<ID, number>): Folder[] {
  return [...folders].sort((a, b) => {
    let d = 0;
    if (sort === 'created') d = b.createdAt - a.createdAt;
    else if (sort === 'updated') d = (activity?.get(b.id) ?? b.updatedAt) - (activity?.get(a.id) ?? a.updatedAt);
    return d || compareNames(a.name, b.name) || a.id.localeCompare(b.id);
  });
}
