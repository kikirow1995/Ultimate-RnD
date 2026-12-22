/**
 * How the choices made during onboarding map onto settings.defaults. Pure, so it can be
 * tested without rendering.
 */
import { DEPTH_PRESETS, type ResearchDefaults } from '@/stores/settings';
import type { Depth } from '@/types';
import { estimateFor } from '@/features/settings/research/team';
import { presetModels, type TeamPresetId } from '@/lib/teamPresets';

export { TEAM_PRESETS, getPreset, presetForModels, presetModels, type TeamPreset, type TeamPresetId } from '@/lib/teamPresets';

/** The team sizes offered as one-tap choices (anything else is "custom"). */
export const TEAM_SIZES = [2, 4, 6] as const;

export const MIN_AGENTS = 1;
export const MAX_AGENTS = 12;

export function clampAgents(n: number): number {
  if (!Number.isFinite(n)) return DEPTH_PRESETS.standard.agents;
  return Math.min(MAX_AGENTS, Math.max(MIN_AGENTS, Math.round(n)));
}

/** A small team writes quick briefs, a large one deep dives. */
export function depthForAgents(agents: number): Depth {
  const n = clampAgents(agents);
  if (n <= DEPTH_PRESETS.quick.agents) return 'quick';
  if (n < DEPTH_PRESETS.deep.agents) return 'standard';
  return 'deep';
}

/** What choosing a team size writes to the defaults: the agents plus the matching depth preset. */
export function teamSizePatch(agents: number): Pick<ResearchDefaults, 'agents' | 'depth' | 'searchesPerAgent' | 'factCheck'> {
  const n = clampAgents(agents);
  const depth = depthForAgents(n);
  const p = DEPTH_PRESETS[depth];
  return { agents: n, depth, searchesPerAgent: p.searches, factCheck: p.factCheck };
}

/** Estimated cost of one report if the current defaults used this preset's model. */
export function presetCost(id: TeamPresetId, defaults: ResearchDefaults): { low: number; high: number } {
  return estimateFor({ ...defaults, models: presetModels(id) });
}
