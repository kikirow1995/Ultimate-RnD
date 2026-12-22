/**
 * The portable half of a backup: every live document as a Markdown file, laid out in the
 * same folders as the library (Library/Work/Clients/<title>.md). Pure functions.
 */
import { safeMarkdown } from '@/doc/safeMarkdown';
import { ROOT_ID, type Doc, type Folder, type ID } from '@/types';
import { safeLink } from './convert/gfm';

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A file or folder name that is safe on Windows, macOS, Linux, iOS and Android. */
export function safeFileName(name: string, fallback = 'Untitled'): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|[. ]+$/g, '')
    .slice(0, 80)
    .trim();
  if (!clean) return fallback;
  return RESERVED.test(clean) ? `${clean}_` : clean;
}

/** Hand out unique names within one directory ("Notes", "Notes (2)", …), case-insensitively. */
function uniqueNamer() {
  const used = new Set<string>();
  return (base: string, ext = '') => {
    let name = base;
    for (let i = 2; used.has(`${name}${ext}`.toLowerCase()); i++) name = `${base} (${i})`;
    used.add(`${name}${ext}`.toLowerCase());
    return `${name}${ext}`;
  };
}

/** Longer paths can't be unpacked everywhere, so folders below this share the directory above them. */
const MAX_DIRECTORY = 1000;

/** Directory path ("Library/Work/Clients/") for every live folder. Duplicate sibling names get a suffix. */
export function folderDirectories(folders: Folder[], root = 'Library'): Map<ID, string> {
  const live = folders.filter((f) => !f.deletedAt);
  const ids = new Set(live.map((f) => f.id));
  const byParent = new Map<ID, Folder[]>();
  for (const f of live) {
    const parent = f.parentId !== ROOT_ID && ids.has(f.parentId) ? f.parentId : ROOT_ID;
    if (byParent.has(parent)) byParent.get(parent)!.push(f);
    else byParent.set(parent, [f]);
  }
  const out = new Map<ID, string>([[ROOT_ID, `${root}/`]]);
  // (A Map can be added to while it is being read: this goes down level by level.)
  for (const [parent, dir] of out) {
    const name = uniqueNamer();
    const children = (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const f of children) {
      if (!out.has(f.id)) out.set(f.id, dir.length > MAX_DIRECTORY ? dir : `${dir}${name(safeFileName(f.name, 'Folder'))}/`);
    }
  }
  return out;
}

const yamlString = (s: string) => JSON.stringify(s);

/** One document as a self-contained Markdown file with YAML front matter and a numbered source list. */
export function docToMarkdown(doc: Doc): string {
  const front = [
    '---',
    `title: ${yamlString(doc.title)}`,
    doc.subtitle ? `subtitle: ${yamlString(doc.subtitle)}` : '',
    doc.emoji ? `emoji: ${yamlString(doc.emoji)}` : '',
    doc.tags.length ? `tags: [${doc.tags.map(yamlString).join(', ')}]` : '',
    doc.summary ? `summary: ${yamlString(doc.summary)}` : '',
    `created: ${new Date(doc.createdAt).toISOString()}`,
    `updated: ${new Date(doc.updatedAt).toISOString()}`,
    '---',
  ].filter(Boolean);

  const parts: string[] = [`# ${doc.title}`];
  if (doc.subtitle) parts.push(`*${doc.subtitle}*`);
  if (doc.summary) parts.push(`> ${doc.summary.replace(/\n+/g, ' ')}`);
  if (doc.takeaways?.length) parts.push(`## Key takeaways\n\n${doc.takeaways.map((t) => `- ${t}`).join('\n')}`);
  if (doc.content.trim()) parts.push(doc.content.trim());
  if (doc.sources.length) {
    const list = [...doc.sources]
      .sort((a, b) => a.n - b.n)
      .map((s) => {
        const title = (s.title || s.url).replace(/[[\]]/g, '');
        const href = safeLink(s.url);
        return `${s.n}. ${href ? `[${title}](${href})` : title}${s.site ? ` — ${s.site}` : ''}`;
      })
      .join('\n');
    parts.push(`## Sources\n\n${list}`);
  }
  if (doc.notes?.trim()) parts.push(`## My notes\n\n${doc.notes.trim()}`);
  return `${front.join('\n')}\n\n${safeMarkdown(parts.join('\n\n'))}\n`;
}

export interface MarkdownEntry {
  path: string;
  doc: Doc;
}

/** Where each live document goes in the Markdown tree. Trashed items stay in library.json only. */
export function markdownEntries(folders: Folder[], docs: Doc[], root = 'Library'): { dirs: string[]; files: MarkdownEntry[] } {
  const dirs = folderDirectories(folders, root);
  const namers = new Map<string, ReturnType<typeof uniqueNamer>>();
  const files: MarkdownEntry[] = [];
  const live = docs.filter((d) => !d.deletedAt).sort((a, b) => a.createdAt - b.createdAt);
  for (const doc of live) {
    const dir = dirs.get(doc.folderId) ?? `${root}/`;
    let namer = namers.get(dir);
    if (!namer) {
      namer = uniqueNamer();
      namers.set(dir, namer);
    }
    files.push({ path: `${dir}${namer(safeFileName(doc.title), '.md')}`, doc });
  }
  return { dirs: [...new Set(dirs.values())], files };
}
