/** Templates the user saves, one-tap teams, and starting again from a document. */
import { beforeEach, describe, expect, it } from 'vitest';
import { pickBackupSettings, sanitizeSettings } from '@/features/data/backupFormat';
import { composerReducer } from '@/features/research/composer/useComposer';
import { buildResearchRequest, matchesTemplate, prefillFromDoc, stateFromDefaults, templateFromState, type ComposerState } from '@/features/research/lib/request';
import { templateSummary } from '@/features/research/lib/summary';
import { getModelInfo } from '@/lib/models';
import { addTemplates, deleteTemplate, renameTemplate, saveTemplate } from '@/lib/savedTemplates';
import { TEAM_PRESETS, presetForModels } from '@/lib/teamPresets';
import { DEFAULT_SETTINGS, getSettings, sanitizePersistedSettings, sanitizeTemplates } from '@/stores/settings';
import type { Doc, SavedTemplate } from '@/types';

const names = () => getSettings().templates.map((t) => t.name);

/** A composer set up by hand: comparison, deep dive with 8 agents, own instructions and folder. */
function tuned(): ComposerState {
  let s = stateFromDefaults(DEFAULT_SETTINGS.defaults);
  s = composerReducer(s, { type: 'patch', patch: { topic: 'Acme Ltd', instructions: ' Focus on the UK. ', templateId: 'compare', destination: { mode: 'folder', folderId: 'f1' } } });
  s = composerReducer(s, { type: 'depth', value: 'deep' });
  s = composerReducer(s, { type: 'agents', value: 8 });
  return composerReducer(s, { type: 'model', role: 'writer', value: 'claude-fable-5-2' });
}

beforeEach(() => getSettings().reset());

describe('saved templates', () => {
  it('bring back everything but the topic', () => {
    const { template } = saveTemplate(templateFromState(tuned(), 'Supplier check'));
    const fresh = { ...stateFromDefaults(DEFAULT_SETTINGS.defaults), topic: 'Beta plc' };
    expect(matchesTemplate(fresh, template)).toBe(false);
    const applied = composerReducer(fresh, { type: 'template', template });
    expect(applied).toEqual({ ...tuned(), topic: 'Beta plc', instructions: 'Focus on the UK.' });
    expect(matchesTemplate(applied, template)).toBe(true);
    expect(matchesTemplate({ ...applied, agents: 7 }, template)).toBe(false);
    expect(buildResearchRequest(applied, getModelInfo('claude-opus-5-6'))).toMatchObject({ topic: 'Beta plc', agents: 8, depth: 'deep', destination: { mode: 'folder', folderId: 'f1' } });
    expect(templateSummary(template)).toBe('Deep dive · 8 agents · Opus 5.6');
  });

  it('keep a follow-up a follow-up, and can be undone without losing the topic', () => {
    const { template } = saveTemplate(templateFromState(tuned(), 'Supplier check'));
    const before = { ...stateFromDefaults(DEFAULT_SETTINGS.defaults), appendToDocId: 'd1', instructions: 'Mine' };
    const after = composerReducer(before, { type: 'template', template });
    expect(after.appendToDocId).toBe('d1');
    expect(composerReducer({ ...after, topic: 'Typed since' }, { type: 'restore', state: before })).toEqual({ ...before, topic: 'Typed since' });
  });

  it('are changed by saving under the same name, renamed, and deleted with a way back', () => {
    const first = saveTemplate(templateFromState(tuned(), 'Supplier check'));
    saveTemplate(templateFromState(tuned(), 'Market scan'));
    const again = saveTemplate(templateFromState({ ...tuned(), agents: 3 }, ' supplier CHECK '));
    expect(again).toMatchObject({ replaced: true, template: { id: first.template.id, team: { agents: 3 } } });
    expect(names()).toEqual(['Market scan', 'supplier CHECK']);
    expect(renameTemplate(first.template.id, 'market scan')).toBe(false);
    expect(renameTemplate(first.template.id, 'Suppliers')).toBe(true);
    const undo = deleteTemplate(getSettings().templates[0].id);
    expect(names()).toEqual(['Suppliers']);
    undo();
    undo();
    expect(names()).toEqual(['Market scan', 'Suppliers']);
  });

  it('survive a backup, and a merge only adds the ones that are missing', () => {
    const { template } = saveTemplate(templateFromState(tuned(), 'Supplier check'));
    const backup = sanitizeSettings(JSON.parse(JSON.stringify(pickBackupSettings(getSettings()))));
    expect(backup.templates).toEqual([template]);
    saveTemplate(templateFromState({ ...tuned(), agents: 2 }, 'Supplier check'));
    addTemplates([...backup.templates!, { ...template, id: 'other', name: 'From my phone' }]);
    expect(getSettings().templates.map((t) => [t.name, t.team.agents])).toEqual([
      ['Supplier check', 2],
      ['From my phone', 8],
    ]);
  });

  it('are repaired or dropped when what was stored is damaged', () => {
    const { template } = saveTemplate(templateFromState(tuned(), 'Good'));
    const raw = [template, { ...template, id: 'x', name: '' }, { ...template }, null, 'text', { id: 'y', name: 'Bare', team: { agents: 99, models: { lead: 7 } }, destination: { mode: 'new-folder' } }];
    const clean = sanitizeTemplates(raw);
    expect(clean.map((t) => t.id)).toEqual([template.id, 'y']);
    expect(clean[0]).toEqual(template);
    expect(clean[1]).toEqual({
      id: 'y',
      name: 'Bare',
      templateId: 'auto',
      instructions: '',
      depth: 'standard',
      team: { agents: 12, models: DEFAULT_SETTINGS.defaults.models, effort: 'high', webSearch: true, webFetch: true, searchesPerAgent: 6, factCheck: false },
      destination: { mode: 'auto' },
    } satisfies SavedTemplate);
    expect(sanitizePersistedSettings({ templates: 'nonsense' }).templates).toEqual([]);
  });
});

describe('one-tap teams', () => {
  it('give every role the model, and are recognised again', () => {
    for (const p of TEAM_PRESETS) {
      const s = composerReducer(tuned(), { type: 'model', role: 'all', value: p.model });
      expect(Object.values(s.models)).toEqual([p.model, p.model, p.model, p.model]);
      expect(presetForModels(s.models)).toBe(p.id);
    }
    expect(presetForModels(tuned().models)).toBeNull();
  });
});

describe('new research like a document', () => {
  it('starts from how it was made, in the same folder', () => {
    const doc = {
      title: 'Heat pumps in 2026',
      folderId: 'f9',
      meta: { topic: 'Heat pumps', instructions: 'For a beginner', templateId: 'market', depth: 'deep', agents: 8, effort: 'max', webSearch: true, models: tuned().models },
    } as Pick<Doc, 'folderId' | 'meta' | 'title'>;
    expect(prefillFromDoc(doc, DEFAULT_SETTINGS.defaults)).toEqual({
      topic: 'Heat pumps',
      instructions: 'For a beginner',
      templateId: 'market',
      depth: 'deep',
      destination: { mode: 'folder', folderId: 'f9' },
      team: { agents: 8, models: tuned().models, effort: 'max', webSearch: true, webFetch: true, searchesPerAgent: 10, factCheck: true },
    });
  });

  it('falls back to the defaults for what an older document doesn’t say', () => {
    const { topic, depth, team } = prefillFromDoc({ title: 'Old one', folderId: 'root' }, DEFAULT_SETTINGS.defaults);
    expect({ topic, depth, agents: team?.agents, models: team?.models }).toEqual({ topic: 'Old one', depth: 'standard', agents: 4, models: DEFAULT_SETTINGS.defaults.models });
  });
});
