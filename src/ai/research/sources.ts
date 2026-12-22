/**
 * The job-wide source registry and everything that turns raw web results into numbered
 * sources: de-duplication (normaliseUrl), stable numbers, which agents found each page,
 * converting an agent's cited answer into findings text with [n] markers, and the final
 * renumbering so a document's first citation is [1].
 */
import type { CallResult, FoundSource } from '@/ai/call';
import { CitationReader } from '@/ai/transport/blocks';
import { normaliseUrl } from '@/db/repo';
import { domainOf, safeHref, truncate } from '@/lib/utils';
import type { AgentState, Job, Source } from '@/types';
import { formatCitationGroup, removeCitationsFromText, rewriteCitations, scanCitations } from './citations';

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * A citation marker has at most three digits, and a big team turns up well over a thousand
 * pages. So a page gets its citation number when it is first cited; until then it has one from
 * here up, which no marker can carry.
 */
const UNCITED_FROM = 1000;

export class SourceRegistry {
  /** The job's own array (mutated in place, so saving the job saves the registry). */
  readonly list: Source[];
  private readonly byKey = new Map<string, Source>();
  private nextCited = 1;
  private nextFound = UNCITED_FROM;

  constructor(list: Source[]) {
    this.list = list;
    for (const s of list) {
      this.byKey.set(normaliseUrl(s.url), s);
      if (s.n < UNCITED_FROM) this.nextCited = Math.max(this.nextCited, s.n + 1);
      else this.nextFound = Math.max(this.nextFound, s.n + 1);
    }
  }

  /** Register a page that is cited: from now on it has a number that markers can carry. */
  cite(found: FoundSource, agentId?: string): Source | undefined {
    const src = this.add(found, agentId);
    if (!src || src.n < UNCITED_FROM) return src;
    if (this.nextCited >= UNCITED_FROM) return undefined;
    src.n = this.nextCited++;
    return src;
  }

  /** Register a page (or merge what we learnt about it). Non-http(s) URLs are ignored. */
  add(found: FoundSource, agentId?: string): Source | undefined {
    const url = safeHref(found.url);
    if (!url) return undefined;
    const key = normaliseUrl(url);
    const title = truncate(clean(found.title), 200);
    let src = this.byKey.get(key);
    if (!src) {
      src = { n: this.nextFound++, url, title: title || domainOf(url), site: domainOf(url) };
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
/** The parts of an answer in order: its text, and the places where tools or reasoning came in between. */
type Part = { kind: 'text'; text: string } | { kind: 'tool' } | { kind: 'pause' };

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
  /** The agent got as far as its "## Findings report" heading. */
  hasReport: boolean;
}

/**
 * Convert an agent's answer into findings text. Citations come back as structured objects
 * on text blocks: search results by URL, opened pages by title and quote (CitationReader
 * works out which page). Each cited block gets the registry number(s) of its sources.
 * Bracketed numbers the model typed itself are removed: they would not match the registry.
 */
export function extractFindings(result: Pick<CallResult, 'content' | 'searchResults' | 'citations' | 'text'>, registry: SourceRegistry, agentId: string): Findings {
  const urls = new Set<string>();
  const keep = (s: Source | undefined) => {
    if (s) urls.add(s.url);
    return s;
  };
  const reader = new CitationReader();
  const parts: Part[] = [];

  for (const r of result.searchResults) keep(registry.add(r, agentId));

  for (const block of result.content) {
    const cited = reader.read(block);
    if (block.type === 'text') {
      const numbers = [...new Set(cited.flatMap((c) => keep(registry.cite(c, agentId))?.n ?? []))];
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
      if (url) keep(registry.add({ url, title: str((page.content as Block | undefined)?.title) ?? '' }, agentId));
      parts.push({ kind: 'tool' });
    } else if (block.type === 'server_tool_use') {
      parts.push({ kind: 'tool' });
    } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
      parts.push({ kind: 'pause' });
    }
  }
  for (const c of result.citations) keep(registry.add(c, agentId));

  return { ...reportText(parts, result.text), urls: [...urls] };
}

/** Text in reading order. What was written before and after a tool call are separate paragraphs. */
function joinParts(parts: Part[]): string {
  let out = '';
  let gap = false;
  for (const p of parts) {
    if (p.kind !== 'text') {
      gap = true;
      continue;
    }
    if (!p.text) continue;
    out += (gap && out && !/\s$/.test(out) ? '\n\n' : '') + p.text;
    gap = false;
  }
  return out;
}

/** The final report: from the last "## Findings report" heading, else the text after the last tool call. */
function reportText(parts: Part[], fallback: string): { text: string; hasReport: boolean } {
  const full = parts.some((p) => p.kind === 'text') ? joinParts(parts) : removeCitationsFromText(fallback);
  const headings = [...full.matchAll(REPORT_HEADING_RE)];
  if (headings.length) {
    const last = headings[headings.length - 1];
    return { text: full.slice((last.index ?? 0) + last[0].length).trim(), hasReport: true };
  }
  const lastTool = parts.findLastIndex((p) => p.kind === 'tool');
  const tail = joinParts(parts.slice(lastTool + 1)).trim();
  return { text: tail.length >= MIN_TAIL ? tail : full.trim(), hasReport: false };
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

/** Every number the writer may use: what the findings cite and, in an update, what the document cited already. */
export function citableNumbers(job: Pick<Job, 'agents' | 'sources' | 'base'>): Set<number> {
  const out = evidenceNumbers(job.agents, job.sources);
  for (const n of job.base?.cites ?? []) out.add(n);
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
