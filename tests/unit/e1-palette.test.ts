import { beforeEach, describe, expect, it } from 'vitest';
import type { SearchHit } from '@/features/search/core/engine';
import { matchActions, paletteActions } from '@/features/search/actions';
import { kindOrder } from '@/features/search/order';
import { buildPaletteGroups, defaultIndex, flatten, jumpGroup, PALETTE_LIMITS } from '@/features/search/palette/model';
import { addRecentSearch, clearRecentSearches, MAX_RECENT_SEARCHES, removeRecentSearch, withRecent } from '@/features/search/recent';
import type { Doc } from '@/types';

const actions = paletteActions({ theme: 'dark', installed: false });

const hit = (kind: SearchHit['kind'], id: string, title: string): SearchHit => ({ kind, id, title, score: 1 });

const doc = (id: string, title: string): Doc => ({
  id,
  folderId: 'root',
  title,
  tags: [],
  content: '',
  sources: [],
  status: 'ready',
  kind: 'note',
  createdAt: 1,
  updatedAt: 1,
});

describe('palette groups', () => {
  it('shows quick actions, recent documents, places and app commands when empty', () => {
    const groups = buildPaletteGroups({ query: '  ', hits: [], recent: [{ doc: doc('a', 'Alpha') }], actions });
    expect(groups.map((g) => g.id)).toEqual(['create', 'recent', 'go', 'app']);
    const labels = flatten(groups).map((i) => (i.type === 'action' ? i.action.label : i.type === 'recent' ? i.doc.title : ''));
    expect(labels).toContain('New research');
    expect(labels).toContain('Alpha');
    // Search-only commands stay out of the short empty list.
    expect(labels).not.toContain('Usage and costs');
  });

  it('leaves out empty groups', () => {
    const groups = buildPaletteGroups({ query: '', hits: [], recent: [], actions });
    expect(groups.map((g) => g.id)).toEqual(['create', 'go', 'app']);
  });

  it('puts "Research …" first, then library matches and matching commands', () => {
    const hits = [hit('doc', 'd1', 'Trash talk'), hit('tag', 'trash', 'trash')];
    const groups = buildPaletteGroups({ query: 'trash', hits, recent: [], actions });
    expect(groups[0]).toMatchObject({ id: 'research', items: [{ type: 'research', query: 'trash' }] });
    expect(groups.map((g) => g.id)).toEqual(['research', 'tags', 'docs', 'actions']);
    const go = groups.find((g) => g.id === 'actions')?.items[0];
    expect(go?.type === 'action' && go.action.id).toBe('go-trash');
  });

  it('caps each kind of result', () => {
    const hits = Array.from({ length: 12 }, (_, i) => hit('doc', `d${i}`, `Doc ${i}`));
    const groups = buildPaletteGroups({ query: 'doc', hits, recent: [], actions });
    expect(groups.find((g) => g.id === 'docs')?.items).toHaveLength(PALETTE_LIMITS.doc);
  });

  it('selects the best match when every word matched, otherwise the research row', () => {
    const groups = buildPaletteGroups({ query: 'sleep', hits: [hit('doc', 'd', 'Sleep')], recent: [], actions });
    expect(defaultIndex(groups, 'and')).toBe(1);
    expect(defaultIndex(groups, 'or')).toBe(0);
    const nothing = buildPaletteGroups({ query: 'zebra crossing', hits: [], recent: [], actions });
    expect(defaultIndex(nothing, 'none')).toBe(0);
    const empty = buildPaletteGroups({ query: '', hits: [], recent: [], actions });
    expect(defaultIndex(empty, 'none')).toBe(0);
  });

  it('jumps between groups with Tab, wrapping around', () => {
    const groups = buildPaletteGroups({ query: '', hits: [], recent: [{ doc: doc('a', 'A') }, { doc: doc('b', 'B') }], actions });
    const starts = [0, groups[0].items.length, groups[0].items.length + 2];
    expect(jumpGroup(groups, 0, 1)).toBe(starts[1]);
    expect(jumpGroup(groups, starts[1] + 1, 1)).toBe(starts[2]);
    expect(jumpGroup(groups, 0, -1)).toBe(flatten(groups).length - groups[groups.length - 1].items.length);
    expect(jumpGroup([], 3, 1)).toBe(0);
  });
});

describe('result group order', () => {
  it('keeps documents first unless a folder or tag is named exactly what was typed', () => {
    const hits = [hit('doc', 'd', 'Working from home'), hit('folder', 'f', 'Work'), hit('tag', 't', 'workshop')];
    expect(kindOrder(hits, 'work')).toEqual(['folder', 'doc', 'tag']);
    expect(kindOrder(hits, 'wor')).toEqual(['doc', 'folder', 'tag']);
    expect(kindOrder([hit('tag', 't', 'Café')], 'cafe')).toEqual(['tag', 'doc', 'folder']);
  });
});

describe('matching commands', () => {
  const ids = (q: string) => matchActions(q, actions).map((m) => m.action.id);

  it('matches label word starts and keywords', () => {
    expect(ids('imp')[0]).toBe('import');
    expect(ids('theme')).toContain('theme');
    expect(ids('favorites')).toContain('go-favorites');
    expect(ids('budget')).toEqual(['go-usage']);
    expect(ids('api key')[0]).toBe('go-account');
  });

  it('needs every word to match', () => {
    expect(ids('trash kittens')).toEqual([]);
    expect(ids('')).toEqual([]);
  });

  it('marks the typed part of the label', () => {
    const [m] = matchActions('org lib', actions);
    expect(m.action.label).toBe('Organise library');
    expect(m.ranges.map(([a, b]) => m.action.label.slice(a, b))).toEqual(['Org', 'lib']);
  });

  it('offers installing only when not installed', () => {
    expect(actions.some((a) => a.id === 'install')).toBe(true);
    expect(paletteActions({ theme: 'light', installed: true }).some((a) => a.id === 'install')).toBe(false);
    expect(paletteActions({ theme: 'light', installed: true }).find((a) => a.id === 'theme')?.label).toBe('Switch to dark theme');
  });
});

describe('recent searches', () => {
  beforeEach(() => clearRecentSearches());

  it('keeps the newest first without case-insensitive duplicates', () => {
    expect(withRecent(['Heat pumps', 'sleep'], 'heat  PUMPS ')).toEqual(['heat PUMPS', 'sleep']);
    expect(withRecent(['a'], 'x')).toEqual(['a']);
    const many = Array.from({ length: 20 }, (_, i) => `query ${i}`).reduce<string[]>((list, q) => withRecent(list, q), []);
    expect(many).toHaveLength(MAX_RECENT_SEARCHES);
    expect(many[0]).toBe('query 19');
  });

  it('remembers searches on this device', () => {
    addRecentSearch('solar panels');
    addRecentSearch('heat pumps');
    expect(JSON.parse(localStorage.getItem('urnd-recent-searches') ?? '[]')).toEqual(['heat pumps', 'solar panels']);
    removeRecentSearch('heat pumps');
    expect(JSON.parse(localStorage.getItem('urnd-recent-searches') ?? '[]')).toEqual(['solar panels']);
    clearRecentSearches();
    expect(localStorage.getItem('urnd-recent-searches')).toBeNull();
  });
});
