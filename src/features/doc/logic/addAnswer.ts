/**
 * An answer from Ask as a section of its document: the question becomes the heading, headings
 * inside the answer move below it, and the web pages it used join the document's sources, so
 * they are cited by number like everything else.
 */
import { highestCitation, scanCitations, stripUnknownCitations } from '@/ai/research/citations';
import { mergeSources, normaliseUrl } from '@/db/repo';
import { scanFencedBlocks } from '@/doc/spec';
import { domainOf, truncate } from '@/lib/utils';
import type { ChatMessage, Doc, Source } from '@/types';
import { headingsWithOffsets } from './sections';

type Answer = Pick<ChatMessage, 'text' | 'sources'>;
type Base = Pick<Doc, 'content' | 'sources'>;

/** How an answer links the pages it used: ([site.com](https://site.com/page), [other.org](https://…)) */
const WEB_LINKS = /\((\[[^\]\n]+\]\([^)\s]+\)(?:, \[[^\]\n]+\]\([^)\s]+\))*)\)/g;

/** Brackets in an address are escaped inside a link and not in the source list. */
const pageKey = (url: string) => normaliseUrl(url.replace(/%28/g, '(').replace(/%29/g, ')'));

/** Links to pages that have a number become citations. One on a line of its own belongs to the chart or table above it. */
function citePages(text: string, sources: readonly Source[]): string {
  const numbers = new Map(sources.map((s) => [pageKey(s.url), s.n]));
  const fences = scanFencedBlocks(text);
  return text.replace(WEB_LINKS, (all: string, links: string, at: number) => {
    const cited = [...new Set([...links.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => numbers.get(pageKey(m[1]))))];
    if (cited.includes(undefined) || fences.some((f) => at >= f.start && at < f.end)) return all;
    const alone = /(^|\n)[ \t]*$/.test(text.slice(0, at)) && /^[ \t]*(\n|$)/.test(text.slice(at + all.length));
    return `${alone ? (cited.length > 1 ? 'Sources: ' : 'Source: ') : ''}[${cited.join(', ')}]`;
  });
}

/** Move headings down so that the highest is a level 3. */
function nestHeadings(text: string): string {
  const heads = headingsWithOffsets(text);
  const down = 3 - Math.min(3, ...heads.map((h) => h.level));
  if (!down) return text;
  return heads.reduceRight((out, h) => `${out.slice(0, h.start)}${'#'.repeat(Math.min(6, h.level + down))}${out.slice(h.start + h.level)}`, text);
}

const headingText = (question: string | undefined) => truncate((question ?? '').replace(/\s+/g, ' ').trim(), 120).replace(/[\\[\]*_`<>$#]/g, '\\$&') || 'Answer';

function sectionFor(answer: Answer, question: string | undefined, sources: readonly Source[]): string {
  const known = new Set(sources.map((s) => s.n));
  return `## ${headingText(question)}\n\n${nestHeadings(stripUnknownCitations(citePages(answer.text, sources), known)).trim()}`;
}

/** The document with the answer as its last section. */
export function withAnswer(doc: Base, answer: Answer, question?: string): Base {
  const pages = (answer.sources ?? []).map((s, i): Source => ({ n: i + 1, url: s.url, title: s.title, site: domainOf(s.url) }));
  const { merged } = mergeSources(doc.sources, pages, highestCitation(doc.content));
  const section = sectionFor(answer, question, merged);
  const cited = new Set(scanCitations(section));
  return {
    content: `${doc.content.trimEnd()}\n\n${section}\n`.trimStart(),
    sources: merged.filter((s, i) => i < doc.sources.length || cited.has(s.n)).map((s) => (cited.has(s.n) ? { ...s, cited: true } : s)),
  };
}

/** The heading id of an answer that is in the document already, unless its section has been changed since. */
export function answerSectionId(doc: Base, answer: Answer, question?: string): string | null {
  const at = doc.content.indexOf(sectionFor(answer, question, doc.sources));
  return at < 0 ? null : (headingsWithOffsets(doc.content).find((h) => h.start === at)?.id ?? null);
}
