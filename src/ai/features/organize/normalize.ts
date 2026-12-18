/**
 * Organisation plans as pure data. `normalizeOrganizePlan` checks a plan (from Claude, or
 * trimmed by the review screen) against the library and returns one that is safe to apply:
 * every reference exists, no folder ends up inside itself, nothing "moves" to where it
 * already is, no two folders in one place share a name, and only folders that end up empty
 * are removed. The preview and applyOrganizePlan run the same function, so they agree.
 */
import { truncate } from '@/lib/utils';
import { ROOT_ID, type Doc, type Folder, type FolderColor, type ID, type OrganizePlan } from '@/types';

/** Plan references to folders the plan creates start with this. */
export const NEW_REF_PREFIX = 'new:';

export const FOLDER_COLOR_NAMES: readonly FolderColor[] = [
  'slate',
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'violet',
  'pink',
];

const isFolderColor = (c: unknown): c is FolderColor => typeof c === 'string' && (FOLDER_COLOR_NAMES as readonly string[]).includes(c);

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/** The emoji `s` starts with, if any. */
export function leadingEmoji(s: unknown): string | undefined {
  const text = typeof s === 'string' ? s.trim() : '';
  if (!text) return undefined;
  const first =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment
      : [...text][0];
  return first && PICTOGRAPHIC.test(first) ? first : undefined;
}

/** A folder name a person would type: one line, no slashes, at most 60 characters. */
export function cleanFolderName(s: unknown): string {
  return typeof s === 'string' ? truncate(s.replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim(), 60) : '';
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = <T>(v: readonly T[] | undefined | null): readonly T[] => (Array.isArray(v) ? v : []);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ───────────────────────── Library ───────────────────────── */

/** The live (not trashed) part of the library. */
export interface LibraryState {
  folders: Folder[];
  byId: Map<ID, Folder>;
  docs: Doc[];
  docById: Map<ID, Doc>;
}

export function libraryState(folders: Folder[], docs: Doc[]): LibraryState {
  const live = folders.filter((f) => !f.deletedAt && f.id !== ROOT_ID);
  const liveDocs = docs.filter((d) => !d.deletedAt);
  return { folders: live, byId: new Map(live.map((f) => [f.id, f])), docs: liveDocs, docById: new Map(liveDocs.map((d) => [d.id, d])) };
}

/** Where a folder sits now (the top level when its parent is missing). */
export function currentParent(lib: LibraryState, id: ID): ID {
  const parent = lib.byId.get(id)?.parentId;
  return parent && lib.byId.has(parent) ? parent : ROOT_ID;
}

/** Which folder a document is in now (the top level when its folder is missing). */
export function currentFolder(lib: LibraryState, docId: ID): ID {
  const folderId = lib.docById.get(docId)?.folderId;
  return folderId && lib.byId.has(folderId) ? folderId : ROOT_ID;
}

/** Is `ref` the folder `ancestor` or anywhere inside it? Safe on broken (cyclic) data. */
function isWithin(ref: string, ancestor: string, parentOf: (ref: string) => string): boolean {
  const seen = new Set<string>();
  for (let cur = ref; cur !== ROOT_ID && !seen.has(cur); cur = parentOf(cur)) {
    if (cur === ancestor) return true;
    seen.add(cur);
  }
  return false;
}

/* ───────────────────────── Draft ───────────────────────── */

interface NewFolder {
  ref: string;
  name: string;
  emoji?: string;
  color?: FolderColor;
  parentRef: string;
}
interface Rename {
  name: string;
  emoji?: string;
}
interface Move {
  target: string;
  reason?: string;
}

/** The plan's operations after basic validation, before they are checked against each other. */
interface Draft {
  newFolders: NewFolder[];
  renames: Map<ID, Rename>;
  moves: Map<ID, Move>;
  docMoves: Map<ID, Move>;
  deletes: ID[];
}

const withReason = (target: string, reason: unknown): Move => {
  const why = str(reason);
  return why ? { target, reason: why } : { target };
};

function sanitize(plan: OrganizePlan, lib: LibraryState): { draft: Draft; unknown: number } {
  let unknown = 0;
  const newFolders: NewFolder[] = [];
  const refs = new Set<string>();
  for (const raw of list(plan.newFolders)) {
    const ref = str(raw?.ref);
    const name = cleanFolderName(raw?.name);
    if (!ref.startsWith(NEW_REF_PREFIX) || ref === NEW_REF_PREFIX || refs.has(ref) || !name) continue;
    refs.add(ref);
    const emoji = leadingEmoji(raw.emoji);
    newFolders.push({ ref, name, ...(emoji ? { emoji } : {}), ...(isFolderColor(raw.color) ? { color: raw.color } : {}), parentRef: str(raw.parentRef) });
  }
  const isTarget = (ref: string) => ref === ROOT_ID || lib.byId.has(ref) || refs.has(ref);
  // A new folder whose parent is unknown goes to the top level rather than being lost.
  for (const n of newFolders) if (!isTarget(n.parentRef)) n.parentRef = ROOT_ID;

  const renames = new Map<ID, Rename>();
  for (const raw of list(plan.folderRenames)) {
    const id = str(raw?.folderId);
    const folder = lib.byId.get(id);
    if (!folder) {
      unknown++;
      continue;
    }
    if (renames.has(id)) continue;
    const name = cleanFolderName(raw.name) || folder.name;
    const emoji = leadingEmoji(raw.emoji);
    if (name === folder.name && (!emoji || emoji === folder.emoji)) continue;
    renames.set(id, emoji ? { name, emoji } : { name });
  }

  const moves = new Map<ID, Move>();
  for (const raw of list(plan.folderMoves)) {
    const id = str(raw?.folderId);
    const target = str(raw?.parentRef);
    if (!lib.byId.has(id) || !isTarget(target)) unknown++;
    else if (!moves.has(id)) moves.set(id, withReason(target, raw.reason));
  }

  const docMoves = new Map<ID, Move>();
  for (const raw of list(plan.docMoves)) {
    const id = str(raw?.docId);
    const target = str(raw?.folderRef);
    if (!lib.docById.has(id) || !isTarget(target)) unknown++;
    else if (!docMoves.has(id)) docMoves.set(id, withReason(target, raw.reason));
  }

  const deletes: ID[] = [];
  for (const raw of list(plan.deleteEmptyFolderIds)) {
    const id = str(raw);
    if (lib.byId.has(id)) {
      if (!deletes.includes(id)) deletes.push(id);
    } else if (id && id !== ROOT_ID && !refs.has(id)) unknown++;
  }
  return { draft: { newFolders, renames, moves, docMoves, deletes }, unknown };
}

/* ───────────────────────── Resolving ───────────────────────── */

/** Decisions taken to settle name clashes; the plan is re-resolved after each round. */
interface Choices {
  /** New folder ref → the folder it is merged into. */
  redirect: Map<string, string>;
  dropRename: Set<ID>;
  dropMove: Set<ID>;
}

/** The library as the plan would leave it. */
export interface PlanView {
  /** New folders that end up holding something, parents resolved. */
  newFolders: NewFolder[];
  renames: Map<ID, Rename>;
  /** Accepted folder moves (including those of folders that are removed). */
  moves: Map<ID, Move>;
  docMoves: Map<ID, Move>;
  /** Existing folders that end up empty and were asked to be removed (with their empty subfolders). */
  deleted: Set<ID>;
  /** Final parent of an existing folder id or a new folder ref. */
  parentOf: (ref: string) => string;
  cycles: number;
}

function breakNewFolderCycles(folders: NewFolder[]): void {
  const byRef = new Map(folders.map((n) => [n.ref, n]));
  for (const start of folders) {
    const seen = new Set<string>();
    let cur: NewFolder | undefined = start;
    while (cur && !seen.has(cur.ref)) {
      seen.add(cur.ref);
      cur = byRef.get(cur.parentRef);
    }
    if (cur) cur.parentRef = ROOT_ID;
  }
}

/** Documents anywhere inside each folder (a folder's own and its subfolders'). */
function docsInside(lib: LibraryState, parentOf: (ref: string) => string, folderOf: (docId: ID) => string): Map<string, number> {
  const total = new Map<string, number>();
  for (const d of lib.docs) {
    const seen = new Set<string>();
    for (let cur = folderOf(d.id); cur !== ROOT_ID && !seen.has(cur); cur = parentOf(cur)) {
      seen.add(cur);
      total.set(cur, (total.get(cur) ?? 0) + 1);
    }
  }
  return total;
}

/**
 * Requested folders that can go: nothing ends up in them (no documents, no folders the plan
 * creates or moves in, no renamed subfolders). Their untouched, empty subfolders go too.
 */
function removableFolders(requested: ID[], lib: LibraryState, view: Omit<PlanView, 'deleted' | 'cycles'>, allNew: NewFolder[]): Set<ID> {
  const children = new Map<string, string[]>();
  const addChild = (parent: string, child: string) => {
    const kids = children.get(parent);
    if (kids) kids.push(child);
    else children.set(parent, [child]);
  };
  for (const f of lib.folders) addChild(view.parentOf(f.id), f.id);
  for (const n of allNew) addChild(n.parentRef, n.ref);
  const docCount = new Map<string, number>();
  for (const d of lib.docs) {
    const at = view.docMoves.get(d.id)?.target ?? currentFolder(lib, d.id);
    docCount.set(at, (docCount.get(at) ?? 0) + 1);
  }
  const touched = (ref: string) => !lib.byId.has(ref) || view.moves.has(ref) || view.renames.has(ref);

  const out = new Set<ID>();
  for (const id of requested) {
    if (out.has(id)) continue;
    const subtree: string[] = [];
    const stack = [id];
    const seen = new Set<string>();
    while (stack.length) {
      const ref = stack.pop()!;
      if (seen.has(ref)) continue;
      seen.add(ref);
      subtree.push(ref);
      stack.push(...(children.get(ref) ?? []));
    }
    if (subtree.every((ref) => !docCount.get(ref) && (ref === id || !touched(ref)))) for (const ref of subtree) out.add(ref);
  }
  return out;
}

function resolve(draft: Draft, lib: LibraryState, choices: Choices, removeEmptied: ReadonlySet<ID>): PlanView {
  const follow = (ref: string): string => {
    let cur = ref;
    for (let i = 0; i < 10_000 && choices.redirect.has(cur); i++) cur = choices.redirect.get(cur)!;
    return cur;
  };
  const allNew = draft.newFolders.filter((n) => !choices.redirect.has(n.ref)).map((n) => ({ ...n, parentRef: follow(n.parentRef) }));
  breakNewFolderCycles(allNew);
  const newByRef = new Map(allNew.map((n) => [n.ref, n]));

  const renames = new Map([...draft.renames].filter(([id]) => !choices.dropRename.has(id)));
  const moves = new Map<ID, Move>();
  const parentOf = (ref: string): string => newByRef.get(ref)?.parentRef ?? moves.get(ref)?.target ?? currentParent(lib, ref);
  let cycles = 0;
  for (const [id, move] of draft.moves) {
    if (choices.dropMove.has(id)) continue;
    const target = follow(move.target);
    if (target === id || target === currentParent(lib, id)) continue;
    if (isWithin(target, id, parentOf)) cycles++;
    else moves.set(id, { ...move, target });
  }
  const docMoves = new Map<ID, Move>();
  for (const [id, move] of draft.docMoves) {
    const target = follow(move.target);
    if (target !== currentFolder(lib, id)) docMoves.set(id, { ...move, target });
  }

  // Folders that held documents before and none after can be removed too, when asked for.
  const requested = [...draft.deletes];
  if (removeEmptied.size) {
    const before = docsInside(lib, (ref) => currentParent(lib, ref), (id) => currentFolder(lib, id));
    const after = docsInside(lib, parentOf, (id) => docMoves.get(id)?.target ?? currentFolder(lib, id));
    for (const id of removeEmptied) if (before.get(id) && !after.get(id) && !requested.includes(id)) requested.push(id);
  }
  const deleted = removableFolders(requested, lib, { newFolders: allNew, renames, moves, docMoves, parentOf }, allNew);

  // New folders survive only if something ends up in them.
  const filled = new Set<string>();
  const fill = (ref: string) => {
    for (let cur: string | undefined = ref; cur && newByRef.has(cur) && !filled.has(cur); cur = newByRef.get(cur)?.parentRef) filled.add(cur);
  };
  for (const m of docMoves.values()) fill(m.target);
  for (const [id, m] of moves) if (!deleted.has(id)) fill(m.target);

  return { newFolders: allNew.filter((n) => filled.has(n.ref)), renames, moves, docMoves, deleted, parentOf, cycles };
}

/**
 * Settle folders that would share a name in one place. Existing folders the plan leaves alone
 * win, then existing folders the plan changes, then new folders. A new folder that clashes is
 * merged into the winner; a changed existing folder keeps its old name (or place).
 * Returns false when there was nothing to settle.
 */
function settleNameClashes(view: PlanView, lib: LibraryState, choices: Choices): boolean {
  interface Member {
    ref: string;
    rank: 0 | 1 | 2;
    nameChanged: boolean;
  }
  const groups = new Map<string, Member[]>();
  const put = (parent: string, name: string, member: Member) => {
    const key = `${parent}\u0000${name.toLowerCase()}`;
    const members = groups.get(key);
    if (members) members.push(member);
    else groups.set(key, [member]);
  };
  for (const f of lib.folders) {
    if (view.deleted.has(f.id)) continue;
    const rename = view.renames.get(f.id);
    const nameChanged = !!rename && rename.name.toLowerCase() !== f.name.toLowerCase();
    put(view.parentOf(f.id), rename?.name ?? f.name, { ref: f.id, rank: nameChanged || view.moves.has(f.id) ? 1 : 0, nameChanged });
  }
  for (const n of view.newFolders) put(n.parentRef, n.name, { ref: n.ref, rank: 2, nameChanged: false });

  let changed = false;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const [winner, ...rest] = [...members].sort((a, b) => a.rank - b.rank);
    for (const m of rest) {
      if (m.rank === 0) continue; // two folders already shared the name: not the plan's doing
      if (m.rank === 2) choices.redirect.set(m.ref, winner.ref);
      else {
        (m.nameChanged ? choices.dropRename : choices.dropMove).add(m.ref);
        // New folders merged into this one wanted the name and place the winner has.
        for (const [from, to] of choices.redirect) if (to === m.ref) choices.redirect.set(from, winner.ref);
      }
      changed = true;
    }
  }
  return changed;
}

/** New folders ordered so every parent comes before its children. */
function parentsFirst(folders: NewFolder[]): NewFolder[] {
  const refs = new Set(folders.map((n) => n.ref));
  const done = new Set<string>();
  const out: NewFolder[] = [];
  for (let progress = true; progress && out.length < folders.length; ) {
    progress = false;
    for (const n of folders) {
      if (done.has(n.ref) || (refs.has(n.parentRef) && !done.has(n.parentRef))) continue;
      out.push(n);
      done.add(n.ref);
      progress = true;
    }
  }
  return out;
}

/** Validate a plan against the library: see the module comment. Idempotent. */
export function normalizeOrganizePlan(plan: OrganizePlan, folders: Folder[], docs: Doc[]): { plan: OrganizePlan; warnings: string[] } {
  return normalizePlan(plan, folders, docs);
}

/**
 * normalizeOrganizePlan, plus: folders in `removeEmptied` that held documents before the plan
 * and hold none after it are removed as well (when nothing else ends up in them).
 */
export function normalizePlan(
  plan: OrganizePlan,
  folders: Folder[],
  docs: Doc[],
  opts: { removeEmptied?: ReadonlySet<ID> } = {},
): { plan: OrganizePlan; warnings: string[] } {
  const lib = libraryState(folders, docs);
  const { draft, unknown } = sanitize(plan, lib);
  const choices: Choices = { redirect: new Map(), dropRename: new Set(), dropMove: new Set() };
  const removeEmptied = opts.removeEmptied ?? new Set<ID>();
  let view = resolve(draft, lib, choices, removeEmptied);
  const rounds = draft.newFolders.length + draft.renames.size + draft.moves.size + 1;
  for (let i = 0; i < rounds && settleNameClashes(view, lib, choices); i++) view = resolve(draft, lib, choices, removeEmptied);

  const live = (id: ID) => !view.deleted.has(id);
  const out: OrganizePlan = {
    summary: str(plan.summary),
    newFolders: parentsFirst(view.newFolders).map(({ ref, name, emoji, color, parentRef }) => ({
      ref,
      name,
      ...(emoji ? { emoji } : {}),
      ...(color ? { color } : {}),
      parentRef,
    })),
    folderMoves: [...view.moves]
      .filter(([id]) => live(id))
      .map(([folderId, m]) => ({ folderId, parentRef: m.target, ...(m.reason ? { reason: m.reason } : {}) })),
    folderRenames: [...view.renames].filter(([id]) => live(id)).map(([folderId, r]) => ({ folderId, ...r })),
    docMoves: [...view.docMoves].map(([docId, m]) => ({ docId, folderRef: m.target, ...(m.reason ? { reason: m.reason } : {}) })),
    deleteEmptyFolderIds: lib.folders.filter((f) => view.deleted.has(f.id)).map((f) => f.id),
  };

  const kept = [...choices.dropRename, ...choices.dropMove].filter((id, i, all) => live(id) && all.indexOf(id) === i).length;
  const notEmpty = draft.deletes.filter(live).length;
  const warnings: string[] = [];
  if (unknown) warnings.push(`Skipped ${plural(unknown, 'change')} that referred to documents or folders that no longer exist.`);
  if (view.cycles) warnings.push(`Skipped ${plural(view.cycles, 'folder move')} that would have put a folder inside itself.`);
  if (kept) warnings.push(`Left ${plural(kept, 'folder')} as ${kept === 1 ? 'it was' : 'they were'} so no two folders in one place share a name.`);
  if (notEmpty) warnings.push(`Kept ${plural(notEmpty, 'folder')} that ${notEmpty === 1 ? "isn't" : "aren't"} empty.`);
  return { plan: out, warnings };
}

/** Does the plan change anything? */
export function planHasChanges(plan: OrganizePlan): boolean {
  return !!(plan.newFolders.length || plan.folderMoves.length || plan.folderRenames.length || plan.docMoves.length || plan.deleteEmptyFolderIds.length);
}
