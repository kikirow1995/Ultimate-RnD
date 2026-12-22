/**
 * One place where the app talks to the Messages API: streaming, adaptive thinking,
 * effort, server-side refusal fallbacks, web search / fetch server tools, pause_turn
 * continuation, refusal handling, usage + cost recording, retries and the global
 * concurrency limit (settings.maxParallel).
 *
 * Request building lives in transport/params.ts, stream handling in transport/collector.ts,
 * cost in transport/meter.ts and retry timing in transport/retry.ts. Inside Claude, requests go
 * through the viewer's own plan instead (transport/plan.ts).
 */
import type { z } from 'zod';
import type { BetaMessage, BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type Anthropic from '@anthropic-ai/sdk';
import type { Effort, ID, UsageKind, UsageTotals } from '@/types';
import { HOSTED } from '@/lib/hosted';
import { addUsage, emptyUsage } from '@/lib/models';
import { liveModelInfo } from '@/lib/modelsLive';
import { getSettings } from '@/stores/settings';
import { describeError, getClient, isAbortError, OutputFormatError, RefusalError, UnfinishedTurnError } from './client';
import { acquireSlot } from './limiter';
import { parseStructured, toOutputSchema } from './schema';
import { recordUsage } from './usage';
import { isCutOff, resumable } from './transport/blocks';
import { CallCollector, safeCall } from './transport/collector';
import { meterMessage, totalOf, type MeteredMessage } from './transport/meter';
import { buildRequest, toMessageParams } from './transport/params';
import { runOnPlan } from './transport/plan';
import { abortError, retryDelay, retryPolicy, sleep, waitUntilReachable } from './transport/retry';
import { streamMessage, type StreamProgress } from './transport/stream';

/**
 * A conversation turn. `content` is a string or raw API content blocks. Assistant turns
 * that came back from callClaude must be passed back with their `content` blocks unchanged
 * (thinking blocks included). Never put text blocks that carry citations into a user turn:
 * pass plain text instead.
 */
export interface Turn {
  role: 'user' | 'assistant';
  content: string | Record<string, unknown>[];
}

/** A web page found by search or cited by the model. */
export interface FoundSource {
  url: string;
  title: string;
  pageAge?: string;
  /** Short quoted text (citations) or snippet. */
  snippet?: string;
}

export interface WebTools {
  search?: { maxUses: number; allowedDomains?: string[]; blockedDomains?: string[] };
  /** `maxContentTokens` caps how much of each fetched page enters the context (cost control). */
  fetch?: { maxUses: number; maxContentTokens?: number };
}

/** Where the request itself is: waiting for a free slot (settings.maxParallel) or running. */
export type CallStatus = 'queued' | 'running';

export interface CallHandlers {
  /** Summarised reasoning, streamed (only when showThinking). */
  onThinking?: (delta: string) => void;
  /** Final-answer text, streamed. */
  onText?: (delta: string) => void;
  /** The model started a web search. */
  onSearchQuery?: (query: string) => void;
  /** Results of a web search arrived. */
  onSearchResults?: (results: FoundSource[], query?: string) => void;
  /** The model fetched a page. */
  onFetch?: (url: string) => void;
  /**
   * Another model answered: the first one refused the request (server-side fallback), or, on the
   * viewer's own plan, wasn't available to them.
   */
  onFallback?: (from: string, to: string, why?: 'unavailable') => void;
  /** Automatic retry after a transient error. `attempt` is 1 for the first retry. */
  onRetry?: (attempt: number, waitMs: number, reason: string) => void;
  /**
   * Everything streamed so far through onText/onThinking is void (a request failed part-way
   * and is being retried, or structured output is being repaired). Clear it: text from
   * earlier, completed parts of the call is sent again right after.
   */
  onRestart?: () => void;
  /** 'queued' while waiting for a free slot, 'running' once the request is sent. */
  onStatus?: (status: CallStatus) => void;
}

export interface CallOptions extends CallHandlers {
  /** What this call is for (usage accounting). */
  kind: UsageKind;
  jobId?: ID;
  docId?: ID;
  model: string;
  /** System prompt (prompt-cached). */
  system: string;
  messages: Turn[];
  /** Default 32000, clamped to the model's max output. */
  maxTokens?: number;
  /** Clamped to what the model supports; omitted where unsupported. */
  effort?: Effort;
  web?: WebTools;
  signal?: AbortSignal;
  /** Stream reasoning summaries (default: settings.showThinking). */
  showThinking?: boolean;
  /**
   * Cache the prompt for follow-up requests (default true). Turn it off for a one-off
   * request: writing the cache costs a quarter more than plain input.
   */
  cache?: boolean;
  /** How often the web tools may carry on after a pause (default 5). Raise it for long searches. */
  maxContinuations?: number;
}

export interface CallResult {
  /** All final text blocks joined. */
  text: string;
  /** Raw assistant content blocks (for replaying the turn). */
  content: Record<string, unknown>[];
  /** Pages the model cited in its text (deduplicated, in order of first citation). */
  citations: FoundSource[];
  /** Every search result seen (deduplicated). */
  searchResults: FoundSource[];
  stopReason: string | null;
  /** The model declined (stop_reason "refusal") and no fallback answered. */
  refused: boolean;
  refusalCategory?: string;
  /** Model that produced the final answer (differs from the request after a fallback). */
  model: string;
  usage: UsageTotals;
}

/** pause_turn continuations per call (server-side tool loops). */
const MAX_CONTINUATIONS = 5;

/** Structured output that stopped where it could no longer match the schema: nothing in it is usable. */
const SCHEMA_FAILED: string = 'schema_enforcement_failed';

/** Write usage records (one per model that ran) and return the totals. Never throws. */
async function record(message: MeteredMessage, opts: CallOptions): Promise<UsageTotals> {
  const parts = meterMessage(message);
  const at = Date.now();
  for (const { model, usage } of parts) {
    const { requests: _requests, ...totals } = usage;
    try {
      await recordUsage({ at, model, kind: opts.kind, ...(opts.jobId ? { jobId: opts.jobId } : {}), ...(opts.docId ? { docId: opts.docId } : {}), ...totals });
    } catch (err) {
      console.error('[ai] could not record usage', err);
    }
  }
  return totalOf(parts);
}

/** One HTTP request with automatic retries; each try holds a concurrency slot only while it runs. */
async function requestWithRetries(
  client: Anthropic,
  params: BetaMessageStreamParams,
  opts: CallOptions,
  collector: CallCollector,
): Promise<{ message: BetaMessage; usage: UsageTotals }> {
  let usage = emptyUsage();
  for (let attempt = 1; ; attempt++) {
    if (opts.signal?.aborted) throw abortError();
    const release = await acquireSlot(opts.signal, () => safeCall(opts.onStatus, 'queued'));
    safeCall(opts.onStatus, 'running');
    collector.beginRequest();
    const progress: StreamProgress = {};
    let failure: unknown;
    try {
      const message = await streamMessage(client, params, opts.signal, collector.onEvent, progress);
      usage = addUsage(usage, await record(message, opts));
      return { message, usage };
    } catch (err) {
      failure = err;
      // A request that failed part-way may still have been billed for its input.
      if (progress.snapshot) usage = addUsage(usage, await record(progress.snapshot, opts));
    } finally {
      release();
    }

    if (isAbortError(failure)) throw failure;
    if (opts.signal?.aborted) throw abortError();
    const info = describeError(failure);
    const unreachable = info.kind === 'network' && !progress.snapshot;
    const tries = unreachable && opts.jobId ? retryPolicy.maxUnreachable : retryPolicy.maxAttempts;
    if (!info.retryable || attempt >= tries) throw failure;
    // A backgrounded PWA loses its connections: resume once visible and online again.
    if (info.kind === 'network' || info.kind === 'timeout') await waitUntilReachable(opts.signal);
    const wait = retryDelay(attempt, info.retryAfterMs);
    safeCall(opts.onRetry, attempt, wait, info.title);
    await sleep(wait, opts.signal);
    collector.restart();
  }
}

async function run(opts: CallOptions, format?: Record<string, unknown>): Promise<CallResult> {
  if (opts.signal?.aborted) throw abortError();
  if (HOSTED) return runOnPlan(opts, format);
  const client = getClient();
  const settings = getSettings();
  const { params, fallbacks } = buildRequest(
    opts.model,
    opts,
    liveModelInfo(opts.model),
    { serverFallbacks: settings.serverFallbacks, showThinking: settings.showThinking },
    format,
  );
  const collector = new CallCollector(opts, opts.model, fallbacks);
  let usage = emptyUsage();
  let container: string | undefined;
  let final: BetaMessage | undefined;

  const rounds = Math.max(0, Math.round(opts.maxContinuations ?? MAX_CONTINUATIONS));
  for (let round = 0; round <= rounds; round++) {
    // pause_turn: send the turn so far back unchanged (as one assistant message) and the
    // server carries on. Keep the last container id: dynamic filtering runs code there.
    const body: BetaMessageStreamParams =
      round === 0
        ? params
        : {
            ...params,
            messages: [...params.messages, ...toMessageParams([{ role: 'assistant', content: collector.replayContent() }])],
            ...(container ? { container } : {}),
          };
    const { message, usage: used } = await requestWithRetries(client, body, opts, collector);
    usage = addUsage(usage, used);
    collector.commit(message);
    final = message;
    if (message.container?.id) container = message.container.id;
    if (message.stop_reason !== 'pause_turn') break;
  }
  // Still paused: handing back half-finished work as the answer would hide that.
  if (final?.stop_reason === 'pause_turn') throw new UnfinishedTurnError();
  return { ...collector.result(final!), usage };
}

/** Stream one request (with pause_turn continuation). Throws on API errors (use describeError). */
export async function callClaude(opts: CallOptions): Promise<CallResult> {
  return run(opts);
}

function repairPrompt(issues: string[], truncated: boolean): string {
  if (truncated)
    return 'Your reply was cut off because it was too long. Reply again with the complete JSON, and keep every text field brief.';
  return `Your reply did not match the required JSON schema:\n${issues.map((i) => `- ${i}`).join('\n')}\n\nReply again with the complete, corrected JSON only.`;
}

/** Claude's JSON from a reply, or from its last text block when an earlier part doesn't belong to it. */
function readStructured<T>(result: CallResult, schema: z.ZodType<T>, jsonSchema: Record<string, unknown>) {
  const whole = parseStructured(result.text, schema, jsonSchema);
  if (whole.ok) return whole;
  const texts = result.content.flatMap((b) => (b.type === 'text' && typeof b.text === 'string' && b.text.trim() ? [b.text] : []));
  if (texts.length < 2) return whole;
  const last = parseStructured(texts[texts.length - 1], schema, jsonSchema);
  return last.ok ? last : whole;
}

/**
 * Structured output (output_config.format with a JSON schema derived from `schema`),
 * validated with zod. No web tools (structured outputs cannot be combined with citations).
 * If the reply doesn't validate, one repair turn lists the problems and asks again.
 * Throws RefusalError if Claude declines, OutputFormatError if the repair also fails.
 */
export async function callStructured<T>(
  opts: Omit<CallOptions, 'web'> & { schema: z.ZodType<T>; schemaName?: string },
): Promise<{ data: T; result: CallResult }> {
  const { schema, schemaName, ...rest } = opts;
  // Mostly one-off prompts, so the cache is opt-in here.
  const base: CallOptions = { ...rest, cache: rest.cache ?? false, web: undefined };
  const jsonSchema = toOutputSchema(schema, schemaName);

  let first = await run(base, jsonSchema);
  if (first.stopReason === SCHEMA_FAILED) {
    // Such a reply can't be read or sent back, but the same request often works the second time.
    safeCall(opts.onRestart);
    const again = await run(base, jsonSchema);
    first = { ...again, usage: addUsage(first.usage, again.usage) };
    if (first.stopReason === SCHEMA_FAILED) throw new OutputFormatError(['the reply stopped before it matched the schema'], false);
  }
  if (first.refused) throw new RefusalError(first.refusalCategory, first.model);
  const parsed = readStructured(first, schema, jsonSchema);
  if (parsed.ok) return { data: parsed.data, result: first };

  safeCall(opts.onRestart);
  const turn = resumable(first.content);
  const messages: Turn[] = turn.length
    ? [...base.messages, { role: 'assistant', content: turn }, { role: 'user', content: repairPrompt(parsed.issues, isCutOff(first.stopReason)) }]
    : base.messages;
  const second = await run({ ...base, messages }, jsonSchema);
  const result = { ...second, usage: addUsage(first.usage, second.usage) };
  if (second.refused) throw new RefusalError(second.refusalCategory, second.model);
  if (second.stopReason === SCHEMA_FAILED) throw new OutputFormatError(['the reply stopped before it matched the schema'], false);
  const repaired = readStructured(second, schema, jsonSchema);
  if (!repaired.ok) throw new OutputFormatError(repaired.issues, isCutOff(second.stopReason));
  return { data: repaired.data, result };
}
