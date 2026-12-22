/** Folders + documents loaded once and indexed (counts, children, activity) for library views. */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { useAllDocs, useFolders } from '@/db/hooks';
import { buildLibraryIndex, type LibraryIndex } from '../logic/tree';
import type { DocSummary, Folder, ID } from '@/types';

export interface LibraryData {
  folders: Folder[];
  docs: DocSummary[];
  index: LibraryIndex;
}

/** undefined while loading. */
export function useLibraryData(): LibraryData | undefined {
  const folders = useFolders();
  const docs = useAllDocs();
  return useMemo(() => (folders && docs ? { folders, docs, index: buildLibraryIndex(folders, docs) } : undefined), [folders, docs]);
}

/** Folder structure only (cheap): for drop validation and pickers. */
export function useFolderIndex(): LibraryIndex | undefined {
  const folders = useFolders();
  return useMemo(() => (folders ? buildLibraryIndex(folders, []) : undefined), [folders]);
}

/** Live documents directly in each folder. */
export function useDirectDocCounts(): Map<ID, number> | undefined {
  return useLiveQuery(async () => {
    const counts = new Map<ID, number>();
    for (const d of await db.docList.toArray()) if (!d.deletedAt) counts.set(d.folderId, (counts.get(d.folderId) ?? 0) + 1);
    return counts;
  }, []);
}
