/**
 * Placeholder titles and emojis: ones the app or a file name made up, which Claude may
 * replace with something meaningful. Anything else was chosen by a person and is kept.
 */

const GENERIC_TITLES = new Set([
  'untitled',
  'untitled note',
  'untitled document',
  'new note',
  'new document',
  'note',
  'notes',
  'my notes',
  'meeting notes',
  'document',
  'doc',
  'draft',
  'file',
  'text',
  'scan',
  'scanned document',
  'image',
  'page',
  'imported',
  'import',
  'copy',
  'new',
  'test',
  'misc',
  'memo',
  'report',
  'summary',
  'research',
  'paper',
  'article',
  'todo',
  'to do',
  'ideas',
  'download',
  'attachment',
  'export',
  'final',
  'output',
  'temp',
  'tmp',
  'sample',
  'example',
  'readme',
  'index',
  'content',
]);

/** Names cameras, scanners and apps give files. */
const FILE_PREFIX_RE =
  /^(?:img|dsc[nf]?|pxl|mvimg|vid|cam|scan(?:ned)?|screenshot|screen shot|photo|image|picture|pic|document|doc|file|page|whatsapp image|export|download|attachment|untitled|new)\b/i;
const VERSION_WORD_RE = /\b(?:final|draft|copy|v\d+|rev\d*|edited|backup|tmp|temp)\b/i;

/** Emojis the app gives notes and imported files by default. */
const PLACEHOLDER_EMOJIS = new Set(['📝', '📄', '🌐', '📘', '📕', '📃', '📑', '🗒️']);

/** Is this a title the app or a file name made up, rather than one a person chose? */
export function isGenericTitle(raw: string | undefined): boolean {
  const title = (raw ?? '').trim();
  if (!title) return true;
  if (!/\s/.test(title) && /\.[a-z0-9]{2,5}$/i.test(title)) return true; // "report_v2.pdf"
  if ((title.match(/\p{L}/gu) ?? []).length < 3) return true; // "2024-03-01", "123"
  if (/\d{6,}/.test(title)) return true; // camera and scanner timestamps
  const core = title
    .toLowerCase()
    .replace(/^copy of\s+/, '')
    .replace(/(?:[\s_-]*(?:\(\d+\)|\(copy\)|copy|\d+))+$/, '')
    .replace(/[\s_.-]+/g, ' ')
    .trim();
  if (!core || GENERIC_TITLES.has(core)) return true;
  const prefix = FILE_PREFIX_RE.exec(title);
  if (prefix) {
    const words = title.slice(prefix[0].length).match(/\p{L}{2,}/gu) ?? [];
    if (words.length <= 1) return true; // "IMG 2045", "Screenshot 2024-05-01 at 10.22"
  }
  // "my report final", "notes v2": lower-case file names with version words.
  return title === title.toLowerCase() && VERSION_WORD_RE.test(title);
}

export function isPlaceholderEmoji(emoji: string | undefined): boolean {
  return !emoji || PLACEHOLDER_EMOJIS.has(emoji);
}
