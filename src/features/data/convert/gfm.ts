/**
 * Small Markdown-writing helpers shared by the HTML, Word and plain-text converters:
 * escaping, emphasis wrapping, code spans and GFM tables. Pure functions only.
 */

import { keepingEscapes, smallDigits, withoutTags } from '@/doc/markdown/tags';

const BARE_URL = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/g;

/** Escape characters Markdown would treat as formatting. Bare URLs are left intact so they still autolink. */
export function escapeText(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(BARE_URL)) {
    out += escapeChars(text.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + escapeChars(text.slice(last));
}

function escapeChars(s: string): string {
  // `$` and `~` too: imported prose is never TeX or strikethrough; `&name;` would become an entity and `<name>` a tag.
  return s.replace(/([\\`*_[\]$~])/g, '\\$1').replace(/&(?=#?[a-z0-9]+;)|<(?=[a-z/!?])/gi, '\\$&');
}

/**
 * Escape what would start a heading, quote, list, rule or table at the beginning of a line,
 * so converted prose never turns into structure by accident.
 */
export function escapeLineStarts(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) =>
      line
        .replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+](?=\s)|\||=+\s*$)/, '$1\\$2')
        .replace(/^(\s*)(\d{1,9})([.)])(?=\s|$)/, '$1$2\\$3')
        .replace(/^(\s*)(-{3,}\s*)$/, '$1\\$2'),
    )
    .join('\n');
}

/** Wrap inline Markdown in a marker (`**`, `*`, `~~`), keeping surrounding whitespace outside it. */
export function wrapInline(inner: string, marker: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  if (!m || !m[2]) return inner;
  return `${m[1]}${marker}${m[2]}${marker}${m[3]}`;
}

/** Raised or lowered text (already converted): 10⁶ and CO₂ where the characters exist, 1st as it is, a tag for the rest. */
export function smallText(inner: string, tag: 'sup' | 'sub'): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  if (!m || !m[2] || /^(?:st|nd|rd|th|\\\[.*)$/i.test(m[2])) return inner;
  return `${m[1]}${smallDigits(m[2], tag) ?? `<${tag}>${m[2]}</${tag}>`}${m[3]}`;
}

/** A code span that survives backticks inside the code. */
export function codeSpan(code: string): string {
  const text = code.replace(/\s+/g, ' ');
  if (!text.trim()) return '';
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** A fenced code block whose fence is longer than any backtick run in the code. */
export function codeBlock(code: string, lang = ''): string {
  const body = code.replace(/\n+$/, '');
  const longest = Math.max(0, ...[...body.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${lang}\n${body}\n${fence}`;
}

/** Only http(s) and mailto links survive conversion. Relative links are resolved against `base` when given. */
export function safeLink(href: string | null | undefined, base?: string): string | undefined {
  if (!href) return undefined;
  const raw = href.trim();
  if (!raw || raw.startsWith('#')) return undefined;
  try {
    const url = base ? new URL(raw, base) : new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'mailto:') return undefined;
    // encodeURIComponent leaves ( and ) alone, but unbalanced ones end a Markdown link early.
    return url.href.replace(/[()\s]/g, (c) => (c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)));
  } catch {
    return undefined;
  }
}

/** `[text](url)`, or just the URL when there is no text. */
export function markdownLink(text: string, url: string): string {
  const label = text.trim();
  return label ? `[${label}](${url})` : `<${url}>`;
}

export type Align = 'left' | 'center' | 'right' | undefined;

/** A GitHub-flavoured Markdown table. The first row is the header. Cells are inline Markdown. */
export function gfmTable(rows: string[][], align: Align[] = []): string {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!rows.length || !width) return '';
  const cell = (s: string | undefined) =>
    (s ?? '')
      .replace(/\\\n/g, ' ')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\\?\|/g, (m) => (m.length === 2 ? m : '\\|'))
      .trim();
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(r[i])).join(' | ')} |`;
  const rule = Array.from({ length: width }, (_, i) => {
    const a = align[i];
    return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
  });
  return [line(rows[0]), `| ${rule.join(' | ')} |`, ...rows.slice(1).map(line)].join('\n');
}

/** Join blocks with blank lines and tidy the result. */
export function joinBlocks(blocks: string[]): string {
  return blocks
    .map((b) => b.replace(/[ \t]+$/gm, ''))
    .filter((b) => b.trim())
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Plain text of a heading or title: inline Markdown removed, whitespace collapsed. */
export function plainTitle(markdown: string): string {
  return keepingEscapes(markdown, (text) =>
    withoutTags(text)
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)(.*?)\1/g, '$2')
      .replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2'),
  )
    .replace(/\s+/g, ' ')
    .trim();
}
