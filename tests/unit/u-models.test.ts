/** What the Models API says about a model, combined with what the app already knows. */
import { describe, expect, it } from 'vitest';
import { getModelInfo, mergeLiveModel, MODEL_CATALOG, type LiveModel } from '@/lib/models';

const effort = (levels: Record<string, boolean | null>) => ({
  effort: { supported: true, ...Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, v === null ? null : { supported: v }])) },
});

describe('live model data', () => {
  it('uses the effort levels the API reports', () => {
    const live: LiveModel = { id: 'claude-opus-5-6', capabilities: effort({ low: true, medium: true, high: true, xhigh: false, max: true }) };
    expect(getModelInfo('claude-opus-5-6', live).efforts).toEqual(['low', 'medium', 'high', 'max']);
  });

  it('keeps its own answer for a level the API says nothing about', () => {
    const known = getModelInfo('claude-opus-5-6');
    const live: LiveModel = { id: known.id, capabilities: effort({ low: true, medium: true, high: true, xhigh: null, max: true }) };
    expect(mergeLiveModel(known, live).efforts).toEqual(known.efforts);
    // One without that level doesn't gain it.
    const older = getModelInfo('claude-opus-4-6');
    expect(older.efforts).not.toContain('xhigh');
    expect(mergeLiveModel(older, { ...live, id: older.id }).efforts).not.toContain('xhigh');
  });

  it('says when a model is being switched off', () => {
    const info = getModelInfo('claude-opus-4-6', { id: 'claude-opus-4-6', lifecycle: 'deprecated', retires_at: '2027-02-05T00:00:00Z' });
    expect(info.deprecated).toBe(true);
    expect(info.note).toBe('Anthropic is switching this model off on 5 February 2027.');
    expect(getModelInfo('claude-opus-4-6', { id: 'claude-opus-4-6', lifecycle: 'deprecated' }).note).toBe('Anthropic is retiring this model.');
    expect(getModelInfo('claude-opus-5-6', { id: 'claude-opus-5-6', lifecycle: 'active' }).deprecated).toBeUndefined();
  });

  it('gives a model it has never heard of the prices of the newest in its family', () => {
    const newest = MODEL_CATALOG.find((m) => m.family === 'opus' && m.featured)!;
    const unknown = getModelInfo('claude-opus-6', { id: 'claude-opus-6', display_name: 'Claude Opus 6' });
    expect(unknown.name).toBe('Claude Opus 6');
    expect([unknown.inputPrice, unknown.outputPrice]).toEqual([newest.inputPrice, newest.outputPrice]);
  });
});
