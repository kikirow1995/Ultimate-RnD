/**
 * QA (library): organiser opt-out, metadata saved only with the plan (and undone with it),
 * default folder colours, capped tree indentation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));

import { callStructured } from '@/ai/call';
import { proposeOrganization } from '@/ai/organize';
import { db } from '@/db/db';
import { applyOrganizePlan, normalizeOrganizePlan, undoOrganize } from '@/db/organize';
import { createFolder, ensureFolderPath } from '@/db/repo';
import { droppedNewFolders, planChoices, setGroupSkipped, skipPlanItems } from '@/features/library/logic/plan';
import { buildLibraryIndex, treeIndent } from '@/features/library/logic/tree';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type Doc } from '@/types';
import { doc, folder, plan, resetDb, result, seed } from './a2-fixtures';

const structured = vi.mocked(callStructured);
type StructuredOptions = Parameters<typeof callStructured>[0];

function respond(answers: Record<string, (o: StructuredOptions) => unknown>) {
  structured.mockImplementation((async (o: StructuredOptions) => {
    const make = answers[o.schemaName ?? ''];
    if (!make) throw new Error(`unexpected call ${o.schemaName}`);
    const data = await make(o);
    return { data, result: result(JSON.stringify(data)) };
  }) as never);
}

beforeEach(async () => {
  await resetDb();
  structured.mockReset();
  useSettings.setState((s) => ({ defaults: { ...s.defaults, models: { ...s.defaults.models, utility: 'claude-utility-test' } } }));
});

/* A plan: new "Money" (root) with new "Tax" inside it, "Work" renamed and moved into Money,
   d1 → Tax, d2 → Money, d3 → Personal. */
const bigPlan = () =>
  plan({
    summary: 'Grouped money matters.',
    newFolders: [
      { ref: 'new:1', name: 'Money', emoji: '💷', color: 'green', parentRef: ROOT_ID },
      { ref: 'new:2', name: 'Tax', parentRef: 'new:1' },
    ],
    folderRenames: [{ folderId: 'w', name: 'Day job' }],
    folderMoves: [{ folderId: 'w', parentRef: 'new:1' }],
    docMoves: [
      { docId: 'd1', folderRef: 'new:2' },
      { docId: 'd2', folderRef: 'new:1' },
      { docId: 'd3', folderRef: 'p' },
    ],
  });

describe('skipping changes in the review', () => {
  it('drops a skipped new folder with its new subfolders and everything going into them', () => {
    const p = bigPlan();
    expect([...droppedNewFolders(p, new Set(['new:1']))].sort()).toEqual(['new:1', 'new:2']);
    const out = skipPlanItems(p, new Set(['new:1']));
    expect(out.newFolders).toEqual([]);
    expect(out.docMoves).toEqual([{ docId: 'd3', folderRef: 'p' }]);
    // The rename doesn't need Money; the move into it does.
    expect(out.folderRenames).toEqual([{ folderId: 'w', name: 'Day job' }]);
    expect(out.folderMoves).toEqual([]);
  });

  it('skips single documents and folders', () => {
    const out = skipPlanItems(bigPlan(), new Set(['d2', 'w']));
    expect(out.docMoves.map((m) => m.docId)).toEqual(['d1', 'd3']);
    expect(out.folderRenames).toEqual([]);
    expect(out.folderMoves).toEqual([]);
    expect(out.newFolders.map((n) => n.ref)).toEqual(['new:1', 'new:2']);
    expect(skipPlanItems(bigPlan(), new Set())).toEqual(bigPlan());
  });

  it('survives a cyclic (malformed) plan', () => {
    const p = plan({ newFolders: [{ ref: 'new:1', name: 'A', parentRef: 'new:2' }, { ref: 'new:2', name: 'B', parentRef: 'new:1' }] });
    expect([...droppedNewFolders(p, new Set(['new:2']))].sort()).toEqual(['new:1', 'new:2']);
  });

  it('describes every change as a row, with rows held back by a skipped folder', () => {
    const index = buildLibraryIndex([folder('w', 'Work'), folder('p', 'Personal')], []);
    const docs = new Map<string, Pick<Doc, 'title' | 'emoji'>>([
      ['d1', { title: 'Tax return', emoji: '🧾' }],
      ['d2', { title: 'Budget' }],
      ['d3', { title: 'Holiday' }],
    ]);
    const groups = planChoices(bigPlan(), index, docs, new Set(['new:1', 'd3']));
    expect(groups.map((g) => g.id)).toEqual(['newFolders', 'folders', 'docs']);
    const [newFolders, folders, docRows] = groups;
    expect(newFolders.items.map((i) => [i.title, i.on, i.blockedBy, i.detail])).toEqual([
      ['Money', false, undefined, 'In Library'],
      ['Tax', false, 'Money', 'Skipped with “Money”'],
    ]);
    expect(folders.items[0]).toMatchObject({ key: 'w', title: 'Day job', on: true, detail: 'Renamed from “Work”' });
    expect(docRows.items.map((i) => [i.title, i.on, i.detail])).toEqual([
      ['Tax return', false, 'Skipped with “Money”'],
      ['Budget', false, 'Skipped with “Money”'],
      ['Holiday', false, 'Moves to Personal'],
    ]);
    // "Tick all" leaves rows that wait on a skipped folder alone.
    const next = setGroupSkipped(new Set(['new:1', 'd3']), docRows, false);
    expect([...next]).toEqual(['new:1']);
    expect([...setGroupSkipped(new Set(), newFolders, true)]).toEqual(['new:1']);
  });

  it('applies only what was left ticked, and keeps folders that still hold something', async () => {
    await seed([folder('w', 'Work'), folder('p', 'Personal'), folder('old', 'Old stuff')], [doc('d1', 'old'), doc('d2', 'old'), doc('d3', ROOT_ID)]);
    const folders = await db.folders.toArray();
    const docs = await db.docs.toArray();
    const full = normalizeOrganizePlan({ ...bigPlan(), deleteEmptyFolderIds: ['old'] }, folders, docs).plan;
    expect(full.deleteEmptyFolderIds).toEqual(['old']);
    // Leave d2 where it is: "Old stuff" isn't empty any more, so it must not be removed.
    const effective = normalizeOrganizePlan(skipPlanItems(full, new Set(['d2', 'w'])), folders, docs).plan;
    expect(effective.deleteEmptyFolderIds).toEqual([]);
    await applyOrganizePlan(effective, 'Organised');
    const after = new Map((await db.docs.toArray()).map((d) => [d.id, d.folderId]));
    const byName = new Map((await db.folders.toArray()).map((f) => [f.name, f]));
    expect(after.get('d1')).toBe(byName.get('Tax')!.id);
    expect(after.get('d2')).toBe('old');
    expect(after.get('d3')).toBe('p');
    expect(byName.get('Work')).toMatchObject({ parentId: ROOT_ID });
    expect(byName.has('Old stuff')).toBe(true);
  });
});

describe('summaries written while planning', () => {
  const untitled = () =>
    doc('n1', ROOT_ID, { title: 'Untitled note', tags: ['keep'], content: 'Notes about the quarterly budget and travel costs for the team offsite in Lisbon.' });
  const meta = { ref: 'D1', title: 'Offsite budget notes', emoji: '💰', subtitle: 'Budget for Lisbon', summary: 'Budget for the offsite.', tags: ['budget'], takeaways: [] };

  it('are not saved by the proposal, only returned', async () => {
    await seed([folder('w', 'Work')], [untitled()]);
    respond({
      document_metadata: () => ({ docs: [meta] }),
      organize_plan: () => ({ summary: 'Filed it.', newFolders: [], renameFolders: [], moveFolders: [], moveDocs: [], removeFolders: [] }),
    });
    const before = await db.docs.get('n1');
    const res = await proposeOrganization({ folderId: ROOT_ID });
    expect(await db.docs.get('n1')).toEqual(before);
    expect(res.metadata).toHaveLength(1);
    expect(res.metadata[0]).toMatchObject({ id: 'n1', patch: { title: 'Offsite budget notes', summary: 'Budget for the offsite.', tags: ['keep', 'budget'] } });
    expect(res.metadata[0].before).toMatchObject({ title: 'Untitled note', tags: ['keep'] });
  });

  it('are saved with the plan and Undo takes them back exactly', async () => {
    await seed([folder('w', 'Work')], [untitled(), doc('d2', ROOT_ID, { title: 'Roadmap' })]);
    const original = await db.docs.get('n1');
    const change = { id: 'n1', patch: { title: 'Offsite budget notes', summary: 'Budget for the offsite.', subtitle: 'Budget for Lisbon', tags: ['keep', 'budget'] }, before: { title: 'Untitled note', summary: undefined, subtitle: undefined, tags: ['keep'] } };
    const id = await applyOrganizePlan(plan({ docMoves: [{ docId: 'd2', folderRef: 'w' }] }), 'Organised', { metadata: [change] });
    expect(await db.docs.get('n1')).toMatchObject(change.patch);
    await undoOrganize(id);
    // (Taking tags back is a change of its own, so only its time differs.)
    expect(await db.docs.get('n1')).toEqual({ ...original, changedAt: expect.any(Number) });
    expect((await db.docs.get('d2'))?.folderId).toBe(ROOT_ID);
  });

  it('can be saved when nothing needs to move, and undone', async () => {
    await seed([folder('w', 'Work')], [untitled(), doc('d2', 'w')]);
    const change = { id: 'n1', patch: { summary: 'Budget for the offsite.' }, before: { summary: undefined } };
    const id = await applyOrganizePlan(plan({}), 'Saved what Claude wrote', { metadata: [change] });
    expect((await db.docs.get('n1'))?.summary).toBe('Budget for the offsite.');
    await undoOrganize(id);
    expect((await db.docs.get('n1'))?.summary).toBeUndefined();
    await expect(applyOrganizePlan(plan({}), 'Nothing', { metadata: [{ ...change, patch: {} }] })).rejects.toThrow(/Nothing left to change/);
  });

  it('never overwrite edits made since Claude read the document, and Undo keeps later edits', async () => {
    await seed([folder('w', 'Work')], [untitled(), doc('d2', ROOT_ID)]);
    await db.docs.update('n1', { title: 'My own title' });
    const change = { id: 'n1', patch: { title: 'Offsite budget notes', summary: 'Budget for the offsite.' }, before: { title: 'Untitled note', summary: undefined } };
    const id = await applyOrganizePlan(plan({ docMoves: [{ docId: 'd2', folderRef: 'w' }] }), 'Organised', { metadata: [change] });
    expect(await db.docs.get('n1')).toMatchObject({ title: 'My own title', summary: 'Budget for the offsite.' });
    await db.docs.update('n1', { summary: 'Edited by hand.' });
    await undoOrganize(id);
    expect(await db.docs.get('n1')).toMatchObject({ title: 'My own title', summary: 'Edited by hand.' });
  });
});

describe('folder colours', () => {
  it('gives new folders a colour their siblings do not use (never slate)', async () => {
    const a = await createFolder({ name: 'A' });
    const b = await createFolder({ name: 'B' });
    expect(a.color).toBeTruthy();
    expect(a.color).not.toBe('slate');
    expect(b.color).not.toBe(a.color);
    expect((await createFolder({ name: 'C', color: 'slate' })).color).toBe('slate');
    const leaf = await ensureFolderPath(['X', 'Y', 'Z']);
    for (const f of await db.folders.toArray()) if (f.id === leaf || ['X', 'Y'].includes(f.name)) expect(f.color).toMatch(/^(?!slate)[a-z]+$/);
  });

  it('colours new folders from an organiser plan that named none', async () => {
    await seed([folder('w', 'Work', ROOT_ID, { color: 'blue' })], [doc('d1')]);
    await applyOrganizePlan(plan({ newFolders: [{ ref: 'new:1', name: 'Money', parentRef: ROOT_ID }], docMoves: [{ docId: 'd1', folderRef: 'new:1' }] }), 'Organised');
    const money = (await db.folders.toArray()).find((f) => f.name === 'Money')!;
    expect(money.color).toBeTruthy();
    expect(['slate', 'blue']).not.toContain(money.color);
  });
});

describe('tree indentation', () => {
  it('indents the first levels fully, then gently, and stops at a cap', () => {
    expect(treeIndent(0, 14)).toBe(0);
    expect(treeIndent(5, 14)).toBe(70);
    expect(treeIndent(6, 14)).toBeCloseTo(74, 0);
    expect(treeIndent(15, 14)).toBe(91);
    expect(treeIndent(40, 14)).toBe(91);
    for (let d = 1; d < 60; d++) expect(treeIndent(d, 18)).toBeGreaterThanOrEqual(treeIndent(d - 1, 18));
  });
});
