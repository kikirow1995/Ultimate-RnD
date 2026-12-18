/**
 * The portable half of a backup: every live document as a Markdown file, laid out in the
 * same folders as the library (Library/Work/Clients/<title>.md). Pure functions.
 */
import { ROOT_ID, type Doc, type Folder, type ID } from '@/types';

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

/** Directory path ("Library/Work/Clients/") for every live folder. Duplicate sibling names get a suffix. */
export function folderDirectories(folders: Folder[], root = 'Library'): Map<ID, string> {
  const live = folders.filter((f) => !f.deletedAt);
  const ids = new Set(live.map((f) => f.id));
  const byParent = new Map<ID, Folder[]>();
  for (const f of live) {
    const parent = f.parentId !== ROOT_ID && ids.has(f.parentId) ? f.parentId : ROOT_ID;
    byParent.set(parent, [...(byParent.get(parent) ?? []), f]);
  }
  const out = new Map<ID, string>([[ROOT_ID, `${root}/`]]);
  const walk = (parent: ID, dir: string, seen: Set<ID>) => {
    const name = uniqueNamer();
    const children = (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const f of children) {
      if (seen.has(f.id)) continue;
      const path = `${dir}${name(safeFileName(f.name, 'Folder'))}/`;
      out.set(f.id, path);
      walk(f.id, path, new Set(seen).add(f.id));
    }
  };
  walk(ROOT_ID, `${root}/`, new Set());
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

  const parts: string[] = [front.join('\n'), `# ${doc.title}`];
  if (doc.subtitle) parts.push(`*${doc.subtitle}*`);
  if (doc.summary) parts.push(`> ${doc.summary.replace(/\n+/g, ' ')}`);
  if (doc.takeaways?.length) parts.push(`## Key takeaways\n\n${doc.takeaways.map((t) => `- ${t}`).join('\n')}`);
  if (doc.content.trim()) parts.push(doc.content.trim());
  if (doc.sources.length) {
    const list = [...doc.sources]
      .sort((a, b) => a.n - b.n)
      .map((s) => `${s.n}. [${(s.title || s.url).replace(/[[\]]/g, '')}](${s.url})${s.site ? ` — ${s.site}` : ''}`)
      .join('\n');
    parts.push(`## Sources\n\n${list}`);
  }
  if (doc.notes?.trim()) parts.push(`## My notes\n\n${doc.notes.trim()}`);
  return `${parts.join('\n\n')}\n`;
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
