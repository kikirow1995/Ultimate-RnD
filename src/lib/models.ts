/**
 * Claude model catalog, capabilities and pricing.
 *
 * The app also asks the Models API (GET /v1/models) which models the user's key can use;
 * live capability data overrides these defaults where present (see mergeLiveModel).
 * Prices are USD per million tokens (first-party Claude API, standard tier).
 */
import type { Effort, RoleModels, UsageTotals } from '@/types';

export type ModelFamily = 'fable' | 'mythos' | 'opus' | 'sonnet' | 'haiku' | 'other';

export interface ModelInfo {
  id: string;
  name: string;
  family: ModelFamily;
  /** Short marketing-free description for the picker. */
  blurb: string;
  inputPrice: number;
  outputPrice: number;
  /** Price of cache reads ($/MTok). */
  cacheReadPrice: number;
  /** Price of 5-minute cache writes ($/MTok). */
  cacheWritePrice: number;
  contextWindow: number;
  maxOutput: number;
  /** Effort levels the model accepts; empty = the effort parameter is not supported. */
  efforts: Effort[];
  /** Adaptive thinking (`thinking: {type: "adaptive"}`) is supported. */
  adaptiveThinking: boolean;
  /** `fallbacks: "default"` (server-side refusal fallback) is supported. */
  serverFallback: boolean;
  /** Web tool versions: dynamic-filtering variants need Claude 4.6+. */
  webSearchTool: 'web_search_20260318' | 'web_search_20250305';
  webFetchTool: 'web_fetch_20260318' | 'web_fetch_20250910';
  structuredOutputs: boolean;
  /** Shown as a pill in the picker. */
  badge?: string;
  /** Listed in the picker by default (others appear only if the Models API returns them). */
  featured: boolean;
}

const ALL_EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

const base = {
  contextWindow: 1_000_000,
  maxOutput: 128_000,
  efforts: ALL_EFFORTS,
  adaptiveThinking: true,
  webSearchTool: 'web_search_20260318' as const,
  webFetchTool: 'web_fetch_20260318' as const,
  structuredOutputs: true,
};

export const MODEL_CATALOG: ModelInfo[] = [
  {
    ...base,
    id: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    family: 'fable',
    blurb: 'Most capable. Deepest reasoning for the hardest research.',
    inputPrice: 8,
    outputPrice: 40,
    cacheReadPrice: 0.2,
    cacheWritePrice: 10,
    serverFallback: true,
    badge: 'Most capable',
    featured: true,
  },
  {
    ...base,
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    family: 'opus',
    blurb: 'Excellent all-rounder for long, careful research and writing.',
    inputPrice: 4,
    outputPrice: 20,
    cacheReadPrice: 0.2,
    cacheWritePrice: 5,
    serverFallback: true,
    badge: 'Recommended',
    featured: true,
  },
  {
    ...base,
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    family: 'sonnet',
    blurb: 'Fast and smart. Great for parallel research agents.',
    inputPrice: 2,
    outputPrice: 10,
    cacheReadPrice: 0.1,
    cacheWritePrice: 2.5,
    serverFallback: true,
    badge: 'Balanced',
    featured: true,
  },
  {
    ...base,
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    family: 'haiku',
    blurb: 'Fastest and cheapest. Good for quick briefs and utility work.',
    inputPrice: 0.1,
    outputPrice: 0.5,
    cacheReadPrice: 0.01,
    cacheWritePrice: 0.125,
    serverFallback: false,
    badge: 'Fastest',
    featured: true,
  },
  {
    ...base,
    id: 'claude-fable-5-1',
    name: 'Claude Fable 5.1',
    family: 'fable',
    blurb: 'Previous Fable release.',
    inputPrice: 10,
    outputPrice: 50,
    cacheReadPrice: 0.25,
    cacheWritePrice: 12.5,
    serverFallback: true,
    featured: false,
  },
  {
    ...base,
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    family: 'opus',
    blurb: 'Previous Opus release.',
    inputPrice: 5,
    outputPrice: 25,
    cacheReadPrice: 0.5,
    cacheWritePrice: 6.25,
    serverFallback: true,
    featured: false,
  },
  {
    ...base,
    id: 'claude-sonnet-5',
    name: 'Claude Sonnet 5',
    family: 'sonnet',
    blurb: 'Previous Sonnet release.',
    inputPrice: 2,
    outputPrice: 10,
    cacheReadPrice: 0.2,
    cacheWritePrice: 2.5,
    serverFallback: false,
    featured: false,
  },
  {
    ...base,
    id: 'claude-opus-4-8',
    name: 'Claude Opus 4.8',
    family: 'opus',
    blurb: 'Opus 4 series.',
    inputPrice: 5,
    outputPrice: 25,
    cacheReadPrice: 0.5,
    cacheWritePrice: 6.25,
    serverFallback: false,
    featured: false,
  },
  {
    ...base,
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    family: 'sonnet',
    blurb: 'Previous-generation Sonnet.',
    inputPrice: 3,
    outputPrice: 15,
    cacheReadPrice: 0.3,
    cacheWritePrice: 3.75,
    efforts: ['low', 'medium', 'high', 'max'],
    serverFallback: false,
    featured: false,
  },
  {
    ...base,
    id: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    family: 'haiku',
    blurb: 'Previous-generation Haiku (no effort control).',
    inputPrice: 1,
    outputPrice: 5,
    cacheReadPrice: 0.1,
    cacheWritePrice: 1.25,
    contextWindow: 200_000,
    maxOutput: 64_000,
    efforts: [],
    adaptiveThinking: false,
    webSearchTool: 'web_search_20250305',
    webFetchTool: 'web_fetch_20250910',
    serverFallback: false,
    featured: false,
  },
];

export const DEFAULT_MODEL = 'claude-opus-5-5';

export const DEFAULT_ROLE_MODELS: RoleModels = {
  lead: DEFAULT_MODEL,
  research: DEFAULT_MODEL,
  writer: DEFAULT_MODEL,
  utility: DEFAULT_MODEL,
};

export const ROLE_INFO: Record<keyof RoleModels, { label: string; help: string }> = {
  lead: { label: 'Lead planner', help: 'Breaks your topic into a research plan and briefs each agent.' },
  research: { label: 'Research agents', help: 'Search and read the web in parallel. This is most of the work.' },
  writer: { label: 'Writer', help: 'Turns the findings into the finished document, and fact-checks it.' },
  utility: { label: 'Utility', help: 'Titles, tags, filing, organising your library and chat.' },
};

export const EFFORT_INFO: Record<Effort, { label: string; short: string; help: string }> = {
  low: { label: 'Low', short: 'Fast', help: 'Quickest and cheapest. Fewer, broader searches.' },
  medium: { label: 'Medium', short: 'Balanced', help: 'Good depth at moderate cost.' },
  high: { label: 'High', short: 'Thorough', help: 'Careful reasoning. The best default for research.' },
  xhigh: { label: 'Extra high', short: 'Very thorough', help: 'More reasoning on hard, technical topics.' },
  max: { label: 'Max', short: 'No limits', help: 'Maximum reasoning. Slowest and most expensive.' },
};

export const EFFORT_ORDER: Effort[] = ALL_EFFORTS;

/** Live model data from GET /v1/models (subset we use). */
export interface LiveModel {
  id: string;
  display_name?: string;
  max_input_tokens?: number;
  max_tokens?: number;
  capabilities?: Record<string, unknown>;
}

function familyOf(id: string): ModelFamily {
  if (id.includes('fable')) return 'fable';
  if (id.includes('mythos')) return 'mythos';
  if (id.includes('opus')) return 'opus';
  if (id.includes('sonnet')) return 'sonnet';
  if (id.includes('haiku')) return 'haiku';
  return 'other';
}

/** Version number like 5.5 from "claude-opus-5-5"; 0 if unknown. */
function versionOf(id: string): number {
  const m = id.match(/-(\d+)(?:-(\d+))?(?:-\d{8})?$/);
  if (!m) return 0;
  return Number(m[1]) + (m[2] ? Number(m[2]) / 10 : 0);
}

/** Best-effort info for a model id that is not in the catalog. */
function guessModel(id: string, live?: LiveModel): ModelInfo {
  const family = familyOf(id);
  const v = versionOf(id);
  const modern = v >= 4.6 || family === 'fable' || family === 'mythos';
  const priceByFamily: Record<ModelFamily, [number, number]> = {
    fable: [8, 40],
    mythos: [8, 40],
    opus: [5, 25],
    sonnet: [3, 15],
    haiku: [1, 5],
    other: [5, 25],
  };
  const [inP, outP] = priceByFamily[family];
  return {
    ...base,
    id,
    name: live?.display_name ?? id,
    family,
    blurb: 'Available on your account.',
    inputPrice: inP,
    outputPrice: outP,
    cacheReadPrice: inP * 0.1,
    cacheWritePrice: inP * 1.25,
    efforts: modern ? ALL_EFFORTS : [],
    adaptiveThinking: modern,
    webSearchTool: modern ? 'web_search_20260318' : 'web_search_20250305',
    webFetchTool: modern ? 'web_fetch_20260318' : 'web_fetch_20250910',
    serverFallback: false,
    featured: false,
  };
}

function leaf(caps: Record<string, unknown> | undefined, ...path: string[]): boolean | undefined {
  let cur: unknown = caps;
  for (const p of path) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  if (cur && typeof cur === 'object' && 'supported' in (cur as Record<string, unknown>)) {
    return Boolean((cur as Record<string, unknown>).supported);
  }
  return undefined;
}

/** Combine catalog defaults with what the Models API reports for this account. */
export function mergeLiveModel(info: ModelInfo, live?: LiveModel): ModelInfo {
  if (!live) return info;
  const caps = live.capabilities;
  const out: ModelInfo = { ...info };
  if (live.display_name) out.name = live.display_name;
  if (live.max_input_tokens) out.contextWindow = live.max_input_tokens;
  if (live.max_tokens) out.maxOutput = live.max_tokens;
  if (caps) {
    const effortSupported = leaf(caps, 'effort');
    if (effortSupported === false) out.efforts = [];
    else if (effortSupported === true) {
      const levels = ALL_EFFORTS.filter((e) => leaf(caps, 'effort', e) !== false);
      if (levels.length) out.efforts = levels;
    }
    const adaptive = leaf(caps, 'thinking', 'types', 'adaptive');
    if (adaptive !== undefined) out.adaptiveThinking = adaptive;
    const so = leaf(caps, 'structured_outputs');
    if (so !== undefined) out.structuredOutputs = so;
  }
  return out;
}

export function getModelInfo(id: string, live?: LiveModel): ModelInfo {
  const known = MODEL_CATALOG.find((m) => m.id === id);
  return mergeLiveModel(known ?? guessModel(id, live), live);
}

/** Clamp an effort to what a model supports (nearest lower level, else nearest higher). */
export function effortFor(model: ModelInfo, wanted: Effort): Effort | undefined {
  if (!model.efforts.length) return undefined;
  if (model.efforts.includes(wanted)) return wanted;
  const idx = ALL_EFFORTS.indexOf(wanted);
  for (let i = idx; i >= 0; i--) if (model.efforts.includes(ALL_EFFORTS[i])) return ALL_EFFORTS[i];
  return model.efforts[0];
}

/** Price per web search (USD). $10 per 1,000 searches. */
export const WEB_SEARCH_PRICE = 0.01;

export interface RawUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null; web_fetch_requests?: number | null } | null;
}

export function emptyUsage(): UsageTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
    webFetches: 0,
    requests: 0,
    costUsd: 0,
  };
}

/** Convert an API usage object into totals with an estimated cost. */
export function usageFromApi(modelId: string, u: RawUsage | null | undefined): UsageTotals {
  const m = getModelInfo(modelId);
  const input = u?.input_tokens ?? 0;
  const output = u?.output_tokens ?? 0;
  const cacheRead = u?.cache_read_input_tokens ?? 0;
  const cacheWrite = u?.cache_creation_input_tokens ?? 0;
  const searches = u?.server_tool_use?.web_search_requests ?? 0;
  const fetches = u?.server_tool_use?.web_fetch_requests ?? 0;
  // Haiku 5.5 is priced higher above 100K prompt tokens.
  const longPrompt = m.id === 'claude-haiku-5-5' && input + cacheRead + cacheWrite > 100_000;
  const inP = longPrompt ? 0.5 : m.inputPrice;
  const outP = longPrompt ? 2.5 : m.outputPrice;
  const cost =
    (input * inP + output * outP + cacheRead * m.cacheReadPrice + cacheWrite * m.cacheWritePrice) / 1_000_000 +
    searches * WEB_SEARCH_PRICE;
  return {
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    webSearches: searches,
    webFetches: fetches,
    requests: 1,
    costUsd: cost,
  };
}

export function addUsage(a: UsageTotals, b: UsageTotals): UsageTotals {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    webSearches: a.webSearches + b.webSearches,
    webFetches: a.webFetches + b.webFetches,
    requests: a.requests + b.requests,
    costUsd: a.costUsd + b.costUsd,
  };
}

/**
 * Rough cost range for a research run, shown before starting. Real costs depend on
 * how much the agents read and how long the model thinks.
 */
export function estimateResearchCost(opts: {
  models: RoleModels;
  agents: number;
  searchesPerAgent: number;
  depth: 'quick' | 'standard' | 'deep';
  effort: Effort;
  factCheck: boolean;
}): { low: number; high: number } {
  const effortMul: Record<Effort, number> = { low: 0.6, medium: 0.85, high: 1, xhigh: 1.35, max: 1.8 };
  const depthMul = { quick: 0.6, standard: 1, deep: 1.6 }[opts.depth];
  const k = effortMul[opts.effort] * depthMul;
  const cost = (model: string, inTok: number, outTok: number) => {
    const m = getModelInfo(model);
    return (inTok * m.inputPrice + outTok * m.outputPrice) / 1_000_000;
  };
  const plan = cost(opts.models.lead, 4_000, 3_000 * k);
  const perAgent =
    cost(opts.models.research, 9_000 + opts.searchesPerAgent * 5_500, 5_000 * k) + opts.searchesPerAgent * WEB_SEARCH_PRICE;
  const write = cost(opts.models.writer, 6_000 + opts.agents * 3_500, 9_000 * k);
  const review = opts.factCheck ? cost(opts.models.writer, 8_000 + opts.agents * 3_500, 3_000 * k) : 0;
  const finalize = cost(opts.models.utility, 6_000, 800);
  const mid = plan + perAgent * opts.agents + write + review + finalize;
  return { low: mid * 0.55, high: mid * 1.6 };
}
