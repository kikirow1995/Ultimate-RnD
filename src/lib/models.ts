/**
 * Claude model catalog, capabilities and pricing.
 *
 * The app also asks the Models API (GET /v1/models) which models the user's key can use;
 * live capability data overrides these defaults where present (see mergeLiveModel).
 * Prices are USD per million tokens (first-party Claude API, standard tier).
 */
import { HOSTED } from '@/lib/hosted';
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
  /** Higher prices ($/MTok) once a prompt is longer than `above` tokens. */
  longPrompt?: { above: number; inputPrice: number; outputPrice: number; cacheReadPrice: number; cacheWritePrice: number };
  /** Shown as a pill in the picker. */
  badge?: string;
  /** Something to know before choosing it (shown under the blurb). */
  note?: string;
  /** Due to be switched off (the Models API says so): still works, but better not picked anew. */
  deprecated?: boolean;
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
  serverFallback: false,
  featured: false,
};

/** Prices in the order input, output, cache read, 5-minute cache write ($/MTok). */
const prices = (inputPrice: number, outputPrice: number, cacheReadPrice: number, cacheWritePrice: number) => ({
  inputPrice,
  outputPrice,
  cacheReadPrice,
  cacheWritePrice,
});

/** Effort levels before "xhigh" arrived with Opus 4.7. */
const EFFORTS_NO_XHIGH: Effort[] = ['low', 'medium', 'high', 'max'];

/** Some models only run for organisations that let Anthropic keep requests for 30 days (the normal setting). */
const RETENTION_NOTE = 'Needs the standard 30-day data retention on your Claude account.';

const CATALOG: ModelInfo[] = [
  {
    ...base,
    ...prices(8, 40, 0.2, 10),
    id: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    family: 'fable',
    blurb: 'Most capable. Deepest reasoning for the hardest research.',
    note: RETENTION_NOTE,
    serverFallback: true,
    badge: 'Most capable',
    featured: true,
  },
  {
    ...base,
    ...prices(4, 20, 0.2, 5),
    id: 'claude-opus-5-6',
    name: 'Claude Opus 5.6',
    family: 'opus',
    blurb: 'Excellent all-rounder for long, careful research and writing.',
    note: RETENTION_NOTE,
    serverFallback: true,
    badge: 'Recommended',
    featured: true,
  },
  {
    ...base,
    ...prices(2, 10, 0.1, 2.5),
    id: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    family: 'sonnet',
    blurb: 'Fast and smart. Great for parallel research agents.',
    serverFallback: true,
    badge: 'Balanced',
    featured: true,
  },
  {
    ...base,
    ...prices(0.1, 0.5, 0.01, 0.125),
    longPrompt: { above: 100_000, inputPrice: 0.5, outputPrice: 2.5, cacheReadPrice: 0.05, cacheWritePrice: 0.625 },
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    family: 'haiku',
    blurb: 'Fastest and cheapest. Good for quick briefs and utility work.',
    badge: 'Fastest',
    featured: true,
  },
  {
    ...base,
    ...prices(4, 20, 0.2, 5),
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    family: 'opus',
    blurb: 'Previous Opus release, at the same price.',
    serverFallback: true,
  },
  {
    ...base,
    ...prices(2, 10, 0.1, 2.5),
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    family: 'sonnet',
    blurb: 'Previous Sonnet release, at the same price.',
    serverFallback: true,
  },
  {
    ...base,
    ...prices(10, 50, 0.25, 12.5),
    id: 'claude-fable-5-1',
    name: 'Claude Fable 5.1',
    family: 'fable',
    blurb: 'Previous Fable release.',
    note: RETENTION_NOTE,
    serverFallback: true,
  },
  {
    ...base,
    ...prices(10, 50, 1, 12.5),
    id: 'claude-fable-5',
    name: 'Claude Fable 5',
    family: 'fable',
    blurb: 'Earlier Fable release.',
    note: RETENTION_NOTE,
    serverFallback: true,
  },
  {
    ...base,
    ...prices(8, 40, 0.2, 10),
    id: 'claude-mythos-5-2',
    name: 'Claude Mythos 5.2',
    family: 'mythos',
    blurb: 'For organisations Anthropic has verified.',
    note: RETENTION_NOTE,
    serverFallback: true,
  },
  {
    ...base,
    ...prices(10, 50, 0.25, 12.5),
    id: 'claude-mythos-5-1',
    name: 'Claude Mythos 5.1',
    family: 'mythos',
    blurb: 'Previous Mythos release, for verified organisations.',
    note: RETENTION_NOTE,
    serverFallback: true,
  },
  {
    ...base,
    ...prices(10, 50, 1, 12.5),
    id: 'claude-mythos-5',
    name: 'Claude Mythos 5',
    family: 'mythos',
    blurb: 'Earlier Mythos release, for verified organisations.',
    note: RETENTION_NOTE,
    serverFallback: true,
  },
  {
    ...base,
    ...prices(5, 25, 0.5, 6.25),
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    family: 'opus',
    blurb: 'Earlier Opus release.',
    serverFallback: true,
  },
  {
    ...base,
    ...prices(2, 10, 0.2, 2.5),
    id: 'claude-sonnet-5',
    name: 'Claude Sonnet 5',
    family: 'sonnet',
    blurb: 'Earlier Sonnet release.',
  },
  {
    ...base,
    ...prices(5, 25, 0.5, 6.25),
    id: 'claude-opus-4-8',
    name: 'Claude Opus 4.8',
    family: 'opus',
    blurb: 'Opus 4 series.',
  },
  {
    ...base,
    ...prices(5, 25, 0.5, 6.25),
    id: 'claude-opus-4-7',
    name: 'Claude Opus 4.7',
    family: 'opus',
    blurb: 'Opus 4 series.',
  },
  {
    ...base,
    ...prices(5, 25, 0.5, 6.25),
    id: 'claude-opus-4-6',
    name: 'Claude Opus 4.6',
    family: 'opus',
    blurb: 'Opus 4 series.',
    efforts: EFFORTS_NO_XHIGH,
  },
  {
    ...base,
    ...prices(5, 25, 0.5, 6.25),
    id: 'claude-opus-4-5',
    name: 'Claude Opus 4.5',
    family: 'opus',
    blurb: 'Older Opus.',
    contextWindow: 200_000,
    maxOutput: 64_000,
    efforts: ['low', 'medium', 'high'],
    adaptiveThinking: false,
    webSearchTool: 'web_search_20250305',
    webFetchTool: 'web_fetch_20250910',
    deprecated: true,
    note: 'Anthropic is switching this model off on 22 January 2027.',
  },
  {
    ...base,
    ...prices(3, 15, 0.3, 3.75),
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    family: 'sonnet',
    blurb: 'Previous-generation Sonnet.',
    efforts: EFFORTS_NO_XHIGH,
  },
  {
    ...base,
    ...prices(1, 5, 0.1, 1.25),
    id: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    family: 'haiku',
    blurb: 'Previous-generation Haiku (no effort control).',
    contextWindow: 200_000,
    maxOutput: 64_000,
    efforts: [],
    adaptiveThinking: false,
    webSearchTool: 'web_search_20250305',
    webFetchTool: 'web_fetch_20250910',
  },
];

/** Inside Claude the person's plan decides about retention, and offers three effort levels. */
export const MODEL_CATALOG: ModelInfo[] = HOSTED
  ? CATALOG.map((m) => ({ ...m, note: m.note === RETENTION_NOTE ? undefined : m.note, efforts: m.efforts.filter((e) => e === 'low' || e === 'medium' || e === 'high') }))
  : CATALOG;

export const DEFAULT_MODEL = 'claude-opus-5-6';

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
  /** 'active' | 'deprecated' | 'retired'. */
  lifecycle?: string;
  /** When Anthropic plans to switch it off (RFC 3339). */
  retires_at?: string;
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

/** "claude-sonnet" alone: some Sonnet, when Claude doesn't say which one answered. */
function familyName(id: string): string | undefined {
  const family = /^claude-(opus|sonnet|haiku)$/.exec(id)?.[1];
  return family && `Claude ${family[0].toUpperCase()}${family.slice(1)}`;
}

/** Best-effort info for a model id that is not in the catalog. */
function guessModel(id: string, live?: LiveModel): ModelInfo {
  const family = familyOf(id);
  const v = versionOf(id);
  const top = family === 'fable' || family === 'mythos';
  const modern = v >= 4.6 || top;
  // A newer release usually costs what the newest one in its family costs.
  const newest = MODEL_CATALOG.find((m) => m.family === family && m.featured) ?? MODEL_CATALOG.find((m) => m.family === family);
  const priced = newest && v >= versionOf(newest.id) ? newest : undefined;
  const older: Record<ModelFamily, [number, number]> = {
    fable: [10, 50],
    mythos: [10, 50],
    opus: [5, 25],
    sonnet: [3, 15],
    haiku: [1, 5],
    other: [5, 25],
  };
  const [inP, outP] = older[family];
  return {
    ...base,
    ...(priced
      ? prices(priced.inputPrice, priced.outputPrice, priced.cacheReadPrice, priced.cacheWritePrice)
      : prices(inP, outP, inP * 0.1, inP * 1.25)),
    ...(priced?.longPrompt ? { longPrompt: priced.longPrompt } : {}),
    id,
    name: live?.display_name ?? familyName(id) ?? id,
    family,
    blurb: 'Available on your account.',
    efforts: v >= 4.7 || top ? ALL_EFFORTS : v >= 4.6 ? EFFORTS_NO_XHIGH : [],
    adaptiveThinking: modern,
    webSearchTool: modern ? 'web_search_20260318' : 'web_search_20250305',
    webFetchTool: modern ? 'web_fetch_20260318' : 'web_fetch_20250910',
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
      // A level the API says nothing about (xhigh is null on older models) keeps the catalog's answer.
      const levels = ALL_EFFORTS.filter((e) => leaf(caps, 'effort', e) ?? info.efforts.includes(e));
      if (levels.length) out.efforts = levels;
    }
    const adaptive = leaf(caps, 'thinking', 'types', 'adaptive');
    if (adaptive !== undefined) out.adaptiveThinking = adaptive;
    const so = leaf(caps, 'structured_outputs');
    if (so !== undefined) out.structuredOutputs = so;
  }
  if (live.lifecycle && live.lifecycle !== 'active') {
    out.deprecated = true;
    const day = live.retires_at ? new Date(live.retires_at) : undefined;
    out.note =
      day && !Number.isNaN(day.getTime())
        ? `Anthropic is switching this model off on ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.`
        : 'Anthropic is retiring this model.';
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

/** `effort`, but no higher than `max`. */
export function capEffort(effort: Effort, max: Effort): Effort {
  return ALL_EFFORTS.indexOf(effort) > ALL_EFFORTS.indexOf(max) ? max : effort;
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
  const p = m.longPrompt && input + cacheRead + cacheWrite > m.longPrompt.above ? m.longPrompt : m;
  const cost =
    (input * p.inputPrice + output * p.outputPrice + cacheRead * p.cacheReadPrice + cacheWrite * p.cacheWritePrice) / 1_000_000 +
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
