/**
 * What one research run shares: the in-memory Job record (the source of truth while the
 * run lasts), persistence to IndexedDB, the friendly activity log, usage totals, the live
 * runtime store and cancellation.
 *
 * Saves are serialised, and every save first re-reads the stored record: if it was deleted,
 * or cancelled from another tab, the run stops itself instead of resurrecting it.
 */
import type { CallHandlers } from '@/ai/call';
import { db } from '@/db/db';
import { HOSTED } from '@/lib/hosted';
import { addUsage, emptyUsage } from '@/lib/models';
import { liveModelInfo } from '@/lib/modelsLive';
import { runtime } from '@/stores/runtime';
import type { AgentBrief, AgentState, Job, JobLogEntry, JobPhase, JobStatus, UsageTotals } from '@/types';
import { isStop, stopError, toFriendly, type StopReason } from './errors';
import { SourceRegistry } from './sources';
import type { AgentFindings } from './prompts/write';

const LOG_CAP = 400;

export const modelName = (id: string) => liveModelInfo(id).name;

/** Add a line to a job's activity log (the oldest lines go once it is long). */
export function appendLog(job: Job, level: JobLogEntry['level'], message: string, agentId?: string): void {
  const entry: JobLogEntry = { at: Date.now(), level, message };
  if (agentId) entry.agentId = agentId;
  job.log.push(entry);
  if (job.log.length > LOG_CAP) job.log.splice(0, job.log.length - LOG_CAP);
}

export class JobContext {
  readonly job: Job;
  readonly registry: SourceRegistry;
  private readonly controller: AbortController;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writes: Promise<void> = Promise.resolve();

  constructor(job: Job, controller: AbortController) {
    this.job = job;
    this.controller = controller;
    this.registry = new SourceRegistry(job.sources);
  }

  get id(): string {
    return this.job.id;
  }

  get request() {
    return this.job.request;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Throw once the run has been stopped (called between steps). */
  checkpoint(): void {
    if (this.signal.aborted) throw stopError();
  }

  stop(reason: StopReason): void {
    if (!this.signal.aborted) this.controller.abort(reason);
  }

  /* ───────────── Activity ───────────── */

  log(level: JobLogEntry['level'], message: string, agentId?: string): void {
    appendLog(this.job, level, message, agentId);
    this.saveSoon();
  }

  /** The live one-line status shown while the run works. */
  detail(text: string): void {
    runtime().setDetail(this.id, text);
  }

  /** Show `text` as the status line for `ms`, then restore the line it replaced (unless that changed meanwhile). */
  private flashDetail(text: string, ms: number): void {
    const previous = runtime().jobs[this.id]?.detail ?? '';
    this.detail(text);
    setTimeout(() => {
      if (previous && runtime().jobs[this.id]?.detail === text) this.detail(previous);
    }, ms);
  }

  enter(status: JobStatus, phase: JobPhase): void {
    this.job.status = status;
    this.job.phase = phase;
  }

  addUsage(usage: UsageTotals, agent?: AgentState): void {
    this.job.usage = addUsage(this.job.usage, usage);
    if (agent) agent.usage = addUsage(agent.usage ?? emptyUsage(), usage);
  }

  /**
   * Log lines for automatic retries and server-side model fallbacks. A retry is also shown
   * where the user is looking: on the agent's card, or as the run's status line while the
   * wait lasts.
   */
  notices(label: string, agentId?: string): Pick<CallHandlers, 'onRetry' | 'onFallback'> {
    return {
      onRetry: (_attempt, waitMs, reason) => {
        const secs = Math.max(1, Math.round(waitMs / 1000));
        this.log('warn', `${label}: ${reason}. Trying again in ${secs}s.`, agentId);
        if (agentId) runtime().patchAgent(this.id, agentId, { activity: `${reason}. Trying again in ${secs}s` });
        else this.flashDetail(`${reason}. Trying again in ${secs}s`, waitMs);
      },
      onFallback: (from, to, why) =>
        this.log(
          'warn',
          why === 'unavailable'
            ? `${label}: ${modelName(from)} wasn’t available, so ${modelName(to)} answered instead.`
            : `${label}: ${modelName(from)} declined part of the request, so ${modelName(to)} took over.`,
          agentId,
        ),
    };
  }

  /** Finished agents' findings with their briefs, in plan order. */
  findings(): AgentFindings[] {
    const briefs = new Map<string, AgentBrief>((this.job.plan?.agents ?? []).map((b) => [b.id, b]));
    return this.job.agents.flatMap((a) => {
      const brief = briefs.get(a.id);
      return a.status === 'done' && a.findings && brief ? [{ brief, findings: a.findings }] : [];
    });
  }

  /* ───────────── Persistence ───────────── */

  /** Persist now. Writes are queued so they land in order. */
  save(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.writes = this.writes
      .then(() => this.write())
      .catch((err: unknown) => console.warn('Could not save research progress', err));
    return this.writes;
  }

  /** Persist within `ms` (coalesces bursts of small updates). */
  saveSoon(ms = 1000): void {
    if (this.closed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, ms);
  }

  /**
   * Write the finished document and the finished job in one transaction, so a run is never
   * "cancelled" with its document saved, nor "done" without it. `write` saves the document
   * (or returns null when there is nothing to finish, and then the job is left as it is);
   * `finish` updates the in-memory job. A cancel that got in first stops the run instead.
   */
  async commit<T>(write: () => Promise<T | null>, finish: (written: T) => void): Promise<T | null> {
    await this.save(); // lets queued writes land first
    this.checkpoint();
    const before = { ...this.job };
    try {
      const outcome = await db.transaction('rw', [db.docs, db.folders, db.versions, db.jobs], async (): Promise<{ stop: StopReason } | { written: T | null }> => {
        const stored = await db.jobs.get(this.id);
        if (!stored) return { stop: 'deleted' };
        if (stored.status === 'cancelled') return { stop: 'cancelled' };
        const written = await write();
        if (written !== null) {
          finish(written);
          this.job.updatedAt = Date.now();
          await db.jobs.put(this.job);
        }
        return { written };
      });
      if ('stop' in outcome) {
        this.close();
        this.stop(outcome.stop);
        throw stopError();
      }
      if (outcome.written !== null) this.close();
      return outcome.written;
    } catch (err) {
      Object.assign(this.job, before);
      throw err;
    }
  }

  /** No more writes after this (the run is over, or someone else now owns the record). */
  close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.closed = true;
  }

  private async write(): Promise<void> {
    if (this.closed) return;
    const job = this.job;
    job.updatedAt = Date.now();
    const verdict = await db.transaction('rw', db.jobs, async (): Promise<StopReason | null> => {
      const stored = await db.jobs.get(job.id);
      if (!stored) return 'deleted';
      if (stored.status === 'cancelled' && job.status !== 'cancelled') return 'cancelled';
      await db.jobs.put(job);
      return null;
    });
    if (verdict) {
      this.closed = true;
      this.stop(verdict);
    }
  }
}

/**
 * Run `fn`; if it fails with a retryable error, say so in the log and try once more. (Not on the
 * viewer's own plan: a page there must not repeat a failed request by itself.)
 */
export async function attemptTwice<T>(ctx: JobContext, label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isStop(err, ctx.signal)) throw err;
    const friendly = toFriendly(err);
    if (!friendly.retryable || HOSTED) throw err;
    ctx.log('warn', `${label} hit a problem (${friendly.message}) and is trying again.`);
    ctx.checkpoint();
    return fn();
  }
}
