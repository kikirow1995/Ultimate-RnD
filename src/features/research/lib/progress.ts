/**
 * Pure helpers that turn a Job record (plus a little live state) into what the research UI
 * shows: phase, overall progress, timing and a human status line. No React, no I/O.
 */
import type { AgentState, Job, JobPhase, JobStatus, JobSummary } from '@/types';
import { isUpdate } from '@/lib/updating';
import { DEPTH_PRESETS } from '@/stores/settings';

export const ACTIVE_STATUSES: readonly JobStatus[] = ['queued', 'planning', 'researching', 'writing', 'reviewing', 'finalizing'];

export const isActiveStatus = (s: JobStatus): boolean => ACTIVE_STATUSES.includes(s);

/** Finished one way or another (not running and not resumable). */
export const isFinishedStatus = (s: JobStatus): boolean => s === 'done' || s === 'error' || s === 'cancelled';

export const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Queued',
  planning: 'Planning',
  researching: 'Researching',
  writing: 'Writing',
  reviewing: 'Reviewing',
  finalizing: 'Filing',
  done: 'Done',
  error: 'Failed',
  cancelled: 'Stopped',
  interrupted: 'Paused',
};

export interface PhaseStep {
  key: JobPhase;
  label: string;
}

export const PHASE_STEPS: PhaseStep[] = [
  { key: 'plan', label: 'Plan' },
  { key: 'research', label: 'Research' },
  { key: 'write', label: 'Write' },
  { key: 'review', label: 'Review' },
  { key: 'finalize', label: 'File' },
];

const STATUS_PHASE: Partial<Record<JobStatus, JobPhase>> = {
  queued: 'plan',
  planning: 'plan',
  researching: 'research',
  writing: 'write',
  reviewing: 'review',
  finalizing: 'finalize',
};

/** Share of the whole run each phase represents (sums to 1). */
const PHASE_WEIGHT: Record<JobPhase, number> = { plan: 0.08, research: 0.52, write: 0.28, review: 0.06, finalize: 0.06 };

/** Rough characters per word in Research Markdown (prose plus block JSON). */
const CHARS_PER_WORD = 6.2;

export type ProgressInput = Pick<Job, 'status' | 'phase' | 'kind' | 'draft'> & {
  agents: Pick<JobSummary['agents'][number], 'status' | 'searches'>[];
  draftChars?: number;
  request: Pick<Job['request'], 'agents' | 'append' | 'depth' | 'searchesPerAgent' | 'webSearch'>;
};

/**
 * Index into PHASE_STEPS of the phase the job is in (or stopped in).
 * Returns PHASE_STEPS.length once the job is done.
 */
export function currentPhaseIndex(job: Pick<Job, 'status' | 'phase'>): number {
  if (job.status === 'done') return PHASE_STEPS.length;
  const phase = STATUS_PHASE[job.status] ?? job.phase ?? 'plan';
  return Math.max(0, PHASE_STEPS.findIndex((p) => p.key === phase));
}

/** 0..1 for one agent. Running agents advance with the searches they have made. */
export function agentProgress(a: ProgressInput['agents'][number], searchesPerAgent: number, webSearch = true): number {
  switch (a.status) {
    case 'done':
    case 'error':
    case 'declined':
      return 1;
    case 'waiting':
      return 0;
    // Stopped part-way: count only what it got through, so a stopped run's bar doesn't
    // jump as if every agent had finished.
    case 'cancelled':
    case 'running':
      if (!webSearch) return 0.5;
      return Math.min(0.9, 0.12 + (a.searches.length / Math.max(1, searchesPerAgent)) * 0.7);
  }
}

/**
 * 0..1 for the research phase across the whole team. An agent that failed is behind a run that
 * goes on without it, but a run that failed still has that agent's work to do.
 */
export function researchFraction(job: ProgressInput): number {
  const expected = Math.max(job.agents.length, job.request.agents, 1);
  const failed = job.status === 'error';
  const sum = job.agents.reduce((s, a) => s + (failed && a.status === 'error' ? 0 : agentProgress(a, job.request.searchesPerAgent, job.request.webSearch)), 0);
  return Math.min(1, sum / expected);
}

/** Midpoint of a depth preset's word range, e.g. "2,000-3,500" → 2750. */
export function wordTarget(depth: Job['request']['depth']): number {
  const nums = DEPTH_PRESETS[depth].words.match(/[\d,]+/g)?.map((n) => Number(n.replace(/,/g, ''))) ?? [];
  if (!nums.length) return 2500;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Approximate words in a streaming draft of `chars` characters. */
export const approxWords = (chars: number): number => Math.round(chars / CHARS_PER_WORD);

/** 0..0.95 for the writing phase, from the size of the draft so far. `extra`: only new sections, not a whole document. */
export function writeFraction(draftChars: number, depth: Job['request']['depth'], extra: boolean): number {
  const target = wordTarget(depth) * (extra ? 0.5 : 1);
  return Math.min(0.95, approxWords(draftChars) / target);
}

/**
 * Overall progress 0..1, estimated from the phase and how far the agents and the writer
 * have got. `liveDraftChars` is the length of the streaming draft (runtime store), when known.
 */
export function estimateProgress(job: ProgressInput, liveDraftChars?: number): number {
  if (job.status === 'done') return 1;
  const idx = currentPhaseIndex(job);
  let p = 0;
  for (let i = 0; i < idx; i++) p += PHASE_WEIGHT[PHASE_STEPS[i].key];
  const phase = PHASE_STEPS[idx].key;
  let within = 0.5;
  if (phase === 'plan') within = job.status === 'queued' ? 0 : 0.45;
  else if (phase === 'research') within = researchFraction(job);
  else if (phase === 'write') within = writeFraction(liveDraftChars ?? job.draft?.length ?? job.draftChars ?? 0, job.request.depth, job.kind === 'deepen' && !isUpdate(job));
  p += PHASE_WEIGHT[phase] * within;
  return Math.min(0.99, Math.max(0, p));
}

export interface AgentCounts {
  total: number;
  done: number;
  running: number;
  waiting: number;
  failed: number;
}

export function agentCounts(job: { agents: Pick<AgentState, 'status'>[] } & { request: Pick<Job['request'], 'agents'> }): AgentCounts {
  const c: AgentCounts = { total: Math.max(job.agents.length, job.request.agents), done: 0, running: 0, waiting: 0, failed: 0 };
  for (const a of job.agents) {
    if (a.status === 'done') c.done++;
    else if (a.status === 'running') c.running++;
    else if (a.status === 'waiting') c.waiting++;
    else c.failed++;
  }
  c.waiting += Math.max(0, c.total - job.agents.length);
  return c;
}

export interface JobTiming {
  start: number;
  end: number;
  elapsed: number;
  live: boolean;
}

/** When the run started, when it ended (or now, while running) and how long it took. */
export function jobTiming(job: Pick<Job, 'status' | 'createdAt' | 'startedAt' | 'finishedAt' | 'updatedAt'>, now: number): JobTiming {
  const live = isActiveStatus(job.status);
  const end = live ? Math.max(now, job.startedAt ?? job.createdAt) : (job.finishedAt ?? job.updatedAt);
  let start = job.startedAt ?? job.createdAt;
  if (start > end) start = Math.min(job.createdAt, end);
  return { start, end, elapsed: Math.max(0, end - start), live };
}

/**
 * Time left, extrapolated from progress so far. Undefined while the estimate would be
 * meaningless (too early, or nearly done).
 */
export function remainingMs(elapsed: number, progress: number): number | undefined {
  if (progress < 0.15 || progress >= 0.98 || elapsed < 20_000) return undefined;
  return (elapsed * (1 - progress)) / progress;
}

/** Where a run that failed had got to. */
const STOPPED_WHILE: Record<JobPhase, string> = {
  plan: 'while planning',
  research: 'while researching',
  write: 'while writing',
  review: 'while checking the document',
  finalize: 'while filing the document',
};

type DetailInput = Pick<Job, 'status' | 'phase' | 'kind'> & { agents: Pick<AgentState, 'status'>[] } & { request: Pick<Job['request'], 'agents' | 'append' | 'factCheck'> };

type KindOf = Pick<Job, 'kind'> & { request: Pick<Job['request'], 'append'> };

export const writingLabel = (job: KindOf): string =>
  isUpdate(job) ? 'Updating the document' : job.kind === 'deepen' ? 'Writing the new sections' : 'Writing the document';

export const doneHeading = (job: KindOf): string =>
  isUpdate(job) ? 'Brought up to date' : job.kind === 'deepen' ? 'New sections added' : 'Your document is ready';

/** Shown for a running run while the device is offline: requests wait and go again once it is back. */
export const OFFLINE_DETAIL = 'Waiting for a connection';

/**
 * What a screen reader hears during a run: each new step and each agent that finishes,
 * not the counters that change every second.
 */
export function spokenStatus(job: DetailInput, offline = false): string {
  if (isActiveStatus(job.status) && offline) return OFFLINE_DETAIL;
  if (job.status === 'done') return doneHeading(job);
  // The panel that explains a failure is announced by itself.
  return job.status === 'error' ? '' : fallbackDetail(job);
}

/** A short line describing what is happening, used when no live detail is available. */
export function fallbackDetail(job: DetailInput): string {
  const c = agentCounts(job);
  switch (job.status) {
    case 'queued':
      return 'Waiting for a free slot';
    case 'planning':
      return 'The lead planner is breaking your topic into a plan';
    case 'researching':
      if (!c.done && !c.failed) return `${c.total} ${c.total === 1 ? 'agent is' : 'agents are'} researching`;
      return `${c.done} of ${c.total} agents finished${c.failed ? `, ${c.failed} couldn’t` : ''}`;
    case 'writing':
      return writingLabel(job);
    case 'reviewing':
      return job.request.factCheck ? 'Fact-checking claims against the findings' : 'Checking the document';
    case 'finalizing':
      return job.kind === 'deepen' ? 'Updating the summary' : 'Choosing a title, tags and a folder';
    case 'done':
      return 'Finished';
    case 'error':
      return `Stopped by an error ${STOPPED_WHILE[job.phase ?? 'plan']}`;
    case 'cancelled':
      return 'You stopped this run';
    case 'interrupted':
      return 'Paused when the app closed';
  }
}
