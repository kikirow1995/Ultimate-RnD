/** Helpers for the AI organiser's review screen. */
import { ROOT_ID, type Doc, type FolderColor, type ID, type OrganizePlan } from '@/types';
import type { PreviewNode } from '@/db/organize';
import { truncate } from '@/lib/utils';
import type { LibraryIndex } from './tree';

export interface PlanStats {
  newFolders: number;
  movedDocs: number;
  movedFolders: number;
  renamed: number;
  removed: number;
}

export function planChangeCount(plan: OrganizePlan): number {
  return (
    plan.newFolders.length +
    plan.folderMoves.length +
    plan.folderRenames.length +
    plan.docMoves.length +
    plan.deleteEmptyFolderIds.length
  );
}

/**
 * Keep only the parts of a plan that touch the selected items ("Organise these"), plus the
 * new folders they need (including the new parents of those folders).
 */
export function restrictPlan(plan: OrganizePlan, selection: { docIds: readonly ID[]; folderIds: readonly ID[] }): OrganizePlan {
  const docs = new Set(selection.docIds);
  const folders = new Set(selection.folderIds);
  const docMoves = plan.docMoves.filter((m) => docs.has(m.docId));
  const folderMoves = plan.folderMoves.filter((m) => folders.has(m.folderId));
  const folderRenames = plan.folderRenames.filter((r) => folders.has(r.folderId));
  const byRef = new Map(plan.newFolders.map((n) => [n.ref, n]));
  const needed = new Set<string>();
  const need = (ref: string) => {
    let cur: string | undefined = ref;
    while (cur && byRef.has(cur) && !needed.has(cur)) {
      needed.add(cur);
      cur = byRef.get(cur)?.parentRef;
    }
  };
  for (const m of docMoves) need(m.folderRef);
  for (const m of folderMoves) need(m.parentRef);
  return {
    ...plan,
    newFolders: plan.newFolders.filter((n) => needed.has(n.ref)),
    docMoves,
    folderMoves,
    folderRenames,
    deleteEmptyFolderIds: [],
  };
}

const plural = (n: number, word: string) => `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`;

/** "14 documents moved · 3 new folders · 1 renamed" */
export function describePlanStats(s: PlanStats): string {
  const parts: string[] = [];
  if (s.movedDocs) parts.push(`${plural(s.movedDocs, 'document')} moved`);
  if (s.newFolders) parts.push(`${s.newFolders} new ${s.newFolders === 1 ? 'folder' : 'folders'}`);
  if (s.movedFolders) parts.push(`${plural(s.movedFolders, 'folder')} moved`);
  if (s.renamed) parts.push(`${s.renamed} renamed`);
  if (s.removed) parts.push(`${plural(s.removed, 'empty folder')} removed`);
  return parts.join(' · ') || 'No changes';
}

/** The current structure, in the same shape as the "after" preview, for the before/after toggle. */
export function currentTree(index: LibraryIndex, scopeId: ID): PreviewNode {
  const build = (id: ID, seen: Set<ID>): PreviewNode => {
    const f = id === ROOT_ID ? null : index.byId.get(id);
    const kids = (index.children.get(id) ?? []).filter((c) => !seen.has(c.id));
    const nextSeen = new Set(seen).add(id);
    return {
      ref: id,
      name: f?.name ?? 'Library',
      emoji: f?.emoji,
      isNew: false,
      children: kids.map((c) => build(c.id, nextSeen)),
      docs: (index.docsByFolder.get(id) ?? []).map((d) => ({ id: d.id, title: d.title, emoji: d.emoji, moved: false })),
    };
  };
  return build(scopeId === ROOT_ID || index.byId.has(scopeId) ? scopeId : ROOT_ID, new Set());
}

/** Does this node (or anything under it) change? Drives which branches open by default. */
export function nodeHasChanges(node: PreviewNode): boolean {
  return (
    node.isNew ||
    !!node.renamed ||
    !!node.moved ||
    node.docs.some((d) => d.moved) ||
    node.children.some(nodeHasChanges)
  );
}

/** Refs of nodes to show expanded at first: every branch that contains a change. */
export function initiallyOpen(root: PreviewNode): Set<string> {
  const open = new Set<string>([root.ref]);
  const walk = (n: PreviewNode) => {
    for (const c of n.children) {
      if (nodeHasChanges(c)) {
        open.add(c.ref);
        walk(c);
      }
    }
  };
  walk(root);
  return open;
}

/** Total folders and documents in a preview tree. */
export function treeSize(root: PreviewNode): { folders: number; docs: number } {
  let folders = 0;
  let docs = 0;
  const stack = [root];
  while (stack.length) {
    const n = stack.pop()!;
    docs += n.docs.length;
    folders += n.children.length;
    stack.push(...n.children);
  }
  return { folders, docs };
}

/**
 * Flag what the plan will change on the current tree (for the "Before" view): documents and
 * folders that will move, folders that will be renamed.
 */
export function markPlanned(root: PreviewNode, plan: OrganizePlan): PreviewNode {
  const movingDocs = new Set(plan.docMoves.map((m) => m.docId));
  const movingFolders = new Set(plan.folderMoves.map((m) => m.folderId));
  const renaming = new Set(plan.folderRenames.map((r) => r.folderId));
  const walk = (n: PreviewNode): PreviewNode => ({
    ...n,
    moved: movingFolders.has(n.ref) || undefined,
    renamed: renaming.has(n.ref) || undefined,
    children: n.children.map(walk),
    docs: n.docs.map((d) => ({ ...d, moved: movingDocs.has(d.id) })),
  });
  return walk(root);
}

/** Display name of a plan reference (existing folder, new folder or the top level). */
export function refName(ref: string, plan: OrganizePlan, index: Pick<LibraryIndex, 'byId'>): string {
  if (ref === ROOT_ID) return 'Library';
  const renamed = plan.folderRenames.find((r) => r.folderId === ref);
  if (renamed) return renamed.name;
  return plan.newFolders.find((n) => n.ref === ref)?.name ?? index.byId.get(ref)?.name ?? 'a new folder';
}

/** How much a scope covers: documents and folders inside (or directly inside when not deep). */
export function scopeSize(index: LibraryIndex, folderId: ID, deep: boolean): { docs: number; folders: number } {
  if (!deep) return { docs: index.docsByFolder.get(folderId)?.length ?? 0, folders: index.children.get(folderId)?.length ?? 0 };
  if (folderId === ROOT_ID) {
    let docs = 0;
    for (const list of index.docsByFolder.values()) docs += list.length;
    return { docs, folders: index.byId.size };
  }
  let folders = 0;
  const stack = [folderId];
  const seen = new Set<ID>([folderId]);
  while (stack.length) {
    for (const c of index.children.get(stack.pop()!) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      folders++;
      stack.push(c.id);
    }
  }
  return { docs: index.stats.get(folderId)?.totalDocs ?? 0, folders };
}

export interface FolderHintLookups {
  oldNameOf?: (ref: string) => string | undefined;
  newNameOf?: (ref: string) => string | undefined;
  folderDestinationOf?: (ref: string) => string | undefined;
}

/** Plan tree row note: "was Personal" after a rename; "→ Life" or "→ Personal" before a rename or move. */
export function folderHint(
  node: Pick<PreviewNode, 'ref' | 'name' | 'renamed' | 'moved'>,
  mode: 'before' | 'after',
  look: FolderHintLookups,
): string | undefined {
  if (mode === 'after') {
    const old = node.renamed ? look.oldNameOf?.(node.ref) : undefined;
    return old && old !== node.name ? `was ${truncate(old, 24)}` : undefined;
  }
  const to = node.renamed ? look.newNameOf?.(node.ref) : undefined;
  const into = node.moved ? look.folderDestinationOf?.(node.ref) : undefined;
  if (to && into) return `→ ${truncate(to, 20)} in ${truncate(into, 20)}`;
  if (to) return `→ ${truncate(to, 24)}`;
  if (into) return `→ ${truncate(into, 24)}`;
  return undefined;
}

/* ─────────────── Picking which changes to make ─────────────── */

/**
 * The parent chain of a new folder, nearest first, stopping at existing folders. Guarded
 * against cycles in malformed plans.
 */
function newFolderChain(ref: string, parentOf: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (let cur: string | undefined = ref; cur !== undefined && parentOf.has(cur) && !out.includes(cur); cur = parentOf.get(cur)) out.push(cur);
  return out;
}

/** New folders left out by `skip`: the skipped ones and every new folder inside them. */
export function droppedNewFolders(plan: OrganizePlan, skip: ReadonlySet<string>): Set<string> {
  const parentOf = new Map(plan.newFolders.map((n) => [n.ref, n.parentRef]));
  return new Set(plan.newFolders.filter((n) => newFolderChain(n.ref, parentOf).some((r) => skip.has(r))).map((n) => n.ref));
}

/**
 * The plan without the changes unticked in the review. `skip` holds document ids (don't
 * move), existing folder ids (don't rename or move) and new-folder refs (don't create: nothing
 * goes into it, and new folders inside it go too). Normalise the result before applying it:
 * folders it no longer empties must not be removed.
 */
export function skipPlanItems(plan: OrganizePlan, skip: ReadonlySet<string>): OrganizePlan {
  if (!skip.size) return plan;
  const dropped = droppedNewFolders(plan, skip);
  return {
    ...plan,
    newFolders: plan.newFolders.filter((n) => !dropped.has(n.ref)),
    folderMoves: plan.folderMoves.filter((m) => !skip.has(m.folderId) && !dropped.has(m.parentRef)),
    folderRenames: plan.folderRenames.filter((r) => !skip.has(r.folderId)),
    docMoves: plan.docMoves.filter((m) => !skip.has(m.docId) && !dropped.has(m.folderRef)),
  };
}

export interface PlanChoice {
  /** Document id, existing folder id or new-folder ref (the key used in `skip`). */
  key: string;
  kind: 'folder' | 'doc';
  title: string;
  detail: string;
  emoji?: string;
  color?: FolderColor;
  /** Part of the plan as it stands. */
  on: boolean;
  /** Left out because this skipped new folder is needed for it. */
  blockedBy?: string;
}

export interface PlanChoiceGroup {
  id: 'newFolders' | 'folders' | 'docs';
  title: string;
  items: PlanChoice[];
}

/** Every change in a plan as a row someone can untick, grouped for the review screen. */
export function planChoices(
  plan: OrganizePlan,
  index: Pick<LibraryIndex, 'byId'>,
  docs: ReadonlyMap<ID, Pick<Doc, 'title' | 'emoji'>>,
  skip: ReadonlySet<string>,
): PlanChoiceGroup[] {
  const parentOf = new Map(plan.newFolders.map((n) => [n.ref, n.parentRef]));
  const newName = new Map(plan.newFolders.map((n) => [n.ref, n.name]));
  const name = (ref: string) => truncate(refName(ref, plan, index), 40);
  /** The skipped new folder (at or above `ref`) that something going into `ref` depends on. */
  const blocker = (ref: string): string | undefined => {
    const hit = newFolderChain(ref, parentOf).find((r) => skip.has(r));
    return hit ? newName.get(hit) : undefined;
  };

  const newFolders = plan.newFolders.map((n): PlanChoice => {
    const blockedBy = blocker(n.parentRef);
    return {
      key: n.ref,
      kind: 'folder',
      title: n.name,
      detail: blockedBy ? `Skipped with “${truncate(blockedBy, 40)}”` : `In ${name(n.parentRef)}`,
      emoji: n.emoji,
      color: n.color,
      on: !blockedBy && !skip.has(n.ref),
      blockedBy,
    };
  });

  const renames = new Map(plan.folderRenames.map((r) => [r.folderId, r]));
  const moves = new Map(plan.folderMoves.map((m) => [m.folderId, m]));
  const folders = [...new Set([...renames.keys(), ...moves.keys()])].map((id): PlanChoice => {
    const f = index.byId.get(id);
    const rename = renames.get(id);
    const move = moves.get(id);
    const moveBlocked = move ? blocker(move.parentRef) : undefined;
    const blockedBy = moveBlocked && !rename ? moveBlocked : undefined;
    const parts = [
      rename && f && rename.name !== f.name ? `Renamed from “${truncate(f.name, 40)}”` : rename ? 'New emoji' : '',
      move && !moveBlocked ? `Moves to ${name(move.parentRef)}` : '',
    ].filter(Boolean);
    return {
      key: id,
      kind: 'folder',
      title: rename?.name ?? f?.name ?? 'Folder',
      detail: blockedBy ? `Skipped with “${truncate(blockedBy, 40)}”` : parts.join(' · '),
      emoji: rename?.emoji ?? f?.emoji,
      color: f?.color,
      on: !blockedBy && !skip.has(id),
      blockedBy,
    };
  });

  const docMoves = plan.docMoves.map((m): PlanChoice => {
    const d = docs.get(m.docId);
    const blockedBy = blocker(m.folderRef);
    return {
      key: m.docId,
      kind: 'doc',
      title: d?.title || 'Untitled',
      detail: blockedBy ? `Skipped with “${truncate(blockedBy, 40)}”` : `Moves to ${name(m.folderRef)}`,
      emoji: d?.emoji,
      on: !blockedBy && !skip.has(m.docId),
      blockedBy,
    };
  });

  const groups: PlanChoiceGroup[] = [
    { id: 'newFolders', title: 'New folders', items: newFolders },
    { id: 'folders', title: 'Folders renamed or moved', items: folders },
    { id: 'docs', title: 'Documents moved', items: docMoves },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** Tick or untick every change in a group (rows held back by a skipped new folder stay as they are). */
export function setGroupSkipped(skip: ReadonlySet<string>, group: PlanChoiceGroup, skipped: boolean): Set<string> {
  const next = new Set(skip);
  for (const item of group.items) {
    if (item.blockedBy) continue;
    if (skipped) next.add(item.key);
    else next.delete(item.key);
  }
  return next;
}
