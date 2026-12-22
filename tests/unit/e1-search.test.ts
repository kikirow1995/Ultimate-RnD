import { describe, expect, it } from 'vitest';
import type { Doc, Folder } from '@/types';
import { ROOT_ID } from '@/types';
import { markdownToPlainText, capAtWord } from '@/features/search/core/text';
import { excerpt, makeSnippet, matchRanges } from '@/features/search/core/snippet';
import { fold, parseQuery, stem } from '@/features/search/core/terms';
import { SearchEngine } from '@/features/search/core/engine';

const fence = '```';

/* ───────────── Plain text from Research Markdown ───────────── */

describe('markdownToPlainText', () => {
  const md = `> [!NOTE]
> This is a **sample** document with a [link](https://example.com/page) and a citation [3].

## The idea in one minute

Compound interest means you earn *interest* on your interest [1, 2]. Use \`snake_case\` freely.

${fence}stats
{"items":[{"label":"Time to double","value":"10.2 years","note":"Rule of 72 [3]"}]}
${fence}

${fence}chart
{"type":"line","title":"Growth of $10,000","series":[{"name":"7% a year","data":[1,2]}]}
${fence}

${fence}ts
const secret = 'code is not prose';
${fence}

$$A = P\\left(1 + \\frac{r}{n}\\right)^{nt}$$

- First point [4]
- [x] Done item

| Feature | Supported |
| --- | :---: |
| Tables | Yes |
`;

  const text = markdownToPlainText(md);

  it('keeps the words people read', () => {
    expect(text).toContain('This is a sample document with a link and a citation.');
    expect(text).toContain('The idea in one minute');
    expect(text).toContain('Compound interest means you earn interest on your interest.');
    expect(text).toContain('snake_case');
    expect(text).toContain('First point');
    expect(text).toContain('Done item');
    expect(text).toContain('Tables, Yes');
  });

  it('strips syntax, citations, URLs, maths, code and block JSON', () => {
    expect(text).not.toMatch(/[#*>`|]/);
    expect(text).not.toMatch(/\[\d/);
    expect(text).not.toContain('https://');
    expect(text).not.toContain('frac');
    expect(text).not.toContain('secret');
    expect(text).not.toContain('"type"');
    expect(text).not.toContain('series');
    expect(text).not.toContain('[!NOTE]');
  });

  it('keeps the titles of rich blocks', () => {
    expect(text).toContain('Growth of $10,000');
    // Data labels and series names stay out: they read as noise in snippets.
    expect(text).not.toContain('Time to double');
    expect(text).not.toContain('7% a year');
  });

  it('separates headings from the next paragraph with a soft break', () => {
    expect(text).toContain('The idea in one minute · Compound interest');
  });

  it('caps long documents at a word boundary', () => {
    const long = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} talks about batteries.`).join('\n\n');
    const capped = markdownToPlainText(long, 500);
    expect(capped.length).toBeLessThanOrEqual(500);
    expect(capped.endsWith(' ')).toBe(false);
    expect(capAtWord('alpha beta gamma', 11)).toBe('alpha beta');
  });

  it('handles empty input', () => {
    expect(markdownToPlainText('')).toBe('');
  });
});

/* ───────────── Terms ───────────── */

describe('terms', () => {
  it('folds accents and case, and stems plurals', () => {
    expect(fold('Café')).toBe('cafe');
    expect(stem('batteries')).toBe('battery');
    expect(stem('boxes')).toBe('box');
    expect(stem('cars')).toBe('car');
    expect(stem('glass')).toBe('glass');
    expect(stem('analysis')).toBe('analysis');
  });

  it('drops stop words only when other words remain', () => {
    expect(parseQuery('the market for heat pumps').map((t) => t.term)).toEqual(['market', 'heat', 'pump']);
    expect(parseQuery('how').map((t) => t.term)).toEqual(['how']);
  });

  it('expands one-letter words only when they are the whole query', () => {
    expect(parseQuery('j')[0].prefix).toBe(true);
    expect(parseQuery('vitamin d').find((t) => t.term === 'd')?.prefix).toBe(false);
    expect(parseQuery('battery')[0].fuzzy).toBe(0.2);
    expect(parseQuery('ev')[0].fuzzy).toBe(false);
  });
});

/* ───────────── Highlights and snippets ───────────── */

describe('matchRanges', () => {
  const slice = (text: string, q: string, matched?: Set<string>) =>
    matchRanges(text, parseQuery(q), matched).map(([a, b]) => text.slice(a, b));

  it('highlights only the typed part of a prefix match', () => {
    expect(slice('Battery storage at home', 'batt')).toEqual(['Batt']);
  });

  it('matches whole words exactly, across accents and plurals', () => {
    expect(slice('A visit to the Café de Flore', 'cafe')).toEqual(['Café']);
    expect(slice('Two batteries and one battery', 'battery')).toEqual(['batteries', 'battery']);
  });

  it('merges neighbouring matched words into one range', () => {
    expect(slice('Why heat pumps beat boilers', 'heat pumps')).toEqual(['heat pumps']);
  });

  it('highlights typo-tolerant matches reported by the index', () => {
    expect(slice('The battery market', 'batery')).toEqual([]);
    expect(slice('The battery market', 'batery', new Set(['battery']))).toEqual(['battery']);
  });
});

describe('makeSnippet', () => {
  const before = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(6);
  const after = ' Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.'.repeat(6);
  const text = `${before}Solid-state batteries could double range.${after}`;

  it('cuts about 140 characters around the first match with ellipses', () => {
    const snip = makeSnippet(text, parseQuery('solid state'))!;
    expect(snip.text.startsWith('…')).toBe(true);
    expect(snip.text.endsWith('…')).toBe(true);
    expect(snip.text.length).toBeLessThanOrEqual(142);
    expect(snip.text).toContain('Solid-state batteries could double range.');
    const marked = snip.ranges.map(([a, b]) => snip.text.slice(a, b));
    expect(marked).toEqual(['Solid', 'state']);
  });

  it('places the match roughly a third of the way in', () => {
    const snip = makeSnippet(text, parseQuery('double'))!;
    const pos = snip.text.indexOf('double') / snip.text.length;
    expect(pos).toBeGreaterThan(0.15);
    expect(pos).toBeLessThan(0.5);
  });

  it('does not add an ellipsis at the start of the text', () => {
    const snip = makeSnippet('Heat pumps move heat rather than making it.', parseQuery('heat'))!;
    expect(snip.text).toBe('Heat pumps move heat rather than making it.');
    expect(snip.ranges).toEqual([
      [0, 4],
      [16, 20],
    ]);
  });

  it('returns null without a match, and excerpt() trims plain text', () => {
    expect(makeSnippet(text, parseQuery('zebra'))).toBeNull();
    expect(excerpt('short')).toBe('short');
    expect(excerpt(text, 40).endsWith('…')).toBe(true);
  });
});

/* ───────────── Engine ───────────── */

let n = 0;
function doc(patch: Partial<Doc> & { title: string }): Doc {
  n++;
  return {
    id: `d${n}`,
    folderId: ROOT_ID,
    tags: [],
    content: '',
    sources: [],
    status: 'ready',
    kind: 'research',
    createdAt: 1_000 + n,
    updatedAt: 1_000 + n,
    ...patch,
  };
}

function folder(patch: Partial<Folder> & { id: string; name: string }): Folder {
  return { parentId: ROOT_ID, createdAt: 1, updatedAt: 1, ...patch };
}

describe('SearchEngine', () => {
  const work = folder({ id: 'work', name: 'Work' });
  const clients = folder({ id: 'clients', name: 'Clients', parentId: 'work' });
  const docs = [
    doc({ id: 'solar', title: 'Solar panels for homes', tags: ['energy'], folderId: 'clients', summary: 'Costs and payback of rooftop solar.' }),
    doc({ id: 'wind', title: 'Wind turbines offshore', tags: ['energy'], content: '## Overview\n\nFloating wind farms are growing fast [1].' }),
    doc({ id: 'battery', title: 'The home battery market', tags: ['market'], content: 'Lithium iron phosphate dominates new home batteries.' }),
    doc({ id: 'sleep', title: 'Sleep', subtitle: 'What the evidence says', tags: ['health'] }),
    doc({ id: 'gone', title: 'Solar in the trash', deletedAt: 5 }),
  ];

  async function engine() {
    const e = new SearchEngine();
    await e.sync(docs, [work, clients]);
    return e;
  }

  it('requires every word, then falls back to any word', async () => {
    const e = await engine();
    const both = e.search('solar panels');
    expect(both.mode).toBe('and');
    expect(both.hits.map((h) => h.id)).toEqual(['solar']);

    const either = e.search('solar wind');
    expect(either.mode).toBe('or');
    expect(either.hits.map((h) => h.id).sort()).toEqual(['solar', 'wind']);

    expect(e.search('zebra crossing').mode).toBe('none');
  });

  it('is forgiving: prefixes, typos, plurals and accents', async () => {
    const e = await engine();
    expect(e.search('batt', { kinds: ['doc'] }).hits[0]?.id).toBe('battery');
    expect(e.search('batery', { kinds: ['doc'] }).hits[0]?.id).toBe('battery');
    expect(e.search('turbine', { kinds: ['doc'] }).hits[0]?.id).toBe('wind');
    expect(e.search('the market for home batteries', { kinds: ['doc'] }).hits[0]?.id).toBe('battery');
  });

  it('never returns trashed documents', async () => {
    const e = await engine();
    expect(e.search('trash').hits).toEqual([]);
  });

  it('returns folders with their location and tags with counts', async () => {
    const e = await engine();
    const f = e.search('clients').hits.find((h) => h.kind === 'folder');
    expect(f).toMatchObject({ id: 'clients', title: 'Clients', path: 'Work', count: 1 });
    const t = e.search('energy', { kinds: ['tag'] }).hits;
    expect(t).toEqual([expect.objectContaining({ kind: 'tag', id: 'energy', count: 2 })]);
  });

  it('finds documents by the folder they live in, and shows that path', async () => {
    const e = await engine();
    const hit = e.search('work solar').hits[0];
    expect(hit).toMatchObject({ id: 'solar', path: 'Work › Clients' });
    expect(hit.pathRanges?.map(([a, b]) => hit.path!.slice(a, b))).toEqual(['Work']);
  });

  it('ranks an exact title above other matches and highlights it', async () => {
    const e = await engine();
    const hit = e.search('sleep').hits[0];
    expect(hit.id).toBe('sleep');
    expect(hit.titleRanges).toEqual([[0, 5]]);
  });

  it('builds snippets from the field that matched', async () => {
    const e = await engine();
    const hit = e.search('floating').hits[0];
    expect(hit.snippet).toBe('Overview · Floating wind farms are growing fast.');
    expect(hit.snippetRanges?.map(([a, b]) => hit.snippet!.slice(a, b))).toEqual(['Floating']);
    // Title-only matches fall back to the summary.
    expect(e.search('rooftop').hits[0].snippet).toBe('Costs and payback of rooftop solar.');
  });

  it('respects kinds, per-kind caps and the total limit', async () => {
    const e = await engine();
    expect(e.search('energy', { kinds: ['doc'] }).hits.every((h) => h.kind === 'doc')).toBe(true);
    expect(e.search('energy', { perKind: { doc: 1 } }).hits.filter((h) => h.kind === 'doc')).toHaveLength(1);
    expect(e.search('energy', { limit: 1 }).hits).toHaveLength(1);
  });

  it('updates incrementally: edits, moves, renames and removals', async () => {
    const e = new SearchEngine();
    const a = doc({ id: 'a', title: 'Coffee roasting basics', folderId: 'work' });
    expect(await e.sync([a], [work])).toBe(true);
    expect(await e.sync([a], [work])).toBe(false);

    const renamed = { ...a, title: 'Espresso at home', updatedAt: a.updatedAt + 1 };
    expect(await e.sync([renamed], [work])).toBe(true);
    expect(e.search('coffee').hits).toEqual([]);
    expect(e.search('espresso').hits[0].id).toBe('a');

    await e.sync([renamed], [{ ...work, name: 'Hobbies', updatedAt: 2 }]);
    expect(e.search('espresso').hits[0].path).toBe('Hobbies');
    expect(e.search('work').hits).toEqual([]);

    await e.sync([], []);
    expect(e.size).toBe(0);
    expect(e.search('espresso').hits).toEqual([]);
  });
});
