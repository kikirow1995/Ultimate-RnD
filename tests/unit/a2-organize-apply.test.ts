import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { applyOrganizePlan, undoOrganize, useOrganizeSnapshots } from '@/db/organize';
import { ROOT_ID, type OrganizeSnapshot } from '@/types';
import { doc, folder, plan, resetDb, seed } from './a2-fixtures';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

/*   Work (w) > Clients (c) > d1      Personal (p) > d3      Stuff (s) [empty]      New folder (nf) > d5
 *   Work > d2                         d4 at the top level                          New folder > Leftovers (lo) [empty] */
beforeEach(async () => {
  await resetDb();
  await seed(
    [
      folder('w', 'Work', ROOT_ID, { color: 'blue' }),
      folder('c', 'Clients', 'w'),
      folder('p', 'Personal', ROOT_ID, { emoji: '🏠' }),
      folder('s', 'Stuff'),
      folder('nf', 'New folder'),
      folder('lo', 'Leftovers', 'nf'),
    ],
    [doc('d1', 'c'), doc('d2', 'w'), doc('d3', 'p'), doc('d4', ROOT_ID), doc('d5', 'nf')],
  );
});

const bigPlan = plan({
  summary: 'Tidied up.',
  newFolders: [
    { ref: 'new:life', name: 'Life', emoji: '🌱', color: 'green', parentRef: ROOT_ID },
    { ref: 'new:reading', name: 'Reading', parentRef: 'new:life' },
  ],
  folderMoves: [{ folderId: 'p', parentRef: 'new:life' }],
  folderRenames: [{ folderId: 'w', name: 'Day job', emoji: '💼' }],
  docMoves: [
    { docId: 'd4', folderRef: 'new:reading' },
    { docId: 'd5', folderRef: 'p' },
  ],
  deleteEmptyFolderIds: ['s', 'nf'],
});

async function state() {
  const folders = await db.folders.toArray();
  const docs = await db.docs.toArray();
  return {
    folders: Object.fromEntries(folders.map((f) => [f.id, f])),
    byName: Object.fromEntries(folders.map((f) => [f.name, f])),
    placement: Object.fromEntries(docs.map((d) => [d.id, d.folderId])),
  };
}

describe('applyOrganizePlan', () => {
  it('creates, renames, moves and removes in one go, after saving a snapshot', async () => {
    const id = await applyOrganizePlan(bigPlan, 'Organised Library');
    const { folders, byName, placement } = await state();

    const life = byName['Life'];
    const reading = byName['Reading'];
    expect(life).toMatchObject({ parentId: ROOT_ID, emoji: '🌱', color: 'green', createdBy: 'ai', deletedAt: null });
    expect(life.id).toMatch(/^f_/);
    expect(reading.parentId).toBe(life.id);
    expect(folders['w']).toMatchObject({ name: 'Day job', emoji: '💼', color: 'blue', parentId: ROOT_ID });
    expect(folders['p'].parentId).toBe(life.id);
    expect(folders['s']).toBeUndefined();
    expect(folders['nf']).toBeUndefined();
    expect(folders['lo']).toBeUndefined();
    expect(placement).toEqual({ d1: 'c', d2: 'w', d3: 'p', d4: reading.id, d5: 'p' });
    // Filing is not an edit: documents keep their "updated" time.
    expect((await db.docs.get('d4'))?.updatedAt).toBe(1);

    const snap = (await db.snapshots.get(id))!;
    expect(snap.label).toBe('Organised Library');
    expect(snap.folders.map((f) => f.id).sort()).toEqual(['c', 'lo', 'nf', 'p', 's', 'w']);
    expect(snap.docPlacements).toContainEqual({ id: 'd4', folderId: ROOT_ID });
  });

  it('re-checks the plan against the library as it is now', async () => {
    await db.docs.delete('d4');
    await db.docs.put(doc('d9', 's'));
    await applyOrganizePlan(bigPlan, 'Organised');
    const { folders, byName } = await state();
    // Reading lost its only document, so it is not created; Stuff now holds d9, so it stays.
    expect(byName['Reading']).toBeUndefined();
    expect(byName['Life']).toBeDefined();
    expect(folders['s']).toBeDefined();
  });

  it('refuses a plan with nothing left to do, without saving a snapshot', async () => {
    await expect(applyOrganizePlan(plan({ docMoves: [{ docId: 'd1', folderRef: 'c' }] }), 'Nothing')).rejects.toThrow(
      /Nothing left to change/,
    );
    expect(await db.snapshots.count()).toBe(0);
  });

  it('keeps only the most recent snapshots', async () => {
    for (let i = 0; i < 22; i++) {
      await db.snapshots.add({ id: `old${i}`, createdAt: i, label: 'Old', folders: [], docPlacements: [] });
    }
    const id = await applyOrganizePlan(bigPlan, 'Latest');
    const ids = (await db.snapshots.orderBy('createdAt').reverse().primaryKeys()) as string[];
    expect(ids).toHaveLength(20);
    expect(ids[0]).toBe(id);
    expect(ids).not.toContain('old0');
  });
});

describe('undoOrganize', () => {
  it('puts everything back exactly as it was', async () => {
    const before = await state();
    const id = await applyOrganizePlan(bigPlan, 'Organised');
    await undoOrganize(id);
    const after = await state();
    expect(after.placement).toEqual(before.placement);
    expect(Object.keys(after.folders).sort()).toEqual(Object.keys(before.folders).sort());
    for (const [fid, f] of Object.entries(before.folders)) {
      const g = after.folders[fid];
      expect([g.name, g.parentId, g.emoji, g.color]).toEqual([f.name, f.parentId, f.emoji, f.color]);
    }
    expect(after.folders['w'].emoji).toBeUndefined();
    expect(await db.snapshots.get(id)).toBeUndefined();
  });

  it('leaves later changes alone', async () => {
    const id = await applyOrganizePlan(bigPlan, 'Organised');
    const { byName } = await state();
    // After organising: a new document is filed in Reading, d5 is moved again, Work is renamed again.
    await db.docs.put(doc('d9', byName['Reading'].id));
    await db.docs.update('d5', { folderId: 'c' });
    await db.folders.update('w', { name: 'My job' });
    await undoOrganize(id);

    const { folders, placement } = await state();
    expect(folders[byName['Reading'].id]).toBeDefined(); // not empty, so it stays
    expect(folders[byName['Life'].id]).toBeDefined(); // holds Reading
    expect(placement['d9']).toBe(byName['Reading'].id);
    expect(placement['d5']).toBe('c'); // moved by hand since
    expect(placement['d4']).toBe(ROOT_ID); // moved back
    expect(folders['w'].name).toBe('My job'); // renamed by hand since
    expect(folders['w'].emoji).toBeUndefined(); // the emoji was not touched since, so it goes back
    expect(folders['p'].parentId).toBe(ROOT_ID);
    expect(folders['nf']).toMatchObject({ name: 'New folder', parentId: ROOT_ID, deletedAt: null });
    expect(folders['lo'].parentId).toBe('nf');
    expect(placement['d3']).toBe('p');
  });

  it('moves folders back in an order that never nests a folder in itself', async () => {
    // Clients moves to the top level and Work moves into it; undo must reverse both.
    const id = await applyOrganizePlan(
      plan({
        folderMoves: [
          { folderId: 'c', parentRef: ROOT_ID },
          { folderId: 'w', parentRef: 'c' },
        ],
      }),
      'Swap',
    );
    expect((await state()).folders['w'].parentId).toBe('c');
    await undoOrganize(id);
    const { folders } = await state();
    expect(folders['w'].parentId).toBe(ROOT_ID);
    expect(folders['c'].parentId).toBe('w');
  });

  it('says so when the snapshot is gone', async () => {
    await expect(undoOrganize('missing')).rejects.toThrow('This organisation was already undone.');
  });
});

describe('useOrganizeSnapshots', () => {
  it('lists snapshots newest first and updates live', async () => {
    let latest: OrganizeSnapshot[] | undefined;
    function Probe() {
      latest = useOrganizeSnapshots();
      return null;
    }
    await db.snapshots.add({ id: 'a', createdAt: 1, label: 'First', folders: [], docPlacements: [] });
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe)));
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(latest?.map((s) => s.id)).toEqual(['a']);

    await act(async () => {
      await db.snapshots.add({ id: 'b', createdAt: 2, label: 'Second', folders: [], docPlacements: [] });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(latest?.map((s) => s.id)).toEqual(['b', 'a']);
    await act(async () => root.unmount());
  });
});
