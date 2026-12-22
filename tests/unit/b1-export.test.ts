import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Doc } from '@/types';
import { db } from '@/db/db';
import { seed } from '@/dev/seed';
import { SAMPLE_DOC } from '@/lib/sample';
import { extractToc } from '@/doc/toc';
import { exportFileBase, exportHtml, exportJson, exportMarkdown } from '@/doc/export';
import { fitSvg, sanitizeSvg } from '@/doc/markdown/staticBlocks';

// Mermaid cannot run in happy-dom; a hostile fake SVG also proves the sanitising.
// A phone-width layout (availableWidth) comes back narrower, as Mermaid's does.
vi.mock('@/doc/blocks/parts/mermaidRender', () => ({
  renderDiagram: async (_code: string, { availableWidth }: { availableWidth?: number }) => ({
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${availableWidth ? 300 : 900} 200" onload="alert(1)"><script>alert(1)</script><a href="javascript:alert(2)"><text>Diagram</text></a></svg>`,
    width: availableWidth ? 300 : 900,
    height: 200,
    diagramType: 'flowchart-v2',
  }),
}));

let gallery: Doc;
const sample = SAMPLE_DOC as unknown as Doc;

beforeAll(async () => {
  await db.delete();
  await db.open();
  await seed();
  const docs = await db.docs.toArray();
  gallery = docs.find((d) => d.title === 'Block gallery') as Doc;
  expect(gallery).toBeTruthy();
});

const noActiveContent = (html: string) => {
  expect(html).not.toMatch(/<script/i);
  expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  expect(html).not.toMatch(/javascript:/i);
  expect(html).not.toMatch(/<iframe|<object|<embed/i);
};

describe('HTML export', () => {
  it('renders the block gallery as a static, script-free page', async () => {
    const html = await exportHtml(gallery, { theme: 'light' });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    noActiveContent(html);
    expect(html).toContain(`Content-Security-Policy`);
    expect(html).toContain('<title>Block gallery</title>');
    // Charts as SVG with their data tables.
    expect((html.match(/<figure class="block block-chart"/g) ?? []).length).toBeGreaterThanOrEqual(12);
    expect(html).toMatch(/<svg[^>]*viewBox="0 0 720 \d+"/);
    expect(html).toContain('Show the data');
    // Maths as MathML, callouts, task list, code highlighting.
    expect(html).toContain('<math');
    expect(html).toContain('class="callout"');
    expect(html).toContain('class="hljs-');
    // Citations link to the numbered source list.
    expect(html).toMatch(/<sup class="cite"><a href="#src-1"/);
    expect(html).toContain('id="src-1" value="1"');
    expect(html).toContain('aria-label="Sources 4 to 6"');
    // Citations inside table cells too; no raw markers left anywhere.
    expect(html).toContain('GFM<sup class="cite"><a href="#src-8"');
    expect(html).not.toContain('data-cite');
    // Static forms of the interactive blocks.
    expect(html).toContain('<details><summary>Is this real data?</summary>');
    expect(html).toContain('<summary>Show answer</summary>');
    expect(html).toContain('$1,461');
    expect(html).toContain('class="stats"');
    expect(html).toContain('class="timeline"');
    expect(html).toContain('<dl class="cards">');
    expect(html).toContain('$12.4bn');
    // The diagram arrives sanitised, with a phone layout for small screens.
    expect(html).toContain('<text>Diagram</text>');
    expect(html).toContain('<div class="diagram"><div class="pic-wide"><svg');
    expect(html).toMatch(/<div class="pic-narrow"><svg[^>]*viewBox="0 0 300 200"/);
    // The broken chart becomes a calm error card, not a crash.
    expect(html).toContain("This chart couldn’t be displayed");
    expect(html).toContain('Exported from Ultimate R&amp;D');
  });

  it('gives headings the same ids as the table of contents', async () => {
    const html = await exportHtml(sample, { theme: 'dark' });
    const toc = extractToc(sample.content);
    expect(toc.length).toBeGreaterThan(2);
    for (const item of toc) expect(html).toContain(`id="${item.id}"`);
    expect(html).toContain('class="doc-toc"');
    noActiveContent(html);
  });

  it('follows the system theme when no theme is forced', async () => {
    const html = await exportHtml(gallery);
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('class="only-light"');
    expect(html).toContain('class="only-dark"');
    expect(html).toContain('content="light dark"');
  });

  it('drops raw HTML and unsafe links from AI content', async () => {
    const doc: Doc = {
      ...gallery,
      title: 'Hostile <b>title</b>',
      subtitle: 'Sub [1]',
      content: [
        '## Section',
        '',
        'Text <script>alert(1)</script> and <img src=x onerror="alert(1)"> plus [bad](javascript:alert(1)) and [good](https://example.com).',
        '',
        '<iframe src="https://evil.example"></iframe>',
        '',
        '![remote](https://example.com/pic.png)',
        '',
        'Costs $5 and $10 per month [1].',
      ].join('\n'),
      sources: [{ n: 1, url: 'javascript:alert(1)', title: 'Bad source' }],
    };
    const html = await exportHtml(doc, { theme: 'light' });
    noActiveContent(html);
    expect(html).toContain('<title>Hostile &lt;b&gt;title&lt;/b&gt;</title>');
    expect(html).toContain('<a href="https://example.com/" target="_blank" rel="noopener noreferrer">good</a>');
    expect(html).toContain('<span>bad</span>');
    expect(html).toContain('class="img-chip"');
    expect(html).not.toMatch(/<img/);
    // Dollar amounts stay text, not maths.
    expect(html).toContain('Costs $5 and $10 per month');
    // An unsafe source URL is listed without a link.
    expect(html).toMatch(/<li id="src-1" value="1">Bad source/);
  });
});

describe('Markdown, JSON and file names', () => {
  it('exports Markdown with a numbered source list', () => {
    const md = exportMarkdown(sample);
    expect(md.startsWith(`# ${sample.title}`)).toBe(true);
    expect(md).toContain('## Sources');
    const first = [...sample.sources].sort((a, b) => a.n - b.n)[0];
    expect(md).toContain(`[${first.n}] [`);
    expect(md).toContain('```chart');
    if (sample.takeaways?.length) expect(md).toContain('## Key takeaways');
  });

  it('round-trips JSON', () => {
    const parsed = JSON.parse(exportJson(sample));
    expect(parsed.format).toBe('ultimate-rnd/doc');
    expect(parsed.doc.title).toBe(sample.title);
  });

  it('makes safe, readable file names', () => {
    const base = (title: string) => exportFileBase({ ...sample, title });
    expect(base('How compound interest builds wealth')).toBe('How-compound-interest-builds-wealth');
    expect(base('Ünïcödé: résumé / 2024?')).toBe('Ünïcödé-résumé-2024');
    expect(base('日本語のタイトル')).toBe('日本語のタイトル');
    expect(base('  ...  ')).toBe('document');
    expect(base('CON')).toBe('CON-document');
    expect(base('a'.repeat(120)).length).toBeLessThanOrEqual(80);
  });
});

describe('SVG helpers', () => {
  it('makes fixed-size SVG responsive', () => {
    expect(fitSvg('<svg width="720" height="340" xmlns="http://www.w3.org/2000/svg"><g/></svg>')).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 340" width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g/></svg>',
    );
  });

  it('strips scripts and handlers from SVG', () => {
    const out = sanitizeSvg('<svg onload="x()"><script>x()</script><a href="javascript:y()">a</a><rect onclick=\'z()\'/></svg>');
    expect(out).toBe('<svg><a href="#">a</a><rect/></svg>');
  });
});
