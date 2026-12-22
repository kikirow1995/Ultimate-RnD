/**
 * Grouped citations: a citation such as [2, 3] or [4-6] must show (and highlight) every one
 * of its sources, not just the first number of the tapped pill.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import type { Source } from '@/types';
import { DocRenderer } from '@/doc/DocRenderer';
import { citationLabel } from '@/doc/markdown/Citation';
import { DocUIProvider, useDocUI } from '@/features/doc/DocUIContext';
import { pillNumbers } from '@/features/doc/hooks/useCitations';
import { onSourceRequest, requestSource, type SourceJump } from '@/features/doc/lib/sourceJump';
import { CitationSheet } from '@/features/doc/reading/CitationSheet';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
});

let mounted: { root: Root; container: HTMLElement }[] = [];
afterEach(async () => {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted = [];
});

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
  return container;
}

const sources: Source[] = Array.from({ length: 6 }, (_, i) => ({
  n: i + 1,
  url: `https://example.com/source-${i + 1}`,
  title: `Example source ${i + 1}`,
  site: 'example.com',
  snippet: `Snippet ${i + 1}.`,
}));

describe('citation labels and pill numbers', () => {
  it('labels a citation group as people read it', () => {
    expect(citationLabel([2, 3])).toBe('2, 3');
    expect(citationLabel([4, 5, 6])).toBe('4–6');
    expect(citationLabel([6, 1, 4, 5])).toBe('1, 4–6');
    expect(citationLabel([7])).toBe('7');
  });

  it('finds every number on the clicked pill within its group', () => {
    expect(pillNumbers(4, [4, 5, 6])).toEqual([4, 5, 6]);
    expect(pillNumbers(2, [2, 3])).toEqual([2]);
    expect(pillNumbers(1, [1, 4, 5, 6])).toEqual([1]);
    expect(pillNumbers(4, [1, 4, 5, 6])).toEqual([4, 5, 6]);
    expect(pillNumbers(5, undefined)).toEqual([5]);
    expect(pillNumbers(9, [2, 3])).toEqual([9]);
  });

  it('a source jump carries the other sources of the citation to highlight', () => {
    const jumps: SourceJump[] = [];
    const stop = onSourceRequest((j) => jumps.push(j));
    requestSource(4, [4, 5, 6]);
    requestSource(5, [4, 6]);
    requestSource(2);
    stop();
    expect(jumps.map((j) => [j.n, j.also])).toEqual([
      [4, [5, 6]],
      [5, [4, 6]],
      [2, undefined],
    ]);
  });
});

describe('clicking a citation pill', () => {
  it('passes the whole citation group to the handler', async () => {
    const calls: [number, readonly number[] | undefined][] = [];
    const root = await mount(
      <DocRenderer content={'Grouped [2, 3] and a range [4-6].'} sources={sources} onCitationClick={(n, group) => calls.push([n, group])} />,
    );
    const pills = [...root.querySelectorAll<HTMLButtonElement>('.cite-pill')];
    expect(pills.map((p) => p.textContent?.replace(/[[\]]/g, ''))).toEqual(['2', '3', '4–6']);
    await act(async () => pills[1].click());
    await act(async () => pills[2].click());
    expect(calls).toEqual([
      [3, [2, 3]],
      [4, [4, 5, 6]],
    ]);
  });
});

describe('the phone citation sheet', () => {
  function Show({ numbers }: { numbers: number | number[] }) {
    const ui = useDocUI();
    return (
      <button type="button" id="show" onClick={() => ui.showCitation(numbers)}>
        show
      </button>
    );
  }

  async function open(numbers: number | number[]) {
    await mount(
      <DocUIProvider>
        <Show numbers={numbers} />
        <CitationSheet sources={sources} />
      </DocUIProvider>,
    );
    await act(async () => document.getElementById('show')?.click());
    for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('the sheet did not open');
    return dialog;
  }

  it('lists every source of a grouped citation, each with its own link', async () => {
    const dialog = await open([2, 3]);
    expect(dialog.textContent).toContain('Sources 2, 3');
    expect(dialog.textContent).toContain('Example source 2');
    expect(dialog.textContent).toContain('Example source 3');
    const links = [...dialog.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['https://example.com/source-2', 'https://example.com/source-3']);
  });

  it('lists a whole range', async () => {
    const dialog = await open([4, 5, 6]);
    expect(dialog.textContent).toContain('Sources 4–6');
    for (const n of [4, 5, 6]) expect(dialog.textContent).toContain(`Example source ${n}`);
  });

  it('shows a single source in detail, without repeating its domain', async () => {
    const dialog = await open(1);
    expect(dialog.textContent).toContain('Source 1');
    expect(dialog.textContent).toContain('Snippet 1.');
    expect(dialog.textContent?.match(/example\.com/g)?.length).toBe(1);
    expect(dialog.querySelector('a')?.textContent).toContain('Open source');
  });

  it('says so when a citation has no saved source', async () => {
    const dialog = await open(9);
    expect(dialog.textContent).toContain("This citation doesn’t match a saved source.");
  });
});
