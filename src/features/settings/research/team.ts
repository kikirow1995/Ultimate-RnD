/** Pure helpers for research defaults: cost estimates, summaries and depth presets. */
import { estimateResearchCost, getModelInfo } from '@/lib/models';
import { DEPTH_PRESETS, type ResearchDefaults } from '@/stores/settings';
import type { Depth } from '@/types';
import { shortModelName } from '../format';

/** The estimate for a set of defaults (no web searches are billed when search is off). */
export function estimateFor(d: ResearchDefaults): { low: number; high: number } {
  return estimateResearchCost({
    models: d.models,
    agents: d.agents,
    searchesPerAgent: d.webSearch ? d.searchesPerAgent : 0,
    depth: d.depth,
    effort: d.effort,
    factCheck: d.factCheck,
  });
}

/** "Opus 5.6" when every role uses one model, "Mixed models" otherwise. */
export function modelsSummary(d: Pick<ResearchDefaults, 'models'>): string {
  const ids = new Set(Object.values(d.models));
  return ids.size === 1 ? shortModelName(getModelInfo(d.models.research).name) : 'Mixed models';
}

/** Choosing a depth applies its preset team size, searches and fact-checking. */
export function depthPatch(depth: Depth): Pick<ResearchDefaults, 'depth' | 'agents' | 'searchesPerAgent' | 'factCheck'> {
  const p = DEPTH_PRESETS[depth];
  return { depth, agents: p.agents, searchesPerAgent: p.searches, factCheck: p.factCheck };
}

export const DEPTH_NOUN: Record<Depth, string> = { quick: 'a quick brief', standard: 'a standard report', deep: 'a deep dive' };
