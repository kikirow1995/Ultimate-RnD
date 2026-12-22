/**
 * What Claude offers a page that runs inside it: `window.claude.use(name)`. Only the parts this
 * app uses are typed here. Each name gives its functions, or null where this view can't run
 * them; the answer is remembered by the platform, so asking again is free.
 */

import { sleep } from '@/lib/utils';

/* ───────────── Asking Claude ───────────── */

export interface SampleTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface SampleOptions {
  onText?: (update: { text: string; delta: string }) => void;
  signal?: AbortSignal;
  model?: string;
  modelTier?: PlanTier;
  effort?: 'low' | 'medium' | 'high';
  cache?: false;
  webSearch?: true;
}

export type PlanTier = 'quick' | 'default' | 'complex';

export interface SampleResult {
  text: string;
  truncated: boolean;
  modelTierApplied?: PlanTier;
  /** The model asked for, when it is the one that answered. */
  modelApplied?: string;
  /** Pages found by a web search. */
  sources?: { url?: unknown; title?: unknown }[];
}

export interface Sample {
  (input: SampleTurn[], options?: SampleOptions): Promise<SampleResult>;
  limits(): Promise<{ maxPromptBytes?: number; webSearch?: unknown }>;
}

/* ───────────── Private storage ───────────── */

export interface CloudDoc {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean };
}

export interface CloudQuery {
  where(field: string, op: string, value: unknown): CloudQuery;
  orderBy(field: string, dir?: 'asc' | 'desc'): CloudQuery;
  limit(n: number): CloudQuery;
  get(): Promise<{ docs: CloudDoc[]; metadata: { fromCache: boolean } }>;
}

export interface CloudDocRef {
  get(): Promise<CloudDoc>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
}

export interface CloudDb {
  doc(path: string): CloudDocRef;
  collection(path: string): CloudQuery;
}

/* ───────────── The rest ───────────── */

interface Capabilities {
  sample: Sample;
  db: CloudDb;
  user: { id(): Promise<string | null> };
  downloads: { save(request: { filename: string; data: Blob }): Promise<{ status: string }> };
}

type Use = <K extends keyof Capabilities>(name: K) => Promise<Capabilities[K] | null>;

/** Claude's part of the page can arrive a moment after the app's. */
async function findUse(): Promise<Use | null> {
  for (let waited = 0; waited <= 10_000; waited += 200) {
    const use = (window as Window & { claude?: { use?: Use } }).claude?.use;
    if (typeof use === 'function') return use;
    await sleep(200);
  }
  return null;
}

/** A capability, or null when this view doesn't have it. Never rejects. */
export async function claudeFor<K extends keyof Capabilities>(name: K): Promise<Capabilities[K] | null> {
  const use = await findUse();
  if (!use) return null;
  try {
    return (await use(name)) ?? null;
  } catch {
    return null;
  }
}

/** The code of a rejection from Claude's page functions ({ code, message }, not an Error). */
export function codeOf(err: unknown): string {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : 'unknown';
}
