/**
 * Markdown and plain-text files → document fields. Pure functions.
 *
 * Markdown: optional YAML front matter (title, subtitle, summary/description, tags/keywords,
 * emoji) is read and removed; the title comes from the front matter or the first H1 (which is
 * then removed from the body, because the document page shows the title itself).
 */
import { escapeLineStarts, escapeText, plainTitle } from './gfm';

export interface ConvertedText {
  title?: string;
  subtitle?: string;
  summary?: string;
  emoji?: string;
  tags?: string[];
  content: string;
}

/** Normalise line endings and drop a byte-order mark. */
export function normalizeNewlines(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/* ───────────── Front matter ───────────── */

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;

function unquote(v: string): string {
  const s = v.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s) as string;
      } catch {
        return s.slice(1, -1);
      }
    }
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function inlineList(v: string): string[] {
  const s = v.trim();
  const inner = s.startsWith('[') && s.endsWith(']') ? s.slice(1, -1) : s;
  return inner
    .split(',')
    .map((x) => unquote(x))
    .filter(Boolean);
}

/** Read the simple `key: value` / `key: [a, b]` / `key:\n  - a` subset of YAML that notes apps write. */
export function parseFrontMatter(yaml: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  for (const raw of yaml.split('\n')) {
    const item = /^\s*-\s+(.*)$/.exec(raw);
    if (item && listKey) {
      const cur = out[listKey];
      out[listKey] = [...(Array.isArray(cur) ? cur : []), unquote(item[1])];
      continue;
    }
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(raw);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const value = kv[2].trim();
    listKey = value ? null : key;
    out[key] = value.startsWith('[') ? inlineList(value) : value ? unquote(value) : [];
  }
  return out;
}

function str(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v.join(', ') : v;
  return s?.trim() || undefined;
}

function list(v: string | string[] | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  const items = Array.isArray(v) ? v : v.split(',');
  const tags = items.map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
  return tags.length ? [...new Set(tags)] : undefined;
}

/* ───────────── First H1 ───────────── */

interface HeadingHit {
  title: string;
  /** Line range [start, end) to remove. */
  start: number;
  end: number;
}

/** The first level-1 heading outside code fences (ATX `# Title` or setext `Title\n===`). */
export function findFirstH1(lines: string[]): HeadingHit | null {
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const atx = /^ {0,3}#(?!#)[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (atx && atx[1].trim()) return { title: plainTitle(atx[1]), start: i, end: i + 1 };
    const next = lines[i + 1];
    const prevBlank = i === 0 || !lines[i - 1].trim();
    if (next !== undefined && /^ {0,3}=+[ \t]*$/.test(next) && line.trim() && prevBlank && !/^ {0,3}([>*+-]|\d+[.)])\s/.test(line)) {
      return { title: plainTitle(line), start: i, end: i + 2 };
    }
  }
  return null;
}

function removeLines(lines: string[], hit: HeadingHit): string[] {
  const rest = [...lines.slice(0, hit.start), ...lines.slice(hit.end)];
  // Drop the blank line the heading leaves behind.
  if (rest[hit.start] !== undefined && !rest[hit.start].trim() && (hit.start === 0 || !rest[hit.start - 1]?.trim())) {
    rest.splice(hit.start, 1);
  }
  return rest;
}

/** A Markdown file → title, optional metadata and body. */
export function parseMarkdownFile(text: string): ConvertedText {
  let body = normalizeNewlines(text);
  let meta: Record<string, string | string[]> = {};
  const fm = FRONT_MATTER.exec(body);
  if (fm) {
    meta = parseFrontMatter(fm[1]);
    body = body.slice(fm[0].length);
  }
  let lines = body.split('\n');
  const fmTitle = str(meta.title);
  const h1 = findFirstH1(lines);
  let title = fmTitle;
  if (h1 && (!fmTitle || h1.title.toLowerCase() === fmTitle.toLowerCase())) {
    title = fmTitle ?? h1.title;
    lines = removeLines(lines, h1);
  }
  return {
    title: title || undefined,
    subtitle: str(meta.subtitle),
    summary: str(meta.summary) ?? str(meta.description),
    emoji: str(meta.emoji) ?? str(meta.icon),
    tags: list(meta.tags) ?? list(meta.keywords),
    content: lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, ''),
  };
}

/* ───────────── Plain text ───────────── */

const BULLET = /^\s*([-*•·▪◦‣]|\d{1,3}[.)])\s+\S/;

function looksHardWrapped(lines: string[]): boolean {
  if (lines.length < 2) return false;
  const body = lines.slice(0, -1);
  return body.every((l) => l.length >= 55 && l.length <= 100) && !lines.some((l) => BULLET.test(l));
}

function blockToMarkdown(lines: string[]): string {
  if (lines.every((l) => BULLET.test(l))) {
    return lines
      .map((l) => {
        const m = /^(\s*)([-*•·▪◦‣]|\d{1,3}[.)])\s+(.*)$/.exec(l)!;
        const marker = /\d/.test(m[2]) ? m[2].replace(')', '.') : '-';
        return `${m[1].replace(/\t/g, '  ')}${marker} ${escapeText(m[3])}`;
      })
      .join('\n');
  }
  if (looksHardWrapped(lines)) return escapeLineStarts(escapeText(lines.map((l) => l.trim()).join(' ')));
  return lines.map((l) => escapeLineStarts(escapeText(l.trim()))).join('\\\n');
}

/**
 * Plain text → Markdown paragraphs. Blank lines separate paragraphs; single line breaks are
 * kept (unless the text is hard-wrapped prose); bullet-like lines become lists. A short first
 * line on its own becomes the title.
 */
export function textToMarkdown(text: string): ConvertedText {
  const blocks = normalizeNewlines(text)
    .split(/\n[ \t]*\n+/)
    .map((b) => b.split('\n').filter((l) => l.trim()))
    .filter((b) => b.length);
  let title: string | undefined;
  const first = blocks[0];
  if (blocks.length > 1 && first.length === 1 && first[0].trim().length <= 90 && !/[.,;:]$/.test(first[0].trim()) && !BULLET.test(first[0])) {
    title = first[0].trim();
    blocks.shift();
  }
  return { title, content: blocks.map(blockToMarkdown).join('\n\n') };
}

/**
 * A readable title from a file name: extension removed, underscores become spaces, and so do
 * hyphens in slug-style names ("solid-state_batteries-2024-05" → "solid state batteries 2024-05").
 */
export function titleFromFileName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  let pretty = base.replace(/_+/g, ' ');
  if (!/\s/.test(base)) pretty = pretty.replace(/([^\d\s])-|-(?=[^\d\s])/g, (_, a?: string) => (a ? `${a} ` : ' '));
  return pretty.replace(/\s+/g, ' ').trim() || 'Untitled';
}
