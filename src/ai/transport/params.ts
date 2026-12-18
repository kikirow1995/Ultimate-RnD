/**
 * Builds the Messages API request for one callClaude call from its options, the model's
 * capabilities and the user's settings. Pure: no network, no state.
 *
 * Rules (see docs/CONTRACTS.md, Claude API facts): adaptive thinking only where the model
 * supports it; effort only where supported (clamped); top-level auto prompt caching; web
 * tools in the model's versions; server-side refusal fallbacks on the beta endpoint. Never
 * sends temperature/top_p/top_k, tool_choice, budget_tokens or an assistant prefill.
 */
import type {
  BetaMessageParam,
  BetaMessageStreamParams,
  BetaOutputConfig,
  BetaToolUnion,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { effortFor, type ModelInfo } from '@/lib/models';
import type { Effort } from '@/types';

export const DEFAULT_MAX_TOKENS = 32_000;
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** The parts of CallOptions that shape the request (structurally compatible with it). */
export interface RequestInput {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string | Record<string, unknown>[] }[];
  maxTokens?: number;
  effort?: Effort;
  showThinking?: boolean;
  web?: {
    search?: { maxUses: number; allowedDomains?: string[]; blockedDomains?: string[] };
    fetch?: { maxUses: number; maxContentTokens?: number };
  };
}

export interface RequestPrefs {
  serverFallbacks: boolean;
  showThinking: boolean;
}

export interface BuiltRequest {
  params: BetaMessageStreamParams;
  /** Server-side fallbacks are on for this request. */
  fallbacks: boolean;
}

/**
 * Turns as API message params. Content blocks are passed through untouched: assistant
 * turns are replayed exactly as the API returned them (thinking blocks and signatures
 * included), which the API requires.
 */
export function toMessageParams(turns: RequestInput['messages']): BetaMessageParam[] {
  // Blocks came from the API (or are simple text/document blocks built by callers); the
  // API validates them, so a structural cast is all that is needed here.
  return turns.map((t): BetaMessageParam =>
    t.role === 'user'
      ? { role: 'user', content: t.content as Extract<BetaMessageParam, { role: 'user' }>['content'] }
      : { role: 'assistant', content: t.content as Extract<BetaMessageParam, { role: 'assistant' }>['content'] },
  );
}

function webTools(web: RequestInput['web'], model: ModelInfo): BetaToolUnion[] {
  const tools: BetaToolUnion[] = [];
  const search = web?.search;
  if (search && search.maxUses > 0) {
    // allowed_domains and blocked_domains can't be combined: an allow-list wins.
    const domains = search.allowedDomains?.length
      ? { allowed_domains: search.allowedDomains }
      : search.blockedDomains?.length
        ? { blocked_domains: search.blockedDomains }
        : {};
    const base = { name: 'web_search' as const, max_uses: Math.floor(search.maxUses), ...domains };
    tools.push(model.webSearchTool === 'web_search_20260318' ? { ...base, type: 'web_search_20260318' } : { ...base, type: 'web_search_20250305' });
  }
  const fetch = web?.fetch;
  if (fetch && fetch.maxUses > 0) {
    const base = {
      name: 'web_fetch' as const,
      max_uses: Math.floor(fetch.maxUses),
      ...(fetch.maxContentTokens ? { max_content_tokens: Math.floor(fetch.maxContentTokens) } : {}),
    };
    tools.push(model.webFetchTool === 'web_fetch_20260318' ? { ...base, type: 'web_fetch_20260318' } : { ...base, type: 'web_fetch_20250910' });
  }
  return tools;
}

export function buildRequest(
  modelId: string,
  input: RequestInput,
  model: ModelInfo,
  prefs: RequestPrefs,
  format?: Record<string, unknown>,
): BuiltRequest {
  const maxTokens = Math.max(1, Math.min(Math.floor(input.maxTokens ?? DEFAULT_MAX_TOKENS), model.maxOutput));
  const showThinking = input.showThinking ?? prefs.showThinking;
  const effort = effortFor(model, input.effort ?? 'high');
  const tools = webTools(input.web, model);
  const fallbacks = prefs.serverFallbacks && model.serverFallback;

  const outputConfig: BetaOutputConfig = {};
  if (effort) outputConfig.effort = effort;
  if (format && model.structuredOutputs) outputConfig.format = { type: 'json_schema', schema: format };

  // A model without structured outputs gets the schema as an instruction instead.
  const system =
    format && !model.structuredOutputs
      ? `${input.system}\n\nReply with only a JSON value (no prose, no code fences) that matches this JSON Schema:\n${JSON.stringify(format)}`
      : input.system;

  const params: BetaMessageStreamParams = {
    model: modelId,
    max_tokens: maxTokens,
    messages: toMessageParams(input.messages),
    cache_control: { type: 'ephemeral' },
    ...(system.trim() ? { system } : {}),
    ...(model.adaptiveThinking ? { thinking: { type: 'adaptive', display: showThinking ? 'summarized' : 'omitted' } } : {}),
    ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
    ...(tools.length ? { tools } : {}),
    ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' } : {}),
  };
  return { params, fallbacks };
}
