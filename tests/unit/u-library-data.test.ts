/**
 * The library's storage: slim list copies, change times, merging two libraries, and moves,
 * the Bin and tags that can be taken back exactly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dexie, { liveQuery } from 'dexie';
import { bookkeeping, docSummary, jobSummary } from '@/db/bookkeeping';
import { UltimateDB, db } from '@/db/db';
import { buildFolderTree } from '@/db/hooks';
import { applyOrganizePlan, undoOrganize } from '@/db/organize';
import {
  createDoc,
  createFolder,
  deleteDocsForever,
  deleteFolderForever,
  duplicateDoc,
  emptyTrash,
  ensureFolderPath,
  existingDocIds,
  markDocOpened,
  moveDocs,
  moveFolder,
  restoreBatch,
  restoreDocs,
  restoreVersion,
  saveDocText,
  snapshotVersion,
  toggleFavorite,
  togglePinned,
  trashDocs,
  trashFolder,
  updateDoc,
} from '@/db/repo';
import { applyBackup, exportBackup, inspectBackup } from '@/features/data/backup';
import { foldersToReparent, matchFolders, mergeDoc, parseBackup, type BackupData } from '@/features/data/backupFormat';
import { folderDirectories } from '@/features/data/backupMarkdown';
import { pruneDrafts, readDraft } from '@/features/doc/edit/useDraft';
import { addTag, moveItems, removeTag, trashItems } from '@/features/library/ops';
import { revertTags } from '@/features/library/logic/tags';
import { folderColorVar } from '@/components/Brand';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import { ROOT_ID, type Destination, type Doc, type Folder, type FolderColor, type Job, type SavedTemplate } from '@/types';
import { plan } from './a2-fixtures';

const T0 = Date.UTC(2026, 0, 10);
const HOUR = 3_600_000;

const folder = (id: string, name = id, parentId = ROOT_ID, extra: Partial<Folder> = {}): Folder => ({ id, parentId, name, createdAt: T0, updatedAt: T0, deletedAt: null, ...extra });
const doc = (id: string, extra: Partial<Doc> = {}): Doc => ({
  id,
  folderId: ROOT_ID,
  title: id,
  tags: [],
  content: `Body of ${id}.`,
  sources: [],
  status: 'ready',
  kind: 'research',
  createdAt: T0,
  updatedAt: T0,
  deletedAt: null,
  ...extra,
});
const job = (id: string, extra: Partial<Job> = {}): Job =>
  ({
    id,
    kind: 'research',
    status: 'researching',
    title: id,
    request: { topic: id },
    agents: [{ id: 'a', status: 'running', searches: [{ query: 'q', at: 1 }], sourceUrls: [], findings: 'Long findings' }],
    sources: [{ n: 1, url: 'https://example.com', title: 'Example' }],
    log: [{ at: 1, level: 'info', message: 'hello' }],
    usage: { costUsd: 0 },
    createdAt: T0,
    updatedAt: T0,
    ...extra,
  }) as unknown as Job;
const backup = (data: Partial<BackupData>): BackupData => parseBackup({ format: 'ultimate-rnd/backup', version: 1, exportedAt: new Date(T0).toISOString(), app: 'x', ...data });

/** The slim copies hold exactly what the records would give. */
async function listsMatch() {
  const [docs, docList, jobs, jobList] = await Promise.all([db.docs.toArray(), db.docList.toArray(), db.jobs.toArray(), db.jobList.toArray()]);
  expect(docList).toEqual(docs.map(docSummary));
  expect(jobList).toEqual(jobs.map(jobSummary));
}
const get = async (id: string) => (await db.docs.get(id))!;
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const lastToast = () => useUI.getState().toasts.at(-1);
async function undo() {
  expect(lastToast()?.action?.label).toBe('Undo');
  lastToast()!.action!.onClick();
  await settle();
}

beforeEach(async () => {
  await Promise.all([db.folders, db.docs, db.versions, db.chats, db.jobs, db.usage, db.snapshots].map((t) => t.clear()));
  useUI.setState({ toasts: [], confirm: null, prompt: null } as never);
  localStorage.clear();
});
afterEach(listsMatch);

describe('slim list copies', () => {
  it('leave out the long text and keep what lists show', () => {
    const d = docSummary(doc('d', { content: 'x'.repeat(9), wordCount: 1, sources: [{ n: 1, url: 'https://a.b', title: 'A' }], notes: 'n', takeaways: ['t'], summary: 's' }));
    expect(d).toMatchObject({ id: 'd', sourceCount: 1, wordCount: 1, summary: 's' });
    for (const k of ['content', 'sources', 'notes', 'takeaways', 'meta']) expect(d).not.toHaveProperty(k);
    const j = jobSummary(job('j', { status: 'done', draft: 'abc' }));
    expect(j).toMatchObject({ sourceCount: 1, draftChars: 3, unseen: 1, agents: [{ id: 'a', status: 'running', searches: { length: 1 } }] });
    for (const k of ['sources', 'log', 'draft', 'plan']) expect(j).not.toHaveProperty(k);
    expect(JSON.stringify(j)).not.toContain('Long findings');
    expect(jobSummary(job('j', { status: 'done', seen: true }))).not.toHaveProperty('unseen');
  });

  it('follow every library operation', async () => {
    const work = await createFolder({ name: 'Work' });
    const sub = await createFolder({ name: 'Sub', parentId: work.id });
    const a = await createDoc({ title: 'A', content: 'One two', folderId: sub.id });
    const b = await createDoc({ title: 'B', folderId: work.id });
    const steps: (() => Promise<unknown>)[] = [
      () => updateDoc(a.id, { content: 'One two three', summary: 'S' }),
      () => markDocOpened(a.id),
      () => toggleFavorite(a.id),
      () => togglePinned(b.id),
      () => moveDocs([a.id, b.id], work.id),
      () => duplicateDoc(a.id),
      () => saveDocText(a.id, { title: 'A', content: 'One two three' }, { title: 'A2', content: 'Four' }, 'Before'),
      async () => restoreVersion((await db.versions.toArray())[0].id),
      () => trashDocs([a.id]),
      () => restoreDocs([a.id]),
      async () => restoreBatch(await trashFolder(work.id)),
      () => trashFolder(work.id),
      () => deleteFolderForever(work.id),
      () => createDoc({ title: 'C' }),
      async () => trashDocs(await db.docs.toCollection().primaryKeys()),
      () => emptyTrash(),
      () => applyBackup(backup({ folders: [folder('f')], docs: [doc('m', { folderId: 'f' }), doc('n')] }), 'merge'),
      async () => undoOrganize(await applyOrganizePlan(plan({ docMoves: [{ docId: 'n', folderRef: 'f' }] }), 'x')),
      () => applyBackup(backup({ docs: [doc('only')] }), 'replace'),
      () => deleteDocsForever(['only']),
      () => db.jobs.add(job('j')),
      () => db.jobs.put(job('j', { status: 'done' })),
      () => db.jobs.update('j', { seen: true }),
      () => db.jobs.delete('j'),
    ];
    for (const step of steps) {
      await step();
      await listsMatch();
    }
    expect(await db.docList.count()).toBe(0);
  });

  it('are rolled back together with the record when a change fails', async () => {
    await db.docs.add(doc('a'));
    const failing = db.transaction('rw', db.docs, async () => {
      await db.docs.put(doc('b'));
      await db.docs.update('a', { title: 'changed' });
      throw new Error('stop');
    });
    await expect(failing).rejects.toThrow('stop');
    expect((await db.docList.toArray()).map((d) => d.title)).toEqual(['a']);
  });

  it('skip records that could not be added', async () => {
    await db.docs.add(doc('a'));
    await expect(db.docs.bulkAdd([doc('b'), doc('a', { title: 'again' })])).rejects.toThrow();
    await db.docs.bulkAdd([doc('c'), doc('a', { title: 'again' })]).catch(() => {});
    await listsMatch();
  });

  it('wake the screens that show them', async () => {
    const seen: number[] = [];
    const sub = liveQuery(() => db.docList.toArray()).subscribe((rows) => void seen.push(rows.length));
    await settle();
    await createDoc({ title: 'New' });
    await settle();
    sub.unsubscribe();
    expect(seen).toEqual([0, 1]);
  });

  it('are made for a library stored before they existed', async () => {
    const name = 'urnd-upgrade-test';
    const old = new Dexie(name);
    old.version(1).stores({ folders: 'id', docs: 'id, folderId, updatedAt, *tags', versions: 'id', jobs: 'id, status, createdAt', chats: 'id', usage: '++id', snapshots: 'id', kv: 'key' });
    await old.table('docs').bulkAdd(Array.from({ length: 120 }, (_, i) => doc(`d${i}`)));
    await old.table('jobs').add(job('j', { status: 'done' }));
    old.close();
    const now = new UltimateDB(name);
    expect(await now.docList.count()).toBe(120);
    expect(await now.docList.get('d7')).toEqual(docSummary(doc('d7')));
    expect(await now.jobList.where('unseen').equals(1).count()).toBe(1);
    await now.docs.update('d7', { title: 'Later' });
    expect((await now.docList.get('d7'))?.title).toBe('Later');
    await now.delete();
    expect(bookkeeping.stack).toBe('dbcore');
  });
});

describe('when a document changed', () => {
  it('is kept apart for its text and for how it is filed', async () => {
    const d = await createDoc({ title: 'A', createdAt: T0, updatedAt: T0 });
    expect((await get(d.id)).changedAt).toBe(T0);
    await updateDoc(d.id, { content: 'New text' });
    expect((await get(d.id)).changedAt).toBe(T0);
    const text = (await get(d.id)).updatedAt;
    const before = Date.now();
    await updateDoc(d.id, { tags: ['x'] }, { touch: false });
    expect((await get(d.id)).changedAt).toBeGreaterThanOrEqual(before);
    expect((await get(d.id)).updatedAt).toBe(text);
    await db.docs.update(d.id, { changedAt: T0 });
    await moveDocs([d.id], (await createFolder({ name: 'F' })).id);
    expect((await get(d.id)).changedAt).toBeGreaterThanOrEqual(before);
    expect((await get(d.id)).updatedAt).toBe(text);
    await db.docs.update(d.id, { changedAt: T0 });
    await markDocOpened(d.id);
    expect((await get(d.id)).changedAt).toBe(T0);
  });
});

describe('merging a backup', () => {
  const merge = (docs: Doc[], folders: Folder[] = []) => applyBackup(backup({ docs, folders }), 'merge');

  it('takes newer text and keeps tags, notes and folder changed here since', async () => {
    await db.folders.bulkAdd([folder('here')]);
    await db.docs.add(doc('d', { tags: ['old'] }));
    await db.docs.update('d', { tags: ['mine'], notes: 'My note', folderId: 'here' });
    const res = await merge([doc('d', { content: 'Newer text', updatedAt: T0 + HOUR, tags: ['old'], changedAt: T0 })]);
    expect(await get('d')).toMatchObject({ content: 'Newer text', tags: ['mine'], notes: 'My note', folderId: 'here' });
    expect(res.docIds).toEqual(['d']);
    // The text that was here can be brought back.
    expect((await db.versions.toArray()).map((v) => [v.content, v.reason])).toEqual([['Body of d.', 'Before merging a backup']]);
  });

  it('takes newer filing without touching newer text here', async () => {
    await db.docs.add(doc('d', { content: 'Edited here', updatedAt: T0 + 2 * HOUR, changedAt: T0 }));
    await merge([doc('d', { content: 'Old', favorite: true, tags: ['theirs'], updatedAt: T0, changedAt: T0 + HOUR })]);
    expect(await get('d')).toMatchObject({ content: 'Edited here', favorite: true, tags: ['theirs'], updatedAt: T0 + 2 * HOUR });
    expect(await db.versions.count()).toBe(0);
  });

  it('respects the Bin on whichever side is newer', async () => {
    await db.docs.bulkAdd([doc('binned-here'), doc('binned-there', { changedAt: T0 })]);
    await trashDocs(['binned-here']);
    await merge([doc('binned-here', { updatedAt: T0 + HOUR, changedAt: T0 }), doc('binned-there', { deletedAt: T0 + HOUR, deletedBatch: 'b' })]);
    expect((await get('binned-here')).deletedAt).toBeTruthy();
    expect((await get('binned-there')).deletedAt).toBe(T0 + HOUR);
  });

  it('does nothing for copies that are the same or older, and does not count reading as a change', async () => {
    await db.docs.add(doc('d', { lastOpenedAt: T0, readProgress: 0.1 }));
    expect((await merge([doc('d', { lastOpenedAt: T0 })])).docs).toBe(0);
    expect((await merge([doc('d', { lastOpenedAt: T0 + HOUR, readProgress: 0.6 })])).docs).toBe(0);
    expect((await get('d')).readProgress).toBe(0.6);
    expect(mergeDoc(doc('d', { updatedAt: T0 + 1 }), doc('d'))).toBeNull();
  });

  it('puts documents into the folder of the same name instead of making a second one', async () => {
    await db.folders.bulkAdd([folder('w1', 'Work'), folder('c1', 'Clients', 'w1'), folder('old', 'Archive', ROOT_ID, { deletedAt: T0 })]);
    const theirs = [folder('w2', 'work'), folder('c2', 'Clients', 'w2'), folder('x2', 'New', 'c2'), folder('o2', 'Archive')];
    await merge([doc('d', { folderId: 'c2' }), doc('e', { folderId: 'x2' })], theirs);
    expect((await get('d')).folderId).toBe('c1');
    expect((await db.folders.get('x2'))?.parentId).toBe('c1');
    expect(await db.folders.get('w2')).toBeUndefined();
    expect((await db.folders.get('o2'))?.name).toBe('Archive');
    // A folder both sides know is never matched to another one by name.
    expect(matchFolders([folder('a', 'Same'), folder('b', 'Same')], [folder('b', 'Same')]).size).toBe(0);
  });

  it('points templates at the folder of the same name too', async () => {
    getSettings().reset();
    await db.folders.bulkAdd([folder('w1', 'Work')]);
    const template = (id: string, destination: Destination): SavedTemplate => ({
      id,
      name: id,
      templateId: 'auto',
      instructions: '',
      depth: 'quick',
      team: { ...getSettings().defaults, agents: 2 },
      destination,
    });
    const templates = [
      template('in-work', { mode: 'folder', folderId: 'w2' }),
      template('new-in-work', { mode: 'new-folder', parentId: 'w2', name: 'Suppliers' }),
      template('anywhere', { mode: 'auto' }),
    ];
    await applyBackup(backup({ folders: [folder('w2', 'Work')], settings: { templates } }), 'merge');
    expect(getSettings().templates.map((t) => t.destination)).toEqual([{ mode: 'folder', folderId: 'w1' }, { mode: 'new-folder', parentId: 'w1', name: 'Suppliers' }, { mode: 'auto' }]);
    getSettings().reset();
  });

  it('never leaves a document where nobody can find it', async () => {
    await db.folders.add(folder('gone', 'Gone', ROOT_ID, { deletedAt: T0 + 5 * HOUR }));
    await merge([doc('a', { folderId: 'gone' }), doc('b', { folderId: 'missing' }), doc('c', { folderId: 'loop1', status: 'generating' as never })], [folder('loop1', 'L1', 'loop2'), folder('loop2', 'L2', 'loop1')]);
    expect((await get('a')).folderId).toBe(ROOT_ID);
    expect((await get('b')).folderId).toBe(ROOT_ID);
    const tree = buildFolderTree(await db.folders.filter((f) => !f.deletedAt).toArray(), await db.docs.toArray());
    expect(tree.roots.map((r) => r.totalDocs)).toEqual([1]);
    expect((await get('c')).status).toBe('ready');
  });
});

describe('very deep folders', () => {
  const chain = (n: number) => Array.from({ length: n }, (_, i) => folder(`f${i}`, `Level ${i}`, i ? `f${i - 1}` : ROOT_ID));

  it('still show and count (made here, without limit)', () => {
    const { roots } = buildFolderTree(chain(20_000), [{ folderId: 'f19999' }]);
    expect(roots).toHaveLength(1);
    expect(roots[0].totalDocs).toBe(1);
  });

  it('are repaired in one pass, cutting loops and restored depth past any real library', () => {
    expect(foldersToReparent(chain(400))).toEqual([]);
    expect(foldersToReparent(chain(1200))).toEqual(['f500', 'f1000']);
    expect(foldersToReparent([folder('a', 'a', 'b'), folder('b', 'b', 'c'), folder('c', 'c', 'a'), folder('d', 'd', 'b')])).toEqual(['a']);
    expect(foldersToReparent([folder('bin', 'bin', ROOT_ID, { deletedAt: 1 }), folder('live', 'live', 'bin'), folder('binned', 'x', 'bin', { deletedAt: 1 })])).toEqual(['live']);
    const started = performance.now();
    expect(foldersToReparent(chain(20_000), Infinity)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('keep Markdown paths short enough to unpack', () => {
    const dirs = [...folderDirectories(chain(2000)).values()];
    expect(dirs).toHaveLength(2001);
    expect(Math.max(...dirs.map((d) => d.length))).toBeLessThan(1100);
  });
});

describe('folders and the Bin', () => {
  it('empties the Bin without losing what is still in use inside a deleted folder', async () => {
    await db.folders.bulkAdd([folder('gone', 'Gone', ROOT_ID, { deletedAt: T0 }), folder('kept', 'Kept', 'gone')]);
    await db.docs.bulkAdd([doc('live', { folderId: 'gone' }), doc('dead', { folderId: 'gone', deletedAt: T0 })]);
    expect(await emptyTrash()).toEqual(['dead']);
    expect((await get('live')).folderId).toBe(ROOT_ID);
    expect((await db.folders.get('kept'))?.parentId).toBe(ROOT_ID);
    expect(await db.folders.get('gone')).toBeUndefined();
  });

  it('saves new documents where they can be seen when their folder is gone or in the Bin', async () => {
    await db.folders.add(folder('gone', 'Gone', ROOT_ID, { deletedAt: T0 }));
    expect((await createDoc({ title: 'A', folderId: 'gone' })).folderId).toBe(ROOT_ID);
    expect((await createDoc({ title: 'B', folderId: 'missing' })).folderId).toBe(ROOT_ID);
  });

  it('leaves what is already in the Bin with the batch it went with', async () => {
    const f = await createFolder({ name: 'F' });
    const d = await createDoc({ title: 'D', folderId: f.id });
    const batch = await trashDocs([d.id]);
    await trashDocs([d.id]);
    await trashFolder(f.id);
    const first = (await db.folders.get(f.id))?.deletedBatch;
    await trashFolder(f.id);
    expect((await db.folders.get(f.id))?.deletedBatch).toBe(first);
    expect((await get(d.id)).deletedBatch).toBe(batch);
  });

  it('files into the folder in use when several share a name', async () => {
    await db.folders.bulkAdd([folder('a', 'Energy'), folder('b', 'energy', ROOT_ID, { updatedAt: T0 + HOUR })]);
    expect(await ensureFolderPath(['ENERGY'])).toBe('b');
    const [x, y] = await Promise.all([ensureFolderPath(['New', 'Deep']), ensureFolderPath(['New', 'Deep'])]);
    expect(x).toBe(y);
  });

  it('forgets drafts of documents deleted long ago and keeps the others', async () => {
    const d = await createDoc({ title: 'D' });
    const draft = (at: number) => JSON.stringify({ title: 't', content: 'c', at });
    localStorage.setItem(`urnd-doc-draft:${d.id}`, draft(T0));
    localStorage.setItem('urnd-doc-draft:gone-old', draft(T0));
    localStorage.setItem('urnd-doc-draft:gone-new', draft(Date.now()));
    await pruneDrafts(existingDocIds);
    expect([d.id, 'gone-old', 'gone-new'].map((id) => !!readDraft(id))).toEqual([true, false, true]);
  });
});

describe('moving, and moving back', () => {
  it('leaves alone what was moved again or deleted since', async () => {
    const [from, to, other] = [await createFolder({ name: 'From' }), await createFolder({ name: 'To' }), await createFolder({ name: 'Other' })];
    const [a, b, c] = [await createDoc({ title: 'A', folderId: from.id }), await createDoc({ title: 'B', folderId: from.id }), await createDoc({ title: 'C', folderId: from.id })];
    const sub = await createFolder({ name: 'Sub', parentId: from.id });
    await moveItems({ docIds: [a.id, b.id, c.id], folderIds: [sub.id] }, to.id);
    await moveDocs([b.id], other.id);
    await trashDocs([c.id]);
    await moveFolder(sub.id, other.id);
    await undo();
    expect((await get(a.id)).folderId).toBe(from.id);
    expect((await get(b.id)).folderId).toBe(other.id);
    expect((await get(c.id)).folderId).toBe(to.id);
    expect((await db.folders.get(sub.id))?.parentId).toBe(other.id);
    expect(lastToast()).toMatchObject({ title: 'Moved back', description: '1 of 4 items. The others have been moved or deleted since.' });
  });

  it('says so when there is nothing left to move back', async () => {
    const to = await createFolder({ name: 'To' });
    const a = await createDoc({ title: 'A' });
    await moveItems({ docIds: [a.id], folderIds: [] }, to.id);
    const [moved] = useUI.getState().toasts.slice(-1);
    await deleteDocsForever([a.id]);
    moved.action!.onClick();
    await settle();
    expect(lastToast()?.title).toBe('Nothing to move back');
  });

  it('changes nothing at all when part of it fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const to = await createFolder({ name: 'To' });
    const f = await createFolder({ name: 'F' });
    const a = await createDoc({ title: 'A' });
    const update = vi.spyOn(db.folders, 'update').mockRejectedValue(new Error('disk trouble'));
    expect(await moveItems({ docIds: [a.id], folderIds: [f.id] }, to.id)).toBe(false);
    update.mockRestore();
    expect((await get(a.id)).folderId).toBe(ROOT_ID);
    expect(lastToast()).toMatchObject({ title: 'Couldn’t move the items', description: 'disk trouble' });
    const quota = vi.spyOn(db.folders, 'where').mockImplementation(() => {
      throw Object.assign(new Error('x'), { name: 'QuotaExceededError' });
    });
    expect(await trashItems({ docIds: [a.id], folderIds: [f.id] }, { confirm: false })).toBe(false);
    quota.mockRestore();
    expect((await get(a.id)).deletedAt).toBeFalsy();
    expect(lastToast()?.description).toMatch(/until there is room/);
  });

  it('takes a tag change back without losing tags added since', async () => {
    const a = await createDoc({ title: 'A', tags: ['x', 'y'] });
    await removeTag('x', [{ id: a.id, tags: ['x', 'y'] }]);
    await updateDoc(a.id, { tags: ['y', 'new'] }, { touch: false });
    await undo();
    expect((await get(a.id)).tags).toEqual(['y', 'new', 'x']);
    expect(revertTags(['b', 'c'], { before: ['a', 'c'], after: ['b', 'c'] })).toEqual(['a', 'c']);
    expect(revertTags(['c', 'b', 'z'], { before: ['a', 'c'], after: ['b', 'c'] })).toEqual(['c', 'z', 'a']);
  });

  it('adds a tag to the tags documents have now, not the ones a screen read earlier', async () => {
    const a = await createDoc({ title: 'A', tags: ['x'] });
    const adding = addTag([a.id]);
    await settle(10);
    await updateDoc(a.id, { tags: ['x', 'meanwhile'] }, { touch: false });
    useUI.getState().prompt?.resolve('Added');
    expect(await adding).toBe(true);
    expect((await get(a.id)).tags).toEqual(['x', 'meanwhile', 'added']);
  });
});

describe('backups', () => {
  it('come back exactly after being written piece by piece', async () => {
    await db.folders.bulkAdd([folder('f', 'Fólder'), folder('g', 'Empty', 'f')]);
    await db.docs.bulkAdd(Array.from({ length: 30 }, (_, i) => doc(`d${i}`, { folderId: i % 2 ? 'f' : ROOT_ID, content: `${'Ünïcode — text 🚀 '.repeat(500)}${i}`, wordCount: 5, readingMinutes: 1 })));
    await snapshotVersion('d1', 'Kept');
    const before = await Promise.all([db.folders.toArray(), db.docs.toArray(), db.versions.toArray()]);
    const file = await exportBackup();
    const { data } = await inspectBackup(file);
    await applyBackup(data, 'replace');
    expect(await Promise.all([db.folders.toArray(), db.docs.toArray(), db.versions.toArray()])).toEqual(before);
  });

  it('too big for a device are refused before they are read', async () => {
    const huge = { size: 600 * 1024 * 1024, arrayBuffer: vi.fn() } as unknown as Blob;
    await expect(inspectBackup(huge)).rejects.toThrow('This backup is too large to restore on this device.');
    expect(huge.arrayBuffer).not.toHaveBeenCalled();
  });

  it('cannot bring in a folder colour that is not one', () => {
    const colour = 'red);background:url(https://evil.example' as FolderColor;
    expect(backup({ folders: [folder('f', 'F', ROOT_ID, { color: colour }), folder('g', 'G', ROOT_ID, { color: 'teal' })] }).folders.map((f) => f.color)).toEqual([undefined, 'teal']);
    expect(folderColorVar(colour)).toBe('var(--folder-slate)');
    expect(folderColorVar('teal')).toBe('var(--folder-teal)');
  });
});
