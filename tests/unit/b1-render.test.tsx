import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import type { Doc } from '@/types';
import { db } from '@/db/db';
import { seed } from '@/dev/seed';
import { SAMPLE_DOC } from '@/lib/sample';
import { extractToc } from '@/doc/toc';
import { DocRenderer } from '@/doc/DocRenderer';
import { InlineMarkdown } from '@/doc/InlineMarkdown';
import { DatatableBlock } from '@/doc/blocks/DatatableBlock';
import { parseBlock, type DatatableSpec } from '@/doc/spec';

let gallery: Doc;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
  await db.delete();
  await db.open();
  await seed();
  gallery = (await db.docs.toArray()).find((d) => d.title === 'Block gallery') as Doc;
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
  // Let deferred values and lazy chunks settle.
  for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
  return container;
}

/** Ids of prose headings (not headings that rich blocks draw themselves), in order. */
const proseHeadingIds = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('h1, h2, h3')].filter((h) => !h.closest('.urnd-block')).map((h) => h.id);

describe('DocRenderer', () => {
  it('gives headings the ids extractToc computes (sample document)', async () => {
    const root = await mount(<DocRenderer content={SAMPLE_DOC.content} sources={SAMPLE_DOC.sources} />);
    const toc = extractToc(SAMPLE_DOC.content);
    expect(toc.length).toBeGreaterThan(3);
    expect(proseHeadingIds(root)).toEqual(toc.map((t) => t.id));
  });

  it('gives headings the ids extractToc computes (block gallery)', async () => {
    const root = await mount(<DocRenderer content={gallery.content} sources={gallery.sources} />);
    const toc = extractToc(gallery.content);
    expect(toc.length).toBeGreaterThan(3);
    expect(proseHeadingIds(root)).toEqual(toc.map((t) => t.id));
  });

  it('renders citations, callouts and safe links', async () => {
    const content = [
      'Plain [1] and grouped [2, 3] and a range [1-3]. Not a source [9].',
      '',
      '> [!WARNING] Careful',
      '> Body text.',
      '',
      '[out](https://example.com) [bad](javascript:alert(1)) <script>alert(1)</script>',
      '',
      '![pic](https://example.com/a.png)',
    ].join('\n');
    const sources = [1, 2, 3].map((n) => ({ n, url: `https://example.com/${n}`, title: `Source ${n}` }));
    const root = await mount(<DocRenderer content={content} sources={sources} />);
    const pills = [...root.querySelectorAll('.cite-pill')].map((b) => b.getAttribute('aria-label'));
    expect(pills).toEqual(['Source 1: Source 1', 'Source 2: Source 2', 'Source 3: Source 3', 'Sources 1 to 3']);
    expect(root.textContent).toContain('Not a source [9].');
    const callout = root.querySelector('[data-callout="warning"]');
    expect(callout?.textContent).toContain('Careful');
    const out = root.querySelector('a[href="https://example.com/"]');
    expect(out?.getAttribute('target')).toBe('_blank');
    expect(out?.getAttribute('rel')).toContain('noopener');
    expect(root.querySelector('a[href^="javascript"]')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.md-img-chip')).not.toBeNull();
  });

  it('shows a placeholder for a block that is still streaming', async () => {
    const content = 'Intro.\n\n```chart\n{"type":"bar","x":["a"';
    const root = await mount(<DocRenderer content={content} streaming />);
    const status = root.querySelector('[role="status"]');
    expect(status?.textContent).toContain('Building chart');
  });

  it('shows a calm error card for an invalid block', async () => {
    const root = await mount(<DocRenderer content={'```chart\n{"type":"bar","x":["a","b"],"series":[{"name":"s","data":[1]}]}\n```'} />);
    expect(root.textContent).toContain("This chart couldn’t be displayed");
    expect(root.textContent).toContain('The rest of the document is fine');
  });

  it('keeps InlineMarkdown inline', async () => {
    const root = await mount(<InlineMarkdown text={'A **bold** claim [1]\n\nnext'} inline sources={[{ n: 1, url: 'https://x.org', title: 'X' }]} />);
    expect(root.querySelector('p')).toBeNull();
    expect(root.querySelector('strong')?.textContent).toBe('bold');
    expect(root.querySelector('.cite-pill')).not.toBeNull();
  });
});

describe('DatatableBlock', () => {
  const raw = JSON.stringify({
    title: 'Revenue',
    columns: [
      { key: 'name', label: 'Company' },
      { key: 'rev', label: 'Revenue', type: 'currency', prefix: '$', unit: 'bn', bar: true },
      { key: 'growth', label: 'Growth', type: 'percent' },
    ],
    rows: Array.from({ length: 10 }, (_, i) => ({ name: `Co ${i + 1}`, rev: (i + 1) * 1.5, growth: i - 4 })),
    sortBy: 'rev',
  });
  const parsed = parseBlock('datatable', raw);
  const spec = (parsed.ok ? parsed.spec : null) as DatatableSpec;

  it('sorts from the header and announces the order', async () => {
    const root = await mount(<DatatableBlock spec={spec} raw={raw} />);
    const firstCell = () => root.querySelector('tbody tr th')?.textContent;
    const header = (i: number) => root.querySelectorAll('thead th')[i] as HTMLElement;
    expect(header(1).getAttribute('aria-sort')).toBe('descending');
    expect(firstCell()).toBe('Co 10');
    await act(async () => (header(1).querySelector('button') as HTMLButtonElement).click());
    expect(header(1).getAttribute('aria-sort')).toBe('ascending');
    expect(firstCell()).toBe('Co 1');
    await act(async () => (header(0).querySelector('button') as HTMLButtonElement).click());
    expect(header(0).getAttribute('aria-sort')).toBe('ascending');
    expect(header(1).hasAttribute('aria-sort')).toBe(false);
    expect(root.textContent).toContain('Sorted by Company, A to Z');
    expect(root.textContent).toContain('10 rows');
  });

  it('filters long tables', async () => {
    const root = await mount(<DatatableBlock spec={spec} raw={raw} />);
    const input = root.querySelector('.dt-filter input') as HTMLInputElement;
    expect(input).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'co 1');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    for (let i = 0; i < 2; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(root.querySelectorAll('tbody tr').length).toBe(2);
    expect(root.textContent).toContain('2 of 10 rows');
  });
});
