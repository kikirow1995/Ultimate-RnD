// STUB — to be replaced by the AI-engine agent (A1). Keep the export names and signatures.
/**
 * One place where the app talks to the Messages API: streaming, adaptive thinking,
 * effort, server-side refusal fallbacks, web search / fetch server tools, pause_turn
 * continuation, refusal handling, usage + cost recording, retries and the global
 * concurrency limit (settings.maxParallel).
 */
import type { z } from 'zod';
import type { Effort, ID, UsageKind, UsageTotals } from '@/types';
import { emptyUsage } from '@/lib/models';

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
  fetch?: { maxUses: number };
}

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
  /** The request was refused and re-run on another model (server-side fallback). */
  onFallback?: (from: string, to: string) => void;
  /** Automatic retry after a transient error. */
  onRetry?: (attempt: number, waitMs: number, reason: string) => void;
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

/** Stream one request (with pause_turn continuation). Throws on API errors (use describeError). */
export async function callClaude(opts: CallOptions): Promise<CallResult> {
  void opts;
  return { text: '', content: [], citations: [], searchResults: [], stopReason: null, refused: false, model: opts.model, usage: emptyUsage() };
}

/**
 * Structured output (output_config.format with a JSON schema derived from `schema`),
 * validated with zod. No web tools (structured outputs cannot be combined with citations).
 */
export async function callStructured<T>(
  opts: Omit<CallOptions, 'web'> & { schema: z.ZodType<T>; schemaName?: string },
): Promise<{ data: T; result: CallResult }> {
  void opts;
  throw new Error('not implemented');
}
