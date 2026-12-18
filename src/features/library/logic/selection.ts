/**
 * Multi-select helpers. Items are addressed by keys ("d:<id>" for documents, "f:<id>" for
 * folders) so one ordered list can hold both kinds.
 */
import type { ID } from '@/types';

export type ItemKey = `d:${string}` | `f:${string}`;

export const docKey = (id: ID): ItemKey => `d:${id}`;
export const folderKey = (id: ID): ItemKey => `f:${id}`;

export function parseKey(key: string): { kind: 'doc' | 'folder'; id: ID } {
  return { kind: key.startsWith('f:') ? 'folder' : 'doc', id: key.slice(2) };
}

/** Split keys into document and folder ids (order preserved). */
export function splitKeys(keys: Iterable<string>): { docIds: ID[]; folderIds: ID[] } {
  const docIds: ID[] = [];
  const folderIds: ID[] = [];
  for (const k of keys) {
    const { kind, id } = parseKey(k);
    (kind === 'doc' ? docIds : folderIds).push(id);
  }
  return { docIds, folderIds };
}

/** Inclusive slice of `order` between `anchor` and `target` (in either direction). */
export function rangeBetween(order: readonly string[], anchor: string | null, target: string): string[] {
  const end = order.indexOf(target);
  if (end === -1) return [];
  const start = anchor ? order.indexOf(anchor) : -1;
  if (start === -1) return [target];
  const [lo, hi] = start <= end ? [start, end] : [end, start];
  return order.slice(lo, hi + 1);
}

/**
 * The selection after a click on `key`.
 * - plain/toggle click: flips `key`;
 * - shift-click: adds the whole range from the anchor (Finder-style), keeping the rest.
 * Returns the new set and the new anchor.
 */
export function applySelectionClick(
  selected: ReadonlySet<string>,
  order: readonly string[],
  anchor: string | null,
  key: string,
  opts: { range?: boolean; value?: boolean } = {},
): { selected: Set<string>; anchor: string } {
  const next = new Set(selected);
  if (opts.range && anchor && order.includes(anchor)) {
    for (const k of rangeBetween(order, anchor, key)) next.add(k);
    return { selected: next, anchor };
  }
  const value = opts.value ?? !next.has(key);
  if (value) next.add(key);
  else next.delete(key);
  return { selected: next, anchor: key };
}

/** Drop keys that are no longer visible (deleted, moved away, filtered out). */
export function pruneSelection(selected: ReadonlySet<string>, order: readonly string[]): Set<string> {
  const visible = new Set(order);
  const next = new Set<string>();
  for (const k of selected) if (visible.has(k)) next.add(k);
  return next.size === selected.size ? (selected as Set<string>) : next;
}

/** "3 documents", "1 folder", "2 folders and 5 documents". */
export function describeItems(docCount: number, folderCount: number): string {
  const docs = `${docCount} ${docCount === 1 ? 'document' : 'documents'}`;
  const folders = `${folderCount} ${folderCount === 1 ? 'folder' : 'folders'}`;
  if (docCount && folderCount) return `${folders} and ${docs}`;
  return folderCount ? folders : docs;
}

/** "3 items" / "1 item". */
export const itemsLabel = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;
