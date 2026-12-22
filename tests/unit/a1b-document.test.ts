import { describe, expect, it } from 'vitest';
import { closeRunawayBlocks, ensureKnowledgeNote, KNOWLEDGE_NOTE, normalizeDraft, stripWrappingFence } from '@/ai/research/document';
import { docIdForJob, firstParagraph } from '@/ai/research/phases/finalize';
import { capEffort } from '@/lib/models';
import { applyEdits } from '@/ai/research/phases/review';
import { cleanTitle, normalizeEmoji, normalizePlan, normalizeTags, type PlanOutput } from '@/ai/research/schemas';
import { scanFencedBlocks, validateBlocks } from '@/doc/spec';
import type { ResearchRequest } from '@/types';

const fence = '```';
const stats = (value: string) => JSON.stringify({ items: [{ label: 'Share', value }] });

describe('normalizeDraft', () => {
  it('drops a leading H1 and a final sources section, and ends with one newline', () => {
    const md = '\uFEFF# My title\r\n\r\nIntro [1].\r\n\r\n## Findings\r\n\r\nText.\r\n\r\n## Sources\r\n\r\n1. https://a.example\r\n';
    expect(normalizeDraft(md)).toBe('Intro [1].\n\n## Findings\n\nText.\n');
  });

  it('keeps a sources heading that is not the last section, or lives in a code block', () => {
    const middle = 'Intro.\n\n## References\n\nSome text.\n\n## Outlook\n\nMore.';
    expect(normalizeDraft(middle)).toBe(`${middle}\n`);
    const fenced = `Intro.\n\n${fence}markdown\n## Sources\n${fence}`;
    expect(normalizeDraft(fenced)).toBe(`${fenced}\n`);
  });
});

describe('closeRunawayBlocks', () => {
  it('closes a block that swallowed the prose after it', () => {
    const md = [`${fence}stats`, stats('36%'), '', 'Adoption kept rising after that [2].', '', '## Next section', '', 'Body.'].join('\n');
    const out = closeRunawayBlocks(md);
    const blocks = scanFencedBlocks(out);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe(stats('36%'));
    expect(out).toContain('Adoption kept rising after that [2].');
    expect(out).toContain('## Next section');
    expect(validateBlocks(out)).toEqual([]);
  });

  it('splits two blocks merged by a missing closing fence', () => {
    const md = [`${fence}stats`, stats('1'), '', 'Between the blocks.', '', `${fence}stats`, stats('2'), fence, '', 'After.'].join('\n');
    const out = closeRunawayBlocks(md);
    expect(scanFencedBlocks(out).map((b) => b.body)).toEqual([stats('1'), stats('2')]);
    expect(out).toContain('Between the blocks.');
    expect(validateBlocks(out)).toEqual([]);
  });

  it('closes a runaway diagram before the next heading and leaves a truncated last block alone', () => {
    const diagram = [`${fence}mermaid`, 'graph TD', '  A --> B', '', '## Costs', '', 'Text.'].join('\n');
    expect(scanFencedBlocks(closeRunawayBlocks(diagram))[0].body).toBe('graph TD\n  A --> B');
    const truncated = `Intro.\n\n${fence}chart\n{"type":"bar","x":["a"`;
    expect(closeRunawayBlocks(truncated)).toBe(truncated);
  });

  it('leaves well-formed documents untouched', () => {
    const md = `Intro.\n\n${fence}stats\n${stats('5')}\n${fence}\n\n## Heading\n`;
    expect(closeRunawayBlocks(md)).toBe(md);
  });
});

describe('knowledge note and fences', () => {
  it('adds the note at the top, or under the first heading for appended sections, once', () => {
    expect(ensureKnowledgeNote('Intro.\n', 'start')).toBe(`${KNOWLEDGE_NOTE}\n\nIntro.\n`);
    const appended = ensureKnowledgeNote('## New section\n\nText.\n', 'after-first-heading');
    expect(appended.startsWith(`## New section\n\n${KNOWLEDGE_NOTE}\n`)).toBe(true);
    expect(ensureKnowledgeNote(appended, 'after-first-heading')).toBe(appended);
  });

  it('strips a fence the model wrapped around a block body', () => {
    expect(stripWrappingFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripWrappingFence('  {"a":1}  ')).toBe('{"a":1}');
  });
});

describe('applyEdits (fact-check)', () => {
  const draft = [
    'Sales rose 40% in 2025 [1]. Sales rose fast.',
    '',
    `${fence}stats`,
    stats('36%'),
    fence,
    '',
    'Prices fell 12%.',
    '',
  ].join('\n');

  it('applies an edit only when its text occurs exactly once', () => {
    const { text, applied } = applyEdits(draft, [
      { find: 'Sales rose 40% in 2025', replace: 'Sales rose 30% in 2025', reason: 'The source says 30%.' },
      { find: 'Sales rose', replace: 'Revenue rose', reason: 'ambiguous' },
      { find: 'not in the draft', replace: 'x', reason: 'missing' },
    ]);
    expect(applied.map((e) => e.reason)).toEqual(['The source says 30%.']);
    expect(text).toContain('Sales rose 30% in 2025 [1]. Sales rose fast.');
  });

  it('skips edits that would break a block or its fences', () => {
    const { text, applied } = applyEdits(draft, [
      { find: '"value":"36%"', replace: '"value":36%', reason: 'breaks JSON' },
      { find: `${fence}\n\nPrices`, replace: '\n\nPrices', reason: 'removes a fence' },
      { find: 'Prices fell 12%.', replace: 'Prices fell 11%.', reason: 'fine' },
    ]);
    expect(applied.map((e) => e.reason)).toEqual(['fine']);
    expect(validateBlocks(text)).toEqual([]);
  });
});

describe('plan normalisation', () => {
  const request = { topic: 'Grid batteries', templateId: 'auto', agents: 4 } as ResearchRequest;
  const raw: PlanOutput = {
    title: '"Grid batteries in 2026."',
    subtitle: 'What changed',
    emoji: '🔋 battery',
    objective: 'Explain the market.',
    agents: [
      { name: 'Analyst', role: 'Markets', focus: 'Market size', instructions: 'Find the numbers.', queries: ['grid battery market', 'Grid battery market', 'bess capacity 2026'] },
      { name: 'Analyst', role: 'Tech', focus: 'Chemistry', instructions: '', queries: [] },
    ],
    outline: [
      { heading: 'Market', purpose: 'Size and growth', visuals: ['chart: line'] },
      { heading: 'Technology', purpose: 'Chemistries', visuals: [] },
    ],
    dataWishlist: ['Installed GWh by year'],
  };

  it('returns exactly the requested number of briefs with unique names and seed queries', () => {
    const plan = normalizePlan(raw, request);
    expect(plan.title).toBe('Grid batteries in 2026');
    expect(plan.emoji).toBe('🔋');
    expect(plan.agents.map((a) => a.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(new Set(plan.agents.map((a) => a.name)).size).toBe(4);
    expect(plan.agents[1].name).toBe('Analyst 2');
    expect(plan.agents[0].queries).toEqual(['grid battery market', 'bess capacity 2026']);
    expect(plan.agents[1].queries.length).toBeGreaterThanOrEqual(2);
    expect(plan.agents[2].focus).toContain('Market');
    expect(plan.agents[3].focus).toContain('Technology');
  });

  it('trims extra briefs and fills an empty outline from defaults', () => {
    const plan = normalizePlan({ ...raw, outline: [] }, { ...request, agents: 1 });
    expect(plan.agents).toHaveLength(1);
    expect(plan.outline.length).toBeGreaterThan(0);
  });
});

describe('small helpers', () => {
  it('cleans titles, emoji and tags', () => {
    expect(cleanTitle('# “A title.”')).toBe('A title');
    expect(normalizeEmoji('not an emoji', '📄')).toBe('📄');
    expect(normalizeTags(['#Energy', 'energy', 'Grid_Storage', ' '])).toEqual(['energy', 'grid storage']);
  });

  it('caps effort, derives document ids and finds a first paragraph', () => {
    expect(capEffort('max', 'medium')).toBe('medium');
    expect(capEffort('low', 'medium')).toBe('low');
    expect(docIdForJob('j_abc')).toBe('d_abc');
    const md = `> [!NOTE]\n> A note.\n\n## Heading\n\n${fence}stats\n${stats('1')}\n${fence}\n\nThe **real** first paragraph [2].\n`;
    expect(firstParagraph(md)).toBe('The real first paragraph.');
  });
});
