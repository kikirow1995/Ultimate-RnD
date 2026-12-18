import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { createDoc, createFolder } from '@/db/repo';
import { useUI } from '@/stores/ui';
import { ROOT_ID } from '@/types';
import { moveItems, removeTag, renameTag, setFavorite, trashItems } from '@/features/library/ops';
import { describeFile } from '@/features/library/logic/files';

const lastToast = () => useUI.getState().toasts.at(-1);
const settle = () => new Promise((r) => setTimeout(r, 40));
async function undo() {
  const action = lastToast()?.action;
  expect(action?.label).toBe('Undo');
  action?.onClick();
  await settle();
}

beforeEach(async () => {
  await Promise.all([db.folders.clear(), db.docs.clear()]);
  useUI.setState({ toasts: [], confirm: null });
});

describe('moveItems', () => {
  it('moves documents and folders, then undoes the move', async () => {
    const work = await createFolder({ name: 'Work' });
    const sub = await createFolder({ name: 'Sub', parentId: work.id });
    const dest = await createFolder({ name: 'Dest' });
    const a = await createDoc({ title: 'A', folderId: work.id });
    const b = await createDoc({ title: 'B' });

    expect(await moveItems({ docIds: [a.id, b.id], folderIds: [sub.id] }, dest.id)).toBe(true);
    expect((await db.docs.get(a.id))?.folderId).toBe(dest.id);
    expect((await db.docs.get(b.id))?.folderId).toBe(dest.id);
    expect((await db.folders.get(sub.id))?.parentId).toBe(dest.id);
    expect(lastToast()?.title).toBe('Moved 1 folder and 2 documents to Dest');

    await undo();
    expect((await db.docs.get(a.id))?.folderId).toBe(work.id);
    expect((await db.docs.get(b.id))?.folderId).toBe(ROOT_ID);
    expect((await db.folders.get(sub.id))?.parentId).toBe(work.id);
  });

  it('refuses to put a folder inside itself and skips items already there', async () => {
    const work = await createFolder({ name: 'Work' });
    const sub = await createFolder({ name: 'Sub', parentId: work.id });
    expect(await moveItems({ docIds: [], folderIds: [work.id] }, sub.id)).toBe(false);
    expect(lastToast()?.title).toMatch(/can't go inside itself/);
    expect((await db.folders.get(work.id))?.parentId).toBe(ROOT_ID);

    const doc = await createDoc({ title: 'Here', folderId: work.id });
    expect(await moveItems({ docIds: [doc.id], folderIds: [] }, work.id)).toBe(false);
    expect(lastToast()?.title).toBe('Already in Work');
  });
});

describe('trashItems', () => {
  it('trashes a folder with everything inside (after confirming) and restores it with Undo', async () => {
    const work = await createFolder({ name: 'Work' });
    const inner = await createDoc({ title: 'Inside', folderId: work.id });
    const loose = await createDoc({ title: 'Loose' });

    const pending = trashItems({ docIds: [loose.id, inner.id], folderIds: [work.id] });
    await settle();
    const confirm = useUI.getState().confirm;
    expect(confirm?.title).toBe('Move these items to the Trash?');
    confirm?.resolve(true);
    expect(await pending).toBe(true);

    expect((await db.folders.get(work.id))?.deletedAt).toBeTruthy();
    expect((await db.docs.get(inner.id))?.deletedAt).toBeTruthy();
    expect((await db.docs.get(loose.id))?.deletedAt).toBeTruthy();
    expect(lastToast()?.title).toBe('Moved 1 folder and 1 document to the Trash');

    await undo();
    expect((await db.folders.get(work.id))?.deletedAt).toBeFalsy();
    expect((await db.docs.get(inner.id))?.deletedAt).toBeFalsy();
    expect((await db.docs.get(loose.id))?.deletedAt).toBeFalsy();
  });

  it('does nothing when the confirmation is declined', async () => {
    const work = await createFolder({ name: 'Work' });
    await createDoc({ title: 'Inside', folderId: work.id });
    const pending = trashItems({ docIds: [], folderIds: [work.id] });
    await settle();
    useUI.getState().confirm?.resolve(false);
    expect(await pending).toBe(false);
    expect((await db.folders.get(work.id))?.deletedAt).toBeFalsy();
  });
});

describe('tags and favourites', () => {
  it('renames a tag everywhere (merging duplicates) and can undo', async () => {
    const a = await createDoc({ title: 'A', tags: ['ml', 'ai'] });
    const b = await createDoc({ title: 'B', tags: ['ml'] });
    const navigate = vi.fn();
    const docs = [(await db.docs.get(a.id))!, (await db.docs.get(b.id))!];
    const before = (await db.docs.get(a.id))!.updatedAt;

    expect(await renameTag('ml', 'ai', docs, navigate)).toBe(true);
    expect((await db.docs.get(a.id))?.tags).toEqual(['ai']);
    expect((await db.docs.get(b.id))?.tags).toEqual(['ai']);
    expect((await db.docs.get(a.id))?.updatedAt).toBe(before);
    expect(navigate).toHaveBeenLastCalledWith('/tags/ai', { replace: true });

    await undo();
    expect((await db.docs.get(a.id))?.tags).toEqual(['ml', 'ai']);
    expect((await db.docs.get(b.id))?.tags).toEqual(['ml']);
    expect(navigate).toHaveBeenLastCalledWith('/tags/ml', { replace: true });
  });

  it('removes a tag and stars documents in bulk', async () => {
    const a = await createDoc({ title: 'A', tags: ['x', 'y'] });
    expect(await removeTag('x', [(await db.docs.get(a.id))!])).toBe(true);
    expect((await db.docs.get(a.id))?.tags).toEqual(['y']);
    await undo();
    expect((await db.docs.get(a.id))?.tags).toEqual(['x', 'y']);

    await setFavorite([a.id], true);
    expect((await db.docs.get(a.id))?.favorite).toBe(true);
    expect(lastToast()?.title).toBe('Document added to Favourites');
  });
});

describe('importer file checks', () => {
  it('treats Word and zip files as importable', () => {
    expect(describeFile({ name: 'report.docx', type: '' }, { pdfWithClaude: false })).toEqual({ kind: 'docx' });
    expect(describeFile({ name: 'bundle.zip', type: 'application/zip' }, { pdfWithClaude: false })).toEqual({ kind: 'zip' });
  });
});
