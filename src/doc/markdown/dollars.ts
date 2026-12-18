/**
 * Currency-safe maths.
 *
 * remark-math pairs any two dollar signs, so ordinary research prose such as
 * "only $10,000 of the $76,123 balance" or "**$4.2bn** … **$5bn**" would be swallowed by
 * TeX. Before parsing, every `$` that cannot be a TeX delimiter under pandoc's rules is
 * escaped (`\$`):
 *   - an opening `$` must be followed by a non-space character;
 *   - a closing `$` must follow a non-space character and must not be followed by a digit;
 *   - `$$…$$` on one line and `$$` blocks on their own lines are kept;
 *   - code (fences and spans) and existing backslash escapes are left alone.
 * Escaping only inserts backslashes, so line numbers never change (heading ids rely on it).
 */

const FENCE_OPEN = /^(`{3,}|~{3,})/;
/** Leading blockquote markers, list markers and indentation in front of a fence or `$$` line. */
const CONTAINER_PREFIX = /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))*[ \t]*/;
const MATH_OPEN = /^(\${2,})[^$]*$/;
const MATH_CLOSE = /^(\${2,})[ \t]*$/;

const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);
const isDigit = (ch: string | undefined) => ch !== undefined && ch >= '0' && ch <= '9';

function runLength(s: string, i: number, ch: string): number {
  let k = 0;
  while (s[i + k] === ch) k++;
  return k;
}

/** Index of the next run of exactly `k` `ch` characters at or after `from`, or -1. */
function findRun(s: string, from: number, ch: string, k: number): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s[j] !== ch) continue;
    const len = runLength(s, j, ch);
    if (len === k) return j;
    j += len - 1;
  }
  return -1;
}

/** Index of a valid closing single `$` for an opener at `from - 1`, or -1. */
function findCloser(s: string, from: number): number {
  for (let j = from; j < s.length; j++) {
    const ch = s[j];
    if (ch === '\\') {
      j++;
      continue;
    }
    if (ch === '\n' && s[j + 1] === '\n') return -1;
    if (ch !== '$') continue;
    const len = runLength(s, j, '$');
    if (len > 1) {
      j += len - 1;
      continue;
    }
    if (!isSpace(s[j - 1]) && !isDigit(s[j + 1])) return j;
  }
  return -1;
}

/** Escape stray dollars inside one paragraph-like run of text. */
export function escapeInlineDollars(s: string): string {
  if (!s.includes('$')) return s;
  let out = '';
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      out += s.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === '`') {
      const k = runLength(s, i, '`');
      const close = findRun(s, i + k, '`', k);
      const end = close >= 0 ? close + k : i + k;
      out += s.slice(i, end);
      i = end;
      continue;
    }
    if (ch !== '$') {
      out += ch;
      i++;
      continue;
    }
    const k = runLength(s, i, '$');
    if (k >= 2) {
      const close = findRun(s, i + k, '$', k);
      if (close >= 0) {
        out += s.slice(i, close + k);
        i = close + k;
      } else {
        out += '\\$'.repeat(k);
        i += k;
      }
      continue;
    }
    const close = isSpace(s[i + 1]) ? -1 : findCloser(s, i + 1);
    if (close < 0) {
      out += '\\$';
      i++;
      continue;
    }
    // Keep the pair; single dollars in between would close it early, so escape them.
    out += '$' + s.slice(i + 1, close).replace(/(^|[^\\$])\$(?!\$)/g, (_, before: string) => `${before}\\$`) + '$';
    i = close + 1;
  }
  return out;
}

function stripContainer(line: string): string {
  return line.replace(CONTAINER_PREFIX, '');
}

/**
 * Escape every `$` in a Markdown string that cannot start or end TeX.
 * `openTail`: the text is still streaming, so leave an unclosed trailing `$$` block open.
 */
export function escapeDollars(markdown: string, opts: { openTail?: boolean } = {}): string {
  if (!markdown.includes('$')) return markdown;
  const lines = markdown.split('\n');
  const out: string[] = [];
  let unit: string[] = [];
  const flush = () => {
    if (unit.length) out.push(...escapeInlineDollars(unit.join('\n')).split('\n'));
    unit = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const bare = stripContainer(line);
    const fence = FENCE_OPEN.exec(bare);
    if (fence) {
      flush();
      const char = fence[1][0];
      const len = fence[1].length;
      out.push(line);
      i++;
      while (i < lines.length) {
        const inner = stripContainer(lines[i]);
        out.push(lines[i]);
        i++;
        const m = /^(`{3,}|~{3,})[ \t]*$/.exec(inner);
        if (m && m[1][0] === char && m[1].length >= len) break;
      }
      continue;
    }
    const math = MATH_OPEN.exec(bare);
    if (math) {
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        const m = MATH_CLOSE.exec(stripContainer(lines[j]));
        if (m && m[1].length >= math[1].length) {
          close = j;
          break;
        }
      }
      if (close >= 0 || opts.openTail) {
        flush();
        const end = close >= 0 ? close + 1 : lines.length;
        out.push(...lines.slice(i, end));
        i = end;
        continue;
      }
      // An unclosed `$$` would turn the rest of the document into maths: show it as text.
      unit.push(line.replace(/\$/g, '\\$'));
      i++;
      continue;
    }
    if (/^\s*$/.test(line)) {
      flush();
      out.push(line);
    } else {
      unit.push(line);
    }
    i++;
  }
  flush();
  return out.join('\n');
}

/** True when (already escaped) Markdown still contains TeX delimiters or a ```math fence. */
export function containsMath(escaped: string): boolean {
  return /(^|[^\\])\$/.test(escaped) || /^[ \t>]*(`{3,}|~{3,})[ \t]*math\b/m.test(escaped);
}
