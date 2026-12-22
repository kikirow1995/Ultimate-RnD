/**
 * The Markdown editor on the real document page: changes made elsewhere while someone is
 * writing, a document deleted under the editor, and new notes that are thrown away.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { ConfirmHost } from '@/components/ui';
import { db } from '@/db/db';
import { createDoc, deleteDocsForever, trashDocs, updateDoc } from '@/db/repo';
import { DocPage } from '@/features/doc/DocPage';
import { readDraft } from '@/features/doc/edit/useDraft';
import { useUI } from '@/stores/ui';
import type { Doc } from '@/types';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
});

let root: Root | null = null;
let container: HTMLElement;
beforeEach(async () => {
  localStorage.clear();
  useUI.setState({ toasts: [] });
  await Promise.all([db.docs.clear(), db.versions.clear()]);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container.remove();
});

const settle = async (times = 6) => {
  for (let i = 0; i < times; i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
};
async function open(doc: Doc) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      <>
        <DocPage docId={doc.id} />
        <ConfirmHost />
      </>,
    ),
  );
  await settle();
}
const editor = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Edit Markdown"]');
const area = () => document.querySelector<HTMLTextAreaElement>('#doc-editor-body')!;
const named = (label: string | RegExp, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>('button')].find((b) => {
    const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
    return typeof label === 'string' ? name === label : label.test(name);
  });
const press = async (label: string | RegExp, within?: ParentNode) => {
  const b = named(label, within);
  if (!b) throw new Error(`No button ${label} in: ${[...document.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`);
  await act(async () => b.click());
  await settle();
};
const type = async (el: HTMLTextAreaElement, text: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const openEditor = async () => {
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true })));
  await vi.waitFor(() => expect(editor()).not.toBeNull(), { timeout: 4000 });
  await settle();
};
const elsewhere = async (fn: () => Promise<unknown>) => {
  await act(async () => void (await fn()));
  await settle();
};
const text = async (id: string) => (await db.docs.get(id))?.content;

describe('the document changes while someone is writing', () => {
  it('asks which text to keep, saves the choice, and keeps the other as a version', async () => {
    const doc = await createDoc({ title: 'Heat pumps', content: 'One.' });
    await open(doc);
    await openEditor();
    await type(area(), 'Mine.');
    await elsewhere(() => updateDoc(doc.id, { content: 'Theirs.' }));
    const alert = editor()!.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('changed somewhere else while you were editing');
    expect(area().value).toBe('Mine.');

    // Saving without choosing overwrites nothing.
    await press('Save');
    expect(await text(doc.id)).toBe('Theirs.');
    expect(editor()).not.toBeNull();

    await press('Keep mine');
    expect(editor()!.querySelector('[role="alert"]')).toBeNull();
    await press('Save');
    expect(await text(doc.id)).toBe('Mine.');
    expect(editor()).toBeNull();
    expect((await db.versions.toArray()).map((v) => v.content)).toEqual(['Theirs.']);
  });

  it('can go on with the newer text, without losing what was typed', async () => {
    const doc = await createDoc({ title: 'Heat pumps', content: 'One.' });
    await open(doc);
    await openEditor();
    await type(area(), 'Mine.');
    await elsewhere(() => updateDoc(doc.id, { content: 'Theirs.' }));
    await press('Use the newer text');
    expect(area().value).toBe('Theirs.');
    expect((await db.versions.toArray()).map((v) => [v.reason, v.content])).toEqual([['Your edits, set aside', 'Mine.']]);
  });

  it('takes in sections added at the end without asking', async () => {
    const doc = await createDoc({ title: 'Heat pumps', content: '## Costs\n\nOne.\n' });
    await open(doc);
    await openEditor();
    await type(area(), '## Costs\n\nOne, checked.\n');
    await elsewhere(() => updateDoc(doc.id, { content: '## Costs\n\nOne.\n\n## Grants\n\nTwo.\n' }));
    expect(area().value).toBe('## Costs\n\nOne, checked.\n\n## Grants\n\nTwo.\n');
    expect(editor()!.querySelector('[role="alert"]')).toBeNull();
    await press('Save');
    expect(await text(doc.id)).toBe('## Costs\n\nOne, checked.\n\n## Grants\n\nTwo.\n');
  });
});

describe('the document goes away while someone is writing', () => {
  it('deleted for good: the text is offered as a new note', async () => {
    const doc = await createDoc({ title: 'Heat pumps', content: 'One.' });
    await open(doc);
    await openEditor();
    await type(area(), 'One. And a paragraph typed a moment ago.');
    await elsewhere(() => deleteDocsForever([doc.id]));
    expect(editor()).toBeNull();
    expect(container.textContent).toContain('This document was deleted');
    expect(container.textContent).toContain('are still on this device');
    await press('Save them as a new note');
    const docs = await db.docs.toArray();
    expect(docs.map((d) => [d.kind, d.title, d.content])).toEqual([['note', 'Heat pumps', 'One. And a paragraph typed a moment ago.']]);
    expect(readDraft(doc.id)).toBeNull();
  });

  it('moved to the Bin: the text comes back with it', async () => {
    const doc = await createDoc({ title: 'Heat pumps', content: 'One.' });
    await open(doc);
    await openEditor();
    await type(area(), 'One. Two.');
    await elsewhere(() => trashDocs([doc.id]));
    expect(container.textContent).toContain('Your unsaved edits are kept and come back with it.');
    await press('Restore');
    expect(container.textContent).toContain('You have unsaved edits from just now');
    await press('Continue editing');
    expect(area().value).toBe('One. Two.');
    await press('Save');
    expect(await text(doc.id)).toBe('One. Two.');
    expect(readDraft(doc.id)).toBeNull();
    expect(container.textContent).not.toContain('You have unsaved edits');
  });
});

describe('a new note that is thrown away', () => {
  const note = (patch: Partial<Doc> = {}) => createDoc({ title: 'Untitled note', kind: 'note', content: '', ...patch });

  it('leaves nothing behind, even when only its title was typed', async () => {
    const doc = await note();
    await open(doc);
    expect(editor()).not.toBeNull();
    await type(document.querySelector<HTMLTextAreaElement>('#doc-editor-title')!, 'Ideas');
    await press('Close editor');
    expect(document.body.textContent).toContain('Discard this note?');
    await press('Discard');
    await vi.waitFor(async () => expect(await db.docs.get(doc.id)).toBeUndefined(), { timeout: 3000 });
    expect(readDraft(doc.id)).toBeNull();
  });

  it('stays when it already has something worth keeping', async () => {
    const doc = await note({ tags: ['ideas'] });
    await open(doc);
    await press('Close editor');
    await settle(18);
    expect(await db.docs.get(doc.id)).toBeDefined();
  });
});
