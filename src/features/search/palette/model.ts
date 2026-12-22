/**
 * What the palette lists for a query, as groups of selectable rows, plus the keyboard
 * rules (default selection, Tab between groups). Pure so it can be tested.
 */
import type { DocSummary } from '@/types';
import type { MatchMode, SearchHit } from '../core/engine';
import { matchActions, type PaletteAction } from '../actions';
import type { TextRange } from '../core/snippet';
import { kindOrder } from '../order';

export type PaletteItem =
  | { key: string; type: 'research'; query: string }
  | { key: string; type: 'hit'; hit: SearchHit }
  | { key: string; type: 'recent'; doc: DocSummary; path?: string }
  | { key: string; type: 'action'; action: PaletteAction; ranges?: TextRange[] };

export interface PaletteGroup {
  id: string;
  /** Visible heading (none for the research row). */
  label?: string;
  items: PaletteItem[];
}

export const PALETTE_LIMITS = { doc: 6, folder: 4, tag: 4, recent: 5, actions: 4 } as const;

export interface PaletteInput {
  query: string;
  hits: SearchHit[];
  recent: { doc: DocSummary; path?: string }[];
  actions: PaletteAction[];
}

const HIT_GROUPS = {
  doc: { id: 'docs', label: 'Documents', limit: PALETTE_LIMITS.doc },
  folder: { id: 'folders', label: 'Folders', limit: PALETTE_LIMITS.folder },
  tag: { id: 'tags', label: 'Tags', limit: PALETTE_LIMITS.tag },
} as const;

const hitGroup = (hits: SearchHit[], kind: SearchHit['kind']): PaletteGroup => ({
  id: HIT_GROUPS[kind].id,
  label: HIT_GROUPS[kind].label,
  items: hits
    .filter((h) => h.kind === kind)
    .slice(0, HIT_GROUPS[kind].limit)
    .map((hit): PaletteItem => ({ key: `${kind}:${hit.id}`, type: 'hit', hit })),
});

const actionItem = (action: PaletteAction, ranges?: TextRange[]): PaletteItem => ({ key: `action:${action.id}`, type: 'action', action, ranges });

export function buildPaletteGroups({ query, hits, recent, actions }: PaletteInput): PaletteGroup[] {
  const q = query.trim();
  if (!q) {
    const visible = actions.filter((a) => !a.searchOnly);
    return [
      { id: 'create', label: 'Quick actions', items: visible.filter((a) => a.section === 'create').map((a) => actionItem(a)) },
      {
        id: 'recent',
        label: 'Recent documents',
        items: recent.slice(0, PALETTE_LIMITS.recent).map(({ doc, path }): PaletteItem => ({ key: `recent:${doc.id}`, type: 'recent', doc, path })),
      },
      { id: 'go', label: 'Go to', items: visible.filter((a) => a.section === 'go').map((a) => actionItem(a)) },
      { id: 'app', label: 'App', items: visible.filter((a) => a.section === 'app').map((a) => actionItem(a)) },
    ].filter((g) => g.items.length);
  }
  const research: PaletteGroup = { id: 'research', items: [{ key: 'research', type: 'research', query: q }] };
  return [
    research,
    ...kindOrder(hits, q).map((kind) => hitGroup(hits, kind)),
    {
      id: 'actions',
      label: 'Actions',
      items: matchActions(q, actions, PALETTE_LIMITS.actions).map((m) => actionItem(m.action, m.ranges)),
    },
  ].filter((g) => g.items.length);
}

export const flatten = (groups: PaletteGroup[]): PaletteItem[] => groups.flatMap((g) => g.items);

/**
 * The row Enter acts on before the user moves: a command whose name was typed in full,
 * else the best library match when every word matched, otherwise "Research … with Claude"
 * (or the first row of the empty palette).
 */
export function defaultIndex(groups: PaletteGroup[], mode: MatchMode, query = ''): number {
  const items = flatten(groups);
  const typed = query.trim().toLowerCase();
  if (typed) {
    const command = items.findIndex((item) => item.type === 'action' && item.action.label.toLowerCase() === typed);
    if (command >= 0) return command;
  }
  if (items[0]?.type !== 'research') return 0;
  return items.length > 1 && mode !== 'or' ? 1 : 0;
}

/** Index of the first row of the next (or previous) group, wrapping around. */
export function jumpGroup(groups: PaletteGroup[], index: number, dir: 1 | -1): number {
  const starts: number[] = [];
  let at = 0;
  for (const g of groups) {
    starts.push(at);
    at += g.items.length;
  }
  if (!starts.length) return 0;
  let current = 0;
  for (let i = 0; i < starts.length; i++) if (index >= starts[i]) current = i;
  const next = (current + dir + starts.length) % starts.length;
  return starts[next];
}
