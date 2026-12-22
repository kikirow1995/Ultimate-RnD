/**
 * Cost and time estimates shown before a run starts, plus formatting for ranges and live
 * clocks. Estimates are deliberately ranges: real runs vary with how much the agents read
 * and how long the models think.
 */
import { HOSTED } from '@/lib/hosted';
import type { Depth, Effort, RoleModels } from '@/types';
import { estimateResearchCost, getModelInfo, type ModelFamily } from '@/lib/models';
import { formatUsd } from '@/lib/utils';
import { wordTarget } from './progress';

export interface EstimateInput {
  models: RoleModels;
  agents: number;
  searchesPerAgent: number;
  webSearch: boolean;
  webFetch: boolean;
  depth: Depth;
  effort: Effort;
  factCheck: boolean;
}

export interface Range {
  low: number;
  high: number;
}

/** Cost range in USD (web searches only count when web search is on). */
export function estimateCost(input: EstimateInput): Range {
  return estimateResearchCost({
    models: input.models,
    agents: input.agents,
    searchesPerAgent: input.webSearch ? input.searchesPerAgent : 0,
    depth: input.depth,
    effort: input.effort,
    factCheck: input.factCheck,
  });
}

const EFFORT_TIME: Record<Effort, number> = { low: 0.6, medium: 0.8, high: 1, xhigh: 1.3, max: 1.7 };
const FAMILY_TIME: Record<ModelFamily, number> = { fable: 1.35, mythos: 1.35, opus: 1, sonnet: 0.8, haiku: 0.5, other: 1 };

const speed = (modelId: string) => FAMILY_TIME[getModelInfo(modelId).family];

/**
 * Wall-clock range in ms. Agents run in parallel up to `maxParallel` at a time; the writer
 * streams roughly 45 words a second at high effort on Opus.
 */
export function estimateDuration(input: EstimateInput, maxParallel: number): Range {
  const e = EFFORT_TIME[input.effort];
  const searches = input.webSearch ? input.searchesPerAgent : 0;
  const plan = 40_000 * e * speed(input.models.lead);
  const perAgent = (25_000 + searches * 9_000 + (input.webFetch ? searches * 3_500 : 0)) * e * speed(input.models.research);
  const waves = Math.ceil(Math.max(1, input.agents) / Math.max(1, HOSTED ? Math.min(2, maxParallel) : maxParallel));
  const write = (wordTarget(input.depth) / 45) * 1000 * e * speed(input.models.writer);
  const review = input.factCheck ? 60_000 * e * speed(input.models.writer) : 15_000;
  const finalize = 15_000 * speed(input.models.utility);
  const mid = plan + perAgent * waves + write + review + finalize;
  return { low: mid * 0.7, high: mid * 1.5 };
}

/** "$0.80–$2.40", or one value when both ends round to the same amount. */
export function formatCostRange({ low, high }: Range): string {
  const a = formatUsd(low);
  const b = formatUsd(high);
  return a === b ? a : `${a}–${b}`;
}

/** "4–7 min", "about 1 min", "under a minute", "1–2 h". */
export function formatMinutesRange({ low, high }: Range): string {
  const lo = Math.max(1, Math.round(low / 60_000));
  const hi = Math.max(lo, Math.round(high / 60_000));
  if (high < 60_000) return 'under a minute';
  if (hi >= 90) {
    const h1 = Math.max(1, Math.round(lo / 60));
    const h2 = Math.max(h1, Math.round(hi / 60));
    return h1 === h2 ? `about ${h1} h` : `${h1}–${h2} h`;
  }
  return lo === hi ? `about ${lo} min` : `${lo}–${hi} min`;
}

/** Live stopwatch: "0:42", "4:05", "1:02:03". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * How long a finished run took, as on the stopwatch. A run that finished in under a second
 * reads "0:01" rather than "0:00", which looks as if nothing happened.
 */
export function formatTook(ms: number): string {
  return formatClock(ms > 0 && ms < 1000 ? 1000 : ms);
}

/** "About 3 min left", "Less than a minute left". */
export function formatRemaining(ms: number): string {
  if (ms < 60_000) return 'Less than a minute left';
  const m = Math.round(ms / 60_000);
  if (m >= 90) return `About ${Math.round(m / 60)} h left`;
  return `About ${m} min left`;
}
