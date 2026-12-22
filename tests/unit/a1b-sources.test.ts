import { describe, expect, it } from 'vitest';
import type { CallResult } from '@/ai/call';
import { evidenceNumbers, extractFindings, renumberForDocument, SourceRegistry } from '@/ai/research/sources';
import { emptyUsage } from '@/lib/models';
import type { AgentState, Source } from '@/types';

const result = (content: Record<string, unknown>[], extra: Partial<CallResult> = {}): CallResult => ({
  text: content
    .filter((b) => b.type === 'text')
    .map((b) => String(b.text))
    .join(''),
  content,
  citations: [],
  searchResults: [],
  stopReason: 'end_turn',
  refused: false,
  model: 'claude-opus-5-5',
  usage: emptyUsage(),
  ...extra,
});

const searchUse = (query: string) => ({ type: 'server_tool_use', id: `srv_${query}`, name: 'web_search', input: { query } });
const searchResults = (...pages: { url: string; title: string }[]) => ({
  type: 'web_search_tool_result',
  tool_use_id: 'srv',
  content: pages.map((p) => ({ type: 'web_search_result', url: p.url, title: p.title, page_age: 'May 2, 2026', encrypted_content: 'x' })),
});
const cite = (url: string, title: string, cited = 'quoted text') => ({
  type: 'web_search_result_location',
  url,
  title,
  cited_text: cited,
  encrypted_index: 'e',
});
const text = (t: string, citations?: Record<string, unknown>[]) => ({ type: 'text', text: t, ...(citations ? { citations } : {}) });

const LONG = 'Background notes that explain the market in some detail. '.repeat(9);

describe('SourceRegistry', () => {
  it('de-duplicates URLs and merges what it learns', () => {
    const list: Source[] = [];
    const reg = new SourceRegistry(list);
    const a = reg.add({ url: 'https://www.example.com/a?utm_source=x', title: '' }, 'a1');
    const b = reg.add({ url: 'https://example.com/b', title: 'Page B', snippet: 'Snippet B' }, 'a2');
    const again = reg.add({ url: 'https://example.com/a', title: 'Page A', pageAge: 'June 1, 2026' }, 'a2');
    expect(again).toBe(a);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ title: 'Page A', site: 'example.com', pageAge: 'June 1, 2026', agentIds: ['a1', 'a2'] });
    expect(list[1].snippet).toBe('Snippet B');
    expect(reg.add({ url: 'javascript:alert(1)', title: 'x' })).toBeUndefined();
  });

  it('gives a page its citation number when it is first cited, and keeps it', () => {
    const list: Source[] = [];
    const reg = new SourceRegistry(list);
    for (let i = 0; i < 1200; i++) reg.add({ url: `https://example.com/${i}`, title: `Page ${i}` }, 'a1');
    expect(list.every((s) => s.n >= 1000)).toBe(true);
    expect(reg.cite({ url: 'https://example.com/1100', title: '' }, 'a1')?.n).toBe(1);
    expect(reg.cite({ url: 'https://example.com/3', title: '' }, 'a2')?.n).toBe(2);
    expect(reg.cite({ url: 'https://example.com/1100/', title: '' }, 'a2')?.n).toBe(1);
    expect(reg.add({ url: 'https://example.com/3', title: '' })?.n).toBe(2);
    expect(new Set(list.map((s) => s.n)).size).toBe(1200);
  });

  it('keeps the citations of a run that found more pages than a marker can number', () => {
    const list: Source[] = [];
    const reg = new SourceRegistry(list);
    for (let i = 0; i < 1200; i++) reg.add({ url: `https://example.com/${i}`, title: `Page ${i}` }, 'a1');
    const findings = extractFindings(result([text('Capacity grew 25%.', [cite('https://late.example/report', 'Late report')])]), reg, 'a1').text;
    const evidence = evidenceNumbers([{ id: 'a1', status: 'done', searches: [], sourceUrls: [], findings } as AgentState], list);
    const doc = renumberForDocument(findings, list, { evidence, maxUncited: 2 });
    expect(doc.content).toBe('Capacity grew 25% [1].');
    expect(doc.sources[0]).toMatchObject({ n: 1, url: 'https://late.example/report', cited: true });
    expect(doc.sources).toHaveLength(3);
  });

  it('continues numbering after an existing list (resumed jobs)', () => {
    const list: Source[] = [
      { n: 7, url: 'https://x.example/1', title: 'X', site: 'x.example' },
      { n: 1004, url: 'https://x.example/seen', title: 'Seen', site: 'x.example' },
    ];
    const reg = new SourceRegistry(list);
    expect(reg.add({ url: 'https://x.example/2', title: 'Y' })?.n).toBe(1005);
    expect(reg.cite({ url: 'https://x.example/2', title: 'Y' })?.n).toBe(8);
    expect(reg.cite({ url: 'https://x.example/seen', title: '' })?.n).toBe(9);
    expect(reg.add({ url: 'https://x.example/1/', title: 'X again' })?.n).toBe(7);
  });
});

describe('extractFindings', () => {
  const fetchedPage = (url: string, title: string | null, body = 'Page text.') => ({
    type: 'web_fetch_tool_result',
    tool_use_id: 'srv',
    content: { type: 'web_fetch_result', url, content: { type: 'document', title, source: { type: 'text', media_type: 'text/plain', data: body } } },
  });
  const pageCite = (title: string | null, quote: string) => ({ type: 'char_location', document_index: 0, document_title: title, cited_text: quote, start_char_index: 0, end_char_index: 9 });

  it('credits claims to the opened page they quote, and never guesses', () => {
    const one = new SourceRegistry([]);
    const single = extractFindings(
      result([fetchedPage('https://a.example/report', null), text('## Findings report\n\n'), text('Output doubled.', [pageCite(null, 'output has doubled')])]),
      one,
      'a1',
    );
    expect(single.text).toBe('Output doubled [1].');

    const quote = 'Installed capacity reached 24 gigawatt-hours in 2025.';
    const pages = [fetchedPage('https://a.example/1', 'Annual report', `Intro. ${quote} More.`), fetchedPage('https://b.example/2', 'Annual report', 'Something else entirely.')];
    const two = new SourceRegistry([]);
    const byQuote = extractFindings(result([...pages, text('Capacity reached 24 GWh.', [pageCite('Annual report', quote)])]), two, 'a1');
    expect(byQuote.text).toBe('Capacity reached 24 GWh [1].');
    const unclear = extractFindings(result([...pages, text('Prices fell.', [pageCite('Another title', 'prices fell')])]), new SourceRegistry([]), 'a1');
    expect(unclear.text).toBe('Prices fell.');
  });

  it('keeps text written before and after a tool call or reasoning in separate paragraphs', () => {
    const findings = extractFindings(
      result([
        text('## Findings report\n\nFirst point.'),
        { type: 'thinking', thinking: '', signature: 's' },
        text('Second point,'),
        text(' in two parts.'),
        searchUse('more'),
        text('Third point.'),
      ]),
      new SourceRegistry([]),
      'a1',
    );
    expect(findings.text).toBe('First point.\n\nSecond point, in two parts.\n\nThird point.');
    expect(findings.hasReport).toBe(true);
    expect(extractFindings(result([text('Only notes.')]), new SourceRegistry([]), 'a1').hasReport).toBe(false);
  });

  it('turns cited text blocks into [n] markers that point at the registry', () => {
    const reg = new SourceRegistry([]);
    const res = result([
      searchUse('battery prices'),
      searchResults({ url: 'https://data.example/prices', title: 'Prices 2026' }, { url: 'https://news.example/story', title: 'Story' }),
      text('## Findings report\n\n### Key findings\n- '),
      text('Pack prices fell 20% in 2025.', [cite('https://data.example/prices', 'Prices 2026')]),
      text('\n- '),
      text('Demand rose [5] sharply', [cite('https://news.example/story', 'Story'), cite('https://data.example/prices', 'Prices 2026')]),
      text('\n### Open questions\n- How fast will recycling scale?'),
    ]);
    const findings = extractFindings(res, reg, 'a1');
    expect(findings.text.startsWith('### Key findings')).toBe(true);
    expect(findings.text).toContain('- Pack prices fell 20% in 2025 [1].');
    expect(findings.text).toContain('- Demand rose sharply [1, 2]');
    expect(findings.text).not.toContain('[5]');
    expect(findings.urls.sort()).toEqual(['https://data.example/prices', 'https://news.example/story']);
    expect(reg.list.map((s) => s.n)).toEqual([1, 2]);
  });

  it('maps citations of fetched pages (char_location) back to their URL', () => {
    const reg = new SourceRegistry([]);
    const res = result([
      { type: 'server_tool_use', id: 'f1', name: 'web_fetch', input: { url: 'https://report.example/full' } },
      {
        type: 'web_fetch_tool_result',
        tool_use_id: 'f1',
        content: { type: 'web_fetch_result', url: 'https://report.example/full', content: { type: 'document', title: 'Full report' } },
      },
      text(LONG),
      text('Output doubled.', [{ type: 'char_location', document_title: 'Full report', document_index: 0, cited_text: 'doubled' }]),
    ]);
    const findings = extractFindings(res, reg, 'a1');
    expect(findings.text).toContain('Output doubled [1].');
    expect(reg.list[0]).toMatchObject({ url: 'https://report.example/full', title: 'Full report' });
  });

  it('keeps only the text after the last tool call when there is no report heading', () => {
    const reg = new SourceRegistry([]);
    const res = result([text('Let me search first.'), searchUse('q'), searchResults({ url: 'https://a.example', title: 'A' }), text(LONG)]);
    expect(extractFindings(res, reg, 'a1').text).toBe(LONG.trim());
  });

  it('registers search results and citations listed on the result itself', () => {
    const reg = new SourceRegistry([]);
    const res = result([text(LONG)], {
      searchResults: [{ url: 'https://one.example/page', title: 'One' }],
      citations: [{ url: 'https://two.example/page', title: 'Two' }],
    });
    extractFindings(res, reg, 'a1');
    expect(reg.list.map((s) => s.url)).toEqual(['https://one.example/page', 'https://two.example/page']);
  });
});

describe('evidence and renumbering', () => {
  const sources: Source[] = [1, 2, 3, 4, 5].map((n) => ({
    n,
    url: `https://s${n}.example`,
    title: `S${n}`,
    site: `s${n}.example`,
    agentIds: n === 5 ? ['a1', 'a2'] : ['a1'],
  }));

  it('evidenceNumbers lists the known numbers the findings cite', () => {
    const agents: AgentState[] = [
      { id: 'a1', status: 'done', searches: [], sourceUrls: [], findings: 'X [3]. Y [1, 99].' },
      { id: 'a2', status: 'error', searches: [], sourceUrls: [] },
    ];
    expect([...evidenceNumbers(agents, sources)].sort()).toEqual([1, 3]);
  });

  it('makes the first citation [1], cited sources first, then a capped list of others', () => {
    const fence = '```';
    const content = ['First [4]. Then [2, 4].', '', `${fence}stats`, '{"items":[{"label":"A","value":"1","note":"[3]"}]}', fence, ''].join('\n');
    const out = renumberForDocument(content, sources, { evidence: new Set([1]), maxUncited: 1 });
    expect(out.content).toContain('First [1]. Then [1, 2].');
    expect(out.content).toContain('"note":"[3]"');
    expect(out.sources.map((s) => [s.url, s.n, s.cited])).toEqual([
      ['https://s4.example', 1, true],
      ['https://s2.example', 2, true],
      ['https://s3.example', 3, true],
      ['https://s1.example', 4, false],
    ]);
  });

  it('ranks uncited sources by evidence, then by how many agents found them', () => {
    const out = renumberForDocument('No citations here.', sources, { evidence: new Set([2]), maxUncited: 3 });
    expect(out.sources.map((s) => s.url)).toEqual(['https://s2.example', 'https://s5.example', 'https://s1.example']);
    expect(out.sources.every((s) => s.cited === false)).toBe(true);
  });
});
