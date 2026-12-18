/**
 * Model info merged with what the Models API reported for the user's key.
 * (Separate from models.ts to avoid a circular import with the settings store.)
 */
import { useMemo } from 'react';
import { MODEL_CATALOG, getModelInfo, type ModelInfo } from './models';
import { getSettings, useSettings } from '@/stores/settings';

/** Model info for an id, using live capability data when available. */
export function liveModelInfo(id: string): ModelInfo {
  return getModelInfo(id, getSettings().liveModels.find((m) => m.id === id));
}

export function useModelInfo(id: string): ModelInfo {
  const live = useSettings((s) => s.liveModels);
  return useMemo(() => getModelInfo(id, live.find((m) => m.id === id)), [id, live]);
}

export interface PickerModel extends ModelInfo {
  /** null = unknown (no live data yet). */
  available: boolean | null;
}

/**
 * Models to offer in pickers: the featured catalog first, then any other model the key can
 * use. `available` reflects the live list when one has been fetched.
 */
export function useModelChoices(): PickerModel[] {
  const live = useSettings((s) => s.liveModels);
  return useMemo(() => {
    const liveIds = new Set(live.map((m) => m.id));
    const hasLive = live.length > 0;
    const featured = MODEL_CATALOG.filter((m) => m.featured).map((m) => ({
      ...getModelInfo(m.id, live.find((l) => l.id === m.id)),
      available: hasLive ? liveIds.has(m.id) : null,
    }));
    const extra = live
      .filter((l) => !featured.some((f) => f.id === l.id))
      .map((l) => ({ ...getModelInfo(l.id, l), available: true as boolean | null }));
    return [...featured, ...extra];
  }, [live]);
}
