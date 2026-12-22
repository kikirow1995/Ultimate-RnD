import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ROOT_ID, type Depth, type Destination, type Effort, type RoleModels, type SavedTemplate } from '@/types';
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
  /** Set-ups saved from the composer, newest first. */
  templates: SavedTemplate[];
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
    templateId: 'auto',
    autoFile: true,
  },
  templates: [],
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

/* ───────────── Validating what was saved ───────────── */

const ENUMS: Partial<Record<keyof Settings, readonly string[]>> = {
  theme: ['dark', 'light', 'system'],
  accent: ACCENTS.map((a) => a.id),
  readingSize: ['sm', 'md', 'lg', 'xl'],
  readingFont: ['serif', 'sans'],
  libraryView: ['grid', 'list'],
  librarySort: ['updated', 'created', 'name'],
};
const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const DEPTHS: readonly Depth[] = ['quick', 'standard', 'deep'];
const ROLES: readonly (keyof RoleModels)[] = ['lead', 'research', 'writer', 'utility'];

type Loose = Record<string, unknown>;
const isRecord = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A whole number within [min, max] (out-of-range numbers are clamped), or undefined. */
const intIn = (v: unknown, min: number, max: number) => (isNumber(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);

function sanitizeDefaults(raw: unknown): Partial<ResearchDefaults> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Partial<ResearchDefaults> = {};
  if (isRecord(raw.models)) {
    const models: Partial<RoleModels> = {};
    for (const role of ROLES) {
      const id = raw.models[role];
      if (typeof id === 'string' && id.trim()) models[role] = id;
    }
    out.models = models as RoleModels;
  }
  if (EFFORTS.includes(raw.effort as Effort)) out.effort = raw.effort as Effort;
  if (DEPTHS.includes(raw.depth as Depth)) out.depth = raw.depth as Depth;
  const agents = intIn(raw.agents, 1, 12);
  if (agents !== undefined) out.agents = agents;
  const searches = intIn(raw.searchesPerAgent, 1, 20);
  if (searches !== undefined) out.searchesPerAgent = searches;
  for (const key of ['webSearch', 'webFetch', 'factCheck', 'autoFile'] as const) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  if (typeof raw.templateId === 'string' && raw.templateId) out.templateId = raw.templateId;
  return out;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function sanitizeDestination(raw: unknown): Destination {
  if (isRecord(raw)) {
    if (raw.mode === 'folder' && typeof raw.folderId === 'string') return { mode: 'folder', folderId: raw.folderId };
    const name = text(raw.name, 120);
    if (raw.mode === 'new-folder' && name) return { mode: 'new-folder', parentId: typeof raw.parentId === 'string' ? raw.parentId : ROOT_ID, name };
  }
  return { mode: 'auto' };
}

/** Saved templates that can be used: a damaged value falls back to its default, one without a name is dropped. */
export function sanitizeTemplates(raw: unknown): SavedTemplate[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((t: unknown) => {
    if (!isRecord(t)) return [];
    const name = text(t.name, 60);
    if (!name || typeof t.id !== 'string' || !t.id || seen.has(t.id)) return [];
    seen.add(t.id);
    const base = DEFAULT_SETTINGS.defaults;
    const saved = sanitizeDefaults({ ...(isRecord(t.team) ? t.team : {}), depth: t.depth, templateId: t.templateId }) ?? {};
    const { depth, templateId, autoFile: _autoFile, ...team } = { ...base, ...saved, models: { ...base.models, ...saved.models } };
    void _autoFile;
    return [{ id: t.id, name, templateId, instructions: text(t.instructions, 2000), depth, team, destination: sanitizeDestination(t.destination) }];
  });
}

/**
 * The saved settings (localStorage), keeping only values of the right type and range.
 * Anything else is dropped one value at a time, so its default applies.
 */
export function sanitizePersistedSettings(raw: unknown): Partial<Settings> {
  if (!isRecord(raw)) return {};
  const out: Loose = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = raw[key];
    if (v === undefined) continue;
    const allowed = ENUMS[key];
    if (allowed) {
      if (typeof v === 'string' && allowed.includes(v)) out[key] = v;
      continue;
    }
    switch (key) {
      case 'defaults': {
        const d = sanitizeDefaults(v);
        if (d) out.defaults = d;
        break;
      }
      case 'templates':
        out.templates = sanitizeTemplates(v);
        break;
      case 'maxParallel': {
        const n = intIn(v, 1, 12);
        if (n !== undefined) out.maxParallel = n;
        break;
      }
      case 'monthlyBudgetUsd':
      case 'liveModelsAt':
        if (isNumber(v) && v >= 0) out[key] = v;
        break;
      case 'liveModels':
        if (Array.isArray(v)) out.liveModels = v.filter((m) => isRecord(m) && typeof m.id === 'string' && m.id);
        break;
      default:
        if (typeof DEFAULT_SETTINGS[key] === 'boolean' && typeof v === 'boolean') out[key] = v;
    }
  }
  return out as Partial<Settings>;
}

const STORAGE_KEY = 'urnd-settings';
/** Goes up when saved settings need converting. */
const VERSION = 1;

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
      name: STORAGE_KEY,
      version: VERSION,
      // Settings saved by another version of the app: keep every value that still makes sense.
      migrate: (persisted) => sanitizePersistedSettings(persisted) as SettingsStore,
      merge: (persisted, current) => {
        // Value by value: a damaged or hand-edited entry falls back to its default instead of breaking the app.
        const p = sanitizePersistedSettings(persisted);
        return {
          ...current,
          ...p,
          defaults: { ...current.defaults, ...(p.defaults ?? {}), models: { ...current.defaults.models, ...(p.defaults?.models ?? {}) } },
        };
      },
    },
  ),
);

function savedVersion(raw: string): unknown {
  try {
    return (JSON.parse(raw) as { version?: unknown }).version;
  } catch {
    return undefined;
  }
}

// Every change saves all of this window's settings, so a window has to know what the others changed
// first, or it would put the old values back. (Not from a window running another version of the
// app: reading those would convert them, save them, and set the other window off in turn.)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && e.newValue && savedVersion(e.newValue) === VERSION) void useSettings.persist.rehydrate();
  });
}

/** Non-React access. */
export const getSettings = () => useSettings.getState();

/** Resolve 'system' to the actual theme. */
export function resolvedTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode !== 'system') return mode;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
