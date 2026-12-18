import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { Root } from 'mdast';
import { escapeDollars, containsMath } from '@/doc/markdown/dollars';
import { analyzeDocument, headingIdsByLine, splitChunks } from '@/doc/markdown/analyze';
import { remarkCallouts, remarkCitations, remarkDisplayMath } from '@/doc/markdown/plugins';
import { extractToc } from '@/doc/toc';
import { SAMPLE_DOC } from '@/lib/sample';

function mdast(markdown: string, plugins: ((tree: Root, file: { value: unknown }) => void)[] = []): Root {
  const processor = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(remarkMath);
  const file = { value: markdown };
  const tree = processor.runSync(processor.parse(markdown)) as Root;
  for (const p of plugins) p(tree, file);
  return tree;
}

const types = (tree: Root): string[] => {
  const out: string[] = [];
  const walk = (n: { type: string; children?: unknown[] }) => {
    out.push(n.type);
    (n.children as { type: string }[] | undefined)?.forEach(walk);
  };
  walk(tree);
  return out;
};

describe('escapeDollars', () => {
  it('keeps currency out of maths', () => {
    const src = 'After 30 years, only $10,000 of the $76,123 balance is yours.';
    const tree = mdast(escapeDollars(src));
    expect(types(tree)).not.toContain('inlineMath');
    expect(JSON.stringify(tree)).toContain('$10,000 of the $76,123');
  });

  it('handles bold amounts, ranges and prefixes', () => {
    for (const src of ['**$4.2bn** market [3] grew to **$5bn**', 'from $5-$10 a month', 'US$5 and A$7', 'costs $1.2 trillion ($0.4 more)']) {
      expect(types(mdast(escapeDollars(src)))).not.toContain('inlineMath');
    }
    expect(types(mdast(escapeDollars('**$4.2bn** and **$5bn**')))).toContain('strong');
  });

  it('keeps real inline and display maths', () => {
    expect(types(mdast(escapeDollars('Energy $E = mc^2$ and $x$.')))).toEqual(expect.arrayContaining(['inlineMath']));
    const display = escapeDollars('Text\n\n$$\nA = P(1 + r)^t\n$$\n\nMore $5 here');
    expect(types(mdast(display)).filter((t) => t === 'math')).toHaveLength(1);
    expect(display).toContain('More \\$5 here');
    expect(containsMath(display)).toBe(true);
    expect(containsMath(escapeDollars('Only $5 and $7 here'))).toBe(false);
  });

  it('never touches code', () => {
    const src = 'Run `echo $HOME` now\n\n```sh\nexport A=$B\n```\n';
    expect(escapeDollars(src)).toBe(src);
  });

  it('escapes an unclosed $$ block unless the text is still streaming', () => {
    const src = 'Intro\n\n$$\n\\int x\n\n## Next section';
    expect(types(mdast(escapeDollars(src)))).toContain('heading');
    expect(escapeDollars(src, { openTail: true })).toBe(src);
  });

  it('preserves line numbers', () => {
    const src = 'a $5\nb $6 and $x$\n\n$$\ny\n$$';
    expect(escapeDollars(src).split('\n')).toHaveLength(src.split('\n').length);
  });
});

describe('splitChunks', () => {
  it('isolates fenced blocks and starts chunks at headings', () => {
    const doc = 'Intro para.\n\n## One\n\nText\n```chart\n{"a":1}\n```\nAfter\n\n## Two\n\n- a\n\n- b\n';
    const chunks = splitChunks(doc).map((c) => doc.slice(c.start, c.end));
    expect(chunks).toEqual(['Intro para.\n\n', '## One\n\nText\n', '```chart\n{"a":1}\n```\n', 'After\n\n', '## Two\n\n- a\n\n- b\n']);
  });

  it('never splits inside fences, maths or loose lists', () => {
    const long = 'x'.repeat(1500);
    const doc = `${long}\n\n- a\n\n- b\n\n$$\nx\n\n# not a heading\n$$\n\n~~~\n# also not\n~~~\n`;
    const parts = splitChunks(doc).map((c) => doc.slice(c.start, c.end));
    expect(parts.some((p) => p.includes('- a\n\n- b'))).toBe(true);
    expect(parts.some((p) => p.startsWith('# not'))).toBe(false);
    expect(parts.some((p) => p.startsWith('# also'))).toBe(false);
  });

  it('keeps earlier chunks identical while text is appended', () => {
    const full = SAMPLE_DOC.content;
    const final = splitChunks(full);
    for (const cut of [400, 1800, 3600, 5200, full.length - 300]) {
      const partial = splitChunks(full.slice(0, cut), { openTail: true });
      // every chunk except the streaming tail matches the final document's chunk exactly
      partial.slice(0, -1).forEach((c, i) => {
        expect(c.start).toBe(final[i].start);
        expect(c.end).toBe(final[i].end);
      });
    }
  });
});

describe('heading ids', () => {
  const ids = (content: string, prefix = 'h-') => {
    const byLine = headingIdsByLine(content, prefix);
    const lines = content.split('\n');
    return [...byLine.entries()]
      .filter(([line]) => /^#{1,3}[ \t]/.test(lines[line - 1]))
      .map(([, id]) => id);
  };

  it('match extractToc for the sample document', () => {
    expect(ids(SAMPLE_DOC.content)).toEqual(extractToc(SAMPLE_DOC.content).map((t) => t.id));
    expect(ids(SAMPLE_DOC.content, 'doc-')).toEqual(extractToc(SAMPLE_DOC.content, 'doc-').map((t) => t.id));
  });

  it('match extractToc with duplicates, deep levels, code fences and CRLF', () => {
    const doc = '# Intro\n\n## Cost [3]\n\n#### Deep\n\n```md\n## Not a heading\n```\n\n## Cost\n\n### **Bold** `code`\n';
    expect(ids(doc)).toEqual(extractToc(doc).map((t) => t.id));
    expect(ids(doc)).toEqual(['h-intro', 'h-cost', 'h-cost-2', 'h-bold-code']);
    const crlf = doc.replace(/\n/g, '\r\n');
    const model = analyzeDocument(crlf);
    const assigned = model.chunks.flatMap((c) => c.headings.split('\n').filter(Boolean).map((r) => r.split(':')[1]));
    expect(assigned.filter((id) => id !== 'h-deep')).toEqual(extractToc(crlf).map((t) => t.id));
  });
});

describe('analyzeDocument', () => {
  it('turns lone rich blocks into block chunks and flags pending ones while streaming', () => {
    const doc = 'Text\n\n```chart\n{"type":"bar"}\n```\n\n```stats\n{"items":[';
    const done = analyzeDocument(doc);
    expect(done.chunks.map((c) => c.block?.lang ?? 'md')).toEqual(['md', 'chart', 'stats']);
    expect(done.chunks[2].block?.terminated).toBe(false);
    const live = analyzeDocument('Text\n\n```cha', { streaming: true });
    expect(live.chunks[1].opening).toBe(true);
  });

  it('orders footnotes by first reference and appends definitions to chunks that cite them', () => {
    const doc = 'A claim[^b] and[^a].\n\n## Later\n\nAgain[^b].\n\n[^a]: First note.\n[^b]: Second note\n    continues.\n';
    const model = analyzeDocument(doc);
    expect(model.footnotes.map((f) => [f.id, f.n])).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
    expect(model.footnotes[0].text).toBe('Second note\ncontinues.');
    expect(model.chunks[1].source).toContain('[^b]: Second note');
  });

  it('detects maths and code that needs highlighting', () => {
    expect(analyzeDocument('Price $5 and $6').needsMath).toBe(false);
    expect(analyzeDocument('Area $\\pi r^2$').needsMath).toBe(true);
    expect(analyzeDocument('```ts\nconst a = 1\n```').needsHighlight).toBe(true);
    expect(analyzeDocument('```chart\n{}\n```').needsHighlight).toBe(false);
  });
});

describe('remark plugins', () => {
  it('turns known citation numbers into chips and leaves the rest as text', () => {
    const tree = mdast('Growth [3] and [2, 9] but not [42], links [1](https://a.b) or `[3]`.', [
      remarkCitations({ valid: new Set([1, 2, 3]) }) as (t: Root) => void,
    ]);
    const cites = JSON.stringify(tree).match(/"dataCite":"[^"]+"/g);
    expect(cites).toEqual(['"dataCite":"3"', '"dataCite":"2"']);
    expect(JSON.stringify(tree)).toContain('not [42]');
  });

  it('expands ranges', () => {
    const tree = mdast('See [4-6].', [remarkCitations({ valid: new Set([4, 5, 6]) }) as (t: Root) => void]);
    expect(JSON.stringify(tree)).toContain('"dataCite":"4,5,6"');
  });

  it('recognises callouts, aliases and titles', () => {
    const tree = mdast('> [!insight] Time beats rate\n> Body text [1].\n\n> [!DANGER]\n> Hot.\n\n> Plain quote', [remarkCallouts() as (t: Root) => void]);
    const quotes = tree.children.filter((c) => c.type === 'blockquote');
    expect(quotes.map((q) => (q.data as { hProperties?: Record<string, unknown> } | undefined)?.hProperties?.dataCallout)).toEqual([
      'insight',
      'caution',
      undefined,
    ]);
    expect((quotes[0].data as { hProperties: Record<string, unknown> }).hProperties.dataTitle).toBe('Time beats rate');
    expect(JSON.stringify(quotes[0])).not.toContain('[!insight]');
  });

  it('turns a lone $$…$$ paragraph into display maths', () => {
    const tree = mdast('$$E=mc^2$$', [remarkDisplayMath()]);
    expect(tree.children[0].type).toBe('math');
  });
});
