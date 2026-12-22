import { describe, expect, it } from 'vitest';
import { MODEL_CATALOG } from '@/lib/models';
import { DEFAULT_SETTINGS, DEPTH_PRESETS, type ResearchDefaults } from '@/stores/settings';
import {
  MAX_AGENTS,
  MIN_AGENTS,
  TEAM_PRESETS,
  TEAM_SIZES,
  clampAgents,
  depthForAgents,
  getPreset,
  presetCost,
  presetForModels,
  presetModels,
  teamSizePatch,
} from '@/features/onboarding/presets';
import { DEPTH_NOUN, depthPatch, estimateFor, modelsSummary } from '@/features/settings/research/team';

const defaults: ResearchDefaults = DEFAULT_SETTINGS.defaults;

describe('team presets', () => {
  it('offers four presets, each on a model the app knows', () => {
    expect(TEAM_PRESETS.map((p) => p.id)).toEqual(['best', 'recommended', 'faster', 'budget']);
    for (const p of TEAM_PRESETS) expect(MODEL_CATALOG.some((m) => m.id === p.model)).toBe(true);
    expect(getPreset('budget').model).toBe('claude-haiku-5-5');
  });

  it('puts the preset model in every role', () => {
    expect(presetModels('faster')).toEqual({
      lead: 'claude-sonnet-5-6',
      research: 'claude-sonnet-5-6',
      writer: 'claude-sonnet-5-6',
      utility: 'claude-sonnet-5-6',
    });
  });

  it('recognises a preset from role models, and not a mix', () => {
    for (const p of TEAM_PRESETS) expect(presetForModels(presetModels(p.id))).toBe(p.id);
    expect(presetForModels(defaults.models)).toBe('recommended');
    expect(presetForModels({ ...presetModels('best'), utility: 'claude-haiku-5-5' })).toBeNull();
    expect(presetForModels({ lead: 'my-model', research: 'my-model', writer: 'my-model', utility: 'my-model' })).toBeNull();
  });

  it('prices presets from cheapest to dearest', () => {
    const costs = (['budget', 'faster', 'recommended', 'best'] as const).map((id) => presetCost(id, defaults));
    for (let i = 1; i < costs.length; i++) {
      expect(costs[i].low).toBeGreaterThan(costs[i - 1].low);
      expect(costs[i].high).toBeGreaterThan(costs[i - 1].high);
    }
    for (const c of costs) expect(c.high).toBeGreaterThan(c.low);
  });
});

describe('team size', () => {
  it('keeps the team between 1 and 12 agents', () => {
    expect(MIN_AGENTS).toBe(1);
    expect(MAX_AGENTS).toBe(12);
    expect(clampAgents(0)).toBe(1);
    expect(clampAgents(-3)).toBe(1);
    expect(clampAgents(99)).toBe(12);
    expect(clampAgents(3.6)).toBe(4);
    expect(clampAgents(Number.NaN)).toBe(DEPTH_PRESETS.standard.agents);
  });

  it('matches depth to the team: small teams brief, big teams dive deep', () => {
    expect([1, 2].map(depthForAgents)).toEqual(['quick', 'quick']);
    expect([3, 4, 5].map(depthForAgents)).toEqual(['standard', 'standard', 'standard']);
    expect([6, 9, 12].map(depthForAgents)).toEqual(['deep', 'deep', 'deep']);
  });

  it('applies the matching depth preset for each one-tap size', () => {
    expect(TEAM_SIZES).toEqual([2, 4, 6]);
    expect(teamSizePatch(2)).toEqual({ agents: 2, depth: 'quick', searchesPerAgent: 3, factCheck: false });
    expect(teamSizePatch(4)).toEqual({ agents: 4, depth: 'standard', searchesPerAgent: 6, factCheck: false });
    expect(teamSizePatch(6)).toEqual({ agents: 6, depth: 'deep', searchesPerAgent: 10, factCheck: true });
  });

  it('keeps custom sizes and clamps silly ones', () => {
    expect(teamSizePatch(9)).toMatchObject({ agents: 9, depth: 'deep' });
    expect(teamSizePatch(0)).toMatchObject({ agents: 1, depth: 'quick' });
    expect(teamSizePatch(99)).toMatchObject({ agents: 12, depth: 'deep' });
  });

  it('one-tap sizes agree with the depth presets used in Settings', () => {
    for (const depth of ['quick', 'standard', 'deep'] as const) {
      expect(teamSizePatch(DEPTH_PRESETS[depth].agents)).toEqual(depthPatch(depth));
    }
  });
});

describe('research defaults helpers', () => {
  it('does not charge for web searches when search is off', () => {
    const on = estimateFor(defaults);
    const off = estimateFor({ ...defaults, webSearch: false });
    expect(off.low).toBeLessThan(on.low);
    expect(off.high).toBeLessThan(on.high);
  });

  it('costs more with more agents and more effort', () => {
    expect(estimateFor({ ...defaults, agents: 8 }).high).toBeGreaterThan(estimateFor(defaults).high);
    expect(estimateFor({ ...defaults, effort: 'max' }).high).toBeGreaterThan(estimateFor({ ...defaults, effort: 'low' }).high);
  });

  it('summarises the models in a few words', () => {
    expect(modelsSummary({ models: presetModels('recommended') })).toBe('Opus 5.6');
    expect(modelsSummary({ models: { ...presetModels('recommended'), utility: 'claude-haiku-5-5' } })).toBe('Mixed models');
  });

  it('names each depth for cost lines', () => {
    expect(DEPTH_NOUN).toEqual({ quick: 'a quick brief', standard: 'a standard report', deep: 'a deep dive' });
  });
});
