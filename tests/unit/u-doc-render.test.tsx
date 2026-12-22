/** Documents that open quickly and leave safely: blocks drawn when needed, long tables in batches, paper, links and maths. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DocRenderer } from '@/doc/DocRenderer';
import { drawEverything, useDrawn } from '@/doc/blocks/parts/draw';
import { chartRoom, tableRoom } from '@/doc/blocks/parts/estimate';
import { isPaper, toPaper, toScreen } from '@/doc/blocks/parts/paper';
import { sanitizeSvg } from '@/doc/blocks/parts/mermaidRender';
import { DatatableBlock } from '@/doc/blocks/DatatableBlock';
import { csvText } from '@/doc/charts/format';
import { safeMarkdown } from '@/doc/safeMarkdown';
import { exportHtml, exportMarkdown } from '@/doc/export';
import { docToMarkdown } from '@/features/data/backupMarkdown';
import { parseBlock, type ChartSpec, type DatatableSpec } from '@/doc/spec';
import type { Doc, Source } from '@/types';
import { useRef } from 'react';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** An IntersectionObserver the test drives by hand. */
class FakeObserver {
  static all: FakeObserver[] = [];
  seen = new Set<Element>();
  constructor(
    private cb: IntersectionObserverCallback,
    public options?: IntersectionObserverInit,
  ) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.seen.add(el);
  }
  unobserve(el: Element) {
    this.seen.delete(el);
  }
  disconnect() {
    this.seen.clear();
  }
  show(...els: Element[]) {
    this.cb(els.map((target) => ({ target, isIntersecting: true }) as unknown as IntersectionObserverEntry), this as unknown as IntersectionObserver);
  }
}

const spec = <K extends 'chart' | 'datatable'>(lang: K, value: unknown) => {
  const r = parseBlock(lang, JSON.stringify(value));
  if (!r.ok) throw new Error(r.error);
  return r.spec;
};

describe('drawing blocks when they are needed', () => {
  function Block({ id, log }: { id: string; log: string[] }) {
    const ref = useRef<HTMLDivElement>(null);
    const drawn = useDrawn(ref);
    if (drawn && !log.includes(id)) log.push(id);
    return <div ref={ref} data-id={id} />;
  }

  it('near ones first and one by one, the rest while the page is quiet', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    FakeObserver.all = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.resetModules();
    const draw = await import('@/doc/blocks/parts/draw');
    const log: string[] = [];
    function Item({ id }: { id: string }) {
      const ref = useRef<HTMLDivElement>(null);
      const drawn = draw.useDrawn(ref);
      if (drawn && !log.includes(id)) log.push(id);
      return <div ref={ref} data-id={id} />;
    }
    await act(async () => root.render(['a', 'b', 'c', 'd', 'e'].map((id) => <Item key={id} id={id} />)));
    expect(log).toEqual([]);
    const at = (id: string) => host.querySelector(`[data-id="${id}"]`)!;
    const run = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

    // c and b come near the screen: drawn in page order, each in a task of its own.
    FakeObserver.all[0].show(at('c'), at('b'));
    await act(async () => void vi.advanceTimersToNextTimer());
    expect(log).toEqual(['b']);
    await act(async () => void vi.advanceTimersToNextTimer());
    expect(log).toEqual(['b', 'c']);

    // Someone is scrolling: nothing further away is drawn.
    for (let i = 0; i < 10; i++) {
      window.dispatchEvent(new Event('scroll'));
      await run(300);
    }
    expect(log).toEqual(['b', 'c']);
    // Then the page is left alone.
    await run(3000);
    expect(log).toEqual(['b', 'c', 'a', 'd', 'e']);
  });

  it('at once where the browser can’t say what is near, or when asked to', async () => {
    const log: string[] = [];
    vi.stubGlobal('IntersectionObserver', undefined);
    await act(async () => root.render(<Block id="x" log={log} />));
    expect(log).toEqual(['x']);
    expect(() => drawEverything()).not.toThrow();
  });

  it('keeps about as much room as a block will take', () => {
    const chart = spec('chart', { type: 'bar', title: 'Sales', x: ['2022', '2023', '2024'], series: [{ name: 'UK', data: [1, 2, 3] }] }) as ChartSpec;
    expect(chartRoom(chart)).toBeGreaterThan(350);
    expect(chartRoom(chart, true)).toBeLessThan(chartRoom(chart));
    const table = (n: number) => spec('datatable', { columns: [{ key: 'a', label: 'A' }], rows: Array.from({ length: n }, () => ({ a: 'x' })) }) as DatatableSpec;
    expect(tableRoom(table(3))).toBeLessThan(tableRoom(table(8)));
    expect(tableRoom(table(60))).toBe(tableRoom(table(600)));
  });
});

describe('long tables', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Item ${i}`, size: i }));
  const table = (n: number) => spec('datatable', { columns: [{ key: 'name', label: 'Name' }, { key: 'size', label: 'Size', type: 'number' }], rows: rows(n) }) as DatatableSpec;
  const count = () => host.querySelectorAll('tbody tr th').length;
  const button = (name: RegExp) => [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''))!;
  const click = (b: HTMLElement) => act(async () => b.click());

  it('draw rows in batches, and sort and filter all of them', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await act(async () => root.render(<DatatableBlock spec={table(1000)} raw="" />));
    expect(count()).toBe(100);
    expect(host.textContent).toContain('1,000 rows');
    expect(host.querySelector('table')!.getAttribute('aria-rowcount')).toBe('1001');
    await click(button(/Show more rows \(900 left\)/));
    expect(count()).toBe(300);
    // Largest first: the top row comes from the end of the data, and the list starts again.
    await click(button(/^Size/));
    expect(host.querySelector('tbody th')!.textContent).toBe('Item 999');
    expect(count()).toBe(100);
  });

  it('are printed whole', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await act(async () => root.render(<DatatableBlock spec={table(350)} raw="" />));
    expect(count()).toBe(100);
    document.documentElement.dataset.theme = 'dark';
    await act(async () => void window.dispatchEvent(new Event('beforeprint')));
    expect(isPaper()).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(count()).toBe(350);
    await act(async () => void window.dispatchEvent(new Event('afterprint')));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(count()).toBe(100);
    await act(async () => {
      toPaper();
      toPaper();
      toScreen();
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('written in Markdown start with 200 rows', async () => {
    const md = `| A | B |\n| --- | --- |\n${Array.from({ length: 450 }, (_, i) => `| r${i} | ${i} |`).join('\n')}`;
    await act(async () => root.render(<DocRenderer content={md} />));
    expect(host.querySelectorAll('tbody tr')).toHaveLength(200);
    await click(button(/Show all 450 rows/));
    expect(host.querySelectorAll('tbody tr')).toHaveLength(450);
    expect(button(/Show all/)).toBeUndefined();
  });
});

describe('CSV', () => {
  it('can’t be mistaken for a formula', () => {
    for (const s of ['-2+3+cmd|calc!A0', '=1+1', '+44 7700', '@SUM(A1)', '-x', '\t=1']) expect(csvText(s).replace(/^"/, ''), s).toMatch(/^'/);
    for (const s of ['-5', '-5.25', '+3', '-1e6', '.5', 'a-b', '']) expect(csvText(s), s).toBe(s);
  });
});

describe('diagrams', () => {
  it('only link to web pages, in a new tab, and load nothing from elsewhere', () => {
    const svg = sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <a xlink:href="https://example.com/a"><text>web</text></a>
      <a href="#/settings"><text>inside</text></a>
      <a href="javascript:alert(1)"><text>script</text></a>
      <image href="https://tracker.example/x.png"/><image href="data:image/png;base64,AAAA"/>
      <use href="#shape"/><use href="https://evil.example/x.svg#y"/>
    </svg>`);
    const el = document.createElement('div');
    el.innerHTML = svg;
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')])).toEqual([['https://example.com/a', '_blank', 'noopener noreferrer']]);
    expect(el.textContent).toContain('inside');
    expect(el.textContent).toContain('script');
    expect([...el.querySelectorAll('image')].map((i) => i.getAttribute('href'))).toEqual(['data:image/png;base64,AAAA']);
    expect([...el.querySelectorAll('use')].map((i) => i.getAttribute('href'))).toEqual(['#shape']);
  });
});

const makeDoc = (patch: Partial<Doc>): Doc =>
  ({ id: 'd', folderId: 'root', title: 'Title', content: '', sources: [], tags: [], kind: 'note', status: 'ready', createdAt: 1, updatedAt: 1, ...patch }) as Doc;

describe('Markdown that leaves the app', () => {
  it('keeps what is harmless, letter for letter', () => {
    const md = [
      '# Hi\n\nA [link](https://example.com) and a [section](#part), H<sub>2</sub>O, <kbd>Ctrl</kbd><br>next <!-- a > b -->',
      '```html\n<script>alert(1)</script>\n```',
      'Inline `<img onerror=x>` and 3 < 5 > 2.',
      '<details open>\n<summary>More</summary>\n\nText\n\n</details>',
      '[mail](mailto:a@example.com) [file](docs/a.md)',
    ].join('\n\n');
    expect(safeMarkdown(md)).toBe(md);
  });

  it('turns scripts, handlers and dangerous links into text', () => {
    const out = safeMarkdown(
      [
        '<script>alert(1)</script>',
        'x <img src=x onerror=alert(1)> y',
        '<b onclick="a()">bold</b>',
        '[click **me**](javascript:alert(1)) and [again](java&#115;cript:alert(1)) and ![pic](data:text/html,hi) <javascript:alert(1)>',
        '[ref]\n\n[ref]: javascript:alert(1)',
        '[<img src=x onerror=y>](vbscript:z)',
      ].join('\n\n'),
    );
    expect(out).toContain('&lt;script>alert(1)&lt;/script>');
    expect(out).toContain('x &lt;img src=x onerror=alert(1)> y');
    expect(out).toContain('&lt;b onclick="a()">bold</b>');
    expect(out).toContain('click **me** and again and pic javascript:alert(1)');
    expect(out).not.toMatch(/\]\(\s*(java|vb|data)|\]:\s*java|<img|<script|<javascript/i);
  });

  it('is used by exports and backups', () => {
    const doc = makeDoc({
      content: 'Hello <script>x</script> [a](javascript:b)',
      summary: 'Sum <iframe src="https://x.example"></iframe>',
      sources: [{ n: 1, title: 'Bad', url: 'javascript:alert(1)' } as Source, { n: 2, title: 'Good', url: 'https://ok.example/a_(b)' } as Source],
    });
    for (const text of [exportMarkdown(doc), docToMarkdown(doc)]) {
      expect(text).toContain('&lt;script>x&lt;/script> a');
      expect(text).toContain('&lt;iframe');
      expect(text).not.toContain('](javascript');
      expect(text).toContain('Good');
    }
    expect(docToMarkdown(doc)).toContain('1. Bad\n2. [Good](https://ok.example/a_%28b%29)');
  });
});

describe('maths', () => {
  it('can’t draw huge boxes', async () => {
    const html = await exportHtml(makeDoc({ content: '$\\rule{2000em}{2000em}$' }));
    // (The TeX source goes along as an annotation; only sizes in attributes count.)
    const sizes = [...html.slice(html.indexOf('<body>')).matchAll(/="(\d+(?:\.\d+)?)em"/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.max(0, ...sizes)).toBeLessThanOrEqual(20);
  });
});

describe('citations', () => {
  const sources = [1, 2].map((n) => ({ n, title: `Source ${n}`, url: `https://example.com/${n}` }) as Source);
  it('show a number the document has no source for, instead of dropping it', async () => {
    await act(async () => root.render(<DocRenderer content="Claim [1, 7]. Other [2]. None [9]." sources={sources} />));
    expect(host.querySelectorAll('.cite-pill')).toHaveLength(2);
    expect(host.textContent!.replace(/\u2060/g, '')).toBe('Claim[1] [7]. Other[2]. None [9].');
  });

  it('leave their state to the page when the page opens the sources', async () => {
    await act(async () => root.render(<DocRenderer content="Claim [1]." sources={sources} onCitationClick={() => {}} />));
    expect(host.querySelector('.cite-pill')!.hasAttribute('aria-expanded')).toBe(false);
    await act(async () => root.render(<DocRenderer content="Claim [1]." sources={sources} />));
    expect(host.querySelector('.cite-pill')!.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('room for diagrams', () => {
  it('follows their shape', async () => {
    const { drawingHeight } = await import('@/doc/blocks/parts/estimate');
    const chain = (dir: string, n: number) => `flowchart ${dir}\n  ${Array.from({ length: n }, (_, i) => `N${i}[Step ${i}]`).join(' --> ')}`;
    expect(drawingHeight(chain('TD', 3), 640)).toBe(257);
    // Three steps fit side by side in a wide column; on a phone, or with eight, they go below each other.
    expect(drawingHeight(chain('LR', 3), 640)).toBeLessThan(80);
    expect(drawingHeight(chain('LR', 3), 320)).toBe(257);
    expect(drawingHeight(chain('LR', 8), 640)).toBe(742);
    // Boxes in the same step share a row, labels on arrows don't count, and going back up adds nothing.
    const branches = 'flowchart TD\n  A[Start] -->|Yes| B[One]\n  A -- No --> C[Two]\n  B & C --> D[End]\n  D -.-> A';
    expect(drawingHeight(branches, 640)).toBe(257);
    expect(drawingHeight('stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review\n  Review --> Draft\n  Review --> [*]', 640)).toBe(257);
    expect(drawingHeight('sequenceDiagram\n  A->>B: Hi\n  B-->>A: Hello', 640)).toBe(264);
    expect(() => ['', 'flowchart', 'nonsense', 'flowchart TD\n A --> A'].map((c) => drawingHeight(c, 300))).not.toThrow();
  });
});

describe('the reader’s place', () => {
  it('is kept where the browser doesn’t do it', async () => {
    vi.resetModules();
    let resized: ResizeObserverCallback = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resized = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const moved = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const supports = vi.fn(() => true);
    vi.stubGlobal('CSS', { supports });
    const { keepPlace } = await import('@/doc/blocks/parts/place');
    const block = (top: number, height: number) => {
      const el = document.createElement('div');
      host.appendChild(el);
      const box = { top, height };
      el.getBoundingClientRect = () => ({ top: box.top, height: box.height, bottom: box.top + box.height }) as DOMRect;
      return { el, box };
    };
    const change = (b: ReturnType<typeof block>, height: number) => {
      b.box.height = height;
      resized([{ target: b.el } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    };

    // Chrome and Firefox do this by themselves.
    const above = block(-500, 400);
    keepPlace(above.el);
    change(above, 450);
    expect(moved).not.toHaveBeenCalled();

    supports.mockReturnValue(false);
    keepPlace(above.el);
    change(above, 480);
    expect(moved).toHaveBeenLastCalledWith(0, 30);
    // Two at once, the lower one pushed onto the screen by the upper one: both count.
    const next = block(-60, 40);
    keepPlace(next.el);
    above.box.height += 100;
    next.box.top += 100;
    next.box.height += 50;
    resized([{ target: next.el }, { target: above.el }] as unknown as ResizeObserverEntry[], {} as ResizeObserver);
    expect(moved).toHaveBeenLastCalledWith(0, 150);
    above.box.top = -2000;
    // Begins above the screen, with text below it in view: that text stays. Not when it fills the screen.
    const across = block(-300, 500);
    keepPlace(across.el);
    change(across, 520);
    expect(moved).toHaveBeenLastCalledWith(0, 20);
    const filling = block(-300, 5000);
    keepPlace(filling.el);
    moved.mockClear();
    change(filling, 5100);
    expect(moved).not.toHaveBeenCalled();
    // On the screen or below it, nothing moves.
    const below = block(200, 400);
    keepPlace(below.el);
    moved.mockClear();
    change(below, 500);
    expect(moved).not.toHaveBeenCalled();

    // The correction's own scroll event doesn't count, but a scroll that is still going is left alone.
    let y = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    const scrollTo = (to: number) => {
      y = to;
      window.dispatchEvent(new Event('scroll'));
    };
    change(above, 570);
    expect(moved).toHaveBeenLastCalledWith(0, -10);
    scrollTo(y);
    change(above, 560);
    expect(moved).toHaveBeenCalledTimes(2);
    scrollTo(40);
    change(above, 550);
    expect(moved).toHaveBeenCalledTimes(2);
    // A jump is over at once.
    await new Promise((r) => setTimeout(r, 160));
    scrollTo(9000);
    change(above, 540);
    expect(moved).toHaveBeenCalledTimes(3);
    moved.mockRestore();
  });
});
