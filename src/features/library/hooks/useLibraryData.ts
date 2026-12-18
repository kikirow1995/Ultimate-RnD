/** Folders + documents loaded once and indexed (counts, children, activity) for library views. */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { useAllDocs, useFolders } from '@/db/hooks';
import { buildLibraryIndex, type LibraryIndex } from '../logic/tree';
import type { Doc, Folder, ID } from '@/types';

export interface LibraryData {
  folders: Folder[];
  docs: Doc[];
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

/**
 * Live documents per folder id, read from the folderId index only (no document bodies),
 * so always-visible views like the sidebar stay light.
 */
export function useDirectDocCounts(): Map<ID, number> | undefined {
  return useLiveQuery(
    () =>
      db.transaction('r', db.docs, async () => {
        const trashed = new Set(await db.docs.where('deletedAt').above(0).primaryKeys());
        const counts = new Map<ID, number>();
        await db.docs.orderBy('folderId').eachKey((key, cursor) => {
          if (trashed.has(cursor.primaryKey)) return;
          const id = String(key);
          counts.set(id, (counts.get(id) ?? 0) + 1);
        });
        return counts;
      }),
    [],
  );
}
