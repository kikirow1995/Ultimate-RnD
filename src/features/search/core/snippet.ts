/**
 * Highlight ranges and result snippets. A word is highlighted when it matches a query term
 * the same way the index matched it: exactly, as a prefix (only the typed part lights up),
 * or as one of the typo-tolerant terms MiniSearch reported for that result.
 */
import { fold, stem, tokensOf, type QueryTerm } from './terms';

/** [start, end) character offsets. */
export type TextRange = [start: number, end: number];

export const SNIPPET_LENGTH = 140;

/** Characters of `word` that spell the folded prefix `prefix` (accents count as one). */
function prefixLength(word: string, prefix: string): number {
  let built = '';
  for (let i = 0; i < word.length; i++) {
    built = fold(word.slice(0, i + 1));
    if (built.length >= prefix.length) return i + 1;
  }
  return word.length;
}

function matchOf(word: string, terms: QueryTerm[], matched?: ReadonlySet<string>): number {
  const folded = fold(word);
  const norm = stem(folded);
  let best = 0;
  for (const t of terms) {
    if (norm === t.term) return word.length;
    if (t.prefix && folded.startsWith(t.term)) best = Math.max(best, prefixLength(word, t.term));
    else if (t.prefix && norm.startsWith(t.term)) best = Math.max(best, prefixLength(word, t.term));
  }
  if (!best && matched?.has(norm)) return word.length;
  return best;
}

/**
 * Ranges of `text` that match the query. `matched` holds the index terms MiniSearch reported
 * for the result (needed to highlight typo-tolerant matches). Stops after `max` ranges.
 */
export function matchRanges(text: string, terms: QueryTerm[], matched?: ReadonlySet<string>, max = 64): TextRange[] {
  if (!text || !terms.length) return [];
  const ranges: TextRange[] = [];
  for (const tok of tokensOf(text)) {
    const len = matchOf(tok.text, terms, matched);
    if (!len) continue;
    const prev = ranges.at(-1);
    // Merge with the previous range when only spaces separate them ("heat pump").
    if (prev && /^\s*$/.test(text.slice(prev[1], tok.start)) && len === tok.text.length && prev[1] - prev[0] > 0) {
      prev[1] = tok.start + len;
    } else ranges.push([tok.start, tok.start + len]);
    if (ranges.length >= max) break;
  }
  return ranges;
}

/** The first matching range, without scanning the rest of a long text. */
function firstMatch(text: string, terms: QueryTerm[], matched?: ReadonlySet<string>): TextRange | null {
  for (const tok of tokensOf(text)) {
    const len = matchOf(tok.text, terms, matched);
    if (len) return [tok.start, tok.start + len];
  }
  return null;
}

export interface Snippet {
  text: string;
  ranges: TextRange[];
}

/**
 * ~`length` characters around the first match, cut at word boundaries, with "…" where text
 * was cut and the match placed about a third of the way in. Null when nothing matches.
 */
export function makeSnippet(
  text: string,
  terms: QueryTerm[],
  matched?: ReadonlySet<string>,
  length = SNIPPET_LENGTH,
): Snippet | null {
  const hit = firstMatch(text, terms, matched);
  if (!hit) return null;
  return windowAround(text, hit, terms, matched, length);
}

function windowAround(text: string, [s, e]: TextRange, terms: QueryTerm[], matched: ReadonlySet<string> | undefined, length: number): Snippet {
  let start = Math.max(0, s - Math.round(Math.max(0, length - (e - s)) * 0.3));
  let end = Math.min(text.length, start + length);
  start = Math.max(0, Math.min(start, end - length));
  // Snap to whole words, never past the match.
  if (start > 0 && text[start - 1] !== ' ') {
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < s) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space >= e) end = space;
  }
  // Drop separators left dangling at either end.
  while (start < s && /[\s·,;:]/.test(text[start])) start++;
  while (end > e && /[\s·,;:]/.test(text[end - 1])) end--;
  const lead = start > 0 ? '…' : '';
  const tail = end < text.length ? '…' : '';
  const body = text.slice(start, end);
  const ranges = matchRanges(body, terms, matched).map(([a, b]): TextRange => [a + lead.length, b + lead.length]);
  return { text: lead + body + tail, ranges };
}

/** A plain excerpt (no match): the start of the text, cut at a word. */
export function excerpt(text: string, length = SNIPPET_LENGTH): string {
  const clean = text.trim();
  if (clean.length <= length) return clean;
  const space = clean.lastIndexOf(' ', length);
  return `${clean.slice(0, space > length * 0.6 ? space : length).replace(/[\s·,;:]+$/, '')}…`;
}

/** The index terms MiniSearch reported for a result (already normalised), for typo-tolerant highlighting. */
export function matchedSet(terms: readonly string[]): ReadonlySet<string> {
  return new Set(terms);
}
