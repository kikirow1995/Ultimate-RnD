/**
 * Drag and drop between library views (cards, breadcrumbs, the sidebar tree).
 * The payload is also kept here while a drag is in flight, because browsers hide
 * dataTransfer contents during dragover and drop targets need to validate early.
 */
import { ROOT_ID, type Folder, type ID } from '@/types';
import { descendantsOf } from './tree';

export const DRAG_MIME = 'application/x-urnd-items';

export interface DragPayload {
  docIds: ID[];
  folderIds: ID[];
  /** Current folder of each dragged document (parallel to docIds), to spot no-op drops. */
  docFolderIds?: ID[];
}

let current: DragPayload | null = null;

export const setCurrentDrag = (p: DragPayload | null): void => {
  current = p;
};
export const getCurrentDrag = (): DragPayload | null => current;

export function encodePayload(p: DragPayload): string {
  return JSON.stringify(p);
}

const strings = (v: unknown): ID[] => (Array.isArray(v) ? v.filter((x): x is ID => typeof x === 'string') : []);

export function decodePayload(raw: string | undefined | null): DragPayload | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const docIds = strings(v.docIds);
    const folderIds = strings(v.folderIds);
    const docFolderIds = strings(v.docFolderIds);
    if (!docIds.length && !folderIds.length) return null;
    return docFolderIds.length === docIds.length ? { docIds, folderIds, docFolderIds } : { docIds, folderIds };
  } catch {
    return null;
  }
}

export type DropVerdict = 'ok' | 'same' | 'invalid';

export interface DropContext {
  /** Live folders (with parentId). */
  byId: ReadonlyMap<ID, Pick<Folder, 'id' | 'parentId'>>;
  /** Children by parent id, for descendant checks. */
  children: ReadonlyMap<ID, Folder[]>;
}

/**
 * Can `payload` be dropped into `targetId`?
 * - invalid: a folder would move into itself or one of its descendants (or the target is gone);
 * - same: everything is already there, nothing would change;
 * - ok: at least one item would move.
 */
export function dropVerdict(payload: DragPayload, targetId: ID, ctx: DropContext): DropVerdict {
  if (targetId !== ROOT_ID && !ctx.byId.has(targetId)) return 'invalid';
  for (const fid of payload.folderIds) {
    if (fid === targetId) return 'invalid';
    if (targetId !== ROOT_ID && descendantsOf(fid, ctx.children).has(targetId)) return 'invalid';
  }
  const docsMove = payload.docIds.some((_, i) => (payload.docFolderIds?.[i] ?? '') !== targetId);
  const foldersMove = payload.folderIds.some((id) => (ctx.byId.get(id)?.parentId ?? ROOT_ID) !== targetId);
  return docsMove || foldersMove ? 'ok' : 'same';
}

/** True when the drag carries files from the operating system (not an in-app drag). */
export function isFileDrag(dt: DataTransfer | null): boolean {
  if (!dt || current) return false;
  return Array.from(dt.types ?? []).includes('Files');
}
