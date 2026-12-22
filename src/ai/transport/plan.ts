/**
 * Asking Claude on the viewer's own plan, when the app runs inside Claude (see src/hosted).
 * This takes the place of the Messages API behind the same CallOptions and CallResult, so the
 * rest of the app doesn't notice. What is different:
 *
 * - Only text goes in and out: no system prompt (it becomes the first turn), no files, no
 *   reasoning, no opening of web pages.
 * - A web search returns its sources as a list. Claude marks each claim with the address it
 *   came from, and the marks become ordinary citations, but only for pages in that list.
 * - A failed request is never sent again by itself: it comes out of the plan's limits.
 */
import type { CallOptions, CallResult, FoundSource } from '../call';
import { acquireSlot } from '../limiter';
import { codeOf, type PlanTier, type SampleResult, type SampleTurn } from '@/hosted/claude';
import { connectPlan, planLost, usePlan } from '@/hosted/plan';
import { emptyUsage } from '@/lib/models';
import { liveModelInfo } from '@/lib/modelsLive';
import type { Effort } from '@/types';
import { citationsOf, CitationReader, joinText, normalizeUrl, SourceList, type Block } from './blocks';
import { safeCall } from './collector';
import { PlanError } from './planError';
import { abortError } from './retry';

/** The most text one request may hold, a little under what Claude takes (256 KiB). */
export const MAX_PROMPT_BYTES = 250_000;

/** After "you've reached your limit", requests already lined up fail at once instead of being sent. */
const LIMIT_PAUSE_MS = 30_000;
let limitedUntil = 0;

/* ───────────────────────────── The prompt ───────────────────────────── */

const WEB_RULES = `How this app reads your answer. These rules replace anything above about citations, web addresses, and how many searches or pages you may use:
- You can search the web, but you can't open a particular page. Work from what the search results tell you, and search again when they are thin.
- Right after every claim that comes from the web, put the address of the page it comes from in double square brackets: "Sales rose 41% in 2025 [[https://example.com/report]]." For several pages: [[https://a.example/one]][[https://b.example/two]]. The app turns these into numbered citations and removes them from the text.
- Copy each address exactly as the search gave it. Use only pages your searches returned, never an address from memory, and don't put citations in headings or inside code blocks.
- Write no other links, footnotes or lists of sources.`;

const NO_WEB_RULE =
  "Web search isn't available here, whatever the instructions above say. Answer from your own knowledge, say plainly that you couldn't check it online, and don't cite web pages.";

const PLAIN_RULE = 'You have no tools here. Reply with what is asked for and nothing else: no preamble, and no remarks about these instructions.';

const jsonRule = (schema: Record<string, unknown>) =>
  `Reply with only a JSON value (no prose, no code fences) that matches this JSON Schema:\n${JSON.stringify(schema)}`;

/** A turn's content as plain text. Earlier answers keep the addresses they cited, in the form asked for above. */
function flatten(content: string | Block[]): string {
  if (typeof content === 'string') return content;
  if (content.some((b) => b.type === 'document' || b.type === 'image')) throw new PlanError('no_files');
  return joinText(
    content.map((b) => {
      const cited = b.type === 'text' ? citationsOf(b) : [];
      return cited.length ? { ...b, text: `${String(b.text)} ${cited.map((c) => `[[${c.url}]]`).join('')}` } : b;
    }),
  );
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Cut `text` to about `max` bytes by leaving out its middle. */
function shorten(text: string, max: number): string {
  const note = '\n\n[… Part of this material was left out here to fit …]\n\n';
  const room = Math.max(0, max - bytes(note));
  const keep = Math.floor((text.length * room) / bytes(text));
  return `${text.slice(0, Math.ceil(keep * 0.7))}${note}${text.slice(text.length - Math.floor(keep * 0.3))}`;
}

/** Keep the whole prompt under the limit by shortening its longest turns. The instructions stay whole. */
function fit(turns: SampleTurn[]): SampleTurn[] {
  const out = turns.map((t) => ({ ...t }));
  for (let i = 0; i < 20; i++) {
    const over = out.reduce((n, t) => n + bytes(t.content), 0) - MAX_PROMPT_BYTES;
    if (over <= 0) return out;
    const longest = out.slice(1).reduce((a, b) => (b.content.length > a.content.length ? b : a), out[1]);
    if (!longest || bytes(longest.content) < 2_000) break;
    longest.content = shorten(longest.content, Math.max(1_000, bytes(longest.content) - over - 200));
  }
  throw new PlanError('prompt_too_large');
}

export function planTurns(opts: Pick<CallOptions, 'system' | 'messages'>, web: boolean, searches: boolean, format?: Record<string, unknown>): SampleTurn[] {
  const rules = [web ? (searches ? WEB_RULES : NO_WEB_RULE) : PLAIN_RULE];
  if (format) rules.push(jsonRule(format));
  const turns: SampleTurn[] = [{ role: 'user', content: `<instructions>\n${opts.system}\n\n${rules.join('\n\n')}\n</instructions>` }];
  for (const m of opts.messages) {
    const content = flatten(m.content);
    if (content.trim()) turns.push({ role: m.role, content });
  }
  // The last word has to be ours.
  if (turns[turns.length - 1].role === 'assistant') turns.push({ role: 'user', content: 'Carry on.' });
  return fit(turns);
}

/* ───────────────────────────── The answer ───────────────────────────── */

/** "[[https://…]]", with the space before it. A mark can hold several addresses. */
const MARK_RE = /[ \t]*\[\[\s*(https?:\/\/[^\]\n]+?)\s*\]\]/g;
const MARK_START = '[[http';

/** What of a half-written answer can be shown: without marks, and holding back what may become one. */
export function visibleText(text: string): string {
  let end = text.length;
  const open = text.lastIndexOf('[[');
  const last = text.lastIndexOf('[');
  const from = open !== -1 && open >= last - 1 ? open : last;
  if (from !== -1) {
    const tail = text.slice(from);
    if (MARK_START.startsWith(tail) || (tail.startsWith(MARK_START) && !tail.includes(']]') && !tail.includes('\n'))) end = from;
  }
  return text.slice(0, end).replace(/[ \t]+$/, '').replace(MARK_RE, '');
}

/** The answer as the API would have sent it: the pages found, then text blocks that cite them. */
export function answerBlocks(text: string, sources: FoundSource[]): Block[] {
  const known = new Map(sources.map((s) => [normalizeUrl(s.url), s]));
  const blocks: Block[] = [];
  if (sources.length) {
    blocks.push({ type: 'web_search_tool_result', content: sources.map((s) => ({ type: 'web_search_result', url: s.url, title: s.title })) });
  }
  let plain = '';
  const push = (cited: FoundSource[]) => {
    if (cited.length && plain.trim()) {
      const citations = cited.map((s) => ({ type: 'web_search_result_location', url: s.url, title: s.title }));
      blocks.push({ type: 'text', text: plain, citations });
      plain = '';
    }
  };
  let at = 0;
  for (const mark of text.matchAll(MARK_RE)) {
    const before = text.slice(at, mark.index);
    const urls = mark[1].split(/[\s,;|]+/).filter((u) => /^https?:\/\//.test(u));
    const cited = urls.flatMap((u) => known.get(normalizeUrl(u)) ?? []);
    at = mark.index + mark[0].length;
    const previous = blocks[blocks.length - 1];
    if (!before && !plain && cited.length && Array.isArray(previous?.citations)) {
      // Two marks in a row belong to the same claim.
      previous.citations.push(...cited.map((s) => ({ type: 'web_search_result_location', url: s.url, title: s.title })));
      continue;
    }
    plain += before;
    push(cited);
  }
  plain += text.slice(at);
  if (plain) blocks.push({ type: 'text', text: plain });
  return blocks;
}

function foundIn(result: SampleResult): FoundSource[] {
  const list = new SourceList();
  for (const s of result.sources ?? []) {
    if (typeof s?.url !== 'string' || !/^https?:\/\//i.test(s.url)) continue;
    list.add({ url: s.url, title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : new URL(s.url).hostname });
  }
  return list.list();
}

/* ───────────────────────────── The request ───────────────────────────── */

const TIERS: Record<string, PlanTier> = { haiku: 'quick', sonnet: 'default' };
/** What each tier runs on, when it isn't the model asked for. */
const TIER_MODEL: Record<PlanTier, string> = { quick: 'claude-haiku', default: 'claude-sonnet', complex: 'claude-opus' };

const planEffort = (effort: Effort): 'low' | 'medium' | 'high' => (effort === 'low' || effort === 'medium' ? effort : 'high');

/** Nothing is billed, and Claude doesn't say how much of the plan's limits it took. */
const planUsage = () => ({ ...emptyUsage(), requests: 1 });

/** One request on the viewer's plan. Throws PlanError (see describeError) or an AbortError. */
export async function runOnPlan(opts: CallOptions, format?: Record<string, unknown>): Promise<CallResult> {
  const sample = await connectPlan();
  if (!sample) throw new PlanError('unavailable');
  const web = !!opts.web?.search || !!opts.web?.fetch;
  const searches = web && usePlan.getState().webSearch;
  const input = planTurns(opts, web, searches, format);
  const model = liveModelInfo(opts.model);

  const release = await acquireSlot(opts.signal, () => safeCall(opts.onStatus, 'queued'));
  let shown = '';
  let result: SampleResult | null = null;
  try {
    if (Date.now() < limitedUntil) throw new PlanError('usage_limit');
    if (opts.signal?.aborted) throw abortError();
    safeCall(opts.onStatus, 'running');
    result = await sample(input, {
      cache: false,
      model: opts.model,
      modelTier: TIERS[model.family] ?? 'complex',
      ...(opts.effort ? { effort: planEffort(opts.effort) } : {}),
      ...(searches ? { webSearch: true as const } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      onText: ({ text }) => {
        const next = searches ? visibleText(text) : text;
        // (Shorter for a moment when what looked like ordinary text turns into a mark.)
        if (next.length <= shown.length || !next.startsWith(shown)) return;
        const delta = next.slice(shown.length);
        shown = next;
        safeCall(opts.onText, delta);
      },
    });
  } catch (err) {
    if (codeOf(err) !== 'refused') throw planFailure(err, opts.signal);
  } finally {
    release();
  }
  // What was shown so far is void, as with a refusal from the API.
  if (!result) return { text: '', content: [], citations: [], searchResults: [], stopReason: 'refusal', refused: true, model: opts.model, usage: planUsage() };

  const sources = searches ? foundIn(result) : [];
  const content: Block[] = searches ? answerBlocks(result.text, sources) : [{ type: 'text', text: result.text }];
  const text = joinText(content);
  if (sources.length) safeCall(opts.onSearchResults, sources);
  if (text !== shown) {
    if (text.startsWith(shown)) safeCall(opts.onText, text.slice(shown.length));
    else {
      safeCall(opts.onRestart);
      safeCall(opts.onText, text);
    }
  }

  const answeredBy = result.modelApplied ? opts.model : TIER_MODEL[result.modelTierApplied ?? 'default'];
  if (answeredBy !== opts.model) safeCall(opts.onFallback, opts.model, answeredBy, 'unavailable');
  const citations = new SourceList();
  const reader = new CitationReader();
  for (const block of content) reader.read(block).forEach((s) => citations.add(s));
  return {
    text,
    content,
    citations: citations.list(),
    searchResults: sources,
    stopReason: result.truncated ? 'max_tokens' : 'end_turn',
    refused: false,
    model: answeredBy,
    usage: planUsage(),
  };
}

/** What a rejected request means for the app. */
function planFailure(err: unknown, signal?: AbortSignal): unknown {
  if (err instanceof PlanError || err instanceof DOMException) return err;
  const code = codeOf(err);
  if (code === 'cancelled' || signal?.aborted) return abortError();
  if (code === 'not_granted') planLost('declined');
  if (code === 'sampling_disabled' || code === 'not_declared' || code.startsWith('capability_')) planLost('unavailable');
  if (code === 'rate_limited') {
    const own = (err as { reason?: unknown }).reason === 'usage_limit';
    if (own) limitedUntil = Date.now() + LIMIT_PAUSE_MS;
    return new PlanError(own ? 'usage_limit' : 'rate_limited');
  }
  return new PlanError(code);
}

/** For tests. */
export function resetPlanPause(): void {
  limitedUntil = 0;
}
