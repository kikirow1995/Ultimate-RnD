/**
 * Library operations with feedback: every change shows a toast, and destructive or
 * structural changes (move, trash) can be undone from it.
 */
import { db } from '@/db/db';
import {
  canMoveFolder,
  descendantFolderIds,
  duplicateDoc,
  getAllFolders,
  liveFolderId,
  moveDocs,
  moveFolder,
  restoreBatch,
  trashDocs,
  trashFolder,
  updateDoc,
} from '@/db/repo';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import { undoOrganize } from '@/db/organize';
import { go, paths } from '@/app/paths';
import { confirmDialog, promptDialog, toast, useUI } from '@/stores/ui';
import { canShare, downloadDoc, shareDoc as shareStoredDoc, type ExportFormat } from '@/features/doc/lib/exporting';
import { addSampleDocument } from '@/lib/sample';
import { ROOT_ID, type Doc, type DocSummary, type Folder, type ID } from '@/types';
import { describeItems } from './logic/selection';
import { normalizeTag, removeTagFrom, renameTagIn, revertTags } from './logic/tags';

export interface Items {
  docIds: ID[];
  folderIds: ID[];
}

export function fail(title: string, err: unknown) {
  console.error(`[library] ${title}`, err);
  const storage = storageProblem(err);
  toast({ title, description: storage ? STORAGE_COPY[storage].message : err instanceof Error && err.message ? err.message : 'Please try again.', tone: 'danger' });
}

/** Everything that moves or bins several things at once happens in one go, or not at all. */
const libraryChange = <T>(run: () => Promise<T>): Promise<T> => db.transaction('rw', [db.folders, db.docs, db.docList], run);

const liveDocs = async (ids: ID[]): Promise<DocSummary[]> => (await db.docList.bulkGet(ids)).filter((d): d is DocSummary => !!d && !d.deletedAt);

async function folderName(id: ID): Promise<string> {
  if (id === ROOT_ID) return 'Library';
  return (await db.folders.get(id))?.name ?? 'the folder';
}

/** Selected folders that are not inside another selected folder (moving/trashing a parent covers them). */
function topLevelFolders(folderIds: ID[], all: Folder[]): ID[] {
  const covered = new Set<ID>();
  for (const id of folderIds) for (const d of descendantFolderIds(id, all)) covered.add(d);
  return folderIds.filter((id) => !covered.has(id));
}

function quoted(title: string) {
  return `“${title.length > 48 ? `${title.slice(0, 47)}…` : title}”`;
}

/* ───────────── Move ───────────── */

/** Where things were before a move, and where it put them. */
interface Move {
  to: ID;
  docs: { id: ID; folderId: ID }[];
  folders: { id: ID; parentId: ID }[];
}

/** Put things back where they were, leaving alone anything moved again or deleted since. */
async function undoMove(move: Move) {
  try {
    const back = await libraryChange(async () => {
      let count = 0;
      const still = new Set((await liveDocs(move.docs.map((d) => d.id))).filter((d) => d.folderId === move.to).map((d) => d.id));
      for (const d of move.docs) {
        if (!still.has(d.id)) continue;
        await moveDocs([d.id], await liveFolderId(d.folderId));
        count++;
      }
      for (const f of move.folders) {
        const folders = await getAllFolders();
        const parentId = await liveFolderId(f.parentId);
        if (folders.find((x) => x.id === f.id)?.parentId !== move.to || !canMoveFolder(f.id, parentId, folders)) continue;
        await moveFolder(f.id, parentId);
        count++;
      }
      return count;
    });
    const all = move.docs.length + move.folders.length;
    if (!back) toast({ title: 'Nothing to move back', description: 'It has been moved or deleted since.' });
    else toast({ title: 'Moved back', description: back < all ? `${back} of ${all} items. The others have been moved or deleted since.` : undefined });
  } catch (err) {
    fail('Couldn’t undo the move', err);
  }
}

/**
 * Move documents and folders into `targetId` (ROOT_ID = top level). Items already there are
 * skipped; folders can't go inside themselves. Resolves true when something moved.
 */
export async function moveItems(items: Items, targetId: ID): Promise<boolean> {
  try {
    const moved = await libraryChange(async () => {
      const all = await getAllFolders();
      const byId = new Map(all.map((f) => [f.id, f]));
      const folders = topLevelFolders(items.folderIds, all)
        .map((id) => byId.get(id))
        .filter((f): f is Folder => !!f && f.parentId !== targetId);
      if (items.folderIds.includes(targetId) || folders.some((f) => !canMoveFolder(f.id, targetId, all))) return 'inside-itself' as const;
      const docs = (await liveDocs(items.docIds)).filter((d) => d.folderId !== targetId);
      if (docs.length) await moveDocs(docs.map((d) => d.id), targetId);
      for (const f of folders) await moveFolder(f.id, targetId);
      return { docs, folders };
    });
    if (moved === 'inside-itself') {
      toast({ title: 'A folder can’t go inside itself', tone: 'warning' });
      return false;
    }
    const { docs, folders } = moved;
    const count = docs.length + folders.length;
    if (!count) {
      toast({ title: `Already in ${await folderName(targetId)}` });
      return false;
    }
    const undo: Move = { to: targetId, docs: docs.map((d) => ({ id: d.id, folderId: d.folderId })), folders: folders.map((f) => ({ id: f.id, parentId: f.parentId })) };
    const what = count === 1 ? quoted(docs[0]?.title ?? folders[0].name) : describeItems(docs.length, folders.length);
    toast({
      title: `Moved ${what} to ${await folderName(targetId)}`,
      tone: 'success',
      action: { label: 'Undo', onClick: () => void undoMove(undo) },
    });
    return true;
  } catch (err) {
    fail('Couldn’t move the items', err);
    return false;
  }
}

/* ───────────── Bin ───────────── */

/**
 * Move items to the Bin with an Undo toast. Folders that still contain something ask
 * for confirmation first. Resolves true when items were trashed.
 */
export async function trashItems(items: Items, opts: { confirm?: boolean } = {}): Promise<boolean> {
  try {
    const all = await getAllFolders();
    const folderIds = topLevelFolders(items.folderIds, all).filter((id) => all.some((f) => f.id === id));
    const covered = new Set<ID>();
    for (const id of folderIds) {
      covered.add(id);
      for (const d of descendantFolderIds(id, all)) covered.add(d);
    }
    const docs = (await liveDocs(items.docIds)).filter((d) => !covered.has(d.folderId));
    if (!docs.length && !folderIds.length) return false;

    if (folderIds.length && opts.confirm !== false) {
      const inside = await db.docList
        .where('folderId')
        .anyOf([...covered])
        .filter((d) => !d.deletedAt)
        .count();
      const subfolders = covered.size - folderIds.length;
      if (inside || subfolders) {
        const one = folderIds.length === 1 && !docs.length;
        const name = one ? quoted(all.find((f) => f.id === folderIds[0])?.name ?? 'this folder') : 'these items';
        const ok = await confirmDialog({
          title: `Move ${name} to the Bin?`,
          message: `${one ? 'It contains' : 'They contain'} ${describeItems(inside, subfolders)}. Everything inside goes to the Bin too, and you can restore it from there.`,
          confirmLabel: 'Move to Bin',
          danger: true,
        });
        if (!ok) return false;
      }
    }

    const batches = await libraryChange(async () => {
      const out: string[] = [];
      for (const id of folderIds) out.push(await trashFolder(id));
      if (docs.length) out.push(await trashDocs(docs.map((d) => d.id)));
      return out;
    });
    const count = docs.length + folderIds.length;
    const what =
      count === 1 ? quoted(docs[0]?.title ?? all.find((f) => f.id === folderIds[0])?.name ?? '') : describeItems(docs.length, folderIds.length);
    toast({
      title: `Moved ${what} to the Bin`,
      action: {
        label: 'Undo',
        onClick: () =>
          void libraryChange(async () => {
            for (const b of batches) await restoreBatch(b);
          })
            .then(() => toast({ title: 'Restored', tone: 'success' }))
            .catch((err) => fail('Couldn’t restore', err)),
      },
    });
    return true;
  } catch (err) {
    fail('Couldn’t move to the Bin', err);
    return false;
  }
}

/* ───────────── Favourites ───────────── */

/** Star or unstar several documents at once. */
export async function setFavorite(docIds: ID[], value: boolean): Promise<void> {
  if (!docIds.length) return;
  try {
    await db.docs.where('id').anyOf(docIds).modify({ favorite: value });
    const what = docIds.length === 1 ? 'Document' : `${docIds.length} documents`;
    toast({ title: value ? `${what} added to Favourites` : `${what} removed from Favourites`, tone: value ? 'success' : 'neutral' });
  } catch (err) {
    fail('Couldn’t update Favourites', err);
  }
}

/* ───────────── Documents ───────────── */

export async function renameDoc(doc: Pick<Doc, 'id' | 'title'>): Promise<void> {
  const title = await promptDialog({ title: 'Rename document', label: 'Title', initialValue: doc.title, confirmLabel: 'Rename' });
  if (!title || title === doc.title) return;
  try {
    await updateDoc(doc.id, { title });
  } catch (err) {
    fail('Couldn’t rename the document', err);
  }
}

export async function duplicate(doc: Pick<Doc, 'id' | 'title'>): Promise<void> {
  try {
    const copy = await duplicateDoc(doc.id);
    if (!copy) return;
    toast({ title: 'Duplicated', description: copy.title, tone: 'success', action: { label: 'Open', onClick: () => go(paths.doc(copy.id)) } });
  } catch (err) {
    fail('Couldn’t duplicate the document', err);
  }
}

export type { ExportFormat };
export { canShare };

/** The stored document, or a message when it has gone. */
async function stored(docId: ID): Promise<Doc | undefined> {
  const doc = await db.docs.get(docId);
  if (!doc) toast({ title: 'This document no longer exists', tone: 'warning' });
  return doc;
}

export async function exportDocAs(docId: ID, format: ExportFormat): Promise<void> {
  const doc = await stored(docId);
  if (doc) await downloadDoc(doc, format);
}

export async function shareDoc(docId: ID): Promise<void> {
  const doc = await stored(docId);
  if (doc) await shareStoredDoc(doc);
}

/* ───────────── Research shortcuts ───────────── */

/** Open the composer with the destination set to a folder (no destination at the top level). */
export function newResearchIn(folderId: ID, navigate: (to: string) => void = go): void {
  useUI.getState().setComposerPrefill(folderId === ROOT_ID ? null : { destination: { mode: 'folder', folderId } });
  navigate(paths.newResearch);
}

/** "Go deeper": research more and append it to an existing document. */
export function goDeeper(docId: ID, navigate: (to: string) => void = go): void {
  useUI.getState().setComposerPrefill({ topic: '', appendToDocId: docId });
  navigate(paths.newResearch);
}

/** Add the built-in sample document and offer to open it. */
export async function addSample(): Promise<void> {
  try {
    const doc = await addSampleDocument();
    toast({
      title: 'Sample document added',
      description: 'It is in the Samples folder.',
      tone: 'success',
      action: { label: 'Open', onClick: () => go(paths.doc(doc.id)) },
    });
  } catch (err) {
    fail('Couldn’t add the sample', err);
  }
}

/** Undo an AI organisation from its snapshot. */
export async function undoOrganisation(snapshotId: ID, label?: string): Promise<boolean> {
  try {
    await undoOrganize(snapshotId);
    toast({ title: 'Organisation undone', description: label, tone: 'success' });
    return true;
  } catch (err) {
    fail('Couldn’t undo the organisation', err);
    return false;
  }
}

/* ───────────── Tags ───────────── */

type TagChange = { id: ID; before: string[]; after: string[] };

/** Change the tags documents have right now (not when a screen last read them). Resolves with what changed. */
async function changeTags(ids: ID[], change: (tags: string[], id: ID) => string[]): Promise<TagChange[]> {
  return db.transaction('rw', [db.docs, db.docList], async () => {
    const changes: TagChange[] = [];
    for (const d of await liveDocs(ids)) {
      const before = d.tags ?? [];
      const after = change(before, d.id);
      if (after.join('\n') === before.join('\n')) continue;
      await updateDoc(d.id, { tags: after }, { touch: false });
      changes.push({ id: d.id, before, after });
    }
    return changes;
  });
}

/** Take a tag change back, keeping tags added or removed since. */
async function undoTags(changes: TagChange[]): Promise<void> {
  const byId = new Map(changes.map((c) => [c.id, c]));
  await changeTags([...byId.keys()], (tags, id) => revertTags(tags, byId.get(id)!));
}

/** Ask for a tag and add it to these documents (Undo puts their tags back as they were). */
export async function addTag(docIds: ID[]): Promise<boolean> {
  if (!docIds.length) return false;
  const many = docIds.length > 1;
  const raw = await promptDialog({
    title: many ? `Tag ${docIds.length} documents` : 'Add a tag',
    message: 'Tags group related documents across folders.',
    label: 'Tag',
    placeholder: 'For example: climate',
    confirmLabel: 'Add tag',
  });
  const tag = normalizeTag(raw ?? '');
  if (!tag) return false;
  try {
    const changes = await changeTags(docIds, (tags) => (tags.includes(tag) ? tags : [...tags, tag]));
    toast({
      title: `Tagged ${docIds.length === 1 ? 'document' : `${docIds.length} documents`} #${tag}`,
      tone: 'success',
      ...(changes.length ? { action: { label: 'Undo', onClick: () => void undoTags(changes).catch((err) => fail('Couldn’t undo', err)) } } : {}),
    });
    return true;
  } catch (err) {
    fail('Couldn’t add the tag', err);
    return false;
  }
}

/** Rename a tag on every document that has it (merging into an existing tag is fine). */
export async function renameTag(from: string, to: string, docs: Pick<Doc, 'id' | 'tags'>[], navigate: (to: string, opts?: { replace?: boolean }) => void = go): Promise<boolean> {
  if (!to || to === from) return false;
  try {
    const changes = await changeTags(docs.map((d) => d.id), (tags) => renameTagIn(tags, from, to));
    navigate(paths.tag(to), { replace: true });
    toast({
      title: `Renamed #${from} to #${to}`,
      tone: 'success',
      action: {
        label: 'Undo',
        onClick: () =>
          void undoTags(changes).then(
            () => navigate(paths.tag(from), { replace: true }),
            (err) => fail('Couldn’t undo', err),
          ),
      },
    });
    return true;
  } catch (err) {
    fail('Couldn’t rename the tag', err);
    return false;
  }
}

/** Take a tag off every document that has it. */
export async function removeTag(tag: string, docs: Pick<Doc, 'id' | 'tags'>[]): Promise<boolean> {
  try {
    const changes = await changeTags(docs.map((d) => d.id), (tags) => removeTagFrom(tags, tag));
    toast({
      title: `Removed #${tag} from ${changes.length === 1 ? '1 document' : `${changes.length} documents`}`,
      action: { label: 'Undo', onClick: () => void undoTags(changes).catch((err) => fail('Couldn’t undo', err)) },
    });
    return true;
  } catch (err) {
    fail('Couldn’t remove the tag', err);
    return false;
  }
}
