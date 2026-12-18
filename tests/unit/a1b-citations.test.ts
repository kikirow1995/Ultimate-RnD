import { describe, expect, it } from 'vitest';
import {
  formatCitationGroup,
  removeCitations,
  removeCitationsFromText,
  rewriteCitations,
  scanCitations,
  stripUnknownCitations,
} from '@/ai/research/citations';

const fence = '```';

describe('formatCitationGroup', () => {
  it('sorts, de-duplicates and turns runs of three or more into ranges', () => {
    expect(formatCitationGroup([3])).toBe('3');
    expect(formatCitationGroup([5, 2, 2])).toBe('2, 5');
    expect(formatCitationGroup([4, 2, 3, 7])).toBe('2-4, 7');
    expect(formatCitationGroup([1, 2, 5, 6])).toBe('1, 2, 5, 6');
  });
});

describe('scanCitations', () => {
  it('lists numbers in order of first appearance, expanding groups and ranges', () => {
    expect(scanCitations('Costs fell [4]. Adoption rose [2, 7]. See also [5-7] and [4].')).toEqual([4, 2, 7, 5, 6]);
  });

  it('reads markers inside JSON strings of rich blocks but not numeric arrays', () => {
    const md = [
      'Intro [3].',
      '',
      `${fence}chart`,
      '{"type":"bar","x":["a","b"],"series":[{"name":"Sales","data":[12,15]}],"source":"Survey [8]"}',
      fence,
      '',
      'Outro [1].',
    ].join('\n');
    expect(scanCitations(md)).toEqual([3, 8, 1]);
  });

  it('ignores code, inline code, display maths, links and footnote definitions', () => {
    const md = [
      'Real [2].',
      '`array[1]` and $$x[3]$$ and [label](https://a.example) and [4]: https://b.example',
      `${fence}python`,
      'values[5] = 1',
      fence,
      `${fence}mermaid`,
      'graph TD; A[6] --> B',
      fence,
    ].join('\n');
    expect(scanCitations(md)).toEqual([2]);
  });

  it('merges adjacent groups like [1][2]', () => {
    expect(scanCitations('Both say so [1][2].')).toEqual([1, 2]);
  });
});

describe('rewriteCitations', () => {
  it('renumbers prose and block strings and drops unmapped numbers', () => {
    const md = [`A [7] and B [3, 9].`, '', `${fence}stats`, '{"items":[{"label":"X","value":"1","note":"[9]"}]}', fence, ''].join('\n');
    const out = rewriteCitations(
      md,
      new Map([
        [7, 1],
        [3, 2],
      ]),
    );
    expect(out).toContain('A [1] and B [2].');
    expect(out).toContain('"note":""');
    expect(out.endsWith(`${fence}\n`)).toBe(true);
  });

  it('formats merged numbers as ranges', () => {
    const out = rewriteCitations(
      'See [4][5][6].',
      new Map([
        [4, 1],
        [5, 2],
        [6, 3],
      ]),
    );
    expect(out).toBe('See [1-3].');
  });
});

describe('stripUnknownCitations and removeCitations', () => {
  it('keeps only valid numbers', () => {
    expect(stripUnknownCitations('One [1, 4]. Two [9].', new Set([1]))).toBe('One [1]. Two.');
  });

  it('removes every marker with its leading space', () => {
    expect(removeCitations('Fact [1]. Another fact [2-3].\n')).toBe('Fact. Another fact.\n');
    expect(removeCitationsFromText('Fact [12]')).toBe('Fact');
  });

  it('leaves four-digit years and links alone', () => {
    expect(removeCitationsFromText('In [2024] see [docs](https://x.example)')).toBe('In [2024] see [docs](https://x.example)');
  });
});
