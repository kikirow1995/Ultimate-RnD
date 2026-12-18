/**
 * Turn the organiser's answers (written with listing ids F1/D1 and its own new-folder keys)
 * into an OrganizePlan limited to the workspace. References are read leniently: ids, keys,
 * "root", or an exact folder name or document title that is unique.
 */
import { ROOT_ID, type Folder, type ID, type OrganizePlan } from '@/types';
import type { Aliases } from './listing';
import { NEW_REF_PREFIX } from './normalize';
import type { OrganizeAnswer, StructureAnswer } from './prompts';
import type { Workspace } from './workspace';

const ROOT_WORDS = new Set(['root', 'top', 'top level', 'top-level', 'library', 'the library', 'none']);

const clean = (s: string) =>
  s
    .trim()
    .replace(/^["'`“‘]+|["'`”’.,;:]+$/g, '')
    .trim();
const fold = (s: string) => clean(s).toLowerCase().replace(/\s+/g, ' ');

/** Lookup table of names that map to exactly one thing (null marks a clash). */
function uniqueIndex(entries: [string, string][]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const [name, id] of entries) {
    const key = fold(name);
    if (!key) continue;
    out.set(key, out.has(key) && out.get(key) !== id ? null : id);
  }
  return out;
}

export class RefResolver {
  /** Upper-cased new-folder key → "new:" ref. */
  readonly newKeys = new Map<string, string>();
  /** "new:" ref → the key Claude gave it (for listings). */
  readonly keyOf = new Map<string, string>();
  /** References that matched nothing. */
  unresolved = 0;
  private readonly destinations: Set<ID>;
  private readonly docs: Set<ID>;
  private folderNames: Map<string, string | null>;
  private readonly docTitles: Map<string, string | null>;

  constructor(
    private readonly ws: Workspace,
    private readonly aliases: Aliases,
    paths: Map<ID, string>,
  ) {
    this.destinations = new Set(ws.destinations.map((f) => f.id));
    this.docs = new Set(ws.docs.map((d) => d.id));
    this.folderNames = uniqueIndex(ws.destinations.flatMap((f): [string, string][] => [[f.name, f.id], [paths.get(f.id) ?? f.name, f.id]]));
    this.docTitles = uniqueIndex(ws.docs.map((d): [string, string] => [d.title, d.id]));
  }

  /** Register new folders in answer order; returns their refs (undefined for unusable keys). */
  registerNewFolders(folders: { key: string; name: string }[]): (string | undefined)[] {
    const refs = folders.map((n) => {
      const key = clean(n.key).toUpperCase();
      if (!key || this.newKeys.has(key)) return undefined;
      const ref = `${NEW_REF_PREFIX}${this.newKeys.size + 1}`;
      this.newKeys.set(key, ref);
      this.keyOf.set(ref, clean(n.key));
      return ref;
    });
    const named = folders.flatMap((n, i): [string, string][] => (refs[i] ? [[n.name, refs[i]!]] : []));
    this.folderNames = uniqueIndex([...[...this.folderNames].flatMap(([k, v]): [string, string][] => (v ? [[k, v]] : [])), ...named]);
    return refs;
  }

  /** The "new:" ref registered for a key Claude gave. */
  newRef(key: string): string | undefined {
    return this.newKeys.get(clean(key).toUpperCase());
  }

  /** A folder reference → existing destination id, new ref or the workspace top; undefined if unknown. */
  folder(raw: string): string | undefined {
    const text = clean(raw);
    const upper = text.toUpperCase();
    const viaKey = this.newKeys.get(upper) ?? this.newKeys.get(upper.split(/[\s(]/)[0]);
    if (viaKey) return viaKey;
    const alias = /^F\d+\b/i.exec(text)?.[0].toUpperCase();
    if (alias) {
      const id = this.aliases.aliasFolder.get(alias);
      return id && this.destinations.has(id) ? id : undefined;
    }
    if (ROOT_WORDS.has(fold(text))) return this.ws.rootRef;
    return this.folderNames.get(fold(text)) ?? undefined;
  }

  /** A document reference → a workspace document id; undefined if unknown. */
  doc(raw: string): ID | undefined {
    const text = clean(raw);
    const alias = /^D\d+\b/i.exec(text)?.[0].toUpperCase();
    const id = alias ? this.aliases.aliasDoc.get(alias) : this.docTitles.get(fold(text)) ?? undefined;
    return id && this.docs.has(id) ? id : undefined;
  }

  /** A folder Claude may change. */
  editableFolder(raw: string): ID | undefined {
    const id = this.folder(raw);
    return id && this.ws.editable.has(id) ? id : undefined;
  }

  /** Resolve, counting references that match nothing. */
  count<T>(value: T | undefined): T | undefined {
    if (value === undefined) this.unresolved++;
    return value;
  }
}

/** The folder part of an answer (new folders, renames, moves, removals) as a plan. */
export function structurePlan(answer: OrganizeAnswer | StructureAnswer, refs: RefResolver, rootRef: ID): OrganizePlan {
  const newRefs = refs.registerNewFolders(answer.newFolders);
  const plan: OrganizePlan = { summary: answer.summary, newFolders: [], folderMoves: [], folderRenames: [], docMoves: [], deleteEmptyFolderIds: [] };
  answer.newFolders.forEach((n, i) => {
    const ref = newRefs[i];
    if (!ref) return;
    const parent = refs.folder(n.parent);
    plan.newFolders.push({ ref, name: n.name, emoji: n.emoji, color: n.color as OrganizePlan['newFolders'][number]['color'], parentRef: parent && parent !== ref ? parent : rootRef });
  });
  for (const r of answer.renameFolders) {
    const id = refs.count(refs.folder(r.folder));
    if (id && refs.editableFolder(r.folder)) plan.folderRenames.push({ folderId: id, name: r.name, emoji: r.emoji });
  }
  for (const m of answer.moveFolders) {
    const id = refs.count(refs.folder(m.folder));
    const target = refs.count(refs.folder(m.parent));
    if (id && target && refs.editableFolder(m.folder)) plan.folderMoves.push({ folderId: id, parentRef: target });
  }
  for (const raw of answer.removeFolders) {
    const id = refs.count(refs.folder(raw));
    if (id && refs.editableFolder(raw)) plan.deleteEmptyFolderIds.push(id);
  }
  return plan;
}

/** Document moves from an answer. */
export function docMoves(moves: { doc: string; folder: string }[], refs: RefResolver): OrganizePlan['docMoves'] {
  const out: OrganizePlan['docMoves'] = [];
  for (const m of moves) {
    const docId = refs.count(refs.doc(m.doc));
    const target = refs.count(refs.folder(m.folder));
    if (docId && target) out.push({ docId, folderRef: target });
  }
  return out;
}

/**
 * The structure after the first stage, one line per folder in tree order, for filing:
 * "F3 | Work / Clients" or "N2 | Life / Reading | new: books and long articles".
 */
export function structureListing(plan: OrganizePlan, ws: Workspace, aliases: Aliases, refs: RefResolver, purposes: Map<string, string>): string[] {
  const removed = new Set(plan.deleteEmptyFolderIds);
  const renames = new Map(plan.folderRenames.map((r) => [r.folderId, r.name]));
  const moves = new Map(plan.folderMoves.map((m) => [m.folderId, m.parentRef]));
  interface Node {
    ref: string;
    name: string;
    parent: string;
    label: string;
    isNew: boolean;
  }
  const nodes = new Map<string, Node>();
  const addNode = (f: Folder) =>
    nodes.set(f.id, { ref: f.id, name: renames.get(f.id) ?? f.name, parent: moves.get(f.id) ?? f.parentId, label: aliases.folderAlias.get(f.id)!, isNew: false });
  for (const f of ws.destinations) if (!removed.has(f.id)) addNode(f);
  for (const n of plan.newFolders) nodes.set(n.ref, { ref: n.ref, name: n.name, parent: n.parentRef, label: refs.keyOf.get(n.ref) ?? n.ref, isNew: true });

  const children = new Map<string, Node[]>();
  const tops: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.ref !== ws.rootRef && nodes.has(node.parent) ? node.parent : undefined;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), node]);
    else tops.push(node);
  }
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (node: Node, path: string) => {
    if (seen.has(node.ref)) return;
    seen.add(node.ref);
    const full = path ? `${path} / ${node.name}` : node.name;
    const purpose = purposes.get(node.ref);
    lines.push(`${node.label} | ${full}${node.isNew ? ` | new${purpose ? `: ${purpose}` : ''}` : ''}`);
    for (const child of (children.get(node.ref) ?? []).sort((a, b) => a.name.localeCompare(b.name))) walk(child, full);
  };
  for (const node of tops.sort((a, b) => Number(b.ref === ws.rootRef) - Number(a.ref === ws.rootRef) || a.name.localeCompare(b.name))) walk(node, '');
  for (const node of nodes.values()) walk(node, ''); // anything caught in a loop
  return ws.rootRef === ROOT_ID ? ['root | (top level)', ...lines] : lines;
}
