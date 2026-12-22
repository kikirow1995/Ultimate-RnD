/**
 * Short, human summaries of a research team: "Claude Opus 5.6 for everything",
 * "4 agents · Opus 5.6 · High effort".
 */
import type { Effort, RoleModels, SavedTemplate } from '@/types';
import { EFFORT_INFO, effortFor, type ModelInfo } from '@/lib/models';
import { liveModelInfo } from '@/lib/modelsLive';
import { DEPTH_PRESETS } from '@/stores/settings';

/** "Claude Opus 5.6" → "Opus 5.6". */
export function shortModelName(name: string): string {
  return name.replace(/^Claude\s+/i, '').trim() || name;
}

const ROLE_ORDER: (keyof RoleModels)[] = ['lead', 'research', 'writer', 'utility'];

/** How each role reads inside a sentence ("Opus 5.6 for planning and writing"). */
export const ROLE_PHRASE: Record<keyof RoleModels, string> = {
  lead: 'planning',
  research: 'research',
  writer: 'writing',
  utility: 'utility',
};

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * One line describing which model plays which role. All the same: "Claude Opus 5.6 for
 * everything". Mixed: "Opus 5.6 for planning, writing and utility · Sonnet 5.6 for research".
 */
export function modelSummary(models: RoleModels, nameOf: (id: string) => string): string {
  const groups = new Map<string, (keyof RoleModels)[]>();
  for (const role of ROLE_ORDER) groups.set(models[role], [...(groups.get(models[role]) ?? []), role]);
  if (groups.size === 1) return `${nameOf(models.lead)} for everything`;
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([id, roles]) => `${shortModelName(nameOf(id))} for ${joinWords(roles.map((r) => ROLE_PHRASE[r]))}`)
    .join(' · ');
}

export const allSameModel = (m: RoleModels): boolean => ROLE_ORDER.every((r) => m[r] === m.lead);

/** "4 agents · Opus 5.6 · High effort" (effort omitted for models without effort control). */
export function teamSummary(team: { agents: number; effort: Effort }, researchModel: ModelInfo): string {
  const parts = [`${team.agents} ${team.agents === 1 ? 'agent' : 'agents'}`, shortModelName(researchModel.name)];
  const effort = effortFor(researchModel, team.effort);
  if (effort) parts.push(`${EFFORT_INFO[effort].label} effort`);
  return parts.join(' · ');
}

/** "Deep dive · 6 agents · Opus 5.6" */
export function templateSummary({ depth, team }: Pick<SavedTemplate, 'depth' | 'team'>): string {
  return [DEPTH_PRESETS[depth].label, `${team.agents} ${team.agents === 1 ? 'agent' : 'agents'}`, shortModelName(liveModelInfo(team.models.research).name)].join(' · ');
}
