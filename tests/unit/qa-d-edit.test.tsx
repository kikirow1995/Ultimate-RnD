/**
 * AI edit of one section: the edit reports the new section on its own (Claude may rename its
 * heading, which changes its id), the result screen previews and counts just that section,
 * and a section picked earlier that has since been renamed or removed falls back to the whole
 * document (as the picker shows) instead of failing with "That section isn't in the document".
 * If the document changes while Claude works (a follow-up adds its section), Apply puts an
 * edited section back into the current text, and a whole-document edit says it would replace
 * the newer text.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));
vi.mock('@/db/repo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/repo')>()),
  snapshotVersion: vi.fn(async () => undefined),
  updateDoc: vi.fn(async () => undefined),
}));

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { callClaude, type CallOptions } from '@/ai/call';
import { editDocument } from '@/ai/edit';
import { snapshotVersion, updateDoc } from '@/db/repo';
import { SUMMARY_MARKER } from '@/ai/features/edit/prompt';
import { extractToc } from '@/doc/toc';
import { AiEditSheet } from '@/features/doc/edit/AiEditSheet';
import { contentToApply } from '@/features/doc/logic/applyEdit';
import { setApiKey } from '@/stores/apiKey';
import type { Doc } from '@/types';
import { doc, result } from './a2-fixtures';

const claude = vi.mocked(callClaude);

const CONTENT = `Saving early beats saving more later [1].

## Background

Interest earns interest once it is added to the balance [1].

## What to do next

- Start now
- Automate it
`;

const RENAMED = '## Next steps\n\n- [ ] Start now\n- [ ] Automate it';

function paper(content = CONTENT): Doc {
  return doc('d1', undefined, {
    title: 'Saving early',
    content,
    sources: [{ n: 1, url: 'https://example.com/a', title: 'Report A' }],
  });
}

/** Claude replies with `text` (streamed in pieces), then the summary line. */
function replies(text: string, summary = 'Renamed the section and made it a checklist.') {
  const full = `${text}\n${SUMMARY_MARKER} ${summary}`;
  claude.mockImplementation(async (o: CallOptions) => {
    for (let i = 0; i < full.length; i += 9) o.onText?.(full.slice(i, i + 9));
    return result(full);
  });
}

const promptOf = (call = 0) => String(claude.mock.calls[call][0].messages[0].content);

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
});

beforeEach(() => {
  claude.mockReset();
  setApiKey('sk-ant-test-key-for-unit-tests-only');
});

describe('editDocument: one section', () => {
  it('returns the new section on its own, even when Claude renamed its heading', async () => {
    replies(RENAMED);
    const out = await editDocument({ doc: paper(), instruction: 'Rename it to Next steps and make it a checklist.', sectionId: 'h-what-to-do-next' });
    expect(out.section).toBe(RENAMED);
    expect(out.content).toBe(CONTENT.replace('## What to do next\n\n- Start now\n- Automate it', RENAMED));
    expect(promptOf()).toContain('<section_to_edit heading="What to do next">');
  });

  it('has no section for a whole-document edit', async () => {
    replies(`${CONTENT.trim()}\n\nOne more line.`, 'Added a line.');
    const out = await editDocument({ doc: paper(), instruction: 'Add a line.' });
    expect(out.section).toBeUndefined();
    expect(out.content.trim().endsWith('One more line.')).toBe(true);
  });
});

/* ───────────────────────────── The sheet ───────────────────────────── */

let mounted: { root: Root; container: HTMLElement }[] = [];
afterEach(async () => {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted = [];
});

const settle = async (times = 4) => {
  for (let i = 0; i < times; i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
};

async function mount(node: ReactNode): Promise<{ root: Root }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  await settle();
  return { root };
}

const sheet = (d: Doc) => <AiEditSheet doc={d} toc={extractToc(d.content)} open onClose={() => {}} />;
const scopeSelect = () => document.querySelector<HTMLSelectElement>('#doc-ai-scope')!;
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;

async function choose(value: string) {
  const select = scopeSelect();
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function type(text: string) {
  const area = document.querySelector<HTMLTextAreaElement>('#doc-ai-edit')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function preview() {
  await act(async () => button('Preview changes').click());
  await settle(6);
}

describe('AiEditSheet: section results', () => {
  it('previews and counts only the edited section when its heading was renamed', async () => {
    replies(RENAMED);
    await mount(sheet(paper()));
    await choose('h-what-to-do-next');
    await type('Rename it to Next steps and make it a checklist.');
    await preview();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('What changed');
    expect(dialog.textContent).toContain('Next steps');
    // Not the whole document: other sections stay out of the preview.
    expect(dialog.textContent).not.toContain('Interest earns interest');
    // "What to do next Start now Automate it" (8) → "Next steps Start now Automate it" (6).
    expect(dialog.textContent).toContain('−2 words');
  });

  it('falls back to the whole document when the chosen section is gone', async () => {
    replies(RENAMED);
    const { root } = await mount(sheet(paper()));
    await choose('h-what-to-do-next');
    expect(scopeSelect().value).toBe('h-what-to-do-next');
    // The rename was applied: the document no longer has that heading.
    const renamed = paper(CONTENT.replace('## What to do next\n\n- Start now\n- Automate it', RENAMED));
    await act(async () => root.render(sheet(renamed)));
    await settle();
    expect(scopeSelect().value).toBe('__all__');
    expect(scopeSelect().selectedOptions[0]?.textContent).toBe('The whole document');
    replies(`${renamed.content.trim()}\n\nOne more line.`, 'Added a line.');
    await type('Add a line.');
    await preview();
    expect(claude).toHaveBeenCalledTimes(1);
    expect(promptOf()).not.toContain('<section_to_edit');
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('What changed');
    expect(dialog.textContent).not.toContain("isn't in the document any more");
  });
});

/* ──────────────── The document changed while Claude worked ──────────────── */

/** What a follow-up ("Go deeper") appends while an edit is running. */
const FOLLOW_UP = '\n## Fees and taxes\n\nFees eat into the returns [1].\n';
const STALE = 'changed while Claude was editing it';

describe('contentToApply', () => {
  it('saves the edit as it is when nothing changed meanwhile', () => {
    expect(contentToApply({ content: 'new', base: CONTENT }, CONTENT)).toEqual({ content: 'new', stale: false });
  });

  it('puts an edited section back into the current text, keeping what was added meanwhile', async () => {
    replies(RENAMED);
    const out = await editDocument({ doc: paper(), instruction: 'Rename it to Next steps.', sectionId: 'h-what-to-do-next' });
    const now = `${CONTENT}${FOLLOW_UP}`;
    const { content, stale } = contentToApply({ ...out, base: CONTENT, sectionId: 'h-what-to-do-next' }, now);
    expect(stale).toBe(false);
    expect(content).toBe(now.replace('## What to do next\n\n- Start now\n- Automate it', RENAMED));
  });

  it('flags a whole-document edit, or a section that has gone, as replacing newer text', () => {
    const now = `${CONTENT}${FOLLOW_UP}`;
    expect(contentToApply({ content: 'new', base: CONTENT }, now)).toEqual({ content: 'new', stale: true });
    const gone = now.replace('## What to do next', '## Later');
    expect(contentToApply({ content: 'new', base: CONTENT, sectionId: 'h-what-to-do-next', section: RENAMED }, gone)).toEqual({ content: 'new', stale: true });
  });
});

describe('AiEditSheet: the document changed while Claude worked', () => {
  const update = vi.mocked(updateDoc);
  const snapshot = vi.mocked(snapshotVersion);
  beforeEach(() => {
    update.mockClear();
    snapshot.mockClear();
  });

  it('applies a section edit to the current text, so a follow-up added meanwhile stays', async () => {
    replies(RENAMED);
    const { root } = await mount(sheet(paper()));
    await choose('h-what-to-do-next');
    await type('Rename it to Next steps and make it a checklist.');
    await preview();
    const now = paper(`${CONTENT}${FOLLOW_UP}`);
    await act(async () => root.render(sheet(now)));
    await settle();
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain(STALE);
    await act(async () => button('Apply changes').click());
    await settle();
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('d1', { content: now.content.replace('## What to do next\n\n- Start now\n- Automate it', RENAMED) });
  });

  it('says so before a whole-document edit replaces newer text', async () => {
    replies(`${CONTENT.trim()}\n\nOne more line.`, 'Added a line.');
    const { root } = await mount(sheet(paper()));
    await type('Add a line.');
    await preview();
    const dialog = () => document.querySelector('[role="dialog"]')!;
    expect(dialog().textContent).not.toContain(STALE);
    await act(async () => root.render(sheet(paper(`${CONTENT}${FOLLOW_UP}`))));
    await settle();
    expect(dialog().textContent).toContain(STALE);
    expect(dialog().textContent).toContain('kept in Versions');
  });
});
