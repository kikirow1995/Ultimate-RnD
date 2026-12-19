/** QA (library): deleting a folder forever spares what was trashed separately; batchless restore. */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { deleteFolderForever, restoreBatch, restoreFolders, trashFolder } from '@/db/repo';
import { ROOT_ID } from '@/types';
import { doc, folder, resetDb, seed } from './a2-fixtures';

beforeEach(resetDb);

describe('deleteFolderForever', () => {
  it('deletes what was trashed with the folder and keeps separately trashed items restorable', async () => {
    await seed(
      [folder('P', 'Parents'), folder('C', 'Children', 'P'), folder('L', 'Live child', 'P')],
      [doc('c1', 'C'), doc('p1', 'P'), doc('px', 'P')],
    );
    // Trash the child folder and one document first, then the parent.
    const childBatch = await trashFolder('C');
    await db.docs.update('px', { deletedAt: 1, deletedBatch: 'b_doc' });
    await trashFolder('P');
    // Something put a live folder under the trashed parent (e.g. an old backup).
    await db.folders.update('L', { deletedAt: null, deletedBatch: null });

    await deleteFolderForever('P');
    expect(await db.folders.get('P')).toBeUndefined();
    expect(await db.docs.get('p1')).toBeUndefined();
    expect(await db.folders.get('C')).toMatchObject({ parentId: ROOT_ID, deletedBatch: childBatch });
    expect(await db.docs.get('c1')).toMatchObject({ folderId: 'C', deletedBatch: childBatch });
    expect(await db.docs.get('px')).toMatchObject({ folderId: ROOT_ID, deletedBatch: 'b_doc' });
    expect(await db.folders.get('L')).toMatchObject({ parentId: ROOT_ID, deletedAt: null });

    await restoreBatch(childBatch);
    expect(await db.folders.get('C')).toMatchObject({ parentId: ROOT_ID, deletedAt: null });
    expect(await db.docs.get('c1')).toMatchObject({ folderId: 'C', deletedAt: null });
  });

  it('still deletes a whole subtree trashed in one go', async () => {
    await seed([folder('A', 'A'), folder('B', 'B', 'A'), folder('Z', 'Z', 'B')], [doc('a', 'A'), doc('z', 'Z')]);
    await trashFolder('A');
    await deleteFolderForever('A');
    expect(await db.folders.count()).toBe(0);
    expect(await db.docs.count()).toBe(0);
  });
});

describe('restoreFolders (no batch)', () => {
  it('brings a folder back at the top level when its parent is gone', async () => {
    await seed([folder('X', 'Orphan', 'gone', { deletedAt: 5 }), folder('K', 'Kept', ROOT_ID, { deletedAt: 5 })], []);
    await restoreFolders(['X', 'K']);
    expect(await db.folders.get('X')).toMatchObject({ parentId: ROOT_ID, deletedAt: null });
    expect(await db.folders.get('K')).toMatchObject({ parentId: ROOT_ID, deletedAt: null });
  });
});
