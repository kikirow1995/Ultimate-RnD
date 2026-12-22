/**
 * Reactive data hooks (Dexie liveQuery). Components re-render when the underlying
 * IndexedDB data changes - from any tab or from the background research runner.
 *
 * Every hook returns `undefined` while loading. Hooks that return lists read the slim copies
 * in docList and jobList; useDoc and useJob read the whole record.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { ROOT_ID, type Doc, type DocSummary, type Folder, type ID, type Job, type JobSummary } from '@/types';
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

export function useDocsInFolder(folderId: ID): DocSummary[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.docList.where('folderId').equals(folderId).toArray())
        .filter(notDeleted)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [folderId],
  );
}

export function useDoc(id: ID | undefined): Doc | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.docs.get(id)) ?? null) : null), [id]);
}

/** All live documents, newest first. */
export function useAllDocs(): DocSummary[] | undefined {
  return useLiveQuery(
    async () => (await db.docList.orderBy('updatedAt').reverse().toArray()).filter(notDeleted),
    [],
  );
}

export function useRecentDocs(limit = 12): DocSummary[] | undefined {
  return useLiveQuery(async () => {
    const all = (await db.docList.toArray()).filter(notDeleted);
    return all
      .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
      .slice(0, limit);
  }, [limit]);
}

export function useFavoriteDocs(): DocSummary[] | undefined {
  return useLiveQuery(
    async () => (await db.docList.toArray()).filter((d) => notDeleted(d) && d.favorite).sort((a, b) => b.updatedAt - a.updatedAt),
    [],
  );
}

export function usePinnedDocs(): DocSummary[] | undefined {
  return useLiveQuery(
    async () => (await db.docList.toArray()).filter((d) => notDeleted(d) && d.pinned).sort((a, b) => b.updatedAt - a.updatedAt),
    [],
  );
}

export function useDocsByTag(tag: string): DocSummary[] | undefined {
  return useLiveQuery(
    async () => (await db.docList.where('tags').equals(tag).toArray()).filter(notDeleted).sort((a, b) => b.updatedAt - a.updatedAt),
    [tag],
  );
}

/** Tag -> count across live docs, most used first. */
export function useTags(): { tag: string; count: number }[] | undefined {
  return useLiveQuery(async () => {
    const counts = new Map<string, number>();
    for (const d of (await db.docList.toArray()).filter(notDeleted)) {
      for (const t of d.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, []);
}

export interface TrashContents {
  folders: Folder[];
  docs: DocSummary[];
}

export function useTrash(): TrashContents | undefined {
  return useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).filter((f) => !!f.deletedAt);
    const docs = (await db.docList.toArray()).filter((d) => !!d.deletedAt);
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
    const docs = (await db.docList.toArray()).filter(notDeleted);
    return buildFolderTree(folders, docs);
  }, []);
}

export function buildFolderTree(folders: Folder[], docs: Pick<Doc, 'folderId'>[]) {
  const direct = new Map<ID, number>();
  for (const d of docs) direct.set(d.folderId, (direct.get(d.folderId) ?? 0) + 1);
  const live = new Set(folders.map((f) => f.id));
  const byParent = new Map<ID, Folder[]>();
  const orphans: Folder[] = [];
  for (const f of [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    // Folders whose parent is missing are shown at the top level, after the others.
    if (f.parentId !== ROOT_ID && !live.has(f.parentId)) orphans.push(f);
    else if (byParent.has(f.parentId)) byParent.get(f.parentId)!.push(f);
    else byParent.set(f.parentId, [f]);
  }

  // Level by level rather than by recursion: folders can be nested without limit.
  const roots: FolderNode[] = [];
  const all: { node: FolderNode; parent?: FolderNode }[] = [];
  const seen = new Set<ID>();
  const add = (folder: Folder, parent?: FolderNode) => {
    if (seen.has(folder.id)) return;
    seen.add(folder.id);
    const docCount = direct.get(folder.id) ?? 0;
    const node: FolderNode = { folder, children: [], docCount, totalDocs: docCount, depth: parent ? parent.depth + 1 : 0 };
    (parent ? parent.children : roots).push(node);
    all.push({ node, parent });
  };
  for (const f of [...(byParent.get(ROOT_ID) ?? []), ...orphans]) add(f);
  for (let i = 0; i < all.length; i++) for (const f of byParent.get(all[i].node.folder.id) ?? []) add(f, all[i].node);
  // Children come after their parents, so going backwards adds up whole subtrees.
  for (let i = all.length - 1; i >= 0; i--) {
    const { node, parent } = all[i];
    if (parent) parent.totalDocs += node.totalDocs;
  }
  return { roots, rootDocCount: direct.get(ROOT_ID) ?? 0 };
}

/** Number of docs inside a folder including subfolders. */
export function useFolderDocCount(folderId: ID): number | undefined {
  return useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).filter(notDeleted);
    const ids = [folderId, ...descendantFolderIds(folderId, folders)];
    return (await db.docList.where('folderId').anyOf(ids).toArray()).filter(notDeleted).length;
  }, [folderId]);
}

/* ─────────────────────────── Jobs ─────────────────────────── */

export const ACTIVE_JOB_STATUSES: Job['status'][] = ['queued', 'planning', 'researching', 'writing', 'reviewing', 'finalizing'];

export function useJobs(limit = 100): JobSummary[] | undefined {
  return useLiveQuery(async () => db.jobList.orderBy('createdAt').reverse().limit(limit).toArray(), [limit]);
}

export function useActiveJobs(): JobSummary[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.jobList.where('status').anyOf([...ACTIVE_JOB_STATUSES, 'interrupted']).toArray()).sort(
        (a, b) => b.createdAt - a.createdAt,
      ),
    [],
  );
}

export function useJob(id: ID | undefined): Job | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.jobs.get(id)) ?? null) : null), [id]);
}

/** Finished jobs whose result the user has not opened yet (drives the badge). */
export function useUnseenFinishedJobs(): JobSummary[] | undefined {
  return useLiveQuery(() => db.jobList.where('unseen').equals(1).toArray(), []);
}
