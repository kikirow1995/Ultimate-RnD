import { describe, expect, it } from 'vitest';
import {
  citedNumbers,
  expandCitationGroup,
  parseBlock,
  replaceBlockBody,
  scanFencedBlocks,
  validateBlocks,
} from '@/doc/spec';
import { extractToc } from '@/doc/toc';
import { SAMPLE_DOC } from '@/lib/sample';

describe('Research Markdown spec', () => {
  it('the built-in sample document has only valid blocks', () => {
    expect(validateBlocks(SAMPLE_DOC.content)).toEqual([]);
    const langs = scanFencedBlocks(SAMPLE_DOC.content).map((b) => b.lang);
    expect(langs).toEqual(
      expect.arrayContaining(['stats', 'mermaid', 'chart', 'calculator', 'datatable', 'proscons', 'timeline', 'faq', 'flashcards', 'quiz']),
    );
  });

  it('every citation in the sample points at a source', () => {
    const ns = SAMPLE_DOC.sources.map((s) => s.n);
    for (const n of citedNumbers(SAMPLE_DOC.content)) expect(ns).toContain(n);
  });

  it('reports precise errors for invalid blocks', () => {
    const bad = '```chart\n{"type":"line","x":["a","b"],"series":[{"name":"s","data":[1]}]}\n```\n';
    const issues = validateBlocks(bad);
    expect(issues).toHaveLength(1);
    expect(issues[0].error).toMatch(/has 1 values but x has 2 labels/);
  });

  it('accepts trailing commas and numeric labels', () => {
    const res = parseBlock('chart', '{"type":"bar","x":[2024,2025],"series":[{"name":"s","data":[1,2],},],}');
    expect(res.ok).toBe(true);
    if (res.ok && res.spec.type === 'bar') expect(res.spec.x).toEqual(['2024', '2025']);
  });

  it('flags unterminated blocks and can splice a repaired body', () => {
    const doc = 'Intro\n\n```stats\n{"items":[{"label":"A","value":"1"}]}\n```\n\nAfter\n\n```stats\n{"items":[';
    const blocks = scanFencedBlocks(doc);
    expect(blocks.map((b) => b.unterminated)).toEqual([false, true]);
    const issues = validateBlocks(doc);
    expect(issues).toHaveLength(1);
    const fixed = replaceBlockBody(doc, issues[0], '{"items":[{"label":"B","value":"2"}]}');
    expect(validateBlocks(fixed)).toEqual([]);
  });

  it('normalises alternative block shapes', () => {
    const stats = parseBlock('stats', '[{"label":"A","value":3}]');
    expect(stats.ok && stats.spec.items[0].value).toBe('3');
    const pc = parseBlock('proscons', '{"pros":["a"],"cons":["b"],"verdict":"ok"}');
    expect(pc.ok && pc.spec.items[0].verdict).toBe('ok');
  });

  it('expands citation groups and ranges', () => {
    expect(expandCitationGroup('2, 4-6')).toEqual([2, 4, 5, 6]);
    expect([...citedNumbers('A [1] B [2,3] link [x](http://a) [4–5] arr[0]')].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('counts citations in prose and block strings but not in data arrays or code', () => {
    const doc = [
      'Prose [1] and `inline [9]` code.',
      '```chart\n{"type":"bar","title":"Sales [2]","x":["a","b"],"series":[{"name":"S","data":[8,12]}],"source":"Agency [3, 4]"}\n```',
      '```python\nxs = [5, 6]\n```',
      '```mermaid\ngraph TD; A[7] --> B\n```',
      '$$x_[8]$$ done [10]',
    ].join('\n\n');
    expect([...citedNumbers(doc)].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 10]);
  });

  it('builds a TOC that skips code fences and de-duplicates ids', () => {
    const toc = extractToc('## Intro [1]\n\n```ts\n## not a heading\n```\n\n## Intro\n\n### Deep *dive*\n');
    expect(toc).toEqual([
      { id: 'h-intro', text: 'Intro', level: 2 },
      { id: 'h-intro-2', text: 'Intro', level: 2 },
      { id: 'h-deep-dive', text: 'Deep dive', level: 3 },
    ]);
  });
});
