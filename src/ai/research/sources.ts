/**
 * The job-wide source registry and everything that turns raw web results into numbered
 * sources: de-duplication (normaliseUrl), stable numbers, which agents found each page,
 * converting an agent's cited answer into findings text with [n] markers, and the final
 * renumbering so a document's first citation is [1].
 */
import type { CallResult, FoundSource } from '@/ai/call';
import { normaliseUrl } from '@/db/repo';
import { domainOf, safeHref, truncate } from '@/lib/utils';
import type { AgentState, Source } from '@/types';
import { formatCitationGroup, removeCitationsFromText, rewriteCitations, scanCitations } from './citations';

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export class SourceRegistry {
  /** The job's own array (mutated in place, so saving the job saves the registry). */
  readonly list: Source[];
  private readonly byKey = new Map<string, Source>();
  private next: number;

  constructor(list: Source[]) {
    this.list = list;
    for (const s of list) this.byKey.set(normaliseUrl(s.url), s);
    this.next = list.reduce((max, s) => Math.max(max, s.n), 0) + 1;
  }

  /** Register a page (or merge what we learnt about it). Non-http(s) URLs are ignored. */
  add(found: FoundSource, agentId?: string): Source | undefined {
    const url = safeHref(found.url);
    if (!url) return undefined;
    const key = normaliseUrl(url);
    const title = truncate(clean(found.title), 200);
    let src = this.byKey.get(key);
    if (!src) {
      src = { n: this.next++, url, title: title || domainOf(url), site: domainOf(url) };
      this.list.push(src);
      this.byKey.set(key, src);
    } else if (title && src.title === src.site) {
      src.title = title;
    }
    if (found.snippet && !src.snippet) src.snippet = truncate(clean(found.snippet), 300);
    if (found.pageAge && !src.pageAge) src.pageAge = found.pageAge;
    if (agentId && !src.agentIds?.includes(agentId)) src.agentIds = [...(src.agentIds ?? []), agentId];
    return src;
  }
}

/* ───────────────────────── Findings from a cited answer ───────────────────────── */

type Block = Record<string, unknown>;
type Part = { kind: 'text'; text: string } | { kind: 'tool' };

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const REPORT_HEADING_RE = /^#{1,4}[ \t]*findings report\b.*$/gim;
const MIN_TAIL = 400;

/** Put " [n]" right after the claim: before a final full stop, otherwise at the end. */
function attachMarker(text: string, numbers: number[]): string {
  if (!numbers.length) return text;
  const marker = `[${formatCitationGroup(numbers)}]`;
  const m = /^([\s\S]*?)([.!?]?)(\s*)$/.exec(text);
  if (!m) return `${text} ${marker}`;
  const [, body, stop, trailing] = m;
  return body.trim() ? `${body} ${marker}${stop}${trailing}` : text;
}

export interface Findings {
  /** The agent's report with [n] markers pointing at the registry. */
  text: string;
  /** Every URL the agent searched up, fetched or cited. */
  urls: string[];
}

/**
 * Convert an agent's answer into findings text. Citations come back as structured objects
 * on text blocks (web_search_result_location with url/title/cited_text); each cited block
 * gets the registry number(s) of its sources. Bracketed numbers the model typed itself are
 * removed: they would not match the registry.
 */
export function extractFindings(result: CallResult, registry: SourceRegistry, agentId: string): Findings {
  const urls = new Set<string>();
  const keep = (s: Source | undefined) => {
    if (s) urls.add(s.url);
    return s;
  };
  const fetchedByTitle = new Map<string, string>();
  const parts: Part[] = [];

  for (const r of result.searchResults) keep(registry.add(r, agentId));

  const resolve = (c: Block): Source | undefined => {
    const snippet = str(c.cited_text);
    const url = str(c.url);
    if (url) return keep(registry.add({ url, title: str(c.title) ?? '', snippet }, agentId));
    const docTitle = str(c.document_title);
    const fetched = docTitle ? fetchedByTitle.get(docTitle) : undefined;
    return fetched ? keep(registry.add({ url: fetched, title: docTitle ?? '', snippet }, agentId)) : undefined;
  };

  for (const block of result.content) {
    if (block.type === 'text') {
      const citations = Array.isArray(block.citations) ? (block.citations as Block[]) : [];
      const numbers = [...new Set(citations.map(resolve).flatMap((s) => (s ? [s.n] : [])))];
      parts.push({ kind: 'text', text: attachMarker(removeCitationsFromText(str(block.text) ?? ''), numbers) });
    } else if (block.type === 'web_search_tool_result') {
      if (Array.isArray(block.content)) {
        for (const r of block.content as Block[]) {
          const url = str(r.url);
          if (url) keep(registry.add({ url, title: str(r.title) ?? '', pageAge: str(r.page_age) }, agentId));
        }
      }
      parts.push({ kind: 'tool' });
    } else if (block.type === 'web_fetch_tool_result') {
      const page = block.content as Block | undefined;
      const url = page && str(page.url);
      if (url) {
        const doc = page.content as Block | undefined;
        const title = doc ? str(doc.title) : undefined;
        if (title) fetchedByTitle.set(title, url);
        keep(registry.add({ url, title: title ?? '' }, agentId));
      }
      parts.push({ kind: 'tool' });
    } else if (block.type === 'server_tool_use') {
      parts.push({ kind: 'tool' });
    }
  }
  for (const c of result.citations) keep(registry.add(c, agentId));

  return { text: reportText(parts, result.text), urls: [...urls] };
}

/** The final report: from the last "## Findings report" heading, else the text after the last tool call. */
function reportText(parts: Part[], fallback: string): string {
  const texts = parts.flatMap((p) => (p.kind === 'text' ? [p.text] : []));
  const full = texts.length ? texts.join('') : removeCitationsFromText(fallback);
  const headings = [...full.matchAll(REPORT_HEADING_RE)];
  if (headings.length) {
    const last = headings[headings.length - 1];
    return full.slice((last.index ?? 0) + last[0].length).trim();
  }
  const lastTool = parts.findLastIndex((p) => p.kind === 'tool');
  const tail = parts
    .slice(lastTool + 1)
    .flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    .join('')
    .trim();
  return tail.length >= MIN_TAIL ? tail : full.trim();
}

/* ───────────────────────── Evidence and renumbering ───────────────────────── */

/** Source numbers that the agents' findings cite: the evidence the writer may use. */
export function evidenceNumbers(agents: AgentState[], sources: Source[]): Set<number> {
  const known = new Set(sources.map((s) => s.n));
  const out = new Set<number>();
  for (const a of agents) {
    if (!a.findings) continue;
    for (const n of scanCitations(a.findings)) if (known.has(n)) out.add(n);
  }
  return out;
}

/**
 * Renumber for the finished document: the first citation becomes [1] and cited sources
 * come first (cited: true); after them come up to `maxUncited` other sources — pages the
 * findings relied on first, then pages more agents found. Markers are rewritten everywhere,
 * including inside block JSON strings.
 */
export function renumberForDocument(
  content: string,
  sources: Source[],
  opts: { evidence: ReadonlySet<number>; maxUncited: number },
): { content: string; sources: Source[] } {
  const byN = new Map(sources.map((s) => [s.n, s]));
  const order = scanCitations(content).filter((n) => byN.has(n));
  const map = new Map(order.map((n, i) => [n, i + 1]));
  const cited = order.map((n, i) => ({ ...byN.get(n)!, n: i + 1, cited: true }));
  const rest = sources
    .filter((s) => !map.has(s.n))
    .sort(
      (a, b) =>
        Number(opts.evidence.has(b.n)) - Number(opts.evidence.has(a.n)) ||
        (b.agentIds?.length ?? 0) - (a.agentIds?.length ?? 0) ||
        a.n - b.n,
    )
    .slice(0, opts.maxUncited)
    .map((s, i) => ({ ...s, n: cited.length + i + 1, cited: false }));
  return { content: rewriteCitations(content, map), sources: [...cited, ...rest] };
}
