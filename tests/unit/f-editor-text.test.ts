import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { createDoc, saveDocText, snapshotVersion, updateDoc } from '@/db/repo';
import { withoutTitleHeading } from '@/doc/title';
import { applyEdit, undoEdit } from '@/features/doc/lib/saveEdit';
import { editorReducer, isDirty, openEditor, versionReason, type EditorEvent, type EditorState } from '@/features/doc/logic/editorText';
import { mergeText } from '@/features/doc/logic/mergeText';

const T = 'Heat pumps';
const BASE = '## Costs\n\nAbout £8,000.\n';
const FOLLOW_UP = '## Grants\n\nUp to £7,500 [2].\n';
/** What a follow-up run stores: the old text, untouched, then the new sections. */
const EXTENDED = `${BASE.trimEnd()}\n\n${FOLLOW_UP}`;

describe('mergeText', () => {
  const base = { title: T, content: BASE };

  it('follows the stored text where the person has changed nothing', () => {
    expect(mergeText(base, base, { title: 'Renamed', content: 'New.' })).toEqual({ text: { title: 'Renamed', content: 'New.' }, conflict: false });
    // A new title typed here, new text from elsewhere: both are kept.
    expect(mergeText(base, { ...base, title: 'Mine' }, { title: T, content: 'New.' })).toEqual({ text: { title: 'Mine', content: 'New.' }, conflict: false });
  });

  it('keeps the edit and adds the sections a follow-up put at the end', () => {
    const mine = { title: T, content: BASE.replace('£8,000', '£8,500') };
    const { text, conflict } = mergeText(base, mine, { title: T, content: EXTENDED });
    expect(conflict).toBe(false);
    expect(text.content).toBe(`## Costs\n\nAbout £8,500.\n\n${FOLLOW_UP}`);
  });

  it('is a conflict when both changed the text, or when the document started empty', () => {
    const mine = { title: T, content: `${BASE}\nMine.` };
    expect(mergeText(base, mine, { title: T, content: BASE.replace('8,000', '9,000') })).toEqual({ text: mine, conflict: true });
    expect(mergeText({ title: T, content: '' }, mine, { title: T, content: 'Theirs.' }).conflict).toBe(true);
    // The same words continued in both places are not "added at the end".
    expect(mergeText({ title: T, content: 'One' }, { title: T, content: 'One two' }, { title: T, content: 'Onerous' }).conflict).toBe(true);
  });

  it('is no conflict when both wrote the same', () => {
    expect(mergeText(base, { title: T, content: 'Same.' }, { title: T, content: 'Same.' }).conflict).toBe(false);
  });
});

describe('the editor’s state', () => {
  const run = (s: EditorState, ...events: EditorEvent[]) => events.reduce(editorReducer, s);
  const open = () => openEditor({ title: T, content: BASE, updatedAt: 100 });
  const stored = (content: string, at: number, title = T): EditorEvent => ({ type: 'stored', text: { title, content }, at });

  it('follows the document while nothing has been typed', () => {
    const s = run(open(), stored('New.', 200));
    expect(s.text.content).toBe('New.');
    expect(isDirty(s)).toBe(false);
    expect(s.merges).toBe(0);
  });

  it('takes in what a follow-up added while typing, once', () => {
    const s = run(open(), { type: 'edit', patch: { content: `Intro.\n\n${BASE}` } }, stored(EXTENDED, 200));
    expect(s.text.content).toBe(`Intro.\n\n${BASE.trimEnd()}\n\n${FOLLOW_UP}`);
    expect(s).toMatchObject({ merges: 1, theirs: null });
    expect(isDirty(s)).toBe(true);
    expect(run(s, stored(EXTENDED, 200)).merges).toBe(1);
  });

  it('leaves a clash to the person, and either choice saves cleanly afterwards', () => {
    const clash = run(open(), { type: 'edit', patch: { content: 'Mine.' } }, stored('Theirs.', 200));
    expect(clash.theirs?.content).toBe('Theirs.');
    expect(clash.text.content).toBe('Mine.');

    const mine = run(clash, { type: 'keepMine' });
    expect(mine).toMatchObject({ theirs: null, base: { content: 'Theirs.' }, text: { content: 'Mine.' } });
    // Replacing newer text always keeps a version of it, however recently one was kept.
    expect(versionReason({ ...mine, keptAt: Date.now() }, Date.now())).toBe('Before your edits replaced newer text');

    const theirs = run(clash, { type: 'useTheirs' });
    expect(theirs.text.content).toBe('Theirs.');
    expect(isDirty(theirs)).toBe(false);
  });

  it('ignores a late look at the document from before its own save', () => {
    const s = run(open(), { type: 'edit', patch: { content: 'Second.' } }, { type: 'saved', text: { title: T, content: 'Second.' }, at: 300, kept: true }, stored('First.', 200));
    expect(s.text.content).toBe('Second.');
    expect(isDirty(s)).toBe(false);
  });

  it('keeps what was typed while saving, and tidies the title', () => {
    const s = run(open(), { type: 'edit', patch: { title: ' Pumps ', content: 'One.' } });
    const after = run(s, { type: 'edit', patch: { content: 'One. Two.' } }, { type: 'saved', text: { title: 'Pumps', content: 'One.' }, at: 300, kept: true });
    expect(after.text).toEqual({ title: 'Pumps', content: 'One. Two.' });
    expect(isDirty(after)).toBe(true);
  });

  it('keeps one version for a run of saves, and another once some time has passed', () => {
    const s = { ...open(), keptAt: 1_000_000 };
    expect(versionReason(open(), 1_000_000)).toBe('Before manual edit');
    expect(versionReason(s, 1_000_000 + 60_000)).toBeUndefined();
    expect(versionReason(s, 1_000_000 + 11 * 60_000)).toBe('Before manual edit');
  });
});

describe('saving edited text', () => {
  beforeEach(async () => {
    await db.docs.clear();
    await db.versions.clear();
  });
  const make = () => createDoc({ title: T, content: BASE });
  const reasons = async () => (await db.versions.orderBy('createdAt').toArray()).map((v) => `${v.reason}: ${v.content}`);

  it('saves over the text it started from and keeps a version of it', async () => {
    const d = await make();
    const r = await saveDocText(d.id, d, { title: 'New', content: 'New text here.' }, 'Before manual edit');
    expect(r.state).toBe('saved');
    expect(await db.docs.get(d.id)).toMatchObject({ title: 'New', content: 'New text here.', wordCount: 3 });
    expect(await reasons()).toEqual([`Before manual edit: ${BASE}`]);
  });

  it('writes nothing when the document has changed, and hands back the newer text', async () => {
    const d = await make();
    await updateDoc(d.id, { content: EXTENDED });
    const r = await saveDocText(d.id, d, { title: T, content: 'Mine.' }, 'Before manual edit');
    expect(r).toMatchObject({ state: 'changed', text: { title: T, content: EXTENDED } });
    expect((await db.docs.get(d.id))?.content).toBe(EXTENDED);
    expect(await reasons()).toEqual([]);
  });

  it('says so when the document is in the Bin or deleted, instead of "saved"', async () => {
    const d = await make();
    await db.docs.update(d.id, { deletedAt: 5 });
    expect(await saveDocText(d.id, d, { title: T, content: 'Mine.' })).toEqual({ state: 'gone' });
    await db.docs.delete(d.id);
    expect(await saveDocText(d.id, d, { title: T, content: 'Mine.' })).toEqual({ state: 'gone' });
    expect(await db.docs.count()).toBe(0);
  });

  it('can keep edits that were set aside', async () => {
    const d = await make();
    await snapshotVersion(d.id, 'Your edits, set aside', { title: 'Mine', content: 'My words.' });
    expect((await db.versions.toArray())[0]).toMatchObject({ title: 'Mine', content: 'My words.', docId: d.id });
  });

  it('undoes an AI edit only while nothing newer has been written', async () => {
    const d = await make();
    const applied = await applyEdit(d.id, { content: 'Shorter.', base: BASE }, 'Before AI edit: shorter');
    expect(applied).toEqual({ before: BASE, after: 'Shorter.' });
    await updateDoc(d.id, { content: 'Shorter. And a newer sentence.' });
    expect(await undoEdit(d.id, applied!)).toBe(false);
    expect((await db.docs.get(d.id))?.content).toBe('Shorter. And a newer sentence.');
    await updateDoc(d.id, { content: 'Shorter.' });
    expect(await undoEdit(d.id, applied!)).toBe(true);
    expect((await db.docs.get(d.id))?.content).toBe(BASE);
  });

  it('applies nothing to a document that has gone', async () => {
    expect(await applyEdit('d_missing', { content: 'x', base: '' }, 'r')).toBeNull();
    expect(await db.versions.count()).toBe(0);
  });
});

describe('withoutTitleHeading', () => {
  it('drops a first heading that repeats the title, however it is written', () => {
    for (const line of ['# Heat pumps', '\n#  **Heat Pumps** #', '# heat   pumps\r']) expect(withoutTitleHeading(`${line}\n\nText.`, T)).toBe('Text.');
  });
  it('leaves other headings alone', () => {
    for (const text of ['# Heat pumps in flats\n\nText.', '## Heat pumps\n\nText.', 'Text.\n\n# Heat pumps\n']) expect(withoutTitleHeading(text, T)).toBe(text);
  });
});
