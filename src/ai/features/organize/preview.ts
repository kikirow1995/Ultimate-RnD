/** The folder tree an organisation plan produces, for the organiser's review screen. */
import { ROOT_ID, type DocSummary, type Folder, type ID, type OrganizePlan } from '@/types';
import { currentFolder, currentParent, libraryState, normalizeOrganizePlan } from './normalize';

/** A folder tree node in the "after" preview. */
export interface PreviewNode {
  /** Existing folder id or "new:<key>". */
  ref: string;
  name: string;
  emoji?: string;
  isNew: boolean;
  renamed?: boolean;
  moved?: boolean;
  children: PreviewNode[];
  docs: { id: ID; title: string; emoji?: string; moved: boolean }[];
}

export interface PreviewStats {
  newFolders: number;
  movedDocs: number;
  movedFolders: number;
  renamed: number;
  removed: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortTree(node: PreviewNode, seen = new Set<PreviewNode>()): void {
  if (seen.has(node)) return;
  seen.add(node);
  node.children.sort((a, b) => collator.compare(a.name, b.name));
  node.docs.sort((a, b) => collator.compare(a.title, b.title));
  for (const child of node.children) sortTree(child, seen);
}

/** What the whole library would look like after applying the plan (normalised first). */
export function previewOrganizePlan(plan: OrganizePlan, folders: Folder[], docs: DocSummary[]): { root: PreviewNode; stats: PreviewStats } {
  const { plan: p } = normalizeOrganizePlan(plan, folders, docs);
  const lib = libraryState(folders, docs);
  const renames = new Map(p.folderRenames.map((r) => [r.folderId, r]));
  const moves = new Map(p.folderMoves.map((m) => [m.folderId, m.parentRef]));
  const docMoves = new Map(p.docMoves.map((m) => [m.docId, m.folderRef]));
  const removed = new Set(p.deleteEmptyFolderIds);

  const root: PreviewNode = { ref: ROOT_ID, name: 'Library', isNew: false, children: [], docs: [] };
  const nodes = new Map<string, PreviewNode>();
  const parents = new Map<string, string>();
  for (const f of lib.folders) {
    if (removed.has(f.id)) continue;
    const rename = renames.get(f.id);
    const emoji = rename?.emoji ?? f.emoji;
    nodes.set(f.id, {
      ref: f.id,
      name: rename?.name ?? f.name,
      ...(emoji ? { emoji } : {}),
      isNew: false,
      ...(rename ? { renamed: true } : {}),
      ...(moves.has(f.id) ? { moved: true } : {}),
      children: [],
      docs: [],
    });
    parents.set(f.id, moves.get(f.id) ?? currentParent(lib, f.id));
  }
  for (const n of p.newFolders) {
    nodes.set(n.ref, { ref: n.ref, name: n.name, ...(n.emoji ? { emoji: n.emoji } : {}), isNew: true, children: [], docs: [] });
    parents.set(n.ref, n.parentRef);
  }

  // Attach every node under its parent; anything unreachable from the top (broken, cyclic
  // data) is shown at the top level instead of disappearing.
  const kids = new Map<string, string[]>();
  for (const [ref, parent] of parents) {
    const at = nodes.has(parent) ? parent : ROOT_ID;
    kids.set(at, [...(kids.get(at) ?? []), ref]);
  }
  const placed = new Set<string>();
  const attach = (ref: string, into: PreviewNode) => {
    const stack: [string, PreviewNode][] = [[ref, into]];
    while (stack.length) {
      const [cur, parent] = stack.pop()!;
      const node = nodes.get(cur);
      if (!node || placed.has(cur)) continue;
      placed.add(cur);
      parent.children.push(node);
      for (const child of kids.get(cur) ?? []) stack.push([child, node]);
    }
  };
  for (const ref of kids.get(ROOT_ID) ?? []) attach(ref, root);
  for (const ref of nodes.keys()) if (!placed.has(ref)) attach(ref, root);

  for (const d of lib.docs) {
    const target = docMoves.get(d.id);
    const node = nodes.get(target ?? currentFolder(lib, d.id)) ?? root;
    node.docs.push({ id: d.id, title: d.title, ...(d.emoji ? { emoji: d.emoji } : {}), moved: target !== undefined });
  }
  sortTree(root);

  return {
    root,
    stats: {
      newFolders: p.newFolders.length,
      movedDocs: p.docMoves.length,
      movedFolders: p.folderMoves.length,
      renamed: p.folderRenames.length,
      removed: p.deleteEmptyFolderIds.length,
    },
  };
}
