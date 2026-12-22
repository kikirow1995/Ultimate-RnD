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

/** The same model, whether or not the id carries a date. */
const sameModel = (a: string, b: string) => a.replace(/-\d{8}$/, '') === b.replace(/-\d{8}$/, '');

interface Handoff {
  from?: { model?: string | null } | null;
  trigger?: { category?: string | null } | null;
}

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
    // The server's tool loop also lists several attempts, all on one model. Only an attempt
    // that was followed by another model handed over, and its fallback block says why.
    const attempts = iterations.filter((it) => it.type === 'message' || it.type === 'fallback_message');
    const handoffs = msg.content.filter((b) => b.type === 'fallback') as Handoff[];
    const last = attempts.length - 1;
    const declined = new Map<unknown, string | null | undefined>();
    attempts.forEach((it, i) => {
      const model = it.model || msg.model;
      const next = attempts[i + 1];
      if (!next || sameModel(model, next.model || msg.model)) return;
      const at = handoffs.findIndex((h) => h.from?.model != null && sameModel(h.from.model, model));
      const [handoff] = handoffs.splice(at >= 0 ? at : 0, 1);
      declined.set(it, handoff?.trigger?.category);
    });
    for (const it of iterations) {
      const model = it.model || msg.model;
      const out = it.output_tokens ?? 0;
      if (declined.has(it) && !billedRefusal(declined.get(it), out)) continue;
      if (it === attempts[last] && refused && !billedRefusal(finalCategory, out)) continue;
      add(byModel, model, { ...usageFromApi(model, it), requests: 0 });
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
