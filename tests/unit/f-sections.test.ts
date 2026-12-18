import { describe, expect, it } from 'vitest';
import { extractToc } from '@/doc/toc';
import { extractSection, headingsWithOffsets } from '@/features/doc/logic/sections';

const DOC = [
  '# Title',
  '',
  'Intro text.',
  '',
  '## Costs',
  '',
  'Cost text [1].',
  '',
  '### Running costs',
  '',
  'Monthly figures.',
  '',
  '```python',
  '# not a heading',
  'print(1)',
  '```',
  '',
  '## Risks',
  '',
  'Risk text.',
  '',
  '## Costs',
  '',
  'A second section with the same name.',
].join('\n');

describe('headingsWithOffsets', () => {
  it('finds headings outside code fences with renderer-style ids', () => {
    const heads = headingsWithOffsets(DOC);
    expect(heads.map((h) => [h.id, h.level])).toEqual([
      ['h-title', 1],
      ['h-costs', 2],
      ['h-running-costs', 3],
      ['h-risks', 2],
      ['h-costs-2', 2],
    ]);
    for (const h of heads) expect(DOC.slice(h.start, h.start + 1)).toBe('#');
  });

  it('uses the same ids as the table of contents', () => {
    const toc = extractToc(DOC, 'h-').map((t) => t.id);
    const ids = headingsWithOffsets(DOC).map((h) => h.id);
    expect(ids).toEqual(toc);
  });

  it('keeps ids in step with the table of contents when deeper headings repeat a name', () => {
    const md = '#### Notes\n\nDeep.\n\n## Notes\n\nShallow.';
    const tocIds = extractToc(md, 'h-').map((t) => t.id);
    const section = extractSection(md, tocIds[0]);
    expect(section).toBe('## Notes\n\nShallow.');
  });
});

describe('extractSection', () => {
  it('returns a section with its subsections, up to the next heading of the same level', () => {
    expect(extractSection(DOC, 'h-costs')).toBe(
      ['## Costs', '', 'Cost text [1].', '', '### Running costs', '', 'Monthly figures.', '', '```python', '# not a heading', 'print(1)', '```'].join('\n'),
    );
  });

  it('stops a subsection at the next heading of a higher level', () => {
    expect(extractSection(DOC, 'h-running-costs')).toBe(['### Running costs', '', 'Monthly figures.', '', '```python', '# not a heading', 'print(1)', '```'].join('\n'));
  });

  it('runs to the end for the last section, and tells duplicates apart', () => {
    expect(extractSection(DOC, 'h-costs-2')).toBe('## Costs\n\nA second section with the same name.');
  });

  it('returns null for an unknown id', () => {
    expect(extractSection(DOC, 'h-nope')).toBeNull();
    expect(extractSection('', 'h-costs')).toBeNull();
  });

  it('supports another id prefix', () => {
    expect(extractSection(DOC, 'x-risks', 'x-')).toBe('## Risks\n\nRisk text.');
  });
});
