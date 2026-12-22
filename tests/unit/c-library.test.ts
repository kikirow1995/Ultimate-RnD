import { describe, expect, it } from 'vitest';
import { ROOT_ID, type Doc, type Folder, type OrganizePlan } from '@/types';
import { compareNames, sortDocs, sortFolders } from '@/features/library/logic/sort';
import { applyQuickFilter, isUnfiled, quickFilterCounts, recentlyOpened } from '@/features/library/logic/filter';
import {
  applySelectionClick,
  describeItems,
  docKey,
  folderKey,
  pruneSelection,
  rangeBetween,
  splitKeys,
} from '@/features/library/logic/selection';
import {
  ancestorIds,
  buildLibraryIndex,
  descendantsOf,
  folderOptions,
  pathLabel,
  statsFor,
  subtreeTotals,
  visibleTreeRows,
} from '@/features/library/logic/tree';
import { decodePayload, dropVerdict, encodePayload } from '@/features/library/logic/dnd';
import { groupTrash } from '@/features/library/logic/trash';
import { normalizeTag, relatedTags, removeTagFrom, renameTagIn } from '@/features/library/logic/tags';
import {
  currentTree,
  describePlanStats,
  folderHint,
  initiallyOpen,
  markPlanned,
  nodeHasChanges,
  planChangeCount,
  refName,
  restrictPlan,
  scopeSize,
  treeSize,
} from '@/features/library/logic/plan';
import { ORGANISE_PRESETS, hasSentence, selectionInstruction, toggleSentence } from '@/features/library/logic/instructions';
import { pickFolderColor, suggestEmoji } from '@/features/library/logic/look';
import { describeFile, estimatePdfCost, estimatePdfPages, friendlySkipReason, groupSkipped, mergeFiles, namesLabel } from '@/features/library/logic/files';
import { FOLDER_EMOJI, firstGrapheme } from '@/features/library/logic/emoji';

const folder = (id: string, parentId: string = ROOT_ID, extra: Partial<Folder> = {}): Folder => ({
  id,
  parentId,
  name: id,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const doc = (id: string, folderId: string = ROOT_ID, extra: Partial<Doc> = {}): Doc => ({
  id,
  folderId,
  title: id,
  tags: [],
  content: '',
  sources: [],
  status: 'ready',
  kind: 'research',
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

/* Work ─ Clients ─ Acme
 *      └ Archive
 * Personal                */
const FOLDERS = [
  folder('work', ROOT_ID, { name: 'Work', updatedAt: 10 }),
  folder('clients', 'work', { name: 'Clients', updatedAt: 20 }),
  folder('acme', 'clients', { name: 'Acme Corp', updatedAt: 30 }),
  folder('archive', 'work', { name: 'Archive', updatedAt: 5 }),
  folder('personal', ROOT_ID, { name: 'Personal', updatedAt: 40 }),
];
const DOCS = [
  doc('d1', 'acme', { title: 'Q3 plan', updatedAt: 100 }),
  doc('d2', 'acme', { title: 'Pricing' }),
  doc('d3', 'work', { title: 'Team notes', kind: 'note' }),
  doc('d4', ROOT_ID, { title: 'Loose idea', kind: 'imported', favorite: true }),
  doc('d5', 'gone', { title: 'Orphan' }),
];

describe('sorting', () => {
  it('puts pinned documents first, then sorts by the chosen key with stable ties', () => {
    const docs = [
      doc('a', ROOT_ID, { title: 'Doc 10', updatedAt: 5, createdAt: 1 }),
      doc('b', ROOT_ID, { title: 'Doc 2', updatedAt: 9, createdAt: 3 }),
      doc('c', ROOT_ID, { title: 'Alpha', updatedAt: 1, createdAt: 2, pinned: true }),
    ];
    expect(sortDocs(docs, 'updated').map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(sortDocs(docs, 'created').map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(sortDocs(docs, 'name').map((d) => d.title)).toEqual(['Alpha', 'Doc 2', 'Doc 10']);
    expect(sortDocs(docs, 'updated', { pinnedFirst: false }).map((d) => d.id)).toEqual(['b', 'a', 'c']);
    // ties fall back to the title
    const tie = [doc('x', ROOT_ID, { title: 'Zed' }), doc('y', ROOT_ID, { title: 'Ant' })];
    expect(sortDocs(tie, 'updated').map((d) => d.title)).toEqual(['Ant', 'Zed']);
  });

  it('sorts folders by latest activity inside them when given', () => {
    const activity = new Map([
      ['work', 500],
      ['personal', 40],
    ]);
    const top = FOLDERS.filter((f) => f.parentId === ROOT_ID);
    expect(sortFolders(top, 'updated').map((f) => f.id)).toEqual(['personal', 'work']);
    expect(sortFolders(top, 'updated', activity).map((f) => f.id)).toEqual(['work', 'personal']);
    expect(sortFolders(top, 'name').map((f) => f.name)).toEqual(['Personal', 'Work']);
    expect(compareNames('file 9', 'file 10')).toBeLessThan(0);
    expect(compareNames('apple', 'Apple')).toBe(0);
  });
});

describe('quick filters', () => {
  const live = new Set(FOLDERS.map((f) => f.id));
  it('treats top-level and orphaned documents as unfiled', () => {
    expect(isUnfiled(DOCS[3], live)).toBe(true);
    expect(isUnfiled(DOCS[4], live)).toBe(true);
    expect(isUnfiled(DOCS[0], live)).toBe(false);
    expect(applyQuickFilter(DOCS, 'unfiled', live).map((d) => d.id)).toEqual(['d4', 'd5']);
  });

  it('filters and counts by kind and favourite', () => {
    expect(applyQuickFilter(DOCS, 'notes', live).map((d) => d.id)).toEqual(['d3']);
    expect(applyQuickFilter(DOCS, 'imported', live).map((d) => d.id)).toEqual(['d4']);
    expect(applyQuickFilter(DOCS, 'favorites', live).map((d) => d.id)).toEqual(['d4']);
    expect(applyQuickFilter(DOCS, 'all', live)).toHaveLength(5);
    expect(quickFilterCounts(DOCS, live)).toEqual({ all: 5, favorites: 1, notes: 1, imported: 1, unfiled: 2 });
  });

  it('lists recently opened documents newest first', () => {
    const docs = [doc('a', ROOT_ID, { lastOpenedAt: 5 }), doc('b'), doc('c', ROOT_ID, { lastOpenedAt: 9 }), doc('d', ROOT_ID, { lastOpenedAt: 1 })];
    expect(recentlyOpened(docs).map((d) => d.id)).toEqual(['c', 'a', 'd']);
    expect(recentlyOpened(docs, 2).map((d) => d.id)).toEqual(['c', 'a']);
  });
});

describe('selection', () => {
  const order = ['f:1', 'f:2', 'd:a', 'd:b', 'd:c'];

  it('computes inclusive ranges in either direction', () => {
    expect(rangeBetween(order, 'f:2', 'd:b')).toEqual(['f:2', 'd:a', 'd:b']);
    expect(rangeBetween(order, 'd:c', 'f:2')).toEqual(['f:2', 'd:a', 'd:b', 'd:c']);
    expect(rangeBetween(order, null, 'd:a')).toEqual(['d:a']);
    expect(rangeBetween(order, 'missing', 'd:a')).toEqual(['d:a']);
    expect(rangeBetween(order, 'f:1', 'missing')).toEqual([]);
  });

  it('toggles single items and adds shift-click ranges while keeping the anchor', () => {
    let s = applySelectionClick(new Set(), order, null, 'f:2');
    expect([...s.selected]).toEqual(['f:2']);
    expect(s.anchor).toBe('f:2');
    s = applySelectionClick(s.selected, order, s.anchor, 'd:b', { range: true });
    expect([...s.selected].sort()).toEqual(['d:a', 'd:b', 'f:2']);
    expect(s.anchor).toBe('f:2');
    s = applySelectionClick(s.selected, order, s.anchor, 'd:a');
    expect(s.selected.has('d:a')).toBe(false);
    s = applySelectionClick(s.selected, order, s.anchor, 'd:c', { value: true });
    expect(s.selected.has('d:c')).toBe(true);
    // forced value never toggles off
    expect(applySelectionClick(new Set(['d:c']), order, null, 'd:c', { value: true }).selected.has('d:c')).toBe(true);
  });

  it('prunes hidden items and keeps identity when nothing changed', () => {
    const sel = new Set(['d:a', 'd:z']);
    expect([...pruneSelection(sel, order)]).toEqual(['d:a']);
    const same = new Set(['d:a']);
    expect(pruneSelection(same, order)).toBe(same);
  });

  it('splits keys and describes counts in plain words', () => {
    expect(splitKeys([docKey('a'), folderKey('x'), docKey('b')])).toEqual({ docIds: ['a', 'b'], folderIds: ['x'] });
    expect(describeItems(1, 0)).toBe('1 document');
    expect(describeItems(0, 3)).toBe('3 folders');
    expect(describeItems(5, 2)).toBe('2 folders and 5 documents');
  });
});

describe('library index and tree', () => {
  const index = buildLibraryIndex(FOLDERS, DOCS);

  it('counts documents directly and in subfolders, and tracks latest activity', () => {
    expect(statsFor(index, 'acme')).toMatchObject({ docCount: 2, totalDocs: 2, subfolderCount: 0, lastActivity: 100 });
    expect(statsFor(index, 'work')).toMatchObject({ docCount: 1, totalDocs: 3, subfolderCount: 2, lastActivity: 100 });
    expect(statsFor(index, 'missing')).toMatchObject({ docCount: 0, totalDocs: 0 });
    // orphaned documents show at the top level
    expect(index.docsByFolder.get(ROOT_ID)?.map((d) => d.id).sort()).toEqual(['d4', 'd5']);
    // children are sorted by name
    expect(index.children.get('work')?.map((f) => f.name)).toEqual(['Archive', 'Clients']);
  });

  it('survives orphans and parent cycles without losing folders', () => {
    const broken = buildLibraryIndex([folder('a', 'b'), folder('b', 'a'), folder('c', 'nope'), folder('self', 'self')], []);
    const reachable = new Set<string>();
    const walk = (id: string) => {
      for (const c of broken.children.get(id) ?? []) {
        expect(reachable.has(c.id)).toBe(false);
        reachable.add(c.id);
        walk(c.id);
      }
    };
    walk(ROOT_ID);
    expect([...reachable].sort()).toEqual(['a', 'b', 'c', 'self']);
    expect(broken.stats.size).toBe(4);
  });

  it('walks ancestors, descendants and path labels', () => {
    expect(ancestorIds('acme', index.byId)).toEqual(['work', 'clients']);
    expect(ancestorIds('work', index.byId)).toEqual([]);
    expect([...descendantsOf('work', index.children)].sort()).toEqual(['acme', 'archive', 'clients']);
    expect(pathLabel('acme', index.byId)).toBe('Work › Clients › Acme Corp');
    expect(pathLabel(ROOT_ID, index.byId)).toBe('Library');
    expect(folderOptions(index).map((o) => o.label)).toEqual(['Personal', 'Work', 'Work › Archive', 'Work › Clients', 'Work › Clients › Acme Corp']);
  });

  it('flattens visible rows by expansion, and shows search matches with their parents', () => {
    expect(visibleTreeRows(index, new Set()).map((r) => r.folder.id)).toEqual(['personal', 'work']);
    const open = visibleTreeRows(index, new Set(['work', 'clients']));
    expect(open.map((r) => [r.folder.id, r.depth])).toEqual([
      ['personal', 0],
      ['work', 0],
      ['archive', 1],
      ['clients', 1],
      ['acme', 2],
    ]);
    expect(open.find((r) => r.folder.id === 'work')?.expanded).toBe(true);
    const found = visibleTreeRows(index, new Set(), 'acme');
    expect(found.map((r) => r.folder.id)).toEqual(['work', 'clients', 'acme']);
    expect(found.filter((r) => r.match).map((r) => r.folder.id)).toEqual(['acme']);
  });

  it('adds up subtree totals from direct counts', () => {
    const totals = subtreeTotals(index.children, new Map([['acme', 2], ['work', 1], ['personal', 4]]));
    expect(totals.get('work')).toBe(3);
    expect(totals.get('clients')).toBe(2);
    expect(totals.get('personal')).toBe(4);
    expect(totals.get('archive')).toBe(0);
  });
});

describe('drag and drop validation', () => {
  const index = buildLibraryIndex(FOLDERS, DOCS);
  it('refuses moving a folder into itself or its descendants', () => {
    expect(dropVerdict({ docIds: [], folderIds: ['work'] }, 'work', index)).toBe('invalid');
    expect(dropVerdict({ docIds: [], folderIds: ['work'] }, 'acme', index)).toBe('invalid');
    expect(dropVerdict({ docIds: [], folderIds: ['acme'] }, 'nope', index)).toBe('invalid');
  });

  it('tells "already there" apart from a real move', () => {
    expect(dropVerdict({ docIds: [], folderIds: ['clients'] }, 'work', index)).toBe('same');
    expect(dropVerdict({ docIds: [], folderIds: ['clients'] }, ROOT_ID, index)).toBe('ok');
    expect(dropVerdict({ docIds: ['d1'], folderIds: [], docFolderIds: ['acme'] }, 'acme', index)).toBe('same');
    expect(dropVerdict({ docIds: ['d1'], folderIds: [], docFolderIds: ['acme'] }, 'personal', index)).toBe('ok');
    expect(dropVerdict({ docIds: ['d1'], folderIds: [] }, 'acme', index)).toBe('ok');
  });

  it('round-trips payloads and rejects junk', () => {
    const p = { docIds: ['a', 'b'], folderIds: ['f'], docFolderIds: ['x', 'y'] };
    expect(decodePayload(encodePayload(p))).toEqual(p);
    expect(decodePayload('{"docIds":["a"],"folderIds":[],"docFolderIds":["x","y"]}')).toEqual({ docIds: ['a'], folderIds: [] });
    expect(decodePayload('not json')).toBeNull();
    expect(decodePayload('{"docIds":[],"folderIds":[]}')).toBeNull();
    expect(decodePayload(null)).toBeNull();
  });
});

describe('trash groups', () => {
  it('groups by deletion batch with top-level items and counts inside folders', () => {
    const folders = [
      folder('w', ROOT_ID, { name: 'Work', deletedAt: 50, deletedBatch: 'b1' }),
      folder('w2', 'w', { name: 'Sub', deletedAt: 50, deletedBatch: 'b1' }),
    ];
    const docs = [
      doc('x', 'w', { deletedAt: 50, deletedBatch: 'b1' }),
      doc('y', 'w2', { deletedAt: 50, deletedBatch: 'b1' }),
      doc('z', ROOT_ID, { deletedAt: 90, deletedBatch: 'b2' }),
      doc('old', ROOT_ID, { deletedAt: 10 }),
    ];
    const groups = groupTrash(folders, docs);
    expect(groups.map((g) => g.key)).toEqual(['b2', 'b1', 'single:old']);
    const b1 = groups[1];
    expect(b1.folders.map((f) => f.id)).toEqual(['w']);
    expect(b1.docs).toEqual([]);
    expect(b1.docCount).toBe(2);
    expect(b1.folderCount).toBe(2);
    expect(b1.docsInside.get('w')).toBe(2);
    expect(groups[2].batch).toBeNull();
  });
});

describe('tags', () => {
  it('normalises, renames with de-duplication and removes', () => {
    expect(normalizeTag('  ##Machine   Learning ')).toBe('machine learning');
    expect(normalizeTag('#')).toBe('');
    expect(renameTagIn(['ai', 'ml', 'data'], 'ml', 'ai')).toEqual(['ai', 'data']);
    expect(renameTagIn(['ml', 'x'], 'ml', 'deep learning')).toEqual(['deep learning', 'x']);
    expect(removeTagFrom(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('finds related tags by frequency', () => {
    const docs = [{ tags: ['ai', 'ml', 'data'] }, { tags: ['ai', 'data'] }, { tags: ['ai', 'ethics'] }];
    expect(relatedTags(docs, 'ai').map((t) => t.tag)).toEqual(['data', 'ethics', 'ml']);
    expect(relatedTags(docs, 'ai', 1)).toEqual([{ tag: 'data', count: 2 }]);
  });
});

describe('organiser plans', () => {
  const plan: OrganizePlan = {
    summary: 'Tidy',
    newFolders: [
      { ref: 'new:research', name: 'Research', parentRef: ROOT_ID },
      { ref: 'new:ai', name: 'AI', parentRef: 'new:research' },
      { ref: 'new:other', name: 'Other', parentRef: ROOT_ID },
    ],
    folderMoves: [
      { folderId: 'archive', parentRef: ROOT_ID },
      { folderId: 'personal', parentRef: 'new:other' },
    ],
    folderRenames: [{ folderId: 'clients', name: 'Customers' }],
    docMoves: [
      { docId: 'd1', folderRef: 'new:ai' },
      { docId: 'd4', folderRef: 'new:other' },
    ],
    deleteEmptyFolderIds: ['archive'],
  };

  it('restricts a plan to a selection, keeping the new folders it needs', () => {
    const r = restrictPlan(plan, { docIds: ['d1'], folderIds: ['clients'] });
    expect(r.docMoves).toEqual([{ docId: 'd1', folderRef: 'new:ai' }]);
    expect(r.newFolders.map((n) => n.ref).sort()).toEqual(['new:ai', 'new:research']);
    expect(r.folderMoves).toEqual([]);
    expect(r.folderRenames).toEqual([{ folderId: 'clients', name: 'Customers' }]);
    expect(r.deleteEmptyFolderIds).toEqual([]);
    expect(planChangeCount(r)).toBe(4);
    expect(planChangeCount(plan)).toBe(9);
  });

  it('describes stats in plain words', () => {
    expect(describePlanStats({ newFolders: 3, movedDocs: 14, movedFolders: 0, renamed: 1, removed: 0 })).toBe('14 documents moved · 3 new folders · 1 renamed');
    expect(describePlanStats({ newFolders: 0, movedDocs: 1, movedFolders: 1, renamed: 0, removed: 2 })).toBe('1 document moved · 1 folder moved · 2 empty folders removed');
    expect(describePlanStats({ newFolders: 0, movedDocs: 0, movedFolders: 0, renamed: 0, removed: 0 })).toBe('No changes');
  });

  it('builds the before tree, flags planned changes and opens changed branches', () => {
    const index = buildLibraryIndex(FOLDERS, DOCS);
    const before = currentTree(index, ROOT_ID);
    expect(before.children.map((c) => c.ref)).toEqual(['personal', 'work']);
    expect(treeSize(before)).toEqual({ folders: 5, docs: 5 });
    expect(nodeHasChanges(before)).toBe(false);
    const marked = markPlanned(before, plan);
    const work = marked.children.find((c) => c.ref === 'work')!;
    const clients = work.children.find((c) => c.ref === 'clients')!;
    expect(clients.renamed).toBe(true);
    expect(clients.children[0].docs.find((d) => d.id === 'd1')?.moved).toBe(true);
    expect(marked.docs.find((d) => d.id === 'd4')?.moved).toBe(true);
    const open = initiallyOpen(marked);
    expect(open.has('work')).toBe(true);
    expect(open.has('clients')).toBe(true);
    expect(open.has('acme')).toBe(true);
    // a subtree scope that does not exist falls back to the whole library
    expect(currentTree(index, 'nope').ref).toBe(ROOT_ID);
  });

  it('names plan references and measures scopes', () => {
    const index = buildLibraryIndex(FOLDERS, DOCS);
    expect(refName('new:ai', plan, index)).toBe('AI');
    expect(refName('clients', plan, index)).toBe('Customers');
    expect(refName('acme', plan, index)).toBe('Acme Corp');
    expect(refName(ROOT_ID, plan, index)).toBe('Library');
    expect(scopeSize(index, ROOT_ID, true)).toEqual({ docs: 5, folders: 5 });
    expect(scopeSize(index, ROOT_ID, false)).toEqual({ docs: 2, folders: 2 });
    expect(scopeSize(index, 'work', true)).toEqual({ docs: 3, folders: 3 });
    expect(scopeSize(index, 'work', false)).toEqual({ docs: 1, folders: 2 });
  });
});

describe('plan tree hints', () => {
  const look = {
    oldNameOf: (ref: string) => ({ personal: 'Personal' })[ref],
    newNameOf: (ref: string) => ({ personal: 'Life' })[ref],
    folderDestinationOf: (ref: string) => ({ learning: 'Life', personal: 'Archive' })[ref],
  };
  it('names the old folder after a rename', () => {
    expect(folderHint({ ref: 'personal', name: 'Life', renamed: true }, 'after', look)).toBe('was Personal');
    expect(folderHint({ ref: 'personal', name: 'Personal', renamed: true }, 'after', look)).toBeUndefined();
    expect(folderHint({ ref: 'work', name: 'Work' }, 'after', look)).toBeUndefined();
  });
  it('points to the new name or place before the change', () => {
    expect(folderHint({ ref: 'personal', name: 'Personal', renamed: true }, 'before', look)).toBe('→ Life');
    expect(folderHint({ ref: 'learning', name: 'Learning', moved: true }, 'before', look)).toBe('→ Life');
    expect(folderHint({ ref: 'personal', name: 'Personal', renamed: true, moved: true }, 'before', look)).toBe('→ Life in Archive');
    expect(folderHint({ ref: 'work', name: 'Work' }, 'before', look)).toBeUndefined();
  });
  it('keeps long names short', () => {
    const long = { newNameOf: () => 'A very long folder name that keeps going' };
    expect(folderHint({ ref: 'x', name: 'X', renamed: true }, 'before', long)?.length).toBeLessThanOrEqual(26);
  });
});

describe('organiser instructions', () => {
  it('toggles preset sentences in and out of free text', () => {
    const topic = ORGANISE_PRESETS[0].text;
    let text = toggleSentence('', topic);
    expect(text).toBe(topic);
    text = toggleSentence('Keep work separate', ORGANISE_PRESETS[2].text);
    expect(text).toBe(`Keep work separate. ${ORGANISE_PRESETS[2].text}`);
    expect(hasSentence(text, ORGANISE_PRESETS[2].text.toUpperCase())).toBe(true);
    expect(toggleSentence(text, ORGANISE_PRESETS[2].text)).toBe('Keep work separate.');
    expect(toggleSentence(`A. ${topic} B.`, topic)).toBe('A. B.');
  });

  it('lists selected items for "Organise these", capped', () => {
    expect(selectionInstruction([])).toBe('');
    expect(selectionInstruction(['A “quoted” title'])).toContain('“A "quoted" title”');
    const many = selectionInstruction(Array.from({ length: 30 }, (_, i) => `Doc ${i}`), 25);
    expect(many).toContain('and 5 more');
    expect(many).not.toContain('Doc 26');
  });
});

describe('folder look', () => {
  it('suggests emoji from folder names', () => {
    expect(suggestEmoji('Travel plans 2026')).toBe('✈️');
    expect(suggestEmoji('Acme clients')).toBe('🤝');
    expect(suggestEmoji('Workouts')).toBe('⚽');
    expect(suggestEmoji('Work')).toBe('💼');
    expect(suggestEmoji('Logistics')).toBe('');
    expect(suggestEmoji('x')).toBe('');
  });

  it('picks a colour the siblings are not using, never slate', () => {
    const palette = ['slate', 'red', 'blue', 'green'] as const;
    expect(pickFolderColor(['red', 'blue'], [...palette], () => 0)).toBe('green');
    expect(pickFolderColor(['red', 'blue', 'green'], [...palette], () => 0.99)).toBe('green');
    expect(pickFolderColor([], [...palette], () => 0)).toBe('red');
    for (let i = 0; i < 20; i++) expect(pickFolderColor([], [...palette])).not.toBe('slate');
  });

  it('keeps multi-codepoint emoji whole', () => {
    expect(firstGrapheme('👩‍🔬 lab')).toBe('👩‍🔬');
    expect(firstGrapheme('🇬🇧')).toBe('🇬🇧');
    expect(firstGrapheme('  ')).toBe('');
    expect(new Set(FOLDER_EMOJI).size).toBe(FOLDER_EMOJI.length);
    expect(FOLDER_EMOJI.length).toBeGreaterThanOrEqual(80);
  });
});

describe('import files', () => {
  const f = (name: string, size = 10, type = '', lastModified = 1) => new File([new Uint8Array(size)], name, { type, lastModified });

  it('describes files, flagging PDFs without Claude and unsupported types', () => {
    expect(describeFile(f('a.md'), { pdfWithClaude: false })).toEqual({ kind: 'markdown' });
    expect(describeFile(f('b.pdf'), { pdfWithClaude: false }).problem).toMatch(/Use Claude for PDFs/);
    expect(describeFile(f('b.pdf'), { pdfWithClaude: true })).toEqual({ kind: 'pdf' });
    expect(describeFile(f('c.png', 10, 'image/png'), { pdfWithClaude: true })).toMatchObject({ kind: 'unsupported', problem: expect.any(String) });
    expect(describeFile(f('d.zip'), { pdfWithClaude: true })).toEqual({ kind: 'zip' });
  });

  it('merges picks without duplicates', () => {
    const a = f('a.md', 5, '', 1);
    const b = f('b.md', 5, '', 1);
    expect(mergeFiles([a], [f('a.md', 5, '', 1), b]).map((x) => x.name)).toEqual(['a.md', 'b.md']);
  });

  it('estimates PDF pages and cost', () => {
    expect(estimatePdfPages(0)).toBe(1);
    expect(estimatePdfPages(1_000_000)).toBe(10);
    // 10 pages at $5 / $25 per MTok: 10 * (2300*5 + 700*25) / 1e6 = 0.29
    expect(estimatePdfCost(10, { inputPrice: 5, outputPrice: 25 })).toBeCloseTo(0.29, 5);
  });

  it('groups skipped files by reason', () => {
    const groups = groupSkipped([
      { name: 'a', reason: 'Import cancelled' },
      { name: 'b', reason: 'Empty' },
      { name: 'c', reason: 'Import cancelled' },
    ]);
    expect(groups).toEqual([
      { reason: 'Import cancelled', names: ['a', 'c'] },
      { reason: 'Empty', names: ['b'] },
    ]);
    expect(namesLabel(['a', 'b'])).toBe('a, b');
    expect(namesLabel(['a', 'b', 'c'])).toBe('a and 2 more');
  });

  it('keeps skip reasons friendly', () => {
    expect(friendlySkipReason('not implemented')).toMatch(/can’t be read in this version yet/);
    expect(friendlySkipReason('  ')).toMatch(/can’t be read/);
    expect(friendlySkipReason('empty file')).toBe('Empty file');
    expect(groupSkipped([{ name: 'a.pdf', reason: 'not implemented' }, { name: 'b.pdf', reason: 'Not implemented' }])).toHaveLength(1);
  });
});
