/**
 * One pass over folders + documents that every library view derives from (counts,
 * children, latest activity, paths). Iterative and cycle-safe, so unlimited nesting and
 * thousands of documents stay fast.
 */
import { PATH_SEPARATOR } from '@/lib/utils';
import { ROOT_ID, type DocSummary, type Folder, type ID } from '@/types';
import { compareNames } from './sort';

export interface FolderStats {
  /** Documents directly inside. */
  docCount: number;
  /** Documents inside, including every subfolder. */
  totalDocs: number;
  /** Direct subfolders. */
  subfolderCount: number;
  /** Latest change to the folder or anything below it. */
  lastActivity: number;
}

export interface LibraryIndex {
  byId: Map<ID, Folder>;
  /** Children by parent id (ROOT_ID for the top level), sorted by name. Orphans count as top level. */
  children: Map<ID, Folder[]>;
  docsByFolder: Map<ID, DocSummary[]>;
  stats: Map<ID, FolderStats>;
  liveFolderIds: Set<ID>;
  /** Latest activity per folder id (for sorting by "updated"). */
  activity: Map<ID, number>;
}

const EMPTY_STATS: FolderStats = { docCount: 0, totalDocs: 0, subfolderCount: 0, lastActivity: 0 };

export function buildLibraryIndex(folders: readonly Folder[], docs: readonly DocSummary[]): LibraryIndex {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const liveFolderIds = new Set(byId.keys());
  const children = new Map<ID, Folder[]>();
  const attach = (parent: ID, f: Folder) => {
    const list = children.get(parent);
    if (list) list.push(f);
    else children.set(parent, [f]);
  };
  for (const f of folders) {
    attach(f.parentId !== ROOT_ID && liveFolderIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : ROOT_ID, f);
  }

  // Folders caught in a parent cycle (corrupted data) can't be reached from the top level:
  // detach one member of each cycle to the top level so nothing disappears.
  const reached = new Set<ID>();
  const reach = (from: ID) => {
    const stack = [from];
    while (stack.length) {
      for (const c of children.get(stack.pop()!) ?? []) {
        if (reached.has(c.id)) continue;
        reached.add(c.id);
        stack.push(c.id);
      }
    }
  };
  reach(ROOT_ID);
  for (const f of folders) {
    if (reached.has(f.id)) continue;
    const siblings = children.get(f.parentId);
    if (siblings) children.set(f.parentId, siblings.filter((s) => s.id !== f.id));
    attach(ROOT_ID, f);
    reached.add(f.id);
    reach(f.id);
  }
  for (const list of children.values()) list.sort((a, b) => compareNames(a.name, b.name));

  const docsByFolder = new Map<ID, DocSummary[]>();
  for (const d of docs) {
    const fid = liveFolderIds.has(d.folderId) ? d.folderId : ROOT_ID;
    const list = docsByFolder.get(fid);
    if (list) list.push(d);
    else docsByFolder.set(fid, [d]);
  }

  // Iterative post-order walk: children are summarised before their parent.
  const stats = new Map<ID, FolderStats>();
  const order: ID[] = [];
  const stack: ID[] = [ROOT_ID];
  while (stack.length) {
    const id = stack.pop()!;
    if (id !== ROOT_ID) order.push(id);
    for (const c of children.get(id) ?? []) stack.push(c.id);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const own = docsByFolder.get(id) ?? [];
    const kids = children.get(id) ?? [];
    let total = own.length;
    let last = byId.get(id)!.updatedAt;
    for (const d of own) if (d.updatedAt > last) last = d.updatedAt;
    for (const k of kids) {
      const s = stats.get(k.id);
      if (!s) continue;
      total += s.totalDocs;
      if (s.lastActivity > last) last = s.lastActivity;
    }
    stats.set(id, { docCount: own.length, totalDocs: total, subfolderCount: kids.length, lastActivity: last });
  }

  const activity = new Map<ID, number>();
  for (const [id, s] of stats) activity.set(id, s.lastActivity);
  return { byId, children, docsByFolder, stats, liveFolderIds, activity };
}

export const statsFor = (index: LibraryIndex, id: ID): FolderStats => index.stats.get(id) ?? EMPTY_STATS;

/** Documents inside each folder including subfolders, from direct counts (cycle-safe). */
export function subtreeTotals(children: ReadonlyMap<ID, Folder[]>, direct: ReadonlyMap<ID, number>): Map<ID, number> {
  const order: ID[] = [];
  const seen = new Set<ID>();
  const stack: ID[] = [ROOT_ID];
  while (stack.length) {
    const id = stack.pop()!;
    for (const c of children.get(id) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      order.push(c.id);
      stack.push(c.id);
    }
  }
  const totals = new Map<ID, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    let t = direct.get(id) ?? 0;
    for (const c of children.get(id) ?? []) t += totals.get(c.id) ?? 0;
    totals.set(id, t);
  }
  return totals;
}

/** Ids of the ancestors of `id` (top level first), not including `id`. */
export function ancestorIds(id: ID, byId: ReadonlyMap<ID, Folder>): ID[] {
  const out: ID[] = [];
  const seen = new Set<ID>([id]);
  let cur = byId.get(id);
  while (cur && cur.parentId !== ROOT_ID && !seen.has(cur.parentId)) {
    seen.add(cur.parentId);
    out.unshift(cur.parentId);
    cur = byId.get(cur.parentId);
  }
  return out;
}

/** Every folder id below `id` (cycle-safe). */
export function descendantsOf(id: ID, children: ReadonlyMap<ID, Folder[]>): Set<ID> {
  const out = new Set<ID>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const c of children.get(cur) ?? []) {
      if (out.has(c.id) || c.id === id) continue;
      out.add(c.id);
      stack.push(c.id);
    }
  }
  return out;
}

/** "Work / Clients / Acme" (or "Library" for the top level). */
export function pathLabel(id: ID, byId: ReadonlyMap<ID, Folder>): string {
  if (id === ROOT_ID || !byId.has(id)) return 'Library';
  return [...ancestorIds(id, byId), id].map((x) => byId.get(x)?.name ?? '').join(PATH_SEPARATOR);
}

/* ───────────── Folder picker rows (move sheet, importer) ───────────── */

export interface TreeRow {
  folder: Folder;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** The folder's name matches the search query. */
  match: boolean;
}

/**
 * Flatten the tree into visible rows. Without a query, children show only under expanded
 * folders. With a query, matching folders are shown with their ancestors (auto-expanded).
 */
export function visibleTreeRows(index: Pick<LibraryIndex, 'children'>, expanded: ReadonlySet<ID>, query = ''): TreeRow[] {
  const q = query.trim().toLowerCase();
  const rows: TreeRow[] = [];
  let keep: Set<ID> | null = null;
  let matches: Set<ID> | null = null;
  if (q) {
    matches = new Set();
    keep = new Set();
    // Walk once to find matches and remember each node's parent chain.
    const parentOf = new Map<ID, ID>();
    const stack: ID[] = [ROOT_ID];
    const seen = new Set<ID>();
    while (stack.length) {
      const pid = stack.pop()!;
      for (const c of index.children.get(pid) ?? []) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        parentOf.set(c.id, pid);
        if (c.name.toLowerCase().includes(q)) matches.add(c.id);
        stack.push(c.id);
      }
    }
    for (const m of matches) {
      let cur: ID | undefined = m;
      while (cur && cur !== ROOT_ID && !keep.has(cur)) {
        keep.add(cur);
        cur = parentOf.get(cur);
      }
    }
  }
  const seen = new Set<ID>();
  const walk = (parentId: ID, depth: number) => {
    for (const f of index.children.get(parentId) ?? []) {
      if (seen.has(f.id)) continue;
      if (keep && !keep.has(f.id)) continue;
      seen.add(f.id);
      const kids = index.children.get(f.id) ?? [];
      const hasChildren = keep ? kids.some((k) => keep!.has(k.id)) : kids.length > 0;
      const isOpen = keep ? hasChildren : expanded.has(f.id) && hasChildren;
      rows.push({ folder: f, depth, hasChildren: kids.length > 0, expanded: isOpen, match: !!matches?.has(f.id) });
      if (isOpen) walk(f.id, depth + 1);
    }
  };
  walk(ROOT_ID, 0);
  return rows;
}

/** Folders as indented options ("Work › Clients"), sorted by path, for simple pickers. */
export function folderOptions(index: Pick<LibraryIndex, 'children'>): { id: ID; label: string; depth: number }[] {
  const out: { id: ID; label: string; depth: number }[] = [];
  const seen = new Set<ID>();
  const walk = (parentId: ID, depth: number, prefix: string) => {
    for (const f of index.children.get(parentId) ?? []) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const label = prefix ? `${prefix}${PATH_SEPARATOR}${f.name}` : f.name;
      out.push({ id: f.id, label, depth });
      walk(f.id, depth + 1, label);
    }
  };
  walk(ROOT_ID, 0, '');
  return out;
}

/**
 * Left indent (px) for a tree row at `depth`. The first `full` levels get the whole step,
 * deeper ones a quarter step, and the indent stops at `max`: folders nested dozens of levels
 * deep still leave room for their names in the sidebar or on a phone. (`aria-level` still
 * tells assistive tech the true depth.)
 */
export function treeIndent(depth: number, step: number, opts: { full?: number; max?: number } = {}): number {
  const full = opts.full ?? 5;
  const max = opts.max ?? step * 6.5;
  const d = Math.max(0, depth);
  const px = Math.min(d, full) * step + Math.max(0, d - full) * (step / 4);
  return Math.round(Math.min(max, px));
}
