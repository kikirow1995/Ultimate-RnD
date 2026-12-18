import { describe, expect, it } from 'vitest';
import type { Source } from '@/types';
import {
  citedInDoc,
  formatReferenceList,
  groupSources,
  sourceDomain,
  sourceInitial,
  sourceRowId,
  sourceSite,
  sourceTitle,
  uniqueSources,
} from '@/features/doc/logic/sources';

const src = (n: number, extra: Partial<Source> = {}): Source => ({
  n,
  url: `https://www.example${n}.com/page`,
  title: `Source ${n}`,
  ...extra,
});

describe('citedInDoc', () => {
  it('collects citations from the body, the summary and the takeaways', () => {
    const cited = citedInDoc({
      content: 'Rates went up [1]. Both studies agree [2, 3].',
      summary: 'In short [4].',
      takeaways: ['First [5]', 'No citation here'],
    });
    expect([...cited].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('ignores citation-like text inside code', () => {
    const cited = citedInDoc({ content: 'Real [1].\n\n```js\nconst a = x[2];\n```\n\nInline `arr[3]` too.' });
    expect(cited.has(1)).toBe(true);
    expect(cited.has(2)).toBe(false);
    expect(cited.has(3)).toBe(false);
  });

  it('handles a document without summary or takeaways', () => {
    expect(citedInDoc({ content: '' }).size).toBe(0);
  });
});

describe('uniqueSources', () => {
  it('sorts by number and keeps the first entry for a repeated number', () => {
    const list = uniqueSources([src(3), src(1, { title: 'First one' }), src(1, { title: 'Duplicate' }), src(2)]);
    expect(list.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(list[0].title).toBe('First one');
  });

  it('does not modify the input', () => {
    const input = [src(2), src(1)];
    uniqueSources(input);
    expect(input.map((s) => s.n)).toEqual([2, 1]);
  });
});

describe('groupSources', () => {
  it('lets the text decide what is cited, not the stored flag', () => {
    const groups = groupSources([src(1, { cited: false }), src(2, { cited: true }), src(3)], new Set([1, 3]));
    expect(groups.cited.map((s) => s.n)).toEqual([1, 3]);
    expect(groups.further.map((s) => s.n)).toEqual([2]);
  });

  it('puts everything under further reading when nothing is cited', () => {
    const groups = groupSources([src(1), src(2)], new Set());
    expect(groups.cited).toEqual([]);
    expect(groups.further).toHaveLength(2);
  });
});

describe('source labels', () => {
  it('reads the domain of safe links only', () => {
    expect(sourceDomain({ url: 'https://www.nature.com/articles/x' })).toBe('nature.com');
    expect(sourceDomain({ url: 'javascript:alert(1)' })).toBe('');
    expect(sourceDomain({ url: 'not a url' })).toBe('');
  });

  it('falls back from site to domain to a generic label', () => {
    expect(sourceSite({ url: 'https://en.wikipedia.org/wiki/X', site: 'Wikipedia' })).toBe('Wikipedia');
    expect(sourceSite({ url: 'https://en.wikipedia.org/wiki/X', site: '  ' })).toBe('en.wikipedia.org');
    expect(sourceSite({ url: 'ftp://files.example.com' })).toBe('Source');
  });

  it('falls back from title to domain to "Untitled source"', () => {
    expect(sourceTitle({ url: 'https://example.com', title: ' Rule of 72 ' })).toBe('Rule of 72');
    expect(sourceTitle({ url: 'https://example.com', title: '' })).toBe('example.com');
    expect(sourceTitle({ url: 'bad', title: '' })).toBe('Untitled source');
  });

  it('picks the first letter or digit for the avatar', () => {
    expect(sourceInitial({ url: 'https://x.com', site: 'wikipedia' })).toBe('W');
    expect(sourceInitial({ url: 'https://www.bbc.co.uk/news' })).toBe('B');
    expect(sourceInitial({ url: 'https://x.com', site: '"Ökonomie" heute' })).toBe('Ö');
    expect(sourceInitial({ url: 'https://x.com', site: '3blue1brown' })).toBe('3');
    expect(sourceInitial({ url: 'bad', site: '—' })).toBe('•');
  });

  it('builds stable row ids', () => {
    expect(sourceRowId(7)).toBe('doc-source-7');
  });
});

describe('formatReferenceList', () => {
  it('writes one numbered reference per line', () => {
    const text = formatReferenceList([
      src(2, { title: 'Rule of 72', site: 'Wikipedia', pageAge: '2 years ago', url: 'https://en.wikipedia.org/wiki/Rule_of_72' }),
      src(1, { title: 'Compound interest', site: 'Investor.gov', url: 'https://www.investor.gov/calc' }),
    ]);
    expect(text.split('\n')).toEqual([
      '[1] Compound interest. Investor.gov. https://www.investor.gov/calc',
      '[2] Rule of 72. Wikipedia, 2 years ago. https://en.wikipedia.org/wiki/Rule_of_72',
    ]);
  });

  it('drops unsafe links and does not repeat the site when it is the title', () => {
    const text = formatReferenceList([{ n: 1, url: 'javascript:alert(1)', title: '' }]);
    expect(text).toBe('[1] Untitled source.');
    const same = formatReferenceList([{ n: 4, url: 'https://example.com/a', title: '', site: '' }]);
    expect(same).toBe('[4] example.com. https://example.com/a');
  });

  it('returns an empty string for no sources', () => {
    expect(formatReferenceList([])).toBe('');
  });
});
