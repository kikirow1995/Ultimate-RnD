import { describe, expect, it } from 'vitest';
import { ROOT_ID, type JobPhase } from '@/types';
import { DEFAULT_SETTINGS, type ResearchDefaults } from '@/stores/settings';
import { getModelInfo } from '@/lib/models';
import {
  applyDepth,
  applyPrefill,
  buildResearchRequest,
  defaultsFromState,
  effectiveEffort,
  hasErrors,
  hasInstruction,
  initialComposerState,
  modelInPhase,
  prefillFromRequest,
  prefillFromState,
  stateFromDefaults,
  swapModel,
  toggleInstruction,
  validateComposer,
  type ComposerState,
} from '@/features/research/lib/request';
import { composerReducer } from '@/features/research/composer/useComposer';

const defaults = (patch: Partial<ResearchDefaults> = {}): ResearchDefaults => ({ ...DEFAULT_SETTINGS.defaults, ...patch });
const opus = getModelInfo('claude-opus-5-5');
const withTopic = (topic: string, patch: Partial<ComposerState> = {}): ComposerState => ({ ...stateFromDefaults(defaults()), topic, ...patch });

describe('starting from the defaults', () => {
  it('copies the defaults and notices nothing was hand-tuned', () => {
    const s = stateFromDefaults(defaults());
    expect(s.agents).toBe(4);
    expect(s.searchesPerAgent).toBe(6);
    expect(s.destination).toEqual({ mode: 'auto' });
    expect(s.custom).toEqual({ agents: false, searches: false, factCheck: false });
    expect(s.topic).toBe('');
  });

  it('marks values that differ from the depth preset as hand-tuned', () => {
    const s = stateFromDefaults(defaults({ agents: 7, factCheck: true }));
    expect(s.custom).toEqual({ agents: true, searches: false, factCheck: true });
  });

  it('files in the top level when auto-filing is off, and clamps odd values', () => {
    const s = stateFromDefaults(defaults({ autoFile: false, agents: 40, searchesPerAgent: 0, templateId: 'nope' }));
    expect(s.destination).toEqual({ mode: 'folder', folderId: ROOT_ID });
    expect(s.agents).toBe(12);
    expect(s.searchesPerAgent).toBe(1);
    expect(s.templateId).toBe('auto');
  });
});

describe('depth presets', () => {
  it('apply to values the user has not tuned', () => {
    const s = applyDepth(stateFromDefaults(defaults()), 'deep');
    expect([s.depth, s.agents, s.searchesPerAgent, s.factCheck]).toEqual(['deep', 6, 10, true]);
  });

  it('leave hand-tuned values alone', () => {
    let s = stateFromDefaults(defaults());
    s = composerReducer(s, { type: 'agents', value: 9 });
    s = composerReducer(s, { type: 'depth', value: 'quick' });
    expect(s.agents).toBe(9);
    expect(s.searchesPerAgent).toBe(3);
    expect(s.factCheck).toBe(false);
  });
});

describe('prefill', () => {
  it('fills the fields it provides and keeps the rest', () => {
    const s = initialComposerState(defaults(), { topic: 'Heat pumps', templateId: 'compare', depth: 'quick' });
    expect(s.topic).toBe('Heat pumps');
    expect(s.templateId).toBe('compare');
    expect(s.depth).toBe('quick');
    expect(s.agents).toBe(2);
    expect(s.instructions).toBe('');
    expect(s.appendToDocId).toBeUndefined();
  });

  it('falls back to Auto for unknown templates and sets up "go deeper"', () => {
    const s = initialComposerState(defaults(), { templateId: 'gone', appendToDocId: 'doc_1' });
    expect(s.templateId).toBe('auto');
    expect(s.appendToDocId).toBe('doc_1');
  });

  it('round-trips through prefillFromState', () => {
    const s = withTopic('Batteries', { instructions: 'Focus on the UK.', destination: { mode: 'new-folder', parentId: ROOT_ID, name: 'EVs' } });
    const back = applyPrefill(stateFromDefaults(defaults()), prefillFromState(s));
    expect(back.topic).toBe('Batteries');
    expect(back.instructions).toBe('Focus on the UK.');
    expect(back.destination).toEqual(s.destination);
  });

  it('brings the team along, tuned values included', () => {
    let s = withTopic('Batteries', { effort: 'max', webFetch: false });
    s = composerReducer(s, { type: 'agents', value: 9 });
    s = composerReducer(s, { type: 'model', role: 'writer', value: 'claude-sonnet-5-5' });
    const back = applyPrefill(stateFromDefaults(defaults()), prefillFromState(s));
    expect(back).toEqual({ ...s, appendToDocId: undefined });
    // The hand-picked number of agents survives a change of depth, as it did before leaving.
    expect(applyDepth(back, 'quick').agents).toBe(9);
    expect(applyDepth(back, 'quick').searchesPerAgent).toBe(3);
  });

  it('opens an earlier run with its own words and team', () => {
    const s = withTopic('Batteries', { instructions: 'Focus on the UK.', depth: 'deep', agents: 5, searchesPerAgent: 10, factCheck: true });
    const request = buildResearchRequest(s, opus);
    const back = applyPrefill(stateFromDefaults(defaults()), prefillFromRequest(request));
    expect(buildResearchRequest(back, opus)).toEqual(request);
    expect(back.custom).toEqual({ agents: true, searches: false, factCheck: false });
    const deeper = applyPrefill(stateFromDefaults(defaults()), prefillFromRequest({ ...request, append: { docId: 'doc_1' } }));
    expect(deeper.appendToDocId).toBe('doc_1');
  });

  it('is a no-op without a prefill', () => {
    const s = stateFromDefaults(defaults());
    expect(applyPrefill(s, null)).toBe(s);
  });
});

describe('instruction chips', () => {
  const s1 = 'Start with a short executive summary.';
  const s2 = 'Focus on the UK.';

  it('append sentences with sensible punctuation', () => {
    expect(toggleInstruction('', s1)).toBe(s1);
    expect(toggleInstruction('Keep it short', s1)).toBe(`Keep it short. ${s1}`);
    expect(toggleInstruction('Keep it short!  ', s1)).toBe(`Keep it short! ${s1}`);
  });

  it('remove a sentence when toggled again', () => {
    const both = toggleInstruction(toggleInstruction('', s1), s2);
    expect(hasInstruction(both, s2)).toBe(true);
    expect(toggleInstruction(both, s1)).toBe(s2);
    expect(toggleInstruction(s2, s2)).toBe('');
  });
});

describe('validation', () => {
  it('asks for a topic', () => {
    expect(validateComposer(withTopic('   ')).topic).toBe('Tell the team what to research.');
    expect(validateComposer(withTopic('ab')).topic).toMatch(/few more words/);
    expect(hasErrors(validateComposer(withTopic('Heat pumps')))).toBe(false);
  });

  it('checks the destination', () => {
    const blank = withTopic('Heat pumps', { destination: { mode: 'new-folder', parentId: ROOT_ID, name: '  ' } });
    expect(validateComposer(blank).destination).toBe('Give the new folder a name.');
    const gone = withTopic('Heat pumps', { destination: { mode: 'folder', folderId: 'f_gone' } });
    expect(validateComposer(gone, [{ id: 'f_1' }]).destination).toMatch(/no longer exists/);
    expect(validateComposer(gone, [{ id: 'f_gone' }]).destination).toBeUndefined();
  });

  it('ignores the destination when going deeper on a document', () => {
    const s = withTopic('Heat pumps', { appendToDocId: 'doc_1', destination: { mode: 'new-folder', parentId: ROOT_ID, name: '' } });
    expect(hasErrors(validateComposer(s))).toBe(false);
  });
});

describe('building the request', () => {
  it('tidies text and clamps numbers', () => {
    const s = withTopic('  Solid-state\n  batteries   for EVs ', { instructions: '   ', agents: 30, searchesPerAgent: -2 });
    const r = buildResearchRequest(s, opus);
    expect(r.topic).toBe('Solid-state batteries for EVs');
    expect(r.instructions).toBeUndefined();
    expect(r.agents).toBe(12);
    expect(r.searchesPerAgent).toBe(1);
    expect(r.append).toBeUndefined();
  });

  it('uses the effort the research model supports', () => {
    const sonnet46 = getModelInfo('claude-sonnet-4-6');
    expect(effectiveEffort('xhigh', sonnet46)).toBe('high');
    expect(buildResearchRequest(withTopic('Heat pumps', { effort: 'xhigh' }), sonnet46).effort).toBe('high');
    expect(effectiveEffort('xhigh', opus)).toBe('xhigh');
    // Models without an effort setting keep the request's value (it is not sent for them).
    expect(effectiveEffort('max', getModelInfo('claude-haiku-4-5'))).toBe('max');
  });

  it('trims new folder names and links "go deeper" runs to their document', () => {
    const s = withTopic('Heat pumps', { destination: { mode: 'new-folder', parentId: 'f_1', name: '  Energy  ' }, appendToDocId: 'doc_9' });
    const r = buildResearchRequest(s, opus);
    expect(r.destination).toEqual({ mode: 'new-folder', parentId: 'f_1', name: 'Energy' });
    expect(r.append).toEqual({ docId: 'doc_9' });
  });

  it('saves the team as defaults', () => {
    const s = withTopic('x', { agents: 6, destination: { mode: 'folder', folderId: 'f_1' } });
    const d = defaultsFromState(s);
    expect(d.agents).toBe(6);
    expect(d.autoFile).toBe(false);
    expect(defaultsFromState(withTopic('x')).autoFile).toBe(true);
  });
});

describe('carrying on with another model', () => {
  const models = { lead: 'claude-opus-5-6', research: 'claude-sonnet-5-5', writer: 'claude-opus-5-6', utility: 'claude-haiku-5-5' };
  const run = (phase?: JobPhase) => ({ phase, request: { ...buildResearchRequest(withTopic('Heat pumps'), opus), models } });

  it('knows which model a run stopped on', () => {
    expect((['plan', 'research', 'write', 'review', 'finalize'] as const).map((p) => modelInPhase(run(p)))).toEqual([
      'claude-opus-5-6',
      'claude-sonnet-5-5',
      'claude-opus-5-6',
      'claude-opus-5-6',
      'claude-haiku-5-5',
    ]);
    expect(modelInPhase(run())).toBe('claude-opus-5-6');
  });

  it('swaps that model everywhere it is used, and leaves the others alone', () => {
    expect(swapModel(run('plan'), 'claude-opus-5-5')).toEqual({ ...models, lead: 'claude-opus-5-5', writer: 'claude-opus-5-5' });
    expect(swapModel(run('research'), 'claude-opus-5-5')).toEqual({ ...models, research: 'claude-opus-5-5' });
  });
});

describe('composer reducer', () => {
  it('sets every role at once', () => {
    const s = composerReducer(stateFromDefaults(defaults()), { type: 'model', role: 'all', value: 'claude-sonnet-5-5' });
    expect(Object.values(s.models)).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5']);
    const one = composerReducer(s, { type: 'model', role: 'writer', value: 'claude-opus-5-5' });
    expect(one.models.writer).toBe('claude-opus-5-5');
    expect(one.models.research).toBe('claude-sonnet-5-5');
  });

  it('marks tuned values and resets to defaults without losing the topic', () => {
    let s = withTopic('Heat pumps', { instructions: 'UK only', appendToDocId: 'doc_1' });
    s = composerReducer(s, { type: 'searches', value: 15 });
    s = composerReducer(s, { type: 'factCheck', value: true });
    expect(s.custom).toEqual({ agents: false, searches: true, factCheck: true });
    const reset = composerReducer(s, { type: 'reset', defaults: defaults() });
    expect(reset.searchesPerAgent).toBe(6);
    expect(reset.custom.searches).toBe(false);
    expect([reset.topic, reset.instructions, reset.appendToDocId]).toEqual(['Heat pumps', 'UK only', 'doc_1']);
  });
});
