/**
 * App shell logic found while testing daily use: damaged saved settings, per-route
 * titles, the remembered sidebar and the full shortcut list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, sanitizePersistedSettings } from '@/stores/settings';
import { APP_NAME, documentTitle, pageTitle, routeItem } from '@/app/title';
import { decodeParam, paths } from '@/app/paths';
import type { SearchHit } from '@/features/search/core/engine';
import { paletteActions } from '@/features/search/actions';
import { buildPaletteGroups, defaultIndex, flatten } from '@/features/search/palette/model';

describe('sanitizePersistedSettings', () => {
  it('keeps well-formed values', () => {
    const saved = {
      ...DEFAULT_SETTINGS,
      onboarded: true,
      theme: 'light',
      accent: 'mint',
      maxParallel: 6,
      monthlyBudgetUsd: 25,
      defaults: { ...DEFAULT_SETTINGS.defaults, agents: 8, effort: 'max', depth: 'deep', models: { ...DEFAULT_SETTINGS.defaults.models, writer: 'claude-fable-5-2' } },
      liveModels: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }],
      liveModelsAt: 1_700_000_000_000,
    };
    expect(sanitizePersistedSettings(saved)).toEqual(saved);
  });

  it('drops values of the wrong type or outside the allowed set, one by one', () => {
    const out = sanitizePersistedSettings({
      onboarded: true,
      theme: 42,
      accent: 'neon',
      readingSize: 'huge',
      readingFont: null,
      reduceMotion: 'yes',
      libraryView: 'grid',
      librarySort: 'random',
      liveModels: null,
      liveModelsAt: 'yesterday',
      monthlyBudgetUsd: -5,
      serverFallbacks: 0,
    });
    expect(out).toEqual({ onboarded: true, libraryView: 'grid' });
  });

  it('clamps numbers into range and rounds them', () => {
    const out = sanitizePersistedSettings({ maxParallel: 99, defaults: { agents: 0, searchesPerAgent: 7.6 } });
    expect(out.maxParallel).toBe(12);
    expect(out.defaults).toMatchObject({ agents: 1, searchesPerAgent: 8 });
    expect(sanitizePersistedSettings({ maxParallel: Number.NaN }).maxParallel).toBeUndefined();
    expect(sanitizePersistedSettings({ maxParallel: '4' }).maxParallel).toBeUndefined();
  });

  it('repairs damaged research defaults without losing the good parts', () => {
    const out = sanitizePersistedSettings({
      defaults: { models: { lead: 'claude-opus-5-5', research: 7, writer: '' }, effort: 'extreme', depth: 'deep', webSearch: 'on', autoFile: false, templateId: 3 },
    });
    expect(out.defaults).toEqual({ models: { lead: 'claude-opus-5-5' }, depth: 'deep', autoFile: false });
  });

  it('ignores damaged containers and keeps only usable live models', () => {
    expect(sanitizePersistedSettings(null)).toEqual({});
    expect(sanitizePersistedSettings('garbage')).toEqual({});
    expect(sanitizePersistedSettings([1, 2])).toEqual({});
    expect(sanitizePersistedSettings({ defaults: 'x' })).toEqual({});
    expect(sanitizePersistedSettings({ liveModels: [{ id: 'claude-opus-5-5' }, null, 'x', { name: 'no id' }, { id: '' }] }).liveModels).toEqual([
      { id: 'claude-opus-5-5' },
    ]);
  });

  it('never lets unknown keys through', () => {
    expect(sanitizePersistedSettings({ apiKey: 'sk-ant-should-not-be-here', theme: 'dark' })).toEqual({ theme: 'dark' });
  });
});

describe('document titles', () => {
  it('names every top-level route', () => {
    expect(documentTitle('/')).toBe(APP_NAME);
    expect(documentTitle('/library')).toBe(`Library · ${APP_NAME}`);
    expect(documentTitle('/activity')).toBe(`Activity · ${APP_NAME}`);
    expect(documentTitle('/search')).toBe(`Search · ${APP_NAME}`);
    expect(documentTitle('/new')).toBe(`New research · ${APP_NAME}`);
    expect(documentTitle('/favorites')).toBe(`Favourites · ${APP_NAME}`);
    expect(documentTitle('/trash')).toBe(`Trash · ${APP_NAME}`);
    expect(documentTitle('/welcome')).toBe(`Welcome · ${APP_NAME}`);
    expect(documentTitle('/settings')).toBe(`Settings · ${APP_NAME}`);
    expect(documentTitle('/settings/usage')).toBe(`Usage & spending · Settings · ${APP_NAME}`);
    expect(documentTitle('/settings/about')).toBe(`About · Settings · ${APP_NAME}`);
  });

  it('uses the item name for documents, folders, runs and tags', () => {
    expect(documentTitle('/doc/d1', { doc: 'Heat pumps' })).toBe(`Heat pumps · ${APP_NAME}`);
    expect(documentTitle('/doc/d1')).toBe(`Document · ${APP_NAME}`);
    expect(documentTitle('/library/f1', { folder: 'Work' })).toBe(`Work · ${APP_NAME}`);
    expect(documentTitle('/job/j1', { job: 'Solid-state batteries' })).toBe(`Solid-state batteries · ${APP_NAME}`);
    expect(documentTitle('/tags/machine%20learning')).toBe(`#machine learning · ${APP_NAME}`);
    expect(documentTitle('/tags/%E0%A4%A')).toBe(`#%E0%A4%A · ${APP_NAME}`);
  });

  it('calls unknown routes "Page not found"', () => {
    for (const loc of ['/nope', '/doc', '/tags', '/library/a/b', '/settings/a/b', '/activity/x']) {
      expect(pageTitle(loc)).toBeNull();
      expect(documentTitle(loc)).toBe(`Page not found · ${APP_NAME}`);
    }
  });

  it('decodes tag params the router has already half-decoded, without throwing', () => {
    // The router applies decodeURI, so "100% renewable" arrives with a bare "%".
    expect(() => decodeParam('100% renewable')).not.toThrow();
    expect(decodeParam('100% renewable')).toBe('100% renewable');
    // decodeURI leaves reserved escapes such as %2F and %23 for us to finish.
    expect(decodeParam('a%2Fb')).toBe('a/b');
    expect(decodeParam('c%23d')).toBe('c#d');
    expect(decodeParam(decodeURI(paths.tag('100% renewable').slice('/tags/'.length)))).toBe('100% renewable');
    expect(documentTitle('/tags/100% renewable')).toBe(`#100% renewable · ${APP_NAME}`);
  });

  it('finds the item a route shows', () => {
    expect(routeItem('/doc/abc')).toEqual({ kind: 'doc', id: 'abc' });
    expect(routeItem('/library/f_1')).toEqual({ kind: 'folder', id: 'f_1' });
    expect(routeItem('/job/j9')).toEqual({ kind: 'job', id: 'j9' });
    expect(routeItem('/library')).toBeNull();
    expect(routeItem('/settings/about')).toBeNull();
  });
});

describe('sidebar collapse', () => {
  afterEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('is remembered on this device', async () => {
    const { useUI } = await import('@/stores/ui');
    expect(useUI.getState().sidebarCollapsed).toBe(false);
    useUI.getState().setSidebarCollapsed(true);
    expect(localStorage.getItem('urnd-sidebar-collapsed')).toBe('1');

    vi.resetModules();
    const fresh = await import('@/stores/ui');
    expect(fresh.useUI.getState().sidebarCollapsed).toBe(true);
    fresh.useUI.getState().setSidebarCollapsed(false);
    expect(localStorage.getItem('urnd-sidebar-collapsed')).toBeNull();
  });
});

describe('About › keyboard shortcuts', () => {
  it('lists the document page shortcuts as well as the global ones', async () => {
    const { shortcutGroups } = await import('@/features/settings/about/AboutSection');
    const all = shortcutGroups().flatMap((g) => g.items.map((i) => i.keys.join('+')));
    for (const key of ['K', '/', 'N', 'Esc', 'A', 'T', 'F', 'E', 'M', 'D']) {
      expect(all.some((k) => k === key || k.endsWith(`+${key}`))).toBe(true);
    }
    const doc = shortcutGroups().find((g) => g.title === 'In a document');
    expect(doc?.items.map((i) => i.keys[0])).toEqual(['A', 'T', 'F', 'E', 'M', 'D', 'Esc']);
  });
});

describe('About › updates', () => {
  const base = { needRefresh: false, supported: true, checking: false, lastChecked: undefined as number | undefined };

  it('offers the waiting version first, whatever else is going on', async () => {
    const { updateStatus } = await import('@/features/settings/about/AboutSection');
    expect(updateStatus({ ...base, needRefresh: true, checking: true }, 'up-to-date')).toEqual({
      text: 'A new version is ready. Reload to start using it.',
      action: 'apply',
    });
  });

  it('has nothing to check without a service worker', async () => {
    const { updateStatus } = await import('@/features/settings/about/AboutSection');
    expect(updateStatus({ ...base, supported: false }, null).action).toBeNull();
  });

  it('reports the result of the last check', async () => {
    const { updateStatus } = await import('@/features/settings/about/AboutSection');
    const now = Date.UTC(2026, 11, 19, 12);
    expect(updateStatus({ ...base, checking: true }, null, now).text).toBe('Checking for a new version…');
    expect(updateStatus(base, 'offline', now).text).toMatch(/offline/);
    expect(updateStatus(base, 'failed', now).text).toMatch(/Couldn’t check/);
    expect(updateStatus({ ...base, lastChecked: now - 10_000 }, 'up-to-date', now).text).toBe(
      'You have the latest version. Checked just now.',
    );
    expect(updateStatus({ ...base, lastChecked: now - 5 * 60_000 }, 'up-to-date', now).text).toBe(
      'You have the latest version. Checked 5m ago.',
    );
    expect(updateStatus(base, null, now)).toEqual({
      text: 'New versions download in the background. You’ll see a message when one is ready.',
      action: 'check',
    });
  });
});

describe('palette default selection', () => {
  const actions = paletteActions({ theme: 'dark', installed: false });
  const docHit = (title: string): SearchHit => ({ kind: 'doc', id: title, title, score: 1 });

  it('runs a command whose name was typed in full, even when documents also match', () => {
    // "new research": some documents mention "research" (not every word matches → 'or').
    const groups = buildPaletteGroups({ query: 'New research', hits: [docHit('Market research')], recent: [], actions });
    const items = flatten(groups);
    const picked = items[defaultIndex(groups, 'or', 'New research')];
    expect(picked.type === 'action' && picked.action.id).toBe('new-research');
    expect(items[defaultIndex(groups, 'and', '  new RESEARCH ')].type).toBe('action');
  });

  it('keeps the research row or the best match for anything else', () => {
    const groups = buildPaletteGroups({ query: 'new research on tides', hits: [docHit('Market research')], recent: [], actions });
    expect(flatten(groups)[defaultIndex(groups, 'or', 'new research on tides')].type).toBe('research');
    const sleep = buildPaletteGroups({ query: 'sleep', hits: [docHit('Sleep')], recent: [], actions });
    expect(flatten(sleep)[defaultIndex(sleep, 'and', 'sleep')].type).toBe('hit');
  });
});
