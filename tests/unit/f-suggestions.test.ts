import { describe, expect, it } from 'vitest';
import type { TocItem } from '@/doc/toc';
import { isBlockLang, parseBlock, scanFencedBlocks } from '@/doc/spec';
import { estimateResearchCost, getModelInfo } from '@/lib/models';
import { formatUsd } from '@/lib/utils';
import { DEFAULT_SETTINGS, type ResearchDefaults } from '@/stores/settings';
import { deeperSuggestions, fallbackQuestions, topicalHeadings } from '@/features/doc/logic/suggestions';
import { buildDeepenRequest, teamSummary } from '@/features/doc/logic/deepen';
import { blockExamples, insertTemplates } from '@/features/doc/logic/blockTemplates';

const toc = (...items: [string, 1 | 2 | 3][]): TocItem[] => items.map(([text, level], i) => ({ id: `h-${i}`, text, level }));

const OUTLINE = toc(
  ['How heat pumps work', 1],
  ['Overview', 2],
  ['Running costs', 2],
  ['Monthly bills', 3],
  ['Cold climates', 2],
  ['Running costs', 2],
  ['Installation and grants', 2],
  ['Conclusion', 2],
  ['Sources', 2],
);

describe('topicalHeadings', () => {
  it('keeps real topics in order, skipping generic sections, sub-headings and repeats', () => {
    expect(topicalHeadings(OUTLINE)).toEqual(['How heat pumps work', 'Running costs', 'Cold climates', 'Installation and grants']);
  });

  it('respects the limit and skips very long headings', () => {
    expect(topicalHeadings(OUTLINE, 2)).toEqual(['How heat pumps work', 'Running costs']);
    expect(topicalHeadings(toc(['x'.repeat(80), 2], ['Short', 2]))).toEqual(['Short']);
  });

  it('treats generic words case-insensitively', () => {
    expect(topicalHeadings(toc(['THE BOTTOM LINE', 2], ['Key Takeaways', 2], ['FAQ', 2], ['Pricing', 2]))).toEqual(['Pricing']);
  });
});

describe('fallbackQuestions', () => {
  it('asks about the first real section', () => {
    const qs = fallbackQuestions(OUTLINE);
    expect(qs).toHaveLength(4);
    expect(qs[1]).toBe('Explain “How heat pumps work” in simple terms');
  });

  it('still offers four questions without headings', () => {
    const qs = fallbackQuestions([]);
    expect(qs).toHaveLength(4);
    expect(qs[1]).toBe('Explain this in simple terms');
  });
});

describe('deeperSuggestions', () => {
  it('starts with sections, then broad angles, without duplicates', () => {
    const ideas = deeperSuggestions(OUTLINE, [], 6);
    expect(ideas.slice(0, 3)).toEqual(['More detail on “How heat pumps work”', 'More detail on “Running costs”', 'More detail on “Cold climates”']);
    expect(ideas).toContain('What has changed in the last 12 months?');
    expect(new Set(ideas).size).toBe(ideas.length);
  });

  it('uses takeaways (without citation marks) when there are few sections', () => {
    const ideas = deeperSuggestions(toc(['Overview', 2]), ['Heat pumps cut bills by a third [2, 3].', ''], 5);
    expect(ideas[0]).toBe('Find newer evidence on: Heat pumps cut bills by a third.');
    expect(ideas).toHaveLength(4);
  });

  it('caps the list', () => {
    expect(deeperSuggestions(OUTLINE, ['A', 'B'], 2)).toHaveLength(2);
  });
});

const defaults = (patch: Partial<ResearchDefaults> = {}): ResearchDefaults => ({ ...DEFAULT_SETTINGS.defaults, ...patch });

describe('buildDeepenRequest', () => {
  it('builds a follow-up on the document from the saved defaults', () => {
    const d = defaults();
    const req = buildDeepenRequest('d_1', '  What about   small businesses?\n', d, getModelInfo(d.models.research));
    expect(req.topic).toBe('What about small businesses?');
    expect(req.append).toEqual({ docId: 'd_1' });
    expect(req.agents).toBe(d.agents);
    expect(req.depth).toBe(d.depth);
    expect(req.webSearch).toBe(d.webSearch);
    expect(req.effort).toBe(d.effort);
    expect(req.models).toEqual(d.models);
    expect(req.models).not.toBe(d.models);
  });

  it('fits the effort to what the research model supports', () => {
    const lower = buildDeepenRequest('d_1', 'q', defaults({ effort: 'xhigh' }), getModelInfo('claude-sonnet-4-6'));
    expect(lower.effort).toBe('high');
    const none = buildDeepenRequest('d_1', 'q', defaults({ effort: 'medium' }), getModelInfo('claude-haiku-4-5'));
    expect(none.effort).toBe('medium');
  });
});

describe('teamSummary', () => {
  it('describes the default team in a few words', () => {
    const d = defaults();
    const s = teamSummary(d);
    expect(s.agents).toBe(`${d.agents} agents`);
    expect(s.models).toBe(getModelInfo(d.models.research).name.replace(/^Claude\s+/, ''));
    expect(s.models.startsWith('Claude')).toBe(false);
    expect(s.effort).toBe('High effort');
    const est = estimateResearchCost({ ...d, searchesPerAgent: d.searchesPerAgent });
    expect(s.cost).toBe(`${formatUsd(est.low)}–${formatUsd(est.high)}`);
  });

  it('handles one agent, mixed models and no web search', () => {
    const d = defaults({ agents: 1, webSearch: false, models: { ...DEFAULT_SETTINGS.defaults.models, utility: 'claude-haiku-4-5' } });
    const s = teamSummary(d);
    expect(s.agents).toBe('1 agent');
    expect(s.models.endsWith(' + more')).toBe(true);
    const withSearch = estimateResearchCost({ ...d, searchesPerAgent: d.searchesPerAgent });
    const withoutSearch = estimateResearchCost({ ...d, searchesPerAgent: 0 });
    expect(s.cost).toBe(`${formatUsd(withoutSearch.low)}–${formatUsd(withoutSearch.high)}`);
    expect(withoutSearch.high).toBeLessThanOrEqual(withSearch.high);
  });
});

describe('insert templates', () => {
  it('only offers rich blocks that parse', () => {
    const examples = blockExamples();
    expect(examples.length).toBeGreaterThan(5);
    for (const t of examples) {
      const [block] = scanFencedBlocks(t.markdown);
      expect(block, t.id).toBeDefined();
      expect(isBlockLang(block.lang), t.id).toBe(true);
      expect(parseBlock(block.lang as Parameters<typeof parseBlock>[0], block.body).ok, t.id).toBe(true);
    }
  });

  it('gives every template a unique id and a label', () => {
    const all = insertTemplates();
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    for (const t of all) expect(t.label.trim()).not.toBe('');
    expect(all.slice(0, 2).map((t) => t.kind)).toEqual(['callout', 'table']);
  });

  it('numbers repeated examples and names charts by type', () => {
    const guide = [
      '```chart\n{"type":"line","title":"A","x":["2024","2025"],"series":[{"name":"S","data":[1,2]}]}\n```',
      '```chart\n{"type":"bar","title":"B","x":["a","b"],"series":[{"name":"S","data":[1,2]}]}\n```',
      '```chart\nnot json\n```',
      '```python\nprint(1)\n```',
    ].join('\n\n');
    const examples = blockExamples(guide);
    expect(examples.map((t) => t.id)).toEqual(['chart', 'chart-2']);
    expect(examples.map((t) => t.label)).toEqual(['Line chart', 'Bar chart']);
  });
});
