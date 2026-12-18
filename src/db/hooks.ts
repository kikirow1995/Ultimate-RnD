/**
 * Reactive data hooks (Dexie liveQuery). Components re-render when the underlying
 * IndexedDB data changes - from any tab or from the background research runner.
 *
 * Every hook returns `undefined` while loading.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { ROOT_ID, type Doc, type Folder, type ID, type Job } from '@/types';
import { descendantFolderIds, folderPath } from './repo';

const notDeleted = <T extends { deletedAt?: number | null }>(x: T) => !x.deletedAt;

export function useFolders(): Folder[] | undefined {
  return useLiveQuery(async () => (await db.folders.toArray()).filter(notDeleted), []);
}

export function useFolder(id: ID | undefined): Folder | null | undefined {
  return useLiveQuery(async () => {
    if (!id || id === ROOT_ID) return null;
    const f = await db.folders.get(id);
    return f && !f.deletedAt ? f : null;
  }, [id]);
}

/** Breadcrumb path from the top level down to `id`. */
export function useFolderPath(id: ID | undefined): Folder[] | undefined {
  const folders = useFolders();
  if (!folders) return undefined;
  if (!id || id === ROOT_ID) return [];
  return folderPath(id, folders);
}

export function useChildFolders(parentId: ID): Folder[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.folders.where('parentId').equals(parentId).toArray())
        .filter(notDeleted)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [parentId],
  );
}

export function useDocsInFolder(folderId: ID): Doc[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.docs.where('folderId').equals(folderId).toArray())
        .filter(notDeleted)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [folderId],
  );
}

export function useDoc(id: ID | undefined): Doc | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.docs.get(id)) ?? null) : null), [id]);
}

/** All live documents, newest first. */
export function useAllDocs(): Doc[] | undefined {
  return useLiveQuery(
    async () => (await db.docs.orderBy('updatedAt').reverse().toArray()).filter(notDeleted),
    [],
  );
}

export function useRecentDocs(limit = 12): Doc[] | undefined {
  return useLiveQuery(async () => {
    const all = (await db.docs.toArray()).filter(notDeleted);
    return all
      .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
      .slice(0, limit);
  }, [limit]);
}

export function useFavoriteDocs(): Doc[] | undefined {
  return useLiveQuery(
    async () => (await db.docs.toArray()).filter((d) => notDeleted(d) && d.favorite).sort((a, b) => b.updatedAt - a.updatedAt),
    [],
  );
}

export function usePinnedDocs(): Doc[] | undefined {
  return useLiveQuery(
    async () => (await db.docs.toArray()).filter((d) => notDeleted(d) && d.pinned).sort((a, b) => b.updatedAt - a.updatedAt),
    [],
  );
}

export function useDocsByTag(tag: string): Doc[] | undefined {
  return useLiveQuery(
    async () => (await db.docs.where('tags').equals(tag).toArray()).filter(notDeleted).sort((a, b) => b.updatedAt - a.updatedAt),
    [tag],
  );
}

/** Tag -> count across live docs, most used first. */
export function useTags(): { tag: string; count: number }[] | undefined {
  return useLiveQuery(async () => {
    const counts = new Map<string, number>();
    for (const d of (await db.docs.toArray()).filter(notDeleted)) {
      for (const t of d.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, []);
}

export interface TrashContents {
  folders: Folder[];
  docs: Doc[];
}

export function useTrash(): TrashContents | undefined {
  return useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).filter((f) => !!f.deletedAt);
    const docs = (await db.docs.toArray()).filter((d) => !!d.deletedAt);
    return {
      folders: folders.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
      docs: docs.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    };
  }, []);
}

export interface FolderNode {
  folder: Folder;
  children: FolderNode[];
  /** Docs directly inside. */
  docCount: number;
  /** Docs inside, including all subfolders. */
  totalDocs: number;
  depth: number;
}

/** The whole folder tree with document counts. */
export function useFolderTree(): { roots: FolderNode[]; rootDocCount: number } | undefined {
  return useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).filter(notDeleted);
    const docs = (await db.docs.toArray()).filter(notDeleted);
    return buildFolderTree(folders, docs);
  }, []);
}

export function buildFolderTree(folders: Folder[], docs: Pick<Doc, 'folderId'>[]) {
  const direct = new Map<ID, number>();
  for (const d of docs) direct.set(d.folderId, (direct.get(d.folderId) ?? 0) + 1);
  const byParent = new Map<ID, Folder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? [];
    list.push(f);
    byParent.set(f.parentId, list);
  }
  const live = new Set(folders.map((f) => f.id));
  const build = (parentId: ID, depth: number, seen: Set<ID>): FolderNode[] =>
    (byParent.get(parentId) ?? [])
      .filter((f) => !seen.has(f.id))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((f) => {
        const nextSeen = new Set(seen).add(f.id);
        const children = build(f.id, depth + 1, nextSeen);
        const docCount = direct.get(f.id) ?? 0;
        return {
          folder: f,
          children,
          docCount,
          totalDocs: docCount + children.reduce((s, c) => s + c.totalDocs, 0),
          depth,
        };
      });
  // Folders whose parent is missing are shown at the top level.
  const orphans = folders.filter((f) => f.parentId !== ROOT_ID && !live.has(f.parentId));
  const roots = build(ROOT_ID, 0, new Set());
  for (const o of orphans) {
    const children = build(o.id, 1, new Set([o.id]));
    const docCount = direct.get(o.id) ?? 0;
    roots.push({ folder: o, children, docCount, totalDocs: docCount + children.reduce((s, c) => s + c.totalDocs, 0), depth: 0 });
  }
  return { roots, rootDocCount: direct.get(ROOT_ID) ?? 0 };
}

/** Number of docs inside a folder including subfolders. */
export function useFolderDocCount(folderId: ID): number | undefined {
  return useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).filter(notDeleted);
    const ids = [folderId, ...descendantFolderIds(folderId, folders)];
    return (await db.docs.where('folderId').anyOf(ids).toArray()).filter(notDeleted).length;
  }, [folderId]);
}

/* ─────────────────────────── Jobs ─────────────────────────── */

export const ACTIVE_JOB_STATUSES: Job['status'][] = ['queued', 'planning', 'researching', 'writing', 'reviewing', 'finalizing'];

export function useJobs(limit = 100): Job[] | undefined {
  return useLiveQuery(async () => db.jobs.orderBy('createdAt').reverse().limit(limit).toArray(), [limit]);
}

export function useActiveJobs(): Job[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.jobs.where('status').anyOf([...ACTIVE_JOB_STATUSES, 'interrupted']).toArray()).sort(
        (a, b) => b.createdAt - a.createdAt,
      ),
    [],
  );
}

export function useJob(id: ID | undefined): Job | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.jobs.get(id)) ?? null) : null), [id]);
}

/** Finished jobs whose result the user has not opened yet (drives the badge). */
export function useUnseenFinishedJobs(): Job[] | undefined {
  return useLiveQuery(async () => (await db.jobs.where('status').equals('done').toArray()).filter((j) => !j.seen), []);
}
