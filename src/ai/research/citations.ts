/**
 * Citation markers ([3], [2, 5], [4-6]) in Research Markdown: list them in reading order,
 * renumber them and drop unknown ones. Markers are handled in prose and inside the JSON
 * strings of rich blocks, but never in numeric JSON arrays ("data":[12,15,18] looks like a
 * citation group), code blocks, inline code or display maths. Mermaid diagrams can't link to a
 * source, so markers inside their labels are taken out.
 */
import { expandCitationGroup, isBlockLang, scanFencedBlocks } from '@/doc/spec';

/** Same grammar as CITATION_RE in src/doc/spec.ts, with an optional leading space captured. */
const GROUP = String.raw`\d{1,3}(?:\s*[,–-]\s*\d{1,3})*`;
const MARKER_RE = new RegExp(String.raw`([ \t]?)\[(${GROUP})\](?![([:])`, 'g');
/** "[1][2]" — the renderer would only see the second group, so merge them first. */
const ADJACENT_RE = new RegExp(String.raw`\[(${GROUP})\]\s*\[(${GROUP})\](?![([:])`, 'g');
const STRING_LITERAL_RE = /"(?:[^"\\\n]|\\.)*"/g;
const PROSE_SKIP_RE = /\$\$[\s\S]*?\$\$|`[^`\n]+`/g;

/** " [3]" at the end of a diagram label: before a closing quote, bracket or line end, and never a node's own shape such as A[3]. */
const DIAGRAM_MARKER_RE = new RegExp(String.raw`[ \t]+\[${GROUP}\](?=[ \t]*(?:["\])}|]|$))`, 'gm');

type TextMapper = (text: string) => string;

/** "2, 3, 4, 7" → "2-4, 7" (sorted, unique; runs of three or more become ranges). */
export function formatCitationGroup(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j - i >= 2 ? `${sorted[i]}-${sorted[j]}` : sorted.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return parts.join(', ');
}

function mergeAdjacent(text: string): string {
  let out = text;
  for (let i = 0; i < 6; i++) {
    const next = out.replace(ADJACENT_RE, '[$1, $2]');
    if (next === out) break;
    out = next;
  }
  return out;
}

const isJsonBlock = (lang: string) => isBlockLang(lang) && lang !== 'mermaid';

function mapProse(text: string, map: TextMapper): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PROSE_SKIP_RE)) {
    const at = m.index ?? 0;
    out += map(text.slice(last, at)) + m[0];
    last = at + m[0].length;
  }
  return out + map(text.slice(last));
}

/** Apply `map` to every stretch of text that may carry citations, in reading order. */
function transformCitable(markdown: string, map: TextMapper): string {
  let out = '';
  let cursor = 0;
  for (const block of scanFencedBlocks(markdown)) {
    out += mapProse(markdown.slice(cursor, block.start), map);
    const raw = markdown.slice(block.start, block.end);
    if (isJsonBlock(block.lang)) out += raw.replace(STRING_LITERAL_RE, (literal) => map(literal));
    else out += block.lang === 'mermaid' ? raw.replace(DIAGRAM_MARKER_RE, '') : raw;
    cursor = block.end;
  }
  return out + mapProse(markdown.slice(cursor), map);
}

/** Rewrite each citation group with `mapper`; an empty result removes the marker. */
function mapGroups(text: string, mapper: (numbers: number[]) => number[]): string {
  return mergeAdjacent(text).replace(MARKER_RE, (_match, space: string, group: string) => {
    const next = mapper(expandCitationGroup(group));
    return next.length ? `${space}[${formatCitationGroup(next)}]` : '';
  });
}

/** Citation numbers in order of first appearance. */
export function scanCitations(markdown: string): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  transformCitable(markdown, (text) => {
    for (const m of mergeAdjacent(text).matchAll(MARKER_RE)) {
      for (const n of expandCitationGroup(m[2])) {
        if (!seen.has(n)) {
          seen.add(n);
          order.push(n);
        }
      }
    }
    return text;
  });
  return order;
}

/** The highest number in brackets, whether it is one of the app's sources or not. */
export const highestCitation = (markdown: string): number => scanCitations(markdown).reduce((max, n) => Math.max(max, n), 0);

/** Renumber markers with `map` (old → new); numbers missing from the map are dropped. */
export function rewriteCitations(markdown: string, map: ReadonlyMap<number, number>): string {
  return transformCitable(markdown, (text) =>
    mapGroups(text, (ns) => ns.flatMap((n) => (map.has(n) ? [map.get(n)!] : []))),
  );
}

/** Drop citations to numbers that are not in `valid`. */
export function stripUnknownCitations(markdown: string, valid: ReadonlySet<number>): string {
  return transformCitable(markdown, (text) => mapGroups(text, (ns) => ns.filter((n) => valid.has(n))));
}

/** Remove every citation marker (e.g. when passing a document as context to another call). */
export function removeCitations(markdown: string): string {
  return transformCitable(markdown, (text) => mapGroups(text, () => []));
}

/** Remove markers from a plain-text fragment (no fence handling). */
export function removeCitationsFromText(text: string): string {
  return mapGroups(text, () => []);
}
