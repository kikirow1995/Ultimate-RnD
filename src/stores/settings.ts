import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Depth, Effort, RoleModels } from '@/types';
import { DEFAULT_ROLE_MODELS, type LiveModel } from '@/lib/models';

export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentId = 'solar' | 'ion' | 'volt' | 'rose' | 'iris' | 'gold' | 'mint';
export type ReadingSize = 'sm' | 'md' | 'lg' | 'xl';

export const ACCENTS: { id: AccentId; name: string; from: string; to: string }[] = [
  { id: 'solar', name: 'Solar', from: '#ff7a45', to: '#ff4e6a' },
  { id: 'ion', name: 'Ion', from: '#49c6ff', to: '#6c7bff' },
  { id: 'volt', name: 'Volt', from: '#c6f04d', to: '#5ee39b' },
  { id: 'rose', name: 'Rose', from: '#ff6b9a', to: '#ff9f6b' },
  { id: 'iris', name: 'Iris', from: '#9d8cff', to: '#6fb8ff' },
  { id: 'gold', name: 'Gold', from: '#ffc542', to: '#ff8a3d' },
  { id: 'mint', name: 'Mint', from: '#3ee0b5', to: '#3bb8ff' },
];

export interface ResearchDefaults {
  models: RoleModels;
  effort: Effort;
  depth: Depth;
  agents: number;
  webSearch: boolean;
  webFetch: boolean;
  searchesPerAgent: number;
  factCheck: boolean;
  templateId: string;
  /** Let the AI choose (or create) the folder for new documents. */
  autoFile: boolean;
}

export interface Settings {
  onboarded: boolean;
  theme: ThemeMode;
  accent: AccentId;
  reduceMotion: boolean;
  readingSize: ReadingSize;
  readingFont: 'serif' | 'sans';
  defaults: ResearchDefaults;
  /** Max simultaneous API requests across all running research. */
  maxParallel: number;
  /** Optional monthly spending alert in USD (0 = off). */
  monthlyBudgetUsd: number;
  /** Retry refused requests on Anthropic's recommended fallback model (where supported). */
  serverFallbacks: boolean;
  /** Show the agents' summarised reasoning while they work. */
  showThinking: boolean;
  /** Keep the screen awake while research runs. */
  keepAwake: boolean;
  /** Resume research that was interrupted (app closed or suspended) when the app opens again. */
  autoResume: boolean;
  /** System notification when a research run finishes. */
  notifyOnComplete: boolean;
  libraryView: 'grid' | 'list';
  librarySort: 'updated' | 'created' | 'name';
  /** Keep the API key on this device between visits (otherwise only for this session). */
  rememberKey: boolean;
  /** What GET /v1/models returned for this key (ids + capabilities), cached. */
  liveModels: LiveModel[];
  liveModelsAt: number;
}

export const DEPTH_PRESETS: Record<Depth, { label: string; blurb: string; agents: number; searches: number; factCheck: boolean; words: string }> = {
  quick: { label: 'Quick brief', blurb: 'A few minutes. The essentials, well sourced.', agents: 2, searches: 3, factCheck: false, words: '900-1,500' },
  standard: { label: 'Standard', blurb: 'A solid report with charts and comparisons.', agents: 4, searches: 6, factCheck: false, words: '2,000-3,500' },
  deep: { label: 'Deep dive', blurb: 'Exhaustive, multi-angle, fact-checked.', agents: 6, searches: 10, factCheck: true, words: '4,000-6,500' },
};

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  theme: 'dark',
  accent: 'solar',
  reduceMotion: false,
  readingSize: 'md',
  readingFont: 'serif',
  defaults: {
    models: DEFAULT_ROLE_MODELS,
    effort: 'high',
    depth: 'standard',
    agents: 4,
    webSearch: true,
    webFetch: true,
    searchesPerAgent: 6,
    factCheck: false,
    templateId: 'deep-dive',
    autoFile: true,
  },
  maxParallel: 4,
  monthlyBudgetUsd: 0,
  serverFallbacks: true,
  showThinking: true,
  keepAwake: true,
  autoResume: true,
  notifyOnComplete: true,
  libraryView: 'grid',
  librarySort: 'updated',
  rememberKey: true,
  liveModels: [],
  liveModelsAt: 0,
};

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  setDefaults: (patch: Partial<ResearchDefaults>) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      setDefaults: (patch) => set((s) => ({ defaults: { ...s.defaults, ...patch } })),
      reset: () => set({ ...DEFAULT_SETTINGS, onboarded: true }),
    }),
    {
      name: 'urnd-settings',
      version: 1,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Settings>;
        return {
          ...current,
          ...p,
          defaults: { ...current.defaults, ...(p.defaults ?? {}), models: { ...current.defaults.models, ...(p.defaults?.models ?? {}) } },
        };
      },
    },
  ),
);

/** Non-React access. */
export const getSettings = () => useSettings.getState();

/** Resolve 'system' to the actual theme. */
export function resolvedTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode !== 'system') return mode;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
