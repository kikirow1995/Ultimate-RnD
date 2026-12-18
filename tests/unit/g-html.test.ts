import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from '@/features/data/convert/html';

describe('htmlToMarkdown', () => {
  it('converts headings, paragraphs and emphasis, and takes the title from the H1', () => {
    const out = htmlToMarkdown('<html><head><title>Ignored</title></head><body><h1>Heat pumps</h1><p>They are <strong>efficient</strong> and <em>quiet</em>.</p><h2>Costs</h2><p>Line one<br>Line two</p></body></html>');
    expect(out.title).toBe('Heat pumps');
    expect(out.content).toBe('They are **efficient** and *quiet*.\n\n## Costs\n\nLine one\\\nLine two');
  });

  it('falls back to <title> when there is no H1', () => {
    expect(htmlToMarkdown('<title> Page  title </title><p>x</p>').title).toBe('Page title');
  });

  it('drops scripts, styles, navigation and page chrome', () => {
    const html =
      '<body><header>Site header</header><nav><a href="/">Home</a></nav><script>alert(1)</script><style>p{}</style><p>Keep me</p><form><input name="q"><button>Go</button></form><footer>© footer</footer></body>';
    expect(htmlToMarkdown(html).content).toBe('Keep me');
  });

  it('prefers the main article', () => {
    const html = '<body><div>Sidebar junk</div><article><h1>Story</h1><p>The story text is here and is long.</p></article></body>';
    const out = htmlToMarkdown(html);
    expect(out.title).toBe('Story');
    expect(out.content).toBe('The story text is here and is long.');
  });

  it('keeps only safe links and resolves relative ones against the base', () => {
    const html = '<p><a href="https://a.org/x">A</a> <a href="javascript:alert(1)">bad</a> <a href="/rel">rel</a> <a href="#frag">frag</a></p>';
    expect(htmlToMarkdown(html).content).toBe('[A](https://a.org/x) bad rel frag');
    expect(htmlToMarkdown(html, { baseUrl: 'https://site.com/dir/' }).content).toBe('[A](https://a.org/x) bad [rel](https://site.com/rel) frag');
  });

  it('converts nested, ordered and task lists', () => {
    const html =
      '<ul><li>One<ul><li>One A</li></ul></li><li>Two</li></ul><ol start="3"><li>Three</li><li>Four</li></ol><ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Todo</li></ul>';
    expect(htmlToMarkdown(html).content).toBe('- One\n  - One A\n- Two\n\n3. Three\n4. Four\n\n- [x] Done\n- [ ] Todo');
  });

  it('converts blockquotes and code', () => {
    const html = '<blockquote><p>Quoted</p><p>Twice</p></blockquote><p>Use <code>npm i</code></p><pre><code class="language-ts">const a = 1;\nconst b = 2;</code></pre>';
    expect(htmlToMarkdown(html).content).toBe('> Quoted\n>\n> Twice\n\nUse `npm i`\n\n```ts\nconst a = 1;\nconst b = 2;\n```');
  });

  it('converts tables to GFM with alignment and escaped pipes', () => {
    const html =
      '<table><thead><tr><th>Name</th><th align="right">Cost</th></tr></thead><tbody><tr><td>A|B</td><td>$5</td></tr><tr><td colspan="2">Total</td></tr></tbody></table>';
    expect(htmlToMarkdown(html).content).toBe('| Name | Cost |\n| --- | ---: |\n| A\\|B | \\$5 |\n| Total |  |');
  });

  it('escapes text that would become Markdown structure', () => {
    const out = htmlToMarkdown('<p># not a heading</p><p>1. not a list</p><p>a *star* and _under_</p>');
    expect(out.content).toBe('\\# not a heading\n\n1\\. not a list\n\na \\*star\\* and \\_under\\_');
  });

  it('does not double-wrap nested emphasis', () => {
    expect(htmlToMarkdown('<p><b>bold <strong>inner</strong> text</b></p>').content).toBe('**bold inner text**');
  });

  it('keeps image alt text and skips empty links', () => {
    expect(htmlToMarkdown('<p>See <img src="x.png" alt="Chart of costs"> <a href="https://a.b"></a></p>').content).toBe('See *Chart of costs*');
  });
});
