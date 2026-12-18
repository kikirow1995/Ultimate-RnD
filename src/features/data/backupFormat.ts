/**
 * The backup file format (library.json inside the .zip) and its validation.
 *
 * Records are validated with zod: required fields must be right, optional fields we know
 * about must have the right type, and unknown fields pass through so newer backups still
 * restore. The API key is never part of the format.
 */
import { z } from 'zod';
import { ROOT_ID, type ChatThread, type Doc, type DocVersion, type Folder, type ID, type Job, type OrganizeSnapshot, type RoleModels, type UsageRecord } from '@/types';
import { DEFAULT_SETTINGS, type ResearchDefaults, type Settings } from '@/stores/settings';

export const BACKUP_FORMAT = 'ultimate-rnd/backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** ISO 8601 time the backup was made. */
  exportedAt: string;
  app: string;
  folders: Folder[];
  docs: Doc[];
  versions: DocVersion[];
  chats: ChatThread[];
  snapshots: OrganizeSnapshot[];
  /** Finished research runs (running ones are never backed up). */
  jobs: Job[];
  usage: UsageRecord[];
  settings: SettingsPatch;
}

/** Settings carried by a backup: any subset of preferences, research defaults included. */
export type SettingsPatch = Partial<Omit<Settings, 'defaults'>> & {
  defaults?: Partial<Omit<ResearchDefaults, 'models'>> & { models?: Partial<RoleModels> };
};

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

/* ───────────── Schemas ───────────── */

const id = z.string().min(1);
const time = z.number().finite();
const optTime = z.number().finite().nullable().optional();
const optStr = z.string().optional();

const source = z.looseObject({ n: z.number(), url: z.string(), title: z.string().catch('') });

const folder = z.looseObject({
  id,
  parentId: z.string().min(1).catch(ROOT_ID),
  name: z.string(),
  emoji: optStr,
  color: optStr,
  description: optStr,
  createdAt: time,
  updatedAt: time,
  deletedAt: optTime,
  deletedBatch: z.string().nullable().optional(),
});

const doc = z.looseObject({
  id,
  folderId: z.string().min(1).catch(ROOT_ID),
  title: z.string(),
  subtitle: optStr,
  emoji: optStr,
  hue: z.number().optional(),
  summary: optStr,
  takeaways: z.array(z.string()).optional().catch(undefined),
  tags: z.array(z.string()).catch([]),
  content: z.string(),
  sources: z.array(source).catch([]),
  status: z.enum(['ready', 'generating', 'error']).catch('ready'),
  kind: z.enum(['research', 'note', 'imported']).catch('imported'),
  favorite: z.boolean().optional().catch(false),
  pinned: z.boolean().optional().catch(false),
  notes: optStr,
  meta: z.looseObject({}).optional().catch(undefined),
  createdAt: time,
  updatedAt: time,
  lastOpenedAt: z.number().optional().catch(undefined),
  deletedAt: optTime,
  deletedBatch: z.string().nullable().optional(),
});

const version = z.looseObject({ id, docId: id, createdAt: time, title: z.string(), content: z.string(), sources: z.array(source).catch([]), reason: z.string().catch('') });

const chatMessage = z.looseObject({ id, role: z.enum(['user', 'assistant']), text: z.string(), createdAt: time });
const chat = z.looseObject({ id, docId: id, messages: z.array(chatMessage), createdAt: time, updatedAt: time });

const snapshot = z.looseObject({
  id,
  createdAt: time,
  label: z.string().catch('Organised'),
  folders: z.array(folder),
  docPlacements: z.array(z.object({ id, folderId: id })),
});

const TERMINAL_JOB = ['done', 'error', 'cancelled'] as const;
const job = z.looseObject({ id, status: z.string(), title: z.string().catch('Research'), createdAt: time, updatedAt: time });

const usage = z.looseObject({
  id: z.number().optional(),
  at: time,
  model: z.string(),
  kind: z.string(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number().catch(0),
  cacheWriteTokens: z.number().catch(0),
  webSearches: z.number().catch(0),
  webFetches: z.number().catch(0),
  costUsd: z.number(),
});

const backup = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int().min(1),
  exportedAt: z
    .union([z.string(), z.number()])
    .transform((v) => {
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
    })
    .catch(() => new Date(0).toISOString()),
  app: z.string().catch('Ultimate R&D'),
  folders: z.array(folder).default([]),
  docs: z.array(doc).default([]),
  versions: z.array(version).default([]),
  chats: z.array(chat).default([]),
  snapshots: z.array(snapshot).default([]),
  jobs: z.array(job).default([]),
  usage: z.array(usage).default([]),
  settings: z.record(z.string(), z.unknown()).default({}),
});

/* ───────────── Settings (never secrets) ───────────── */

/** Device and account state, not preferences: how this device keeps the key, and the key's model list. */
const NOT_BACKED_UP = new Set<keyof Settings>(['onboarded', 'rememberKey', 'liveModels', 'liveModelsAt']);

const settingsSchema = z
  .object({
    theme: z.enum(['dark', 'light', 'system']),
    accent: z.enum(['solar', 'ion', 'volt', 'rose', 'iris', 'gold', 'mint']),
    reduceMotion: z.boolean(),
    readingSize: z.enum(['sm', 'md', 'lg', 'xl']),
    readingFont: z.enum(['serif', 'sans']),
    defaults: z
      .object({
        models: z.object({ lead: z.string(), research: z.string(), writer: z.string(), utility: z.string() }).partial(),
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
        depth: z.enum(['quick', 'standard', 'deep']),
        agents: z.number().int().min(1).max(12),
        webSearch: z.boolean(),
        webFetch: z.boolean(),
        searchesPerAgent: z.number().int().min(1).max(50),
        factCheck: z.boolean(),
        templateId: z.string(),
        autoFile: z.boolean(),
      })
      .partial(),
    maxParallel: z.number().int().min(1).max(32),
    monthlyBudgetUsd: z.number().min(0),
    serverFallbacks: z.boolean(),
    showThinking: z.boolean(),
    keepAwake: z.boolean(),
    autoResume: z.boolean(),
    notifyOnComplete: z.boolean(),
    libraryView: z.enum(['grid', 'list']),
    librarySort: z.enum(['updated', 'created', 'name']),
  })
  .partial();

/** The settings worth keeping in a backup: preferences only, never the key or cached account data. */
export function pickBackupSettings(state: Settings): SettingsPatch {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (!NOT_BACKED_UP.has(key)) out[key] = structuredClone(state[key]);
  }
  return out as SettingsPatch;
}

/** Keep only well-formed, known settings from a backup (invalid values are dropped one by one). */
export function sanitizeSettings(raw: Record<string, unknown>): SettingsPatch {
  const out: Record<string, unknown> = {};
  const shape = settingsSchema.shape;
  for (const [key, schema] of Object.entries(shape)) {
    if (!(key in raw) || NOT_BACKED_UP.has(key as keyof Settings)) continue;
    if (key === 'defaults') {
      const src = raw.defaults;
      if (!src || typeof src !== 'object') continue;
      const defaults: Record<string, unknown> = {};
      for (const [k, s] of Object.entries(settingsSchema.shape.defaults.unwrap().shape)) {
        const parsed = s.safeParse((src as Record<string, unknown>)[k]);
        if (parsed.success && parsed.data !== undefined) defaults[k] = parsed.data;
      }
      if (Object.keys(defaults).length) out.defaults = defaults;
      continue;
    }
    const parsed = schema.safeParse(raw[key]);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as SettingsPatch;
}

/* ───────────── Parse ───────────── */

function describeIssue(issue: z.ZodError['issues'][number]): string {
  const where = issue.path
    .map((p) => (typeof p === 'number' ? `item ${p + 1}` : String(p)))
    .join(' › ');
  return where || 'the file';
}

/** JSON.parse that refuses prototype-polluting keys. */
export function safeJsonParse(text: string): unknown {
  return JSON.parse(text, (key, value: unknown) => (key === '__proto__' || key === 'constructor' ? undefined : value));
}

/** Validate parsed JSON as a backup. Throws BackupError with a message a person can act on. */
export function parseBackup(json: unknown): BackupData {
  if (!json || typeof json !== 'object' || (json as { format?: unknown }).format !== BACKUP_FORMAT) {
    throw new BackupError('This file isn’t an Ultimate R&D backup. Choose a .zip or .json file made with “Back up now”.');
  }
  const v = (json as { version?: unknown }).version;
  if (typeof v === 'number' && v > BACKUP_VERSION) {
    throw new BackupError('This backup was made by a newer version of Ultimate R&D. Update the app, then try again.');
  }
  const res = backup.safeParse(json);
  if (!res.success) {
    throw new BackupError(`Part of this backup is damaged (${describeIssue(res.error.issues[0])}), so nothing was changed.`);
  }
  const data = res.data;
  return {
    ...data,
    format: BACKUP_FORMAT,
    folders: data.folders as unknown as Folder[],
    docs: data.docs as unknown as Doc[],
    versions: data.versions as unknown as DocVersion[],
    chats: data.chats as unknown as ChatThread[],
    snapshots: data.snapshots as unknown as OrganizeSnapshot[],
    jobs: data.jobs.filter((j) => (TERMINAL_JOB as readonly string[]).includes(j.status)) as unknown as Job[],
    usage: data.usage.map(({ id: _drop, ...u }) => u) as unknown as UsageRecord[],
    settings: sanitizeSettings(data.settings),
  };
}

export const isTerminalJob = (j: Pick<Job, 'status'>) => (TERMINAL_JOB as readonly string[]).includes(j.status);

/* ───────────── Integrity ───────────── */

/**
 * Folders whose parent is missing, or that sit in a parent cycle (possible after merging two
 * libraries), are moved to the top level. Returns the ids to re-parent.
 */
export function foldersToReparent(folders: Pick<Folder, 'id' | 'parentId'>[]): ID[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const fix = new Set<ID>();
  for (const f of folders) {
    if (f.parentId !== ROOT_ID && !byId.has(f.parentId)) fix.add(f.id);
  }
  // Walk up from each folder; a revisit means a cycle: cut it where the walk came back round.
  for (const start of folders) {
    const seen = new Set<ID>();
    let cur: Pick<Folder, 'id' | 'parentId'> | undefined = start;
    while (cur && cur.parentId !== ROOT_ID && !fix.has(cur.id)) {
      if (seen.has(cur.id)) {
        fix.add(cur.id);
        break;
      }
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
    }
  }
  return [...fix];
}
