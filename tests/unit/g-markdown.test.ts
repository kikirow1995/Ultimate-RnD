import { describe, expect, it } from 'vitest';
import { findFirstH1, parseFrontMatter, parseMarkdownFile, textToMarkdown, titleFromFileName } from '@/features/data/convert/markdown';
import { codeBlock, codeSpan, escapeLineStarts, escapeText, gfmTable, plainTitle, safeLink } from '@/features/data/convert/gfm';

describe('parseMarkdownFile', () => {
  it('takes the title from the first H1 and removes it from the body', () => {
    const out = parseMarkdownFile('# Solid-state batteries\n\nIntro paragraph.\n\n## Market\n\nText.');
    expect(out.title).toBe('Solid-state batteries');
    expect(out.content).toBe('Intro paragraph.\n\n## Market\n\nText.');
  });

  it('strips inline formatting from the title', () => {
    expect(parseMarkdownFile('# The **real** cost of [solar](https://x.org)\n\nBody').title).toBe('The real cost of solar');
  });

  it('reads setext headings and closing hashes', () => {
    expect(parseMarkdownFile('Big title\n=========\n\nBody').title).toBe('Big title');
    expect(parseMarkdownFile('# Closed #\n\nBody').title).toBe('Closed');
  });

  it('ignores headings inside code fences and H2s', () => {
    const md = '## Not this\n\n```sh\n# a comment\n```\n\n# Real title\n\nBody';
    const out = parseMarkdownFile(md);
    expect(out.title).toBe('Real title');
    expect(out.content).toContain('# a comment');
    expect(out.content).not.toContain('# Real title');
  });

  it('returns no title when there is no H1 (the importer falls back to the file name)', () => {
    const out = parseMarkdownFile('Just some text.\n\n## Section');
    expect(out.title).toBeUndefined();
    expect(out.content).toBe('Just some text.\n\n## Section');
  });

  it('reads YAML front matter and keeps a different H1 in the body', () => {
    const md = '---\ntitle: "Quarterly notes"\ntags: [energy, "grid storage"]\ndescription: Short summary\nemoji: ⚡\n---\n# Week 1\n\nBody';
    const out = parseMarkdownFile(md);
    expect(out.title).toBe('Quarterly notes');
    expect(out.tags).toEqual(['energy', 'grid storage']);
    expect(out.summary).toBe('Short summary');
    expect(out.emoji).toBe('⚡');
    expect(out.content).toBe('# Week 1\n\nBody');
  });

  it('removes an H1 that repeats the front-matter title', () => {
    const out = parseMarkdownFile('---\ntitle: Same\n---\n\n# Same\n\nBody');
    expect(out.title).toBe('Same');
    expect(out.content).toBe('Body');
  });

  it('handles CRLF line endings and a BOM', () => {
    const out = parseMarkdownFile('\uFEFF# Title\r\n\r\nLine one\r\nLine two\r\n');
    expect(out.title).toBe('Title');
    expect(out.content).toBe('Line one\nLine two');
  });

  it('parses block lists in front matter', () => {
    expect(parseFrontMatter('tags:\n  - a\n  - b\ntitle: x')).toEqual({ tags: ['a', 'b'], title: 'x' });
  });

  it('findFirstH1 reports the line range', () => {
    expect(findFirstH1(['', '# Hello', 'x'])).toEqual({ title: 'Hello', start: 1, end: 2 });
    expect(findFirstH1(['- item', '==='])).toBeNull();
  });
});

describe('textToMarkdown', () => {
  it('keeps paragraphs and line breaks, and uses a short first line as the title', () => {
    const out = textToMarkdown('Meeting notes\n\nFirst line\nSecond line\n\nAnother paragraph.');
    expect(out.title).toBe('Meeting notes');
    expect(out.content).toBe('First line\\\nSecond line\n\nAnother paragraph.');
  });

  it('turns bullet-like lines into lists', () => {
    const out = textToMarkdown('Shopping\n\n• eggs\n• milk\n\n1) one\n2) two');
    expect(out.content).toBe('- eggs\n- milk\n\n1. one\n2. two');
  });

  it('joins hard-wrapped prose', () => {
    const a = 'This is a long line of hard wrapped prose that goes on for a';
    const b = 'while and then continues on the next line of the same paragraph.';
    expect(textToMarkdown(`${a}\n${b}`).content).toBe(`${a} ${b}`);
  });

  it('escapes Markdown so plain text stays plain', () => {
    const out = textToMarkdown('Price is $5 and *not* #1\n# not a heading\n> nor a quote');
    expect(out.content).toBe('Price is \\$5 and \\*not\\* #1\\\n\\# not a heading\\\n\\> nor a quote');
  });

  it('does not use a sentence as the title', () => {
    expect(textToMarkdown('This is a sentence.\n\nMore.').title).toBeUndefined();
  });
});

describe('titleFromFileName', () => {
  it('makes file names readable', () => {
    expect(titleFromFileName('solid-state_batteries-2024-05.md')).toBe('solid state batteries 2024-05');
    expect(titleFromFileName('My notes - draft.txt')).toBe('My notes - draft');
    expect(titleFromFileName('folder/sub/Report.final.docx')).toBe('Report.final');
    expect(titleFromFileName('.md')).toBe('Untitled');
  });
});

describe('gfm helpers', () => {
  it('escapes formatting characters but not URLs', () => {
    expect(escapeText('a_b *c* [d] https://x.org/a_b_c.')).toBe('a\\_b \\*c\\* \\[d\\] https://x.org/a_b_c.');
    expect(escapeText('AT&T &amp; ~5')).toBe('AT&T \\&amp; \\~5');
  });

  it('escapes structural line starts', () => {
    expect(escapeLineStarts('# a\n- b\n1. c\n---\n| d\nplain')).toBe('\\# a\n\\- b\n1\\. c\n\\---\n\\| d\nplain');
  });

  it('builds code spans and blocks that survive backticks', () => {
    expect(codeSpan('a`b')).toBe('``a`b``');
    expect(codeSpan('`x')).toBe('`` `x ``');
    expect(codeBlock('```\ninner\n```', 'md')).toBe('````md\n```\ninner\n```\n````');
  });

  it('only keeps safe links', () => {
    expect(safeLink('javascript:alert(1)')).toBeUndefined();
    expect(safeLink('data:text/html,x')).toBeUndefined();
    expect(safeLink('#top')).toBeUndefined();
    expect(safeLink('/page', 'https://example.com/a/')).toBe('https://example.com/page');
    expect(safeLink('/page')).toBeUndefined();
    expect(safeLink('https://e.com/a (b)')).toBe('https://e.com/a%20%28b%29');
    expect(safeLink('mailto:me@example.com')).toBe('mailto:me@example.com');
  });

  it('writes GFM tables with escaped pipes and alignment', () => {
    expect(gfmTable([['A', 'B|C'], ['1', '2']], [undefined, 'right'])).toBe('| A | B\\|C |\n| --- | ---: |\n| 1 | 2 |');
    expect(gfmTable([['A'], ['x', 'y']])).toBe('| A |  |\n| --- | --- |\n| x | y |');
    expect(gfmTable([])).toBe('');
  });

  it('plainTitle removes inline Markdown', () => {
    expect(plainTitle('**Bold** and *it* and `code` \\#1 [link](https://a.b)')).toBe('Bold and it and code #1 link');
  });
});
