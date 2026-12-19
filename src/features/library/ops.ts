/**
 * Library operations with feedback: every change shows a toast, and destructive or
 * structural changes (move, trash) can be undone from it.
 */
import { db } from '@/db/db';
import {
  descendantFolderIds,
  duplicateDoc,
  getAllFolders,
  moveDocs,
  moveFolder,
  restoreBatch,
  trashDocs,
  trashFolder,
  updateDoc,
} from '@/db/repo';
import { undoOrganize } from '@/db/organize';
import { go, paths } from '@/app/paths';
import { confirmDialog, promptDialog, toast, useUI } from '@/stores/ui';
import { addSampleDocument } from '@/lib/sample';
import { downloadBlob } from '@/lib/utils';
import { ROOT_ID, type Doc, type Folder, type ID } from '@/types';
import { describeItems } from './logic/selection';
import { normalizeTag, removeTagFrom, renameTagIn } from './logic/tags';

export interface Items {
  docIds: ID[];
  folderIds: ID[];
}

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Please try again.');

function fail(title: string, err: unknown) {
  console.error(`[library] ${title}`, err);
  toast({ title, description: errorText(err), tone: 'danger' });
}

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

interface Placement {
  docs: { id: ID; folderId: ID }[];
  folders: { id: ID; parentId: ID }[];
}

async function restorePlacement(p: Placement) {
  try {
    const live = new Set((await getAllFolders()).map((f) => f.id));
    const byFolder = new Map<ID, ID[]>();
    for (const d of p.docs) {
      const target = d.folderId === ROOT_ID || live.has(d.folderId) ? d.folderId : ROOT_ID;
      byFolder.set(target, [...(byFolder.get(target) ?? []), d.id]);
    }
    for (const [folderId, ids] of byFolder) await moveDocs(ids, folderId);
    for (const f of p.folders) await moveFolder(f.id, f.parentId === ROOT_ID || live.has(f.parentId) ? f.parentId : ROOT_ID);
    toast({ title: 'Moved back', tone: 'neutral' });
  } catch (err) {
    fail("Couldn't undo the move", err);
  }
}

/**
 * Move documents and folders into `targetId` (ROOT_ID = top level). Items already there are
 * skipped; folders can't go inside themselves. Resolves true when something moved.
 */
export async function moveItems(items: Items, targetId: ID): Promise<boolean> {
  try {
    const all = await getAllFolders();
    const folderIds = topLevelFolders(items.folderIds, all).filter((id) => {
      const f = all.find((x) => x.id === id);
      return f && f.parentId !== targetId && id !== targetId;
    });
    const blocked = folderIds.some((id) => targetId !== ROOT_ID && descendantFolderIds(id, all).includes(targetId));
    if (blocked || items.folderIds.includes(targetId)) {
      toast({ title: "A folder can't go inside itself", tone: 'warning' });
      return false;
    }
    const docs = (await db.docs.bulkGet(items.docIds)).filter((d): d is Doc => !!d && !d.deletedAt && d.folderId !== targetId);
    if (!docs.length && !folderIds.length) {
      toast({ title: `Already in ${await folderName(targetId)}` });
      return false;
    }
    const before: Placement = {
      docs: docs.map((d) => ({ id: d.id, folderId: d.folderId })),
      folders: folderIds.map((id) => ({ id, parentId: all.find((f) => f.id === id)!.parentId })),
    };
    if (docs.length) await moveDocs(docs.map((d) => d.id), targetId);
    for (const id of folderIds) await moveFolder(id, targetId);
    const name = await folderName(targetId);
    const count = docs.length + folderIds.length;
    const what =
      count === 1 ? quoted(docs[0]?.title ?? all.find((f) => f.id === folderIds[0])?.name ?? '') : describeItems(docs.length, folderIds.length);
    toast({
      title: `Moved ${what} to ${name}`,
      tone: 'success',
      action: { label: 'Undo', onClick: () => void restorePlacement(before) },
    });
    return true;
  } catch (err) {
    fail("Couldn't move the items", err);
    return false;
  }
}

/* ───────────── Trash ───────────── */

/**
 * Move items to the Trash with an Undo toast. Folders that still contain something ask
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
    const docs = (await db.docs.bulkGet(items.docIds)).filter((d): d is Doc => !!d && !d.deletedAt && !covered.has(d.folderId));
    if (!docs.length && !folderIds.length) return false;

    if (folderIds.length && opts.confirm !== false) {
      const inside = await db.docs
        .where('folderId')
        .anyOf([...covered])
        .filter((d) => !d.deletedAt)
        .count();
      const subfolders = covered.size - folderIds.length;
      if (inside || subfolders) {
        const one = folderIds.length === 1 && !docs.length;
        const name = one ? quoted(all.find((f) => f.id === folderIds[0])?.name ?? 'this folder') : 'these items';
        const ok = await confirmDialog({
          title: `Move ${name} to the Trash?`,
          message: `${one ? 'It contains' : 'They contain'} ${describeItems(inside, subfolders)}. Everything inside goes to the Trash too, and you can restore it from there.`,
          confirmLabel: 'Move to Trash',
          danger: true,
        });
        if (!ok) return false;
      }
    }

    const batches: string[] = [];
    for (const id of folderIds) batches.push(await trashFolder(id));
    if (docs.length) batches.push(await trashDocs(docs.map((d) => d.id)));
    const count = docs.length + folderIds.length;
    const what =
      count === 1 ? quoted(docs[0]?.title ?? all.find((f) => f.id === folderIds[0])?.name ?? '') : describeItems(docs.length, folderIds.length);
    toast({
      title: `Moved ${what} to the Trash`,
      action: {
        label: 'Undo',
        onClick: () =>
          void Promise.all(batches.map((b) => restoreBatch(b)))
            .then(() => toast({ title: 'Restored', tone: 'success' }))
            .catch((err) => fail("Couldn't restore", err)),
      },
    });
    return true;
  } catch (err) {
    fail("Couldn't move to the Trash", err);
    return false;
  }
}

/* ───────────── Favourites ───────────── */

/** Star or unstar several documents at once. */
export async function setFavorite(docIds: ID[], value: boolean): Promise<void> {
  if (!docIds.length) return;
  try {
    await Promise.all(docIds.map((id) => updateDoc(id, { favorite: value }, { touch: false })));
    const what = docIds.length === 1 ? 'Document' : `${docIds.length} documents`;
    toast({ title: value ? `${what} added to Favourites` : `${what} removed from Favourites`, tone: value ? 'success' : 'neutral' });
  } catch (err) {
    fail("Couldn't update Favourites", err);
  }
}

/* ───────────── Documents ───────────── */

export async function renameDoc(doc: Pick<Doc, 'id' | 'title'>): Promise<void> {
  const title = await promptDialog({ title: 'Rename document', label: 'Title', initialValue: doc.title, confirmLabel: 'Rename' });
  if (!title || title === doc.title) return;
  try {
    await updateDoc(doc.id, { title });
  } catch (err) {
    fail("Couldn't rename the document", err);
  }
}

export async function duplicate(doc: Pick<Doc, 'id' | 'title'>): Promise<void> {
  try {
    const copy = await duplicateDoc(doc.id);
    if (!copy) return;
    toast({ title: 'Duplicated', description: copy.title, tone: 'success', action: { label: 'Open', onClick: () => go(paths.doc(copy.id)) } });
  } catch (err) {
    fail("Couldn't duplicate the document", err);
  }
}

export type ExportFormat = 'md' | 'html' | 'json';

export async function exportDocAs(docId: ID, format: ExportFormat): Promise<void> {
  try {
    const doc = await db.docs.get(docId);
    if (!doc) throw new Error('The document no longer exists.');
    const ex = await import('@/doc/export');
    const base = ex.exportFileBase(doc);
    if (format === 'md') {
      downloadBlob(new Blob([ex.exportMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
    } else if (format === 'json') {
      downloadBlob(new Blob([ex.exportJson(doc)], { type: 'application/json;charset=utf-8' }), `${base}.json`);
    } else {
      const html = await ex.exportHtml(doc);
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
    }
    toast({ title: 'Exported', description: `${base}.${format}`, tone: 'success' });
  } catch (err) {
    fail("Couldn't export the document", err);
  }
}

export const canShare = (): boolean => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** Share a document through the system share sheet (as a Markdown file when supported). */
export async function shareDoc(docId: ID): Promise<void> {
  try {
    const doc = await db.docs.get(docId);
    if (!doc) return;
    const ex = await import('@/doc/export');
    const lines = [doc.summary, ...(doc.takeaways ?? []).map((t) => `• ${t}`)].filter(Boolean);
    const text = lines.join('\n');
    const file = new File([ex.exportMarkdown(doc)], `${ex.exportFileBase(doc)}.md`, { type: 'text/markdown' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: doc.title, text, files: [file] });
    else await navigator.share({ title: doc.title, text: [doc.title, text].filter(Boolean).join('\n\n') });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    fail("Couldn't share the document", err);
  }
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
    fail("Couldn't add the sample", err);
  }
}

/** Undo an AI organisation from its snapshot. */
export async function undoOrganisation(snapshotId: ID, label?: string): Promise<boolean> {
  try {
    await undoOrganize(snapshotId);
    toast({ title: 'Organisation undone', description: label, tone: 'success' });
    return true;
  } catch (err) {
    fail("Couldn't undo the organisation", err);
    return false;
  }
}

/* ───────────── Tags ───────────── */

async function setTags(changes: { id: ID; tags: string[] }[]): Promise<void> {
  await db.transaction('rw', db.docs, async () => {
    for (const c of changes) await updateDoc(c.id, { tags: c.tags }, { touch: false });
  });
}

/** Ask for a tag and add it to these documents (Undo puts their tags back as they were). */
export async function addTag(docIds: ID[]): Promise<boolean> {
  if (!docIds.length) return false;
  const many = docIds.length > 1;
  const raw = await promptDialog({
    title: many ? `Tag ${docIds.length} documents` : 'Add a tag',
    message: 'Tags group related documents across folders.',
    label: 'Tag',
    placeholder: 'e.g. climate',
    confirmLabel: 'Add tag',
  });
  const tag = normalizeTag(raw ?? '');
  if (!tag) return false;
  try {
    const docs = (await db.docs.bulkGet(docIds)).filter((d): d is Doc => !!d && !d.deletedAt);
    const before = docs.filter((d) => !(d.tags ?? []).includes(tag)).map((d) => ({ id: d.id, tags: [...(d.tags ?? [])] }));
    await setTags(before.map((d) => ({ id: d.id, tags: [...d.tags, tag] })));
    toast({
      title: `Tagged ${docs.length === 1 ? 'document' : `${docs.length} documents`} #${tag}`,
      tone: 'success',
      ...(before.length ? { action: { label: 'Undo', onClick: () => void setTags(before).catch((err) => fail("Couldn't undo", err)) } } : {}),
    });
    return true;
  } catch (err) {
    fail("Couldn't add the tag", err);
    return false;
  }
}

/** Rename a tag on every document that has it (merging into an existing tag is fine). */
export async function renameTag(from: string, to: string, docs: Pick<Doc, 'id' | 'tags'>[], navigate: (to: string, opts?: { replace?: boolean }) => void = go): Promise<boolean> {
  if (!to || to === from) return false;
  const before = docs.map((d) => ({ id: d.id, tags: [...(d.tags ?? [])] }));
  try {
    await setTags(before.map((d) => ({ id: d.id, tags: renameTagIn(d.tags, from, to) })));
    navigate(paths.tag(to), { replace: true });
    toast({
      title: `Renamed #${from} to #${to}`,
      tone: 'success',
      action: {
        label: 'Undo',
        onClick: () =>
          void setTags(before).then(
            () => navigate(paths.tag(from), { replace: true }),
            (err) => fail("Couldn't undo", err),
          ),
      },
    });
    return true;
  } catch (err) {
    fail("Couldn't rename the tag", err);
    return false;
  }
}

/** Take a tag off every document that has it. */
export async function removeTag(tag: string, docs: Pick<Doc, 'id' | 'tags'>[]): Promise<boolean> {
  const before = docs.map((d) => ({ id: d.id, tags: [...(d.tags ?? [])] }));
  try {
    await setTags(before.map((d) => ({ id: d.id, tags: removeTagFrom(d.tags, tag) })));
    toast({
      title: `Removed #${tag} from ${before.length === 1 ? '1 document' : `${before.length} documents`}`,
      action: { label: 'Undo', onClick: () => void setTags(before).catch((err) => fail("Couldn't undo", err)) },
    });
    return true;
  } catch (err) {
    fail("Couldn't remove the tag", err);
    return false;
  }
}
