/** Which model and effort the AI features use, from the user's settings. */
import { EFFORT_ORDER } from '@/lib/models';
import { getSettings } from '@/stores/settings';
import type { Effort } from '@/types';

/** The model for small jobs: titles, tags, filing, organising, chat. */
export const utilityModel = (): string => getSettings().defaults.models.utility;

/** The model that writes documents (used for AI edits). */
export const writerModel = (): string => getSettings().defaults.models.writer;

/** The user's default effort, but no higher than `cap`. */
export function cappedEffort(cap: Effort): Effort {
  const wanted = getSettings().defaults.effort;
  return EFFORT_ORDER.indexOf(wanted) <= EFFORT_ORDER.indexOf(cap) ? wanted : cap;
}
