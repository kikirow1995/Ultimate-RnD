/** Quick filters shown at the top of the library. */
import { ROOT_ID, type DocSummary, type ID } from '@/types';

export type QuickFilter = 'all' | 'favorites' | 'notes' | 'imported' | 'unfiled';

export const QUICK_FILTERS: { id: QuickFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favourites' },
  { id: 'notes', label: 'Notes' },
  { id: 'imported', label: 'Imported' },
  { id: 'unfiled', label: 'Not in a folder' },
];

/** A document is unfiled when it sits at the top level, or its folder no longer exists. */
export function isUnfiled(doc: Pick<DocSummary, 'folderId'>, liveFolderIds: ReadonlySet<ID>): boolean {
  return doc.folderId === ROOT_ID || !liveFolderIds.has(doc.folderId);
}

/** Documents matching a quick filter, across the whole library ('all' returns everything). */
export function applyQuickFilter(docs: readonly DocSummary[], filter: QuickFilter, liveFolderIds: ReadonlySet<ID>): DocSummary[] {
  switch (filter) {
    case 'all':
      return [...docs];
    case 'favorites':
      return docs.filter((d) => d.favorite);
    case 'notes':
      return docs.filter((d) => d.kind === 'note');
    case 'imported':
      return docs.filter((d) => d.kind === 'imported');
    case 'unfiled':
      return docs.filter((d) => isUnfiled(d, liveFolderIds));
  }
}

/** Number of documents per quick filter (for chip counts). */
export function quickFilterCounts(docs: readonly DocSummary[], liveFolderIds: ReadonlySet<ID>): Record<QuickFilter, number> {
  const counts: Record<QuickFilter, number> = { all: docs.length, favorites: 0, notes: 0, imported: 0, unfiled: 0 };
  for (const d of docs) {
    if (d.favorite) counts.favorites++;
    if (d.kind === 'note') counts.notes++;
    if (d.kind === 'imported') counts.imported++;
    if (isUnfiled(d, liveFolderIds)) counts.unfiled++;
  }
  return counts;
}

/** Most recently opened documents, newest first. */
export function recentlyOpened(docs: readonly DocSummary[], limit = 10): DocSummary[] {
  return docs
    .filter((d) => !!d.lastOpenedAt)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, limit);
}
