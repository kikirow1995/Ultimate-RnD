/**
 * How text is split into searchable terms. The index (MiniSearch), the query parser and
 * the highlighter all use these functions, so a highlighted word is always a word that
 * actually matched.
 */

/** Spaces, punctuation and symbols separate terms (so "$10,000" → "10", "000"; emoji vanish). */
export const SEPARATOR = /[\n\r\p{Z}\p{P}\p{S}]+/u;
const TOKEN = /[^\n\r\p{Z}\p{P}\p{S}]+/gu;

/** Common words that only narrow a search by accident. Dropped from multi-word queries. */
const STOP_WORDS = new Set(
  'a an and are as at be but by for from has have how i in into is it its of on or our that the their them they this to was we were what when where which who why will with you your'.split(
    ' ',
  ),
);

export interface Token {
  /** The word as written. */
  text: string;
  start: number;
  end: number;
}

/** Every word in `text` with its position. */
export function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN)) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

/** Lower case without accents: "Café" → "cafe". */
export function fold(word: string): string {
  return word.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}

/**
 * A light English plural stemmer: "batteries" → "battery", "boxes" → "box",
 * "cars" → "car". Words ending in -ss, -us, -is are left alone ("glass", "status", "analysis").
 */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ss|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** The form a word is indexed and compared under. */
export function normalizeTerm(word: string): string {
  return stem(fold(word));
}

export const isStopWord = (folded: string) => STOP_WORDS.has(folded);

export interface QueryTerm {
  /** Normalised (folded + stemmed) form, as stored in the index. */
  term: string;
  /** Match words that start with the term (always on for the word being typed). */
  prefix: boolean;
  /** Typo tolerance as a fraction of the term's length, or false. */
  fuzzy: number | false;
}

/**
 * Parse a query into index terms. Stop words are dropped when other words remain, so
 * "the market for heat pumps" searches for "market heat pump", while "how" alone still
 * finds "How compound interest builds wealth".
 */
export function parseQuery(query: string): QueryTerm[] {
  const folded = tokensOf(query)
    .map((t) => fold(t.text))
    .filter(Boolean);
  const meaningful = folded.filter((w) => !isStopWord(w));
  const words = meaningful.length ? meaningful : folded;
  const seen = new Set<string>();
  const terms: QueryTerm[] = [];
  for (const w of words) {
    const term = stem(w);
    if (seen.has(term)) continue;
    seen.add(term);
    terms.push({ term, prefix: false, fuzzy: false });
  }
  return terms.map((t) => ({
    ...t,
    // One-letter terms only expand when they are the whole query ("j" → "Japan").
    prefix: t.term.length >= 2 || terms.length === 1,
    fuzzy: t.term.length >= 4 ? 0.2 : false,
  }));
}

/** The query folded to one comparable string, for exact/starts-with title bonuses. */
export function foldPhrase(text: string): string {
  return tokensOf(text)
    .map((t) => fold(t.text))
    .join(' ');
}
