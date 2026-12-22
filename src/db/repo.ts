/**
 * Library operations: folders (unlimited nesting), documents, trash, versions.
 * All writes go through here so invariants hold (no folder cycles, trash is restorable,
 * word counts stay fresh).
 */
import { db } from './db';
import { ROOT_ID, type Doc, type DocVersion, type Folder, type FolderColor, type ID, type Source } from '@/types';
import { countWords, hashHue, PATH_SEPARATOR, readingMinutes, uid } from '@/lib/utils';
import { FOLDER_PALETTE, pickFolderColor } from '@/features/library/logic/look';

const MAX_VERSIONS_PER_DOC = 25;

/* ─────────────────────────── Folders ─────────────────────────── */

export async function createFolder(input: {
  name: string;
  parentId?: ID;
  emoji?: string;
  color?: Folder['color'];
  description?: string;
  createdBy?: Folder['createdBy'];
}): Promise<Folder> {
  const now = Date.now();
  const parentId = input.parentId ?? ROOT_ID;
  if (parentId !== ROOT_ID) {
    const parent = await db.folders.get(parentId);
    if (!parent || parent.deletedAt) throw new Error('Parent folder not found');
  }
  const folder: Folder = {
    id: uid('f_'),
    parentId,
    name: input.name.trim() || 'Untitled folder',
    emoji: input.emoji,
    // Folders made without a colour (seeded, imported, filed by the AI) still get a pleasant one.
    color: input.color ?? (await freshFolderColor(parentId)),
    description: input.description,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    createdBy: input.createdBy ?? 'user',
  };
  await db.folders.add(folder);
  return folder;
}

/** A colour none of the folder's siblings use yet (never the neutral slate). */
async function freshFolderColor(parentId: ID): Promise<FolderColor> {
  const siblings = await db.folders.where('parentId').equals(parentId).filter((f) => !f.deletedAt).toArray();
  return pickFolderColor(siblings.map((f) => f.color), FOLDER_PALETTE);
}

export async function updateFolder(id: ID, patch: Partial<Omit<Folder, 'id' | 'parentId'>>): Promise<void> {
  await db.folders.update(id, { ...patch, updatedAt: Date.now() });
}

/** All live (not trashed) folders. */
export async function getAllFolders(): Promise<Folder[]> {
  return (await db.folders.toArray()).filter((f) => !f.deletedAt);
}

/** Ids of every folder below `id` (not including `id`). */
export function descendantFolderIds(id: ID, folders: Folder[]): ID[] {
  const byParent = new Map<ID, Folder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? [];
    list.push(f);
    byParent.set(f.parentId, list);
  }
  const out: ID[] = [];
  const stack = [id];
  const seen = new Set<ID>([id]);
  while (stack.length) {
    const cur = stack.pop()!;
    for (const child of byParent.get(cur) ?? []) {
      if (seen.has(child.id)) continue; // defensive against corrupted cycles
      seen.add(child.id);
      out.push(child.id);
      stack.push(child.id);
    }
  }
  return out;
}

/** Ancestors from the top level down to (and including) `id`. */
export function folderPath(id: ID, folders: Folder[]): Folder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: Folder[] = [];
  const seen = new Set<ID>();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = cur.parentId === ROOT_ID ? undefined : byId.get(cur.parentId);
  }
  return path;
}

/** "Projects / Energy / Batteries" */
export function folderPathLabel(id: ID, folders: Folder[]): string {
  if (id === ROOT_ID) return 'Library';
  return folderPath(id, folders)
    .map((f) => f.name)
    .join(PATH_SEPARATOR);
}

/** Can `folderId` be moved under `newParentId` without creating a cycle? */
export function canMoveFolder(folderId: ID, newParentId: ID, folders: Folder[]): boolean {
  if (folderId === newParentId) return false;
  if (newParentId === ROOT_ID) return true;
  return !descendantFolderIds(folderId, folders).includes(newParentId);
}

export async function moveFolder(folderId: ID, newParentId: ID): Promise<void> {
  await db.transaction('rw', db.folders, async () => {
    const folders = await getAllFolders();
    if (!canMoveFolder(folderId, newParentId, folders)) {
      throw new Error('A folder can’t be moved inside itself');
    }
    if (newParentId !== ROOT_ID && !folders.some((f) => f.id === newParentId)) {
      throw new Error('Destination folder not found');
    }
    await db.folders.update(folderId, { parentId: newParentId, updatedAt: Date.now() });
  });
}

/**
 * Find or create a nested folder path by name (case-insensitive), e.g.
 * ["Work", "Competitors", "EV makers"]. Returns the id of the deepest folder.
 */
export async function ensureFolderPath(
  names: string[],
  opts: { parentId?: ID; createdBy?: Folder['createdBy']; emojis?: (string | undefined)[] } = {},
): Promise<ID> {
  let parentId = opts.parentId ?? ROOT_ID;
  const clean = names.map((n) => n.trim()).filter(Boolean);
  for (let i = 0; i < clean.length; i++) {
    const name = clean[i];
    const siblings = (await db.folders.where('parentId').equals(parentId).toArray()).filter((f) => !f.deletedAt);
    const existing = siblings.find((f) => f.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      parentId = existing.id;
    } else {
      const created = await createFolder({
        name,
        parentId,
        emoji: opts.emojis?.[i],
        createdBy: opts.createdBy ?? 'ai',
      });
      parentId = created.id;
    }
  }
  return parentId;
}

/** Move a folder (with all subfolders and documents) to the trash. */
export async function trashFolder(id: ID): Promise<string> {
  const batch = uid('b_');
  const now = Date.now();
  await db.transaction('rw', db.folders, db.docs, async () => {
    const folders = await getAllFolders();
    const ids = [id, ...descendantFolderIds(id, folders)];
    await db.folders.where('id').anyOf(ids).modify({ deletedAt: now, deletedBatch: batch });
    await db.docs
      .where('folderId')
      .anyOf(ids)
      .filter((d) => !d.deletedAt)
      .modify({ deletedAt: now, deletedBatch: batch });
  });
  return batch;
}

/** Restore everything trashed in one operation. Orphans are re-parented to the top level. */
export async function restoreBatch(batch: string): Promise<void> {
  await db.transaction('rw', db.folders, db.docs, async () => {
    const all = await db.folders.toArray();
    const restoring = new Set(all.filter((f) => f.deletedBatch === batch).map((f) => f.id));
    const live = new Set(all.filter((f) => !f.deletedAt).map((f) => f.id));
    for (const f of all.filter((x) => x.deletedBatch === batch)) {
      const parentOk = f.parentId === ROOT_ID || live.has(f.parentId) || restoring.has(f.parentId);
      await db.folders.update(f.id, {
        deletedAt: null,
        deletedBatch: null,
        parentId: parentOk ? f.parentId : ROOT_ID,
        updatedAt: Date.now(),
      });
    }
    const docs = await db.docs.filter((d) => d.deletedBatch === batch).toArray();
    for (const d of docs) {
      const folderOk = d.folderId === ROOT_ID || live.has(d.folderId) || restoring.has(d.folderId);
      await db.docs.update(d.id, {
        deletedAt: null,
        deletedBatch: null,
        folderId: folderOk ? d.folderId : ROOT_ID,
      });
    }
  });
}

/**
 * Bring back trashed folders that have no batch (older data). Like restoreBatch, a folder
 * whose parent is gone (or still in the Trash) comes back at the top level instead of
 * disappearing into a folder nobody can see.
 */
export async function restoreFolders(ids: ID[]): Promise<void> {
  await db.transaction('rw', db.folders, async () => {
    const all = await db.folders.toArray();
    const restoring = new Set(ids);
    const live = new Set(all.filter((f) => !f.deletedAt).map((f) => f.id));
    for (const f of all.filter((x) => restoring.has(x.id))) {
      const parentOk = f.parentId === ROOT_ID || live.has(f.parentId) || restoring.has(f.parentId);
      await db.folders.update(f.id, { deletedAt: null, deletedBatch: null, parentId: parentOk ? f.parentId : ROOT_ID, updatedAt: Date.now() });
    }
  });
}

/** Permanently delete a trashed folder subtree and its documents. */
export async function deleteFolderForever(id: ID): Promise<void> {
  await db.transaction('rw', [db.folders, db.docs, db.versions, db.chats], async () => {
    const all = await db.folders.toArray();
    const top = all.find((f) => f.id === id);
    if (!top) return;
    // Only what went to the Trash together with this folder goes for good. Subfolders and
    // documents trashed on their own earlier (their own entries in the Trash) or still in use
    // survive, moved to the top level, so they can still be restored or found.
    const batch = top.deletedBatch ?? null;
    const together = (x: { deletedAt?: number | null; deletedBatch?: string | null }) => !!x.deletedAt && (x.deletedBatch ?? null) === batch;
    const children = new Map<ID, Folder[]>();
    for (const f of all) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
    const doomed = new Set<ID>([id]);
    const rescued: ID[] = [];
    for (const stack = [id]; stack.length; ) {
      for (const child of children.get(stack.pop()!) ?? []) {
        if (doomed.has(child.id)) continue;
        if (together(child)) {
          doomed.add(child.id);
          stack.push(child.id);
        } else rescued.push(child.id);
      }
    }
    const docs = await db.docs.where('folderId').anyOf([...doomed]).toArray();
    await purgeDocs(docs.filter(together).map((d) => d.id));
    const keep = docs.filter((d) => !together(d)).map((d) => d.id);
    if (keep.length) await db.docs.where('id').anyOf(keep).modify({ folderId: ROOT_ID });
    for (const fid of rescued) await db.folders.update(fid, { parentId: ROOT_ID });
    await db.folders.bulkDelete([...doomed]);
  });
}

/* ─────────────────────────── Documents ─────────────────────────── */

function derived(content: string) {
  const wordCount = countWords(content);
  return { wordCount, readingMinutes: readingMinutes(wordCount) };
}

export async function createDoc(input: Partial<Doc> & { title: string }): Promise<Doc> {
  const now = Date.now();
  const content = input.content ?? '';
  const doc: Doc = {
    id: input.id ?? uid('d_'),
    folderId: input.folderId ?? ROOT_ID,
    title: input.title.trim() || 'Untitled',
    subtitle: input.subtitle,
    emoji: input.emoji,
    hue: input.hue ?? hashHue(input.title),
    summary: input.summary,
    takeaways: input.takeaways,
    tags: input.tags ?? [],
    content,
    sources: input.sources ?? [],
    status: input.status ?? 'ready',
    kind: input.kind ?? 'research',
    favorite: input.favorite ?? false,
    pinned: input.pinned ?? false,
    notes: input.notes,
    meta: input.meta,
    readProgress: 0,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    lastOpenedAt: input.lastOpenedAt,
    deletedAt: null,
    ...derived(content),
  };
  await db.docs.add(doc);
  return doc;
}

export async function updateDoc(id: ID, patch: Partial<Omit<Doc, 'id'>>, opts: { touch?: boolean } = {}): Promise<void> {
  const extra = typeof patch.content === 'string' ? derived(patch.content) : {};
  const touch = opts.touch ?? true;
  await db.docs.update(id, { ...patch, ...extra, ...(touch ? { updatedAt: Date.now() } : {}) });
}

export async function markDocOpened(id: ID): Promise<void> {
  await db.docs.update(id, { lastOpenedAt: Date.now() });
}

export async function toggleFavorite(id: ID): Promise<void> {
  const d = await db.docs.get(id);
  if (d) await db.docs.update(id, { favorite: !d.favorite });
}

export async function togglePinned(id: ID): Promise<void> {
  const d = await db.docs.get(id);
  if (d) await db.docs.update(id, { pinned: !d.pinned });
}

export async function moveDocs(ids: ID[], folderId: ID): Promise<void> {
  if (folderId !== ROOT_ID) {
    const f = await db.folders.get(folderId);
    if (!f || f.deletedAt) throw new Error('Destination folder not found');
  }
  await db.docs.where('id').anyOf(ids).modify({ folderId, updatedAt: Date.now() });
}

export async function trashDocs(ids: ID[]): Promise<string> {
  const batch = uid('b_');
  await db.docs.where('id').anyOf(ids).modify({ deletedAt: Date.now(), deletedBatch: batch });
  return batch;
}

export async function restoreDocs(ids: ID[]): Promise<void> {
  const live = new Set((await getAllFolders()).map((f) => f.id));
  await db.transaction('rw', db.docs, async () => {
    for (const id of ids) {
      const d = await db.docs.get(id);
      if (!d) continue;
      await db.docs.update(id, {
        deletedAt: null,
        deletedBatch: null,
        folderId: d.folderId === ROOT_ID || live.has(d.folderId) ? d.folderId : ROOT_ID,
      });
    }
  });
}

async function purgeDocs(ids: ID[]): Promise<void> {
  if (!ids.length) return;
  await db.versions.where('docId').anyOf(ids).delete();
  await db.chats.where('docId').anyOf(ids).delete();
  await db.docs.bulkDelete(ids);
}

export async function deleteDocsForever(ids: ID[]): Promise<void> {
  await db.transaction('rw', [db.docs, db.versions, db.chats], () => purgeDocs(ids));
}

export async function emptyTrash(): Promise<void> {
  await db.transaction('rw', [db.folders, db.docs, db.versions, db.chats], async () => {
    const docIds = (await db.docs.filter((d) => !!d.deletedAt).toArray()).map((d) => d.id);
    await purgeDocs(docIds);
    const folderIds = (await db.folders.filter((f) => !!f.deletedAt).toArray()).map((f) => f.id);
    await db.folders.bulkDelete(folderIds);
  });
}

export async function duplicateDoc(id: ID): Promise<Doc | undefined> {
  const d = await db.docs.get(id);
  if (!d) return undefined;
  const { id: _old, ...rest } = d;
  void _old;
  return createDoc({ ...rest, title: `${d.title} (copy)`, favorite: false, pinned: false, lastOpenedAt: undefined });
}

/** Save the current state of a doc (or `text`, for edits that were not used) so it can be restored later. */
export async function snapshotVersion(docId: ID, reason: string, text?: DocText): Promise<DocVersion | undefined> {
  const d = await db.docs.get(docId);
  if (!d) return undefined;
  const v: DocVersion = {
    id: uid('v_'),
    docId,
    createdAt: Date.now(),
    title: text?.title ?? d.title,
    content: text?.content ?? d.content,
    sources: d.sources,
    reason,
  };
  await db.versions.add(v);
  const all = await db.versions.where('docId').equals(docId).sortBy('createdAt');
  if (all.length > MAX_VERSIONS_PER_DOC) {
    await db.versions.bulkDelete(all.slice(0, all.length - MAX_VERSIONS_PER_DOC).map((x) => x.id));
  }
  return v;
}

export async function restoreVersion(versionId: ID): Promise<void> {
  await db.transaction('rw', [db.docs, db.versions], async () => {
    const v = await db.versions.get(versionId);
    if (!v) return;
    await snapshotVersion(v.docId, 'Before restoring an earlier version');
    await updateDoc(v.docId, { title: v.title, content: v.content, sources: v.sources });
  });
}

/* ─────────────────────────── Edited text ─────────────────────────── */

export type DocText = Pick<Doc, 'title' | 'content'>;

export type TextSave =
  | { state: 'saved'; text: DocText; updatedAt: number }
  /** The document no longer reads as it did when the edit began. Nothing was written. */
  | { state: 'changed'; text: DocText; updatedAt: number }
  /** In the Bin, or deleted. Nothing was written. */
  | { state: 'gone' };

/**
 * Save text that was edited from `base`. If the document has changed since (in another tab,
 * by a follow-up, by restoring a version) nothing is written: the caller gets the text as it
 * is now and decides. `keep` names the version made of the text that is replaced.
 */
export async function saveDocText(id: ID, base: DocText, next: DocText, keep?: string): Promise<TextSave> {
  return db.transaction('rw', [db.docs, db.versions], async (): Promise<TextSave> => {
    const now = await db.docs.get(id);
    if (!now || now.deletedAt) return { state: 'gone' };
    if (now.title !== base.title || now.content !== base.content) {
      return { state: 'changed', text: { title: now.title, content: now.content }, updatedAt: now.updatedAt };
    }
    if (keep && now.content.trim() && now.content !== next.content) await snapshotVersion(id, keep);
    const updatedAt = Date.now();
    await updateDoc(id, { title: next.title, content: next.content, updatedAt }, { touch: false });
    return { state: 'saved', text: next, updatedAt };
  });
}

/** Merge a second source list into a first, renumbering the new ones. Returns the merged
 *  list and a map from old->new numbers for the incoming list. */
export function mergeSources(existing: Source[], incoming: Source[]): { merged: Source[]; renumber: Map<number, number> } {
  const merged = existing.map((s) => ({ ...s }));
  const byUrl = new Map(merged.map((s) => [normaliseUrl(s.url), s]));
  let next = merged.reduce((m, s) => Math.max(m, s.n), 0) + 1;
  const renumber = new Map<number, number>();
  for (const s of incoming) {
    const key = normaliseUrl(s.url);
    const hit = byUrl.get(key);
    if (hit) {
      renumber.set(s.n, hit.n);
      continue;
    }
    const copy = { ...s, n: next++ };
    merged.push(copy);
    byUrl.set(key, copy);
    renumber.set(s.n, copy.n);
  }
  return { merged, renumber };
}

export function normaliseUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const p of [...u.searchParams.keys()]) if (/^utm_|^fbclid$|^gclid$/i.test(p)) u.searchParams.delete(p);
    return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + u.search).toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}
