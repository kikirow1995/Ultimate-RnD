/** Words in angle brackets, raised and lowered text, and escaped characters survive drawing, exporting, importing and searching. */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocRenderer } from '@/doc/DocRenderer';
import { InlineMarkdown } from '@/doc/InlineMarkdown';
import { exportHtml } from '@/doc/export';
import { extractToc } from '@/doc/toc';
import { isTag, smallDigits, withoutTags } from '@/doc/markdown/tags';
import { plainText } from '@/ai/features/shared/text';
import { csvToMarkdown } from '@/features/data/convert/table';
import { htmlToMarkdown } from '@/features/data/convert/html';
import { plainTitle, smallText } from '@/features/data/convert/gfm';
import { textToMarkdown } from '@/features/data/convert/markdown';
import { markdownToPlainText } from '@/features/search/core/text';
import type { Doc, Source } from '@/types';

const drawn = (md: string, sources?: Source[]) => {
  const el = document.createElement('div');
  el.innerHTML = renderToStaticMarkup(<DocRenderer content={md} sources={sources} />);
  return el;
};
const text = (md: string) => drawn(md).textContent!.replace(/\u2060/g, '').trim();

describe('raw HTML in a document', () => {
  it('tells tags from words in angle brackets', () => {
    for (const s of ['<b>', '</div>', '<br/>', '<details open>', '<p align="center">', '<my-card size="2">', '<img src=x onerror=y>', '<!-- note -->']) expect(isTag(s), s).toBe(true);
    for (const s of ['<name>', '<your name>', '<String>', '<b and x >', '<title>', '</report>', '<T>']) expect(isTag(s), s).toBe(false);
  });

  it('keeps gaps to fill in, and text between and inside tags', () => {
    expect(text('Dear <name>, a List<String> where a<b and c> d.')).toBe('Dear <name>, a List<String> where a<b and c> d.');
    expect(text('<your address>\n<your town>')).toBe('<your address>\n<your town>');
    expect(text('Some <b>bold</b> and <span class="x">other</span> text')).toBe('Some bold and other text');
    expect(text('<p align="center">\n  Hello &amp; <b>welcome</b>\n</p>')).toBe('Hello & welcome');
    expect(text('Before\n\n<details>\n<summary>More</summary>\n\nInside\n\n</details>').replace(/\s+/g, ' ')).toBe('Before More Inside');
    expect(text('a\n\n<script>alert(1)</script>\n\n<!-- hidden -->\n\nb').replace(/\s+/g, ' ')).toBe('a b');
  });

  it('never lets a tag through', () => {
    const el = drawn('<script>alert(1)</script>\n\nx <img src=x onerror=alert(1)> <iframe src="https://a.example"></iframe> <a href="javascript:x">y</a> <name onclick=x>');
    expect(el.querySelector('script, img, iframe, a, name')).toBeNull();
    expect(el.innerHTML).not.toMatch(/onerror|onclick|javascript/);
  });

  it('raises and lowers', async () => {
    const md = 'H<sub>2</sub>O, 10<sup>6</sup> and *x*<sub>**i**, j</sub>, <sup>open';
    const el = drawn(md);
    expect([...el.querySelectorAll('sub, sup')].map((e) => `${e.tagName} ${e.textContent}`)).toEqual(['SUB 2', 'SUP 6', 'SUB i, j']);
    expect(el.querySelector('sub strong')).not.toBeNull();
    expect(el.textContent).toBe('H2O, 106 and xi, j, open');
    const html = await exportHtml({ id: 'd', title: 'T', content: `${md} Dear <name>`, sources: [], tags: [], createdAt: 1, updatedAt: 1 } as unknown as Doc);
    expect(html).toContain('10<sup>6</sup>');
    expect(html).toContain('Dear &#x3C;name>');
    const inline = renderToStaticMarkup(<InlineMarkdown text="m<sup>2</sup> <unit>" inline />);
    expect(inline).toContain('<sup');
    expect(inline).toContain('&lt;unit&gt;');
  });

  it('draws a citation once, however it is written', () => {
    const el = drawn('A claim.<sup>[1]</sup>', [{ n: 1, title: 'S', url: 'https://example.com' } as Source]);
    expect(el.querySelectorAll('sup')).toHaveLength(1);
    expect(el.querySelectorAll('.cite-pill')).toHaveLength(1);
  });

  it('reads well in contents, search and prompts', () => {
    expect(extractToc('## CO<sub>2</sub> and 10<sup>-6</sup> for \\<name\\>\n\n## snake\\_case \\[draft\\]').map((t) => t.text)).toEqual(['CO₂ and 10⁻⁶ for <name>', 'snake_case [draft]']);
    expect(markdownToPlainText('Costs \\$5 for snake\\_case, dear <name>, 10<sup>6</sup> <b>bold</b>')).toBe('Costs $5 for snake_case, dear <name>, 10⁶ bold');
    expect(plainText('Costs \\$5 for snake\\_case, dear <name> and \\<you>, <b>bold</b> *it*')).toBe('Costs $5 for snake_case, dear <name> and <you>, bold it');
    expect(withoutTags('one<br>two</p>three')).toBe('one\ntwo\nthree');
    expect(smallDigits('2x', 'sup')).toBeUndefined();
  });
});

describe('imports', () => {
  it('keep text in angle brackets as text', () => {
    for (const md of [textToMarkdown('Dear <name>, use <b> here').content, htmlToMarkdown('<p>Dear &lt;name&gt;, use &lt;b&gt; here</p>').content]) {
      expect(md).toBe('Dear \\<name>, use \\<b> here');
      expect(text(md)).toBe('Dear <name>, use <b> here');
    }
    expect(csvToMarkdown('Who,What\n<name>,<b>\nx,y').content).toContain('"\\\\<name>"');
    // A web address in angle brackets still becomes a link.
    expect(drawn(textToMarkdown('See <https://example.com/a>').content).querySelector('a')!.getAttribute('href')).toBe('https://example.com/a');
  });

  it('keep raised and lowered text', () => {
    expect(htmlToMarkdown('<p>10<sup>6</sup> m<sup>2</sup>, CO<sub>2</sub>, the 1<sup>st</sup>, x<sub>i,j</sub></p>').content).toBe('10⁶ m², CO₂, the 1st, x<sub>i,j</sub>');
    expect(htmlToMarkdown('<h1>CO<sub>2</sub> &lt;draft&gt;</h1><p>x</p>').title).toBe('CO₂ <draft>');
    expect(plainTitle('A **bold** \\<name> \\*star\\*')).toBe('A bold <name> *star*');
    expect(smallText(' 2 ', 'sup')).toBe(' ² ');
  });
});
