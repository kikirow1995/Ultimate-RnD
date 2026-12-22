/**
 * The research job runner. Jobs live in IndexedDB (db.jobs); live streaming state lives in
 * the runtime store (src/stores/runtime.ts). Several jobs can run at once; API requests
 * share the global concurrency limit. The pipeline itself is in src/ai/research/.
 *
 * Every run has its own AbortController and holds a Web Lock named after its job, so a job
 * never runs in two tabs at once. While anything runs the screen is kept awake (if the
 * person asked for that), and each run ends with a toast, plus a system notification when
 * the app is in the background.
 */
import { NoApiKeyError } from '@/ai/client';
import { db } from '@/db/db';
import { ACTIVE_JOB_STATUSES } from '@/db/hooks';
import { HOSTED } from '@/lib/hosted';
import { emptyUsage } from '@/lib/models';
import { researchedAt } from '@/lib/updating';
import { uid } from '@/lib/utils';
import { acquireWakeLock } from '@/pwa/system';
import { isConnected } from '@/stores/connection';
import { runtime } from '@/stores/runtime';
import { DEPTH_PRESETS, getSettings, useSettings } from '@/stores/settings';
import type { ID, Job, JobStatus, ResearchRequest, RoleModels } from '@/types';
import { announceDone, announceError, announceResume, dismissResumeToast } from './research/announce';
import { appendLog, JobContext, modelName } from './research/context';
import { isStop, PipelineError, toFriendly, type StopReason } from './research/errors';
import { findAppendTarget, requireAppendTarget } from './research/existing';
import { broadcastStop, LOCKED, onStopRequest, whenJobLockFree, withJobLock } from './research/locks';
import { runPipeline } from './research/pipeline';

/** Automatic resumes per job (manual resumes are unlimited). */
const MAX_AUTO_RESUMES = 3;
const ACTIVE: ReadonlySet<JobStatus> = new Set(ACTIVE_JOB_STATUSES);
const RESUMABLE: ReadonlySet<JobStatus> = new Set<JobStatus>(['interrupted', 'error']);

interface Run {
  controller: AbortController;
  /** Settles (never rejects) when the run has finished in this tab. */
  done: Promise<void>;
}

const runs = new Map<ID, Run>();

/* ───────────────────────── Starting ───────────────────────── */

const clampInt = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

/** Fill gaps from the defaults in Settings and keep every number in range. */
function normalizeRequest(req: ResearchRequest): ResearchRequest {
  const topic = req.topic.trim();
  if (!topic) throw new Error('Add a topic to research first.');
  const defaults = getSettings().defaults;
  const depth = req.depth in DEPTH_PRESETS ? req.depth : defaults.depth;
  const preset = DEPTH_PRESETS[depth];
  return {
    ...req,
    topic,
    instructions: req.instructions?.trim() || undefined,
    depth,
    agents: clampInt(req.agents, 1, 12, preset.agents),
    searchesPerAgent: clampInt(req.searchesPerAgent, 1, 30, preset.searches),
    models: {
      lead: req.models?.lead || defaults.models.lead,
      research: req.models?.research || defaults.models.research,
      writer: req.models?.writer || defaults.models.writer,
      utility: req.models?.utility || defaults.models.utility,
    },
  };
}

function newJob(kind: Job['kind'], request: ResearchRequest, message: string): Job {
  const now = Date.now();
  const job: Job = {
    id: uid('j_'),
    kind,
    status: 'queued',
    phase: 'plan',
    request,
    title: request.topic,
    agents: [],
    sources: [],
    log: [],
    usage: emptyUsage(),
    createdAt: now,
    updatedAt: now,
    resumeCount: 0,
  };
  appendLog(job, 'info', message);
  return job;
}

/** Create a job and start it. Resolves with the job id as soon as it is saved. */
export async function startResearch(req: ResearchRequest): Promise<ID> {
  if (req.append) return startDeepen(req.append.docId, req);
  if (!isConnected()) throw new NoApiKeyError();
  return begin(newJob('research', normalizeRequest(req), 'Research queued'));
}

/**
 * "Go deeper": research a follow-up question and append new sections (and sources) to an
 * existing document. With `append.mode: 'update'`, "Bring up to date": rewrite it with what has
 * changed since it was last researched. A version snapshot is saved first.
 */
export async function startDeepen(docId: ID, req: ResearchRequest): Promise<ID> {
  if (!isConnected()) throw new NoApiKeyError();
  const doc = await requireAppendTarget(docId);
  const update = req.append?.mode === 'update';
  const request = normalizeRequest({
    ...req,
    append: update ? { docId, mode: 'update', since: researchedAt(doc) } : { docId },
    webSearch: update || req.webSearch,
    // If the document is deleted before the run ends, what was written is saved next to where it was.
    destination: { mode: 'folder', folderId: doc.folderId },
  });
  const job = newJob('deepen', request, update ? `Update queued for “${doc.title}”` : `Follow-up research queued for “${doc.title}”`);
  if (update) job.title = doc.title;
  if (doc.emoji) job.emoji = doc.emoji;
  return begin(job);
}

/**
 * Save a new job and start it. Its lock is taken before the record exists: a tab that opens at
 * that moment would otherwise find an active job nobody holds and mark it interrupted.
 */
function begin(job: Job): Promise<ID> {
  return new Promise((resolve, reject) => {
    launch(job.id, 'start', async () => {
      try {
        await db.jobs.add(job);
        resolve(job.id);
        return true;
      } catch (err) {
        reject(err);
        return false;
      }
    });
  });
}

/* ───────────────────────── Running ───────────────────────── */

/** Run a job in this tab. `prepare` runs first, with the job's lock held; the run ends there if it returns false. */
function launch(id: ID, mode: 'start' | 'resume', prepare?: () => Promise<boolean>): void {
  listen();
  const controller = new AbortController();
  const done = withJobLock(id, async () => {
    if (prepare && !(await prepare())) return;
    await execute(id, mode, controller);
  })
    .then((outcome) => {
      if (outcome === LOCKED) console.info(`Research ${id} is already running in another tab`);
    })
    .catch((err: unknown) => console.error('The research runner failed', err))
    .finally(() => {
      if (runs.get(id)?.controller === controller) runs.delete(id);
      if (controller.signal.reason === 'deleted') runtime().clear(id);
      else runtime().detach(id);
      void syncWakeLock();
    });
  runs.set(id, { controller, done });
  void syncWakeLock();
}

/** Reset an interrupted or failed job so the pipeline continues from its last finished phase. */
function prepareResume(ctx: JobContext): void {
  const { job } = ctx;
  // Count only the time spent working, not the time the job sat interrupted.
  const worked = job.startedAt ? Math.max(0, job.updatedAt - job.startedAt) : 0;
  job.startedAt = Date.now() - worked;
  job.status = 'queued';
  job.error = undefined;
  job.finishedAt = undefined;
  job.resumeCount = (job.resumeCount ?? 0) + 1;
  const researchPending = !job.phase || job.phase === 'plan' || job.phase === 'research';
  for (const agent of job.agents) {
    if (agent.status === 'running' || (researchPending && (agent.status === 'error' || agent.status === 'cancelled'))) {
      agent.status = 'waiting';
    }
  }
  ctx.log('info', 'Picking up where the research stopped');
}

async function execute(id: ID, mode: 'start' | 'resume', controller: AbortController): Promise<void> {
  const job = await db.jobs.get(id);
  if (!job || controller.signal.aborted) return;
  if (mode === 'resume' ? !RESUMABLE.has(job.status) : job.status !== 'queued') return;
  const ctx = new JobContext(job, controller);
  runtime().ensure(id);
  if (mode === 'resume') prepareResume(ctx);
  else job.startedAt = Date.now();
  try {
    await ctx.save();
    await runPipeline(ctx);
    ctx.close();
    if (!controller.signal.aborted && job.status === 'done') announceDone(job);
  } catch (err) {
    if (isStop(err, controller.signal)) {
      ctx.close();
      return;
    }
    await fail(ctx, err);
  }
}

async function fail(ctx: JobContext, err: unknown): Promise<void> {
  const { job } = ctx;
  const friendly = toFriendly(err);
  if (friendly.kind === 'unknown' && !(err instanceof PipelineError)) console.error('Research failed unexpectedly', err);
  job.status = 'error';
  job.error = friendly.message;
  job.finishedAt = Date.now();
  for (const agent of job.agents) {
    if (agent.status === 'running' || agent.status === 'waiting') {
      agent.status = 'error';
      agent.error ??= friendly.message;
    }
  }
  ctx.log('error', `${friendly.title}: ${friendly.message}`);
  ctx.detail(friendly.title);
  await ctx.save();
  ctx.close();
  if (!ctx.signal.aborted) announceError(job, friendly);
}

/* ───────────────────────── Controls ───────────────────────── */

export async function cancelJob(id: ID): Promise<void> {
  dismissResumeToast(id);
  runs.get(id)?.controller.abort('cancelled' satisfies StopReason);
  broadcastStop(id, 'cancelled');
  await db.transaction('rw', db.jobs, async () => {
    const job = await db.jobs.get(id);
    if (!job || !(ACTIVE.has(job.status) || job.status === 'interrupted')) return;
    const now = Date.now();
    job.status = 'cancelled';
    job.finishedAt = now;
    job.updatedAt = now;
    for (const agent of job.agents) if (agent.status === 'running' || agent.status === 'waiting') agent.status = 'cancelled';
    appendLog(job, 'warn', 'Research cancelled');
    await db.jobs.put(job);
  });
}

/** Continue an interrupted or failed job, reusing finished agents' findings, with other `models` if given. */
export async function resumeJob(id: ID, models?: RoleModels): Promise<void> {
  if (runs.has(id)) return;
  const job = await db.jobs.get(id);
  if (!job || !RESUMABLE.has(job.status) || runs.has(id)) return;
  if (!isConnected()) throw new NoApiKeyError();
  launch(id, 'resume', models && (() => changeModels(id, models)));
}

async function changeModels(id: ID, models: RoleModels): Promise<boolean> {
  await db.transaction('rw', db.jobs, async () => {
    const job = await db.jobs.get(id);
    if (!job || !RESUMABLE.has(job.status)) return;
    const added = [...new Set(Object.values(models))].filter((m) => !Object.values(job.request.models).includes(m));
    job.request = { ...job.request, models };
    if (added.length) appendLog(job, 'info', `Carrying on with ${added.map(modelName).join(' and ')}`);
    await db.jobs.put(job);
  });
  return true;
}

/** Start a fresh job with the same request. */
export async function retryJob(id: ID): Promise<ID> {
  const job = await db.jobs.get(id);
  if (!job) throw new Error('This research run no longer exists.');
  const { append, ...request } = job.request;
  if (job.kind === 'deepen' && append && (await findAppendTarget(append.docId))) return startDeepen(append.docId, { ...request, append });
  return startResearch(request);
}

/** Delete a job record (never its document). A run in progress is stopped first. */
export async function deleteJob(id: ID): Promise<void> {
  const run = runs.get(id);
  run?.controller.abort('deleted' satisfies StopReason);
  broadcastStop(id, 'deleted');
  await db.jobs.delete(id);
  if (!run) runtime().clear(id);
}

export function isJobRunning(id: ID): boolean {
  return runs.has(id);
}

/** Wait for the job's run in this tab to end (at once if it isn't running here); returns the saved job. */
export async function waitForJob(id: ID): Promise<Job | undefined> {
  await runs.get(id)?.done;
  return db.jobs.get(id);
}

/* ───────────────────────── Screen wake lock ───────────────────────── */

let releaseWakeLock: (() => void) | null = null;
let wakeLockPending = false;

/** Hold one screen wake lock while at least one job runs here and settings.keepAwake is on. */
async function syncWakeLock(): Promise<void> {
  const wanted = () => runs.size > 0 && getSettings().keepAwake;
  if (wanted() && !releaseWakeLock && !wakeLockPending) {
    wakeLockPending = true;
    try {
      const release = await acquireWakeLock();
      if (wanted() && !releaseWakeLock) releaseWakeLock = release;
      else release();
    } finally {
      wakeLockPending = false;
    }
  } else if (!wanted() && releaseWakeLock) {
    releaseWakeLock();
    releaseWakeLock = null;
  }
}

/* ───────────────────────── Start-up recovery ───────────────────────── */

/** Mark a job that nobody is running any more as interrupted. Returns it when it was marked. */
async function markInterrupted(id: ID, reason: string): Promise<Job | undefined> {
  if (runs.has(id)) return undefined;
  return db.transaction('rw', db.jobs, async () => {
    const job = await db.jobs.get(id);
    if (!job || !ACTIVE.has(job.status)) return undefined;
    // updatedAt is left alone: it records when the job last made progress.
    job.status = 'interrupted';
    for (const agent of job.agents) if (agent.status === 'running') agent.status = 'waiting';
    appendLog(job, 'warn', reason);
    await db.jobs.put(job);
    return job;
  });
}

async function maybeAutoResume(job: Job): Promise<void> {
  // Inside Claude only a tap may start requests: the person is asked for their permission first.
  if (HOSTED || !getSettings().autoResume || (job.resumeCount ?? 0) >= MAX_AUTO_RESUMES || !isConnected()) return;
  await resumeJob(job.id);
  if (runs.has(job.id)) announceResume(job, () => void cancelJob(job.id));
}

const watching = new Set<ID>();

/** Another tab runs this job: take over if that tab closes before the job ends. */
function watchOtherTab(id: ID): void {
  if (watching.has(id)) return;
  watching.add(id);
  void whenJobLockFree(id, () => markInterrupted(id, 'The tab that was running this research was closed.'))
    .then((job) => (job ? maybeAutoResume(job) : undefined))
    .catch((err: unknown) => console.warn('Could not take over research from another tab', err))
    .finally(() => watching.delete(id));
}

/**
 * Find jobs left "running" by a session that ended (app closed, reloaded or killed in the
 * background), mark them interrupted and, when settings.autoResume is on, resume them.
 */
export async function recoverInterruptedJobs(): Promise<void> {
  const stale = await db.jobs.where('status').anyOf(ACTIVE_JOB_STATUSES).toArray();
  for (const job of stale) {
    if (runs.has(job.id)) continue;
    const marked = await withJobLock(job.id, () =>
      markInterrupted(job.id, 'The app was closed or reloaded while this research was running.'),
    );
    if (marked === LOCKED) watchOtherTab(job.id);
    else if (marked) await maybeAutoResume(marked);
  }
}

/**
 * Call once at startup: marks jobs left running by a previous session as "interrupted"
 * and auto-resumes them when settings.autoResume is on. Without such jobs there is nothing to
 * do, so this module (with the AI SDK) needn't be loaded until research starts.
 */
export function initJobRunner(): void {
  listen();
  void recoverInterruptedJobs().catch((err: unknown) => console.warn('Could not check for interrupted research', err));
}

let listening = false;

/** What a window with research in it has to hear about: stop requests from other windows, and the wake-lock setting. */
function listen(): void {
  if (listening) return;
  listening = true;
  onStopRequest((id, reason) => runs.get(id)?.controller.abort(reason));
  useSettings.subscribe((state, prev) => {
    if (state.keepAwake !== prev.keepAwake) void syncWakeLock();
  });
}
