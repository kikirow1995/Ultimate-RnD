/**
 * Reading assistant content blocks: answer text, web sources, citations, and which blocks
 * are safe to send back on the next request after a model fallback.
 *
 * Blocks are handled as plain records (as CallResult exposes them) with runtime checks,
 * so beta and future block types pass through untouched.
 */
import type { FoundSource } from '../call';

export type Block = Record<string, unknown>;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/* ───────────────────────────── URLs and source lists ───────────────────────────── */

const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|ref_src)$/i;

/** A key that treats trivially different URLs to the same page as one. */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k));
    params.sort(([a], [b]) => a.localeCompare(b));
    const query = params.length ? `?${new URLSearchParams(params).toString()}` : '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${u.port ? `:${u.port}` : ''}${path}${query}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Ordered, de-duplicated sources. A repeat fills in whatever the first sighting lacked. */
export class SourceList {
  private readonly byKey = new Map<string, FoundSource>();

  add(source: FoundSource): void {
    const key = normalizeUrl(source.url);
    const existing = this.byKey.get(key);
    if (!existing) {
      this.byKey.set(key, { ...source });
      return;
    }
    if (!existing.title || existing.title === hostOf(existing.url)) existing.title = source.title || existing.title;
    existing.pageAge ??= source.pageAge;
    existing.snippet ??= source.snippet;
  }

  list(): FoundSource[] {
    return [...this.byKey.values()].map((s) => ({ ...s }));
  }
}

/** Pages listed by a web_search_tool_result block (empty for its error variant). */
export function searchResultsOf(block: Block): FoundSource[] {
  if (block.type !== 'web_search_tool_result' || !Array.isArray(block.content)) return [];
  const out: FoundSource[] = [];
  for (const r of block.content as Block[]) {
    const url = str(r?.url);
    if (r?.type !== 'web_search_result' || !url) continue;
    const pageAge = str(r.page_age);
    out.push({ url, title: str(r.title) ?? hostOf(url), ...(pageAge ? { pageAge } : {}) });
  }
  return out;
}

/** Web pages a text block cites (citations without a URL, such as document locations, are skipped). */
export function citationsOf(block: Block): FoundSource[] {
  if (block.type !== 'text' || !Array.isArray(block.citations)) return [];
  const out: FoundSource[] = [];
  for (const c of block.citations as Block[]) {
    const url = c?.type === 'web_search_result_location' ? str(c.url) : c?.type === 'search_result_location' ? str(c.source) : undefined;
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const snippet = str(c.cited_text);
    out.push({ url, title: str(c.title) ?? hostOf(url), ...(snippet ? { snippet: snippet.trim() } : {}) });
  }
  return out;
}

/* ───────────────────────────── Text ───────────────────────────── */

/**
 * What goes between the text written so far and the next text block. Consecutive text
 * blocks (split by citations) and a model handoff continue the same sentence; text after a
 * tool call or thinking starts a new paragraph.
 */
export function textSeparator(prevType: unknown, textSoFar: string): string {
  if (prevType === undefined || prevType === 'text' || prevType === 'fallback') return '';
  if (!textSoFar || /\s$/.test(textSoFar)) return '';
  return '\n\n';
}

/** All answer text in reading order. */
export function joinText(blocks: readonly Block[]): string {
  let out = '';
  blocks.forEach((b, i) => {
    const text = b.type === 'text' ? str(b.text) : undefined;
    if (text) out += textSeparator(blocks[i - 1]?.type, out) + text;
  });
  return out;
}

/* ───────────────────────────── Fallback replay ───────────────────────────── */

/** Dropped before the last fallback block when echoing a turn (Anthropic's replay rules). */
const DROP_BEFORE_FALLBACK = new Set(['thinking', 'redacted_thinking', 'connector_text', 'tool_use']);

/**
 * The blocks to send back as the assistant turn. After a mid-answer model fallback, blocks
 * the declining model produced before the last `fallback` block are dropped (thinking,
 * client tool calls, server tool calls without a result); the `fallback` block stays put.
 */
export function replayable(content: readonly Block[]): Block[] {
  let last = -1;
  content.forEach((b, i) => {
    if (b.type === 'fallback') last = i;
  });
  if (last === -1) return [...content];
  const answered = new Set(content.map((b) => b.tool_use_id).filter((id): id is string => typeof id === 'string'));
  return content.filter((b, i) => {
    if (i >= last) return true;
    if (typeof b.type === 'string' && DROP_BEFORE_FALLBACK.has(b.type)) return false;
    if (b.type === 'server_tool_use') return typeof b.id === 'string' && answered.has(b.id);
    return true;
  });
}
