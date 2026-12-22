/**
 * What an organisation request covers: which documents Claude may move, which folders it may
 * rename, move or remove, and which folders it may file into.
 */
import { ROOT_ID, type Doc, type Folder, type ID } from '@/types';

export interface ScopeRequest {
  /** Folder to organise (ROOT_ID = the whole library). */
  folderId: ID;
  /** Include everything below the folder (default true). */
  deep?: boolean;
  /** "Organise these": only these documents and folders may change. */
  docIds?: ID[];
  folderIds?: ID[];
}

export interface Workspace {
  kind: 'library' | 'folder' | 'selection';
  /** The top of the area being organised: ROOT_ID or the scope folder. */
  rootRef: ID;
  /** Folders that can receive documents, in tree order (the scope folder first). */
  destinations: Folder[];
  /** Folders Claude may rename, move or remove. */
  editable: Set<ID>;
  /** Documents Claude may move, in tree order. */
  docs: Doc[];
  /** Plain-English description of the scope, e.g. 'the folder "Work" and everything in it'. */
  label: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Folders below `rootRef` in depth-first, name order (not including `rootRef`). */
function treeOrder(rootRef: ID, folders: Folder[]): Folder[] {
  const byParent = new Map<ID, Folder[]>();
  const ids = new Set(folders.map((f) => f.id));
  for (const f of folders) {
    const parent = ids.has(f.parentId) ? f.parentId : ROOT_ID;
    byParent.set(parent, [...(byParent.get(parent) ?? []), f]);
  }
  const out: Folder[] = [];
  const seen = new Set<ID>([rootRef]);
  const walk = (id: ID) => {
    for (const child of [...(byParent.get(id) ?? [])].sort((a, b) => collator.compare(a.name, b.name))) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push(child);
      walk(child.id);
    }
  };
  walk(rootRef);
  return out;
}

/** Build the workspace for a request. Returns null when the scope folder no longer exists. */
export function buildWorkspace(scope: ScopeRequest, allFolders: Folder[], allDocs: Doc[]): Workspace | null {
  const folders = allFolders.filter((f) => !f.deletedAt);
  const docs = allDocs.filter((d) => !d.deletedAt);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const folderOf = (d: Doc) => (byId.has(d.folderId) ? d.folderId : ROOT_ID);
  const docsIn = (order: ID[], keep: (d: Doc) => boolean) => {
    const rank = new Map(order.map((id, i) => [id, i]));
    return docs
      .filter(keep)
      .sort((a, b) => (rank.get(folderOf(a)) ?? -1) - (rank.get(folderOf(b)) ?? -1) || collator.compare(a.title, b.title));
  };

  if (scope.docIds?.length || scope.folderIds?.length) {
    const all = treeOrder(ROOT_ID, folders);
    const docIds = new Set(scope.docIds ?? []);
    const editable = new Set((scope.folderIds ?? []).filter((id) => byId.has(id)));
    const picked = docsIn([ROOT_ID, ...all.map((f) => f.id)], (d) => docIds.has(d.id));
    const parts = [picked.length && `${picked.length} selected document${picked.length === 1 ? '' : 's'}`, editable.size && `${editable.size} selected folder${editable.size === 1 ? '' : 's'}`];
    return { kind: 'selection', rootRef: ROOT_ID, destinations: all, editable, docs: picked, label: parts.filter(Boolean).join(' and ') || 'the selection' };
  }

  const deep = scope.deep !== false;
  const rootRef = scope.folderId === ROOT_ID ? ROOT_ID : scope.folderId;
  const top = rootRef === ROOT_ID ? undefined : byId.get(rootRef);
  if (rootRef !== ROOT_ID && !top) return null;
  const below = treeOrder(rootRef, folders);
  const inside = new Set(below.map((f) => f.id));
  const editable = new Set(deep ? inside : below.filter((f) => (byId.has(f.parentId) ? f.parentId : ROOT_ID) === rootRef).map((f) => f.id));
  const order = [rootRef, ...below.map((f) => f.id)];
  const movable = docsIn(order, (d) => (deep ? folderOf(d) === rootRef || inside.has(folderOf(d)) : folderOf(d) === rootRef));
  const name = top ? `the folder “${top.name}”` : 'the whole library';
  const label = deep ? (top ? `${name} and everything in it` : name) : `only what is directly in ${top ? name : 'the library'}`;
  return { kind: top ? 'folder' : 'library', rootRef, destinations: top ? [top, ...below] : below, editable, docs: movable, label };
}
