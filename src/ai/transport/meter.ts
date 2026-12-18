/**
 * What one API response cost, per model.
 *
 * Top-level `usage` covers only the attempt that produced the returned message. When a
 * server-side fallback ran (or compaction), `usage.iterations` lists every attempt with its
 * own model, so cost is summed per attempt at that model's prices. A refusal that came
 * before any output is billed only for some categories (Anthropic's refusal billing rules);
 * unbilled attempts are left out.
 */
import { addUsage, emptyUsage, usageFromApi } from '@/lib/models';
import type { UsageTotals } from '@/types';

/** Categories billed even when the refusal came before any output. */
const BILLED_PRE_OUTPUT = new Set(['bio', 'frontier_llm', 'reasoning_extraction']);

/** The fields of a Messages API response that metering reads. */
export interface MeteredMessage {
  model: string;
  content: readonly { type: string }[];
  stop_reason?: string | null;
  stop_details?: { category?: string | null } | null;
  usage?: {
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
    server_tool_use?: { web_search_requests?: number | null; web_fetch_requests?: number | null } | null;
    iterations?: readonly {
      type: string;
      model?: string | null;
      input_tokens?: number | null;
      output_tokens?: number | null;
      cache_read_input_tokens?: number | null;
      cache_creation_input_tokens?: number | null;
    }[] | null;
  } | null;
}

export interface ModelUsage {
  model: string;
  usage: UsageTotals;
}

const billedRefusal = (category: string | null | undefined, outputTokens: number) =>
  outputTokens > 0 || (category != null && BILLED_PRE_OUTPUT.has(category));

function add(map: Map<string, UsageTotals>, model: string, u: UsageTotals): void {
  map.set(model, addUsage(map.get(model) ?? emptyUsage(), u));
}

/**
 * Usage for one HTTP response, grouped by the model that ran each part. `requests` is 1 in
 * total (on the model that answered). Works on partial snapshots of failed streams too.
 */
export function meterMessage(msg: MeteredMessage): ModelUsage[] {
  const usage = msg.usage ?? {};
  const byModel = new Map<string, UsageTotals>();
  const refused = msg.stop_reason === 'refusal';
  const finalCategory = msg.stop_details?.category ?? null;
  const iterations = usage.iterations ?? [];

  if (iterations.length) {
    const attempts = iterations.filter((it) => it.type === 'message' || it.type === 'fallback_message');
    const handoffs = msg.content.filter((b) => b.type === 'fallback');
    const lastAttempt = attempts[attempts.length - 1];
    let declined = 0;
    for (const it of iterations) {
      const model = it.model || msg.model;
      const out = it.output_tokens ?? 0;
      const isAttempt = it.type === 'message' || it.type === 'fallback_message';
      if (isAttempt && it !== lastAttempt) {
        // An attempt that handed over to a fallback model: billed per its refusal category.
        const handoff = handoffs[declined++] as { trigger?: { category?: string | null } } | undefined;
        if (!billedRefusal(handoff?.trigger?.category, out)) continue;
      } else if (isAttempt && refused && !billedRefusal(finalCategory, out)) continue;
      const totals = usageFromApi(model, it);
      add(byModel, model, { ...totals, requests: 0 });
    }
  } else if (!refused || billedRefusal(finalCategory, usage.output_tokens ?? 0)) {
    // Tokens only here: tool use is added once below.
    add(byModel, msg.model, { ...usageFromApi(msg.model, { ...usage, server_tool_use: null }), requests: 0 });
  }

  // Server tool use (searches, fetches) and the request itself belong to the answering model.
  const tools = usageFromApi(msg.model, { server_tool_use: usage.server_tool_use ?? null });
  add(byModel, msg.model, { ...emptyUsage(), webSearches: tools.webSearches, webFetches: tools.webFetches, costUsd: tools.costUsd, requests: 1 });

  return [...byModel.entries()].map(([model, u]) => ({ model, usage: u }));
}

/** Sum of a list of per-model usages. */
export function totalOf(parts: readonly ModelUsage[]): UsageTotals {
  return parts.reduce((sum, p) => addUsage(sum, p.usage), emptyUsage());
}
