/**
 * The library as Claude sees it when organising: folders as F1, F2… and documents as
 * D1, D2…, one line each. Short aliases keep the prompt small and the answers unambiguous.
 */
import { ROOT_ID, type Doc, type Folder, type ID } from '@/types';
import { truncate } from '@/lib/utils';
import { excerpt } from '../shared/text';
import type { Workspace } from './workspace';

const ABOUT_CHARS = 220;
const TITLE_CHARS = 120;

export interface Aliases {
  folderAlias: Map<ID, string>;
  aliasFolder: Map<string, ID>;
  docAlias: Map<ID, string>;
  aliasDoc: Map<string, ID>;
}

export function buildAliases(ws: Workspace): Aliases {
  const folderAlias = new Map<ID, string>();
  const docAlias = new Map<ID, string>();
  ws.destinations.forEach((f, i) => folderAlias.set(f.id, `F${i + 1}`));
  ws.docs.forEach((d, i) => docAlias.set(d.id, `D${i + 1}`));
  const flip = (m: Map<ID, string>) => new Map([...m].map(([id, alias]) => [alias, id]));
  return { folderAlias, aliasFolder: flip(folderAlias), docAlias, aliasDoc: flip(docAlias) };
}

/** Folder paths from the top of the library, e.g. "Work / Clients". */
export function pathLabels(folders: Folder[]): Map<ID, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out = new Map<ID, string>();
  const label = (id: ID, seen: Set<ID>): string => {
    const known = out.get(id);
    if (known !== undefined) return known;
    const f = byId.get(id)!;
    const parent = byId.has(f.parentId) && !seen.has(f.parentId) ? label(f.parentId, seen.add(id)) : '';
    const path = parent ? `${parent} / ${f.name}` : f.name;
    out.set(id, path);
    return path;
  };
  for (const f of folders) label(f.id, new Set());
  return out;
}

const month = (ts: number | undefined) => {
  if (!ts) return undefined;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** "F3 | Work / Clients | 12 documents, 2 folders | fixed" */
export function folderLines(ws: Workspace, aliases: Aliases, allFolders: Folder[], allDocs: Doc[]): string[] {
  const live = allFolders.filter((f) => !f.deletedAt);
  const paths = pathLabels(live);
  const ids = new Set(live.map((f) => f.id));
  const docCount = new Map<ID, number>();
  for (const d of allDocs) if (!d.deletedAt) docCount.set(d.folderId, (docCount.get(d.folderId) ?? 0) + 1);
  const folderCount = new Map<ID, number>();
  for (const f of live) {
    const parent = ids.has(f.parentId) ? f.parentId : ROOT_ID;
    folderCount.set(parent, (folderCount.get(parent) ?? 0) + 1);
  }
  return ws.destinations.map((f) => {
    const docs = docCount.get(f.id) ?? 0;
    const subs = folderCount.get(f.id) ?? 0;
    const counts = `${docs} document${docs === 1 ? '' : 's'}, ${subs} folder${subs === 1 ? '' : 's'}`;
    const role = f.id === ws.rootRef ? ' | fixed: the folder being organised' : ws.editable.has(f.id) ? '' : ' | fixed';
    return `${aliases.folderAlias.get(f.id)} | ${paths.get(f.id) ?? f.name} | ${counts}${role}`;
  });
}

const where = (d: Doc, aliases: Aliases) => aliases.folderAlias.get(d.folderId) ?? 'root';

const lastUsed = (d: Doc) => month(Math.max(d.updatedAt ?? 0, d.lastOpenedAt ?? 0));

/** One line per document, with what it is about (summary, or the start of its text). */
export function docLine(d: Doc, aliases: Aliases): string {
  const parts = [`${aliases.docAlias.get(d.id)} | "${truncate(d.title.replace(/\s+/g, ' '), TITLE_CHARS)}" | in ${where(d, aliases)} | ${d.kind}`];
  if (d.tags.length) parts.push(`tags: ${d.tags.slice(0, 6).join(', ')}`);
  const added = month(d.createdAt);
  const used = lastUsed(d);
  const dates = [added && `added ${added}`, used && `last used ${used}`].filter(Boolean).join(', ');
  if (dates) parts.push(dates);
  const about = d.summary?.trim() ? truncate(d.summary.replace(/\s+/g, ' ').trim(), ABOUT_CHARS) : excerpt(d.content, ABOUT_CHARS);
  if (about) parts.push(`about: ${about}`);
  return parts.join(' | ');
}

/** A short line per document for very large libraries (structure planning only). */
export function compactDocLine(d: Doc, aliases: Aliases): string {
  const tags = d.tags.length ? ` | ${d.tags.slice(0, 4).join(', ')}` : '';
  const used = lastUsed(d);
  return `${aliases.docAlias.get(d.id)} | ${truncate(d.title.replace(/\s+/g, ' '), 80)} | ${where(d, aliases)}${tags}${used ? ` | ${used}` : ''}`;
}
