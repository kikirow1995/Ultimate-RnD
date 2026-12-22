import { describe, expect, it } from 'vitest';
import { normalizePlan, planHasChanges } from '@/ai/features/organize/normalize';
import { normalizeOrganizePlan, previewOrganizePlan, type PreviewNode } from '@/db/organize';
import { ROOT_ID, type OrganizePlan } from '@/types';
import { doc, folder, plan } from './a2-fixtures';

/* A small library:
 *   Work (w)            Personal (p)        Stuff (s) [empty]     New folder (nf)
 *     Clients (c)         d3                                         d5
 *       d1
 *     d2
 *   d4 (top level)
 */
const folders = [
  folder('w', 'Work'),
  folder('c', 'Clients', 'w'),
  folder('p', 'Personal'),
  folder('s', 'Stuff'),
  folder('nf', 'New folder'),
];
const docs = [doc('d1', 'c'), doc('d2', 'w'), doc('d3', 'p'), doc('d4', ROOT_ID), doc('d5', 'nf')];

const normalize = (p: OrganizePlan) => normalizeOrganizePlan(p, folders, docs);

function find(node: PreviewNode, ref: string): PreviewNode | undefined {
  if (node.ref === ref) return node;
  for (const child of node.children) {
    const hit = find(child, ref);
    if (hit) return hit;
  }
  return undefined;
}

describe('normalizeOrganizePlan: references', () => {
  it('drops changes to missing documents and folders, and unknown destinations', () => {
    const { plan: p, warnings } = normalize(
      plan({
        docMoves: [
          { docId: 'ghost', folderRef: 'w' },
          { docId: 'd4', folderRef: 'nowhere' },
          { docId: 'd4', folderRef: 'p' },
        ],
        folderMoves: [{ folderId: 'ghost', parentRef: ROOT_ID }],
        folderRenames: [{ folderId: 'ghost', name: 'Boo' }],
        deleteEmptyFolderIds: ['ghost'],
      }),
    );
    expect(p.docMoves).toEqual([{ docId: 'd4', folderRef: 'p' }]);
    expect(p.folderMoves).toEqual([]);
    expect(p.folderRenames).toEqual([]);
    expect(p.deleteEmptyFolderIds).toEqual([]);
    expect(warnings).toEqual(['Skipped 5 changes that referred to documents or folders that no longer exist.']);
  });

  it('treats trashed documents and folders as missing', () => {
    const trashedFolders = [...folders, folder('t', 'Old', ROOT_ID, { deletedAt: 5 })];
    const trashedDocs = [...docs, doc('dt', 'w', { deletedAt: 5 })];
    const { plan: p } = normalizeOrganizePlan(
      plan({ docMoves: [{ docId: 'dt', folderRef: 'p' }, { docId: 'd4', folderRef: 't' }] }),
      trashedFolders,
      trashedDocs,
    );
    expect(p.docMoves).toEqual([]);
  });

  it('resolves new folder references and keeps parents before children', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [
          { ref: 'new:2026', name: '2026', parentRef: 'new:fin' },
          { ref: 'new:fin', name: 'Finance', emoji: '💰 money', color: 'green', parentRef: ROOT_ID },
        ],
        docMoves: [{ docId: 'd4', folderRef: 'new:2026' }],
      }),
    );
    expect(p.newFolders).toEqual([
      { ref: 'new:fin', name: 'Finance', emoji: '💰', color: 'green', parentRef: ROOT_ID },
      { ref: 'new:2026', name: '2026', parentRef: 'new:fin' },
    ]);
  });

  it('cleans names, emojis and colours, and drops malformed new folders', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [
          { ref: 'new:a', name: '  Research / Notes  ', emoji: 'none', color: 'magenta' as never, parentRef: ROOT_ID },
          { ref: 'bad', name: 'No prefix', parentRef: ROOT_ID },
          { ref: 'new:b', name: '   ', parentRef: ROOT_ID },
          { ref: 'new:a', name: 'Duplicate ref', parentRef: ROOT_ID },
        ],
        docMoves: [{ docId: 'd4', folderRef: 'new:a' }],
      }),
    );
    expect(p.newFolders).toEqual([{ ref: 'new:a', name: 'Research Notes', parentRef: ROOT_ID }]);
  });

  it('puts a new folder with an unknown parent at the top level', () => {
    const { plan: p } = normalize(
      plan({ newFolders: [{ ref: 'new:x', name: 'X', parentRef: 'missing' }], docMoves: [{ docId: 'd4', folderRef: 'new:x' }] }),
    );
    expect(p.newFolders[0].parentRef).toBe(ROOT_ID);
  });
});

describe('normalizeOrganizePlan: no-ops and cycles', () => {
  it('drops moves to where things already are and renames that change nothing', () => {
    const { plan: p, warnings } = normalize(
      plan({
        docMoves: [{ docId: 'd1', folderRef: 'c' }],
        folderMoves: [{ folderId: 'c', parentRef: 'w' }],
        folderRenames: [{ folderId: 'w', name: 'Work' }],
      }),
    );
    expect(p.docMoves).toEqual([]);
    expect(p.folderMoves).toEqual([]);
    expect(p.folderRenames).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('keeps an emoji-only rename', () => {
    const { plan: p } = normalize(plan({ folderRenames: [{ folderId: 'w', name: '', emoji: '💼' }] }));
    expect(p.folderRenames).toEqual([{ folderId: 'w', name: 'Work', emoji: '💼' }]);
  });

  it('never puts a folder inside itself or its own subfolders', () => {
    const { plan: p, warnings } = normalize(
      plan({
        newFolders: [{ ref: 'new:in', name: 'Inner', parentRef: 'c' }],
        folderMoves: [
          { folderId: 'w', parentRef: 'c' },
          { folderId: 'w', parentRef: 'p' },
          { folderId: 'p', parentRef: 'new:in' },
          { folderId: 's', parentRef: 's' },
        ],
        docMoves: [{ docId: 'd4', folderRef: 'new:in' }],
      }),
    );
    // Only the first move for a folder counts; it would nest Work in its own subfolder.
    expect(p.folderMoves).toEqual([{ folderId: 'p', parentRef: 'new:in' }]);
    expect(warnings).toEqual(['Skipped 1 folder move that would have put a folder inside itself.']);
  });

  it('rejects a move that closes a loop with another move in the same plan', () => {
    const { plan: p, warnings } = normalize(
      plan({
        folderMoves: [
          { folderId: 'p', parentRef: 's' },
          { folderId: 's', parentRef: 'p' },
        ],
      }),
    );
    expect(p.folderMoves).toEqual([{ folderId: 'p', parentRef: 's' }]);
    expect(warnings[0]).toMatch(/inside itself/);
  });

  it('breaks loops between new folders', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [
          { ref: 'new:a', name: 'A', parentRef: 'new:b' },
          { ref: 'new:b', name: 'B', parentRef: 'new:a' },
        ],
        docMoves: [{ docId: 'd4', folderRef: 'new:a' }],
      }),
    );
    // The loop is cut at "A", which goes to the top level; "B" ends up empty and is dropped.
    expect(p.newFolders).toEqual([{ ref: 'new:a', name: 'A', parentRef: ROOT_ID }]);
  });

  it('copes with folders that already loop in the data', () => {
    const broken = [folder('x', 'X', 'y'), folder('y', 'Y', 'x'), ...folders];
    const { plan: p } = normalizeOrganizePlan(plan({ folderMoves: [{ folderId: 'p', parentRef: 'x' }] }), broken, docs);
    expect(p.folderMoves).toEqual([{ folderId: 'p', parentRef: 'x' }]);
    expect(() => previewOrganizePlan(p, broken, docs)).not.toThrow();
  });
});

describe('normalizeOrganizePlan: names in one place', () => {
  it('merges a new folder into an existing one with the same name', () => {
    const { plan: p, warnings } = normalize(
      plan({
        newFolders: [
          { ref: 'new:work', name: 'work', parentRef: ROOT_ID },
          { ref: 'new:sub', name: 'Reports', parentRef: 'new:work' },
        ],
        docMoves: [
          { docId: 'd4', folderRef: 'new:work' },
          { docId: 'd3', folderRef: 'new:sub' },
        ],
      }),
    );
    expect(p.newFolders).toEqual([{ ref: 'new:sub', name: 'Reports', parentRef: 'w' }]);
    expect(p.docMoves).toEqual([
      { docId: 'd4', folderRef: 'w' },
      { docId: 'd3', folderRef: 'new:sub' },
    ]);
    expect(warnings).toEqual([]);
  });

  it('merges two new folders with the same name, and drops moves that become no-ops', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [
          { ref: 'new:a', name: 'Clients', parentRef: 'w' },
          { ref: 'new:b', name: 'Travel', parentRef: ROOT_ID },
          { ref: 'new:c', name: 'TRAVEL', parentRef: ROOT_ID },
        ],
        docMoves: [
          { docId: 'd1', folderRef: 'new:a' },
          { docId: 'd3', folderRef: 'new:b' },
          { docId: 'd4', folderRef: 'new:c' },
        ],
      }),
    );
    expect(p.newFolders).toEqual([{ ref: 'new:b', name: 'Travel', parentRef: ROOT_ID }]);
    expect(p.docMoves).toEqual([
      { docId: 'd3', folderRef: 'new:b' },
      { docId: 'd4', folderRef: 'new:b' },
    ]);
  });

  it('keeps the old name when a rename would clash with a sibling', () => {
    const { plan: p, warnings } = normalize(plan({ folderRenames: [{ folderId: 's', name: 'Personal' }] }));
    expect(p.folderRenames).toEqual([]);
    expect(warnings).toEqual(['Left 1 folder as it was so no two folders in one place share a name.']);
  });

  it('keeps a folder in place when moving it would clash', () => {
    const extra = [...folders, folder('c2', 'clients', ROOT_ID)];
    const { plan: p, warnings } = normalizeOrganizePlan(plan({ folderMoves: [{ folderId: 'c2', parentRef: 'w' }] }), extra, docs);
    expect(p.folderMoves).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it('lets a renamed folder move into a place where its new name is free', () => {
    const extra = [...folders, folder('c2', 'Clients', ROOT_ID)];
    const { plan: p } = normalizeOrganizePlan(
      plan({ folderMoves: [{ folderId: 'c2', parentRef: 'w' }], folderRenames: [{ folderId: 'c2', name: 'Old clients' }] }),
      extra,
      docs,
    );
    expect(p.folderMoves).toEqual([{ folderId: 'c2', parentRef: 'w' }]);
    expect(p.folderRenames).toEqual([{ folderId: 'c2', name: 'Old clients' }]);
  });

  it('sends a merged new folder to the folder that keeps the name', () => {
    // "New folder" wants to become "Work" (clashes with Work); a new "Work" folder is also proposed.
    const { plan: p } = normalize(
      plan({
        newFolders: [{ ref: 'new:w', name: 'Work', parentRef: ROOT_ID }],
        folderRenames: [{ folderId: 'nf', name: 'Work' }],
        docMoves: [{ docId: 'd4', folderRef: 'new:w' }],
      }),
    );
    expect(p.folderRenames).toEqual([]);
    expect(p.newFolders).toEqual([]);
    expect(p.docMoves).toEqual([{ docId: 'd4', folderRef: 'w' }]);
  });

  it('leaves duplicates that already existed alone', () => {
    const dupes = [...folders, folder('w2', 'Work')];
    const { plan: p, warnings } = normalizeOrganizePlan(plan({ docMoves: [{ docId: 'd4', folderRef: 'w2' }] }), dupes, docs);
    expect(p.docMoves).toEqual([{ docId: 'd4', folderRef: 'w2' }]);
    expect(warnings).toEqual([]);
  });
});

describe('normalizeOrganizePlan: empty folders', () => {
  it('drops new folders that nothing goes into', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [
          { ref: 'new:empty', name: 'Empty', parentRef: ROOT_ID },
          { ref: 'new:parent', name: 'Parent', parentRef: ROOT_ID },
          { ref: 'new:child', name: 'Child', parentRef: 'new:parent' },
        ],
        docMoves: [{ docId: 'd4', folderRef: 'new:child' }],
      }),
    );
    expect(p.newFolders.map((n) => n.ref)).toEqual(['new:parent', 'new:child']);
  });

  it('keeps a new folder that only receives an existing folder', () => {
    const { plan: p } = normalize(
      plan({ newFolders: [{ ref: 'new:life', name: 'Life', parentRef: ROOT_ID }], folderMoves: [{ folderId: 'p', parentRef: 'new:life' }] }),
    );
    expect(p.newFolders).toHaveLength(1);
    expect(p.folderMoves).toEqual([{ folderId: 'p', parentRef: 'new:life' }]);
  });

  it('removes only folders that end up empty', () => {
    const { plan: p, warnings } = normalize(plan({ deleteEmptyFolderIds: ['s', 'p', 'w'] }));
    expect(p.deleteEmptyFolderIds).toEqual(['s']);
    expect(warnings).toEqual(['Kept 2 folders that aren’t empty.']);
  });

  it('removes a folder the plan empties, and its empty subfolders', () => {
    const withSub = [...folders, folder('nf-sub', 'Leftovers', 'nf')];
    const { plan: p, warnings } = normalizeOrganizePlan(
      plan({
        docMoves: [{ docId: 'd5', folderRef: 'p' }],
        folderRenames: [{ folderId: 'nf', name: 'Something' }],
        deleteEmptyFolderIds: ['nf'],
      }),
      withSub,
      docs,
    );
    expect(p.deleteEmptyFolderIds).toEqual(['nf', 'nf-sub']);
    // Renaming a folder that is removed is pointless.
    expect(p.folderRenames).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('keeps a folder that something is moved into', () => {
    const { plan: p } = normalize(plan({ docMoves: [{ docId: 'd4', folderRef: 's' }], deleteEmptyFolderIds: ['s'] }));
    expect(p.deleteEmptyFolderIds).toEqual([]);
    expect(p.docMoves).toEqual([{ docId: 'd4', folderRef: 's' }]);
  });

  it('removes folders the plan empties when asked to, and only those', () => {
    const moveOut = plan({ docMoves: [{ docId: 'd3', folderRef: 'w' }, { docId: 'd5', folderRef: 'w' }] });
    expect(normalizePlan(moveOut, folders, docs).plan.deleteEmptyFolderIds).toEqual([]);
    const { plan: p, warnings } = normalizePlan(moveOut, folders, docs, { removeEmptied: new Set(['p']) });
    expect(p.deleteEmptyFolderIds).toEqual(['p']);
    expect(warnings).toEqual([]);
    // A folder that was already empty, or still holds documents, stays.
    expect(normalizePlan(moveOut, folders, docs, { removeEmptied: new Set(['s', 'w']) }).plan.deleteEmptyFolderIds).toEqual([]);
    expect(planHasChanges(plan())).toBe(false);
    expect(planHasChanges(p)).toBe(true);
  });

  it('drops a new folder whose only content was a folder that is removed', () => {
    const { plan: p } = normalize(
      plan({
        newFolders: [{ ref: 'new:old', name: 'Archive', parentRef: ROOT_ID }],
        folderMoves: [{ folderId: 's', parentRef: 'new:old' }],
        deleteEmptyFolderIds: ['s'],
      }),
    );
    expect(p).toEqual(plan({ deleteEmptyFolderIds: ['s'] }));
  });
});

describe('normalizeOrganizePlan: stability', () => {
  it('is idempotent', () => {
    const messy = plan({
      summary: '  Grouped by area. ',
      newFolders: [
        { ref: 'new:clients', name: 'Clients', parentRef: 'new:work' },
        { ref: 'new:work', name: 'Work', parentRef: ROOT_ID },
        { ref: 'new:arch', name: 'Archive', emoji: '🗄️', color: 'slate', parentRef: ROOT_ID },
      ],
      folderMoves: [
        { folderId: 'c', parentRef: 'new:arch', reason: 'Old' },
        { folderId: 'w', parentRef: 'c' },
      ],
      folderRenames: [{ folderId: 'nf', name: 'Inbox', emoji: '📥' }],
      docMoves: [
        { docId: 'd2', folderRef: 'new:clients' },
        { docId: 'd4', folderRef: 'new:arch' },
        { docId: 'ghost', folderRef: 'p' },
      ],
      deleteEmptyFolderIds: ['s', 'p'],
    });
    const once = normalize(messy);
    const twice = normalize(once.plan);
    expect(twice.plan).toEqual(once.plan);
    expect(twice.warnings).toEqual([]);
    expect(once.plan.summary).toBe('Grouped by area.');
    expect(once.plan.newFolders.map((n) => n.ref)).toEqual(['new:work', 'new:arch', 'new:clients']);
    // Work moves into Clients, which itself moves to the new Archive: no loop, so both stay.
    expect(once.plan.folderMoves).toEqual([
      { folderId: 'c', parentRef: 'new:arch', reason: 'Old' },
      { folderId: 'w', parentRef: 'c' },
    ]);
    expect(once.plan.docMoves).toEqual([
      { docId: 'd2', folderRef: 'new:clients' },
      { docId: 'd4', folderRef: 'new:arch' },
    ]);
    expect(once.plan.deleteEmptyFolderIds).toEqual(['s']);
    expect(once.warnings).toHaveLength(2);
  });

  it('survives garbage input', () => {
    const garbage = { summary: 3, newFolders: null, folderMoves: [null], docMoves: 'x', deleteEmptyFolderIds: [5] } as unknown as OrganizePlan;
    expect(() => normalize(garbage)).not.toThrow();
    expect(normalize(garbage).plan).toEqual(plan());
  });
});

describe('previewOrganizePlan', () => {
  it('shows the library after the plan, with what changed flagged', () => {
    const { root, stats } = previewOrganizePlan(
      plan({
        newFolders: [{ ref: 'new:life', name: 'Life', emoji: '🌱', parentRef: ROOT_ID }],
        folderMoves: [{ folderId: 'p', parentRef: 'new:life' }],
        folderRenames: [{ folderId: 'nf', name: 'Inbox', emoji: '📥' }],
        docMoves: [{ docId: 'd4', folderRef: 'new:life' }],
        deleteEmptyFolderIds: ['s'],
      }),
      folders,
      docs,
    );
    expect(stats).toEqual({ newFolders: 1, movedDocs: 1, movedFolders: 1, renamed: 1, removed: 1 });
    expect(root).toMatchObject({ ref: ROOT_ID, name: 'Library', isNew: false, docs: [] });
    expect(root.children.map((c) => c.name)).toEqual(['Inbox', 'Life', 'Work']);
    const life = find(root, 'new:life')!;
    expect(life).toMatchObject({ isNew: true, emoji: '🌱' });
    expect(life.docs).toEqual([{ id: 'd4', title: 'Doc d4', moved: true }]);
    expect(life.children.map((c) => [c.ref, c.moved])).toEqual([['p', true]]);
    expect(find(root, 'nf')).toMatchObject({ name: 'Inbox', emoji: '📥', renamed: true });
    expect(find(root, 's')).toBeUndefined();
    expect(find(root, 'c')!.docs).toEqual([{ id: 'd1', title: 'Doc d1', moved: false }]);
  });

  it('sorts folders and documents by name, numbers in order', () => {
    const fs = [folder('a', 'Week 10'), folder('b', 'Week 2'), folder('c', 'apples')];
    const ds = [doc('x', ROOT_ID, { title: 'Zebra' }), doc('y', ROOT_ID, { title: 'aardvark' })];
    const { root } = previewOrganizePlan(plan(), fs, ds);
    expect(root.children.map((c) => c.name)).toEqual(['apples', 'Week 2', 'Week 10']);
    expect(root.docs.map((d) => d.title)).toEqual(['aardvark', 'Zebra']);
  });

  it('shows orphaned folders and documents at the top level', () => {
    const fs = [folder('o', 'Orphan', 'gone')];
    const ds = [doc('x', 'gone-too')];
    const { root } = previewOrganizePlan(plan(), fs, ds);
    expect(root.children.map((c) => c.ref)).toEqual(['o']);
    expect(root.docs.map((d) => d.id)).toEqual(['x']);
  });
});

describe('folder names Claude proposes', () => {
  it('are cut at a word, without an ellipsis, and never change a name that was only given an emoji', () => {
    const own = 'Renewable energy policy and household costs: a long-term review';
    const { plan: p } = normalizeOrganizePlan(
      plan({
        newFolders: [{ ref: 'new:1', name: `${own} of the evidence`, parentRef: ROOT_ID }],
        folderRenames: [{ folderId: 'long', name: own, emoji: '⚡' }],
        docMoves: [{ docId: 'd4', folderRef: 'new:1' }],
      }),
      [...folders, folder('long', own)],
      docs,
    );
    expect(p.newFolders.map((f) => f.name)).toEqual(['Renewable energy policy']);
    expect(p.folderRenames).toEqual([{ folderId: 'long', name: own, emoji: '⚡' }]);
  });
});
