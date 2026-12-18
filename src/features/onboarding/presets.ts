/**
 * Research-team presets offered during onboarding, and how each choice maps onto
 * settings.defaults. Pure, so it can be tested without rendering.
 */
import { DEPTH_PRESETS, type ResearchDefaults } from '@/stores/settings';
import type { Depth, RoleModels } from '@/types';
import { estimateFor } from '@/features/settings/research/team';

export type TeamPresetId = 'best' | 'recommended' | 'faster' | 'budget';

export interface TeamPreset {
  id: TeamPresetId;
  label: string;
  model: string;
  blurb: string;
}

export const TEAM_PRESETS: TeamPreset[] = [
  { id: 'best', label: 'Best quality', model: 'claude-fable-5-2', blurb: 'The deepest reasoning, for hard or high-stakes topics.' },
  { id: 'recommended', label: 'Recommended', model: 'claude-opus-5-5', blurb: 'Careful research and excellent writing at a sensible cost.' },
  { id: 'faster', label: 'Faster', model: 'claude-sonnet-5-5', blurb: 'Quick, smart reports for everyday questions.' },
  { id: 'budget', label: 'Budget', model: 'claude-haiku-5-5', blurb: 'The lowest cost, for quick briefs and simple topics.' },
];

/** The team sizes offered as one-tap choices (anything else is "custom"). */
export const TEAM_SIZES = [2, 4, 6] as const;

export const MIN_AGENTS = 1;
export const MAX_AGENTS = 12;

export function getPreset(id: TeamPresetId): TeamPreset {
  return TEAM_PRESETS.find((p) => p.id === id) ?? TEAM_PRESETS[1];
}

/** Every role uses the preset's model. */
export function presetModels(id: TeamPresetId): RoleModels {
  const model = getPreset(id).model;
  return { lead: model, research: model, writer: model, utility: model };
}

/** The preset matching a set of role models, or null when they are mixed or custom. */
export function presetForModels(models: RoleModels): TeamPresetId | null {
  const ids = new Set(Object.values(models));
  if (ids.size !== 1) return null;
  const [model] = ids;
  return TEAM_PRESETS.find((p) => p.model === model)?.id ?? null;
}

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
