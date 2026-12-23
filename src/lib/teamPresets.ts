/** One-tap choices of who does the research: one model for every role. Offered in onboarding and in the composer. */
import { HOSTED } from '@/lib/hosted';
import type { RoleModels } from '@/types';

export type TeamPresetId = 'best' | 'recommended' | 'faster' | 'budget';

export interface TeamPreset {
  id: TeamPresetId;
  label: string;
  model: string;
  blurb: string;
}

export const TEAM_PRESETS: TeamPreset[] = [
  { id: 'best', label: 'Best quality', model: 'claude-fable-5-2', blurb: 'The deepest reasoning, for hard or high-stakes topics.' },
  { id: 'recommended', label: 'Recommended', model: 'claude-opus-5-6', blurb: HOSTED ? 'Careful research and excellent writing. Right for most topics.' : 'Careful research and excellent writing at a sensible cost.' },
  { id: 'faster', label: 'Faster', model: 'claude-sonnet-5-6', blurb: 'Quick, smart reports for everyday questions.' },
  { id: 'budget', label: HOSTED ? 'Light' : 'Budget', model: 'claude-haiku-5-5', blurb: HOSTED ? 'Lightest on your plan, for quick briefs and simple topics.' : 'The lowest cost, for quick briefs and simple topics.' },
];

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
