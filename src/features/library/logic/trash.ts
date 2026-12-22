/** Group trashed items by the operation that deleted them, so a batch restores as one. */
import type { DocSummary, Folder, ID } from '@/types';

export interface TrashGroup {
  key: string;
  /** null for items trashed without a batch id (older data). */
  batch: string | null;
  deletedAt: number;
  /** Folders deleted directly (not inside another folder of the same batch). */
  folders: Folder[];
  /** Documents deleted directly (not inside a folder of the same batch). */
  docs: DocSummary[];
  /** Every document in the batch, including those inside its folders. */
  docCount: number;
  /** Every folder in the batch, including subfolders. */
  folderCount: number;
  /** Documents inside each top-level folder of the batch (any depth). */
  docsInside: Map<ID, number>;
}

export function groupTrash(folders: readonly Folder[], docs: readonly DocSummary[]): TrashGroup[] {
  const groups = new Map<string, { folders: Folder[]; docs: DocSummary[]; batch: string | null }>();
  const keyOf = (x: { id: ID; deletedBatch?: string | null }) => x.deletedBatch ?? `single:${x.id}`;
  for (const f of folders) {
    const k = keyOf(f);
    const g = groups.get(k) ?? { folders: [], docs: [], batch: f.deletedBatch ?? null };
    g.folders.push(f);
    groups.set(k, g);
  }
  for (const d of docs) {
    const k = keyOf(d);
    const g = groups.get(k) ?? { folders: [], docs: [], batch: d.deletedBatch ?? null };
    g.docs.push(d);
    groups.set(k, g);
  }

  const out: TrashGroup[] = [];
  for (const [key, g] of groups) {
    const ids = new Set(g.folders.map((f) => f.id));
    const topFolders = g.folders.filter((f) => !ids.has(f.parentId));
    const topDocs = g.docs.filter((d) => !ids.has(d.folderId));
    // Map every folder in the batch to its top-level ancestor within the batch.
    const parentOf = new Map(g.folders.map((f) => [f.id, f.parentId]));
    const topOf = (id: ID): ID => {
      let cur = id;
      const seen = new Set<ID>();
      while (ids.has(parentOf.get(cur) ?? '') && !seen.has(cur)) {
        seen.add(cur);
        cur = parentOf.get(cur)!;
      }
      return cur;
    };
    const docsInside = new Map<ID, number>();
    for (const d of g.docs) {
      if (!ids.has(d.folderId)) continue;
      const top = topOf(d.folderId);
      docsInside.set(top, (docsInside.get(top) ?? 0) + 1);
    }
    const deletedAt = Math.max(0, ...g.folders.map((f) => f.deletedAt ?? 0), ...g.docs.map((d) => d.deletedAt ?? 0));
    out.push({
      key,
      batch: g.batch,
      deletedAt,
      folders: topFolders,
      docs: topDocs,
      docCount: g.docs.length,
      folderCount: g.folders.length,
      docsInside,
    });
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt);
}
