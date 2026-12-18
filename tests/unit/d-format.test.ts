import { describe, expect, it } from 'vitest';
import type { RoleModels } from '@/types';
import { DEFAULT_ROLE_MODELS, getModelInfo } from '@/lib/models';
import { estimateCost, estimateDuration, formatClock, formatCostRange, formatMinutesRange, formatRemaining, type EstimateInput } from '@/features/research/lib/estimate';
import { allSameModel, modelSummary, shortModelName, teamSummary } from '@/features/research/lib/summary';
import { effortRangeLabel, formatContext, formatPrice, priceLabel } from '@/features/research/lib/modelFormat';
import { classifyJobError } from '@/features/research/lib/errors';

const nameOf = (id: string) => getModelInfo(id).name;
const MIN = 60_000;

describe('cost and time formatting', () => {
  it('formats cost ranges', () => {
    expect(formatCostRange({ low: 0.8, high: 2.4 })).toBe('$0.80–$2.40');
    expect(formatCostRange({ low: 1.001, high: 1.004 })).toBe('$1.00');
  });

  it('formats time ranges in plain words', () => {
    expect(formatMinutesRange({ low: 20_000, high: 50_000 })).toBe('under a minute');
    expect(formatMinutesRange({ low: 3.6 * MIN, high: 6.2 * MIN })).toBe('4–6 min');
    expect(formatMinutesRange({ low: 4.8 * MIN, high: 5.2 * MIN })).toBe('about 5 min');
    expect(formatMinutesRange({ low: 80 * MIN, high: 150 * MIN })).toBe('1–3 h');
  });

  it('formats stopwatches and time left', () => {
    expect(formatClock(42_000)).toBe('0:42');
    expect(formatClock(245_000)).toBe('4:05');
    expect(formatClock(3_723_000)).toBe('1:02:03');
    expect(formatClock(-5)).toBe('0:00');
    expect(formatRemaining(30_000)).toBe('Less than a minute left');
    expect(formatRemaining(3 * MIN)).toBe('About 3 min left');
    expect(formatRemaining(120 * MIN)).toBe('About 2 h left');
  });
});

describe('estimates', () => {
  const base: EstimateInput = {
    models: { ...DEFAULT_ROLE_MODELS },
    agents: 4,
    searchesPerAgent: 6,
    webSearch: true,
    webFetch: true,
    depth: 'standard',
    effort: 'high',
    factCheck: false,
  };
  const mid = (r: { low: number; high: number }) => (r.low + r.high) / 2;

  it('cost grows with the team and drops without web search', () => {
    expect(mid(estimateCost({ ...base, agents: 8 }))).toBeGreaterThan(mid(estimateCost(base)));
    expect(mid(estimateCost({ ...base, webSearch: false }))).toBeLessThan(mid(estimateCost(base)));
    const r = estimateCost(base);
    expect(r.low).toBeLessThan(r.high);
  });

  it('time grows when agents queue for slots, with depth and with effort', () => {
    expect(mid(estimateDuration({ ...base, agents: 8 }, 4))).toBeGreaterThan(mid(estimateDuration({ ...base, agents: 4 }, 4)));
    expect(mid(estimateDuration({ ...base, agents: 8 }, 8))).toBe(mid(estimateDuration({ ...base, agents: 4 }, 8)));
    expect(mid(estimateDuration({ ...base, depth: 'deep' }, 4))).toBeGreaterThan(mid(estimateDuration({ ...base, depth: 'quick' }, 4)));
    expect(mid(estimateDuration({ ...base, effort: 'low' }, 4))).toBeLessThan(mid(estimateDuration({ ...base, effort: 'max' }, 4)));
    expect(mid(estimateDuration({ ...base, webSearch: false }, 4))).toBeLessThan(mid(estimateDuration(base, 4)));
  });
});

describe('team summaries', () => {
  it('shortens model names', () => {
    expect(shortModelName('Claude Opus 5.5')).toBe('Opus 5.5');
    expect(shortModelName('Custom model')).toBe('Custom model');
  });

  it('describes one model for everything', () => {
    const all = { lead: 'claude-opus-5-5', research: 'claude-opus-5-5', writer: 'claude-opus-5-5', utility: 'claude-opus-5-5' };
    expect(allSameModel(all)).toBe(true);
    expect(modelSummary(all, nameOf)).toBe('Claude Opus 5.5 for everything');
  });

  it('groups roles by model, biggest group first', () => {
    const mixed: RoleModels = { lead: 'claude-opus-5-5', research: 'claude-sonnet-5-5', writer: 'claude-opus-5-5', utility: 'claude-opus-5-5' };
    expect(allSameModel(mixed)).toBe(false);
    expect(modelSummary(mixed, nameOf)).toBe('Opus 5.5 for planning, writing and utility · Sonnet 5.5 for research');
  });

  it('summarises the team in one line', () => {
    expect(teamSummary({ agents: 4, effort: 'high' }, getModelInfo('claude-opus-5-5'))).toBe('4 agents · Opus 5.5 · High effort');
    expect(teamSummary({ agents: 1, effort: 'xhigh' }, getModelInfo('claude-sonnet-4-6'))).toBe('1 agent · Sonnet 4.6 · High effort');
    expect(teamSummary({ agents: 3, effort: 'high' }, getModelInfo('claude-haiku-4-5'))).toBe('3 agents · Haiku 4.5');
  });
});

describe('model facts', () => {
  it('formats prices and context windows', () => {
    expect(formatPrice(4)).toBe('$4');
    expect(formatPrice(0.1)).toBe('$0.10');
    expect(priceLabel({ inputPrice: 2, outputPrice: 10 })).toBe('$2 / $10');
    expect(formatContext(1_000_000)).toBe('1M');
    expect(formatContext(200_000)).toBe('200K');
  });

  it('describes the effort range', () => {
    expect(effortRangeLabel([])).toBe('No effort control');
    expect(effortRangeLabel(['max', 'low', 'high', 'medium'])).toBe('Effort low to max');
    expect(effortRangeLabel(['high'])).toBe('Effort high only');
  });
});

describe('failed runs', () => {
  it('turns stored errors into next steps', () => {
    const perm = classifyJobError('Your API key does not have access to this model.');
    expect(perm.kind).toBe('permission');
    expect(perm.needsSettings).toBe(true);
    expect(classifyJobError('Your credit balance is too low to access the API.').kind).toBe('billing');
    expect(classifyJobError('invalid x-api-key').kind).toBe('auth');
    expect(classifyJobError('Rate limit reached (429). Try again later.')).toMatchObject({ kind: 'rate_limit', needsSettings: false });
    expect(classifyJobError('Overloaded').kind).toBe('overloaded');
    expect(classifyJobError('Failed to fetch').kind).toBe('network');
    expect(classifyJobError(undefined)).toMatchObject({ kind: 'other', needsSettings: false });
  });
});
