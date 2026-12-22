/**
 * Starting and steering research runs from the UI, with friendly feedback.
 *
 * The AI engine (and the SDK behind it) is loaded on demand so screens that only show
 * jobs - home, sidebar - stay light. Anything that needs a user gesture (notification
 * permission) happens synchronously before the first await.
 */
import type { ID, Job, ResearchRequest } from '@/types';
import { db } from '@/db/db';
import { go, paths } from '@/app/paths';
import { CONNECT_COPY, isConnected } from '@/stores/connection';
import { getSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { HOSTED } from '@/lib/hosted';
import { liveModelInfo } from '@/lib/modelsLive';
import { haptic, requestNotificationPermission } from '@/pwa/system';
import { swapModel } from './lib/request';

const loadJobs = () => import('@/ai/jobs');
const loadClient = () => import('@/ai/client');

const openAccount = () => go(paths.settings('account'));

interface Friendly {
  kind: string;
  title: string;
  message: string;
}

async function friendlyError(err: unknown): Promise<Friendly> {
  try {
    const { describeError, NoApiKeyError } = await loadClient();
    if (err instanceof NoApiKeyError) return { kind: 'no_key', title: CONNECT_COPY.title, message: CONNECT_COPY.message };
    return describeError(err);
  } catch {
    return { kind: 'unknown', title: 'Something went wrong', message: err instanceof Error ? err.message : String(err) };
  }
}

async function reportError(err: unknown, fallbackTitle: string): Promise<Friendly> {
  const fe = await friendlyError(err);
  if (fe.kind === 'aborted') return fe;
  const keyProblem = fe.kind === 'no_key' || fe.kind === 'auth' || fe.kind === 'billing' || fe.kind === 'permission';
  toast({
    title: fe.title || fallbackTitle,
    description: fe.message,
    tone: 'danger',
    action: keyProblem ? { label: 'Open settings', onClick: openAccount } : undefined,
  });
  return fe;
}

function needKeyToast(what: string) {
  toast({
    title: HOSTED ? CONNECT_COPY.title : `Connect Claude to ${what}`,
    description: HOSTED ? CONNECT_COPY.to(what) : 'Research runs on your own Claude API key.',
    tone: 'warning',
    action: { label: HOSTED ? CONNECT_COPY.action : 'Connect', onClick: openAccount },
  });
}

export type LaunchResult = { ok: true; jobId: ID } | { ok: false; reason: 'no-key' | 'error' };

/**
 * Start a research run (or a "go deeper" run when `request.append` is set).
 * Call it directly from the click handler: it asks for notification permission (which
 * needs the user's gesture) before doing anything asynchronous.
 */
export function launchResearch(request: ResearchRequest): Promise<LaunchResult> {
  if (!isConnected()) return Promise.resolve({ ok: false, reason: 'no-key' });
  if (getSettings().notifyOnComplete) void requestNotificationPermission();
  haptic(10);
  return (async (): Promise<LaunchResult> => {
    try {
      const jobs = await loadJobs();
      const jobId = request.append ? await jobs.startDeepen(request.append.docId, request) : await jobs.startResearch(request);
      return { ok: true, jobId };
    } catch (err) {
      const fe = await friendlyError(err);
      if (fe.kind === 'no_key') return { ok: false, reason: 'no-key' };
      await reportError(err, 'Couldn’t start the research');
      return { ok: false, reason: 'error' };
    }
  })();
}

/** Carry on with a failed run on another model, keeping finished agents' work. */
export async function resumeWithModel(job: Job, modelId: string): Promise<boolean> {
  if (!isConnected()) {
    needKeyToast('carry on');
    return false;
  }
  try {
    const jobs = await loadJobs();
    await jobs.resumeJob(job.id, swapModel(job, modelId));
    toast({ title: `Carrying on with ${liveModelInfo(modelId).name}`, tone: 'accent' });
    return true;
  } catch (err) {
    await reportError(err, 'Couldn’t resume the research');
    return false;
  }
}

/** Continue paused or failed runs, keeping finished agents' work. */
export async function resumeJobs(ids: ID[]): Promise<boolean> {
  if (!ids.length) return false;
  if (!isConnected()) {
    needKeyToast('resume research');
    return false;
  }
  try {
    const jobs = await loadJobs();
    for (const id of ids) await jobs.resumeJob(id);
    toast({ title: ids.length === 1 ? 'Resuming the research' : `Resuming ${ids.length} research runs`, tone: 'accent' });
    return true;
  } catch (err) {
    await reportError(err, 'Couldn’t resume the research');
    return false;
  }
}

/** Start a fresh run with the same request. Resolves with the new job id. */
export async function retryJob(id: ID): Promise<ID | null> {
  if (!isConnected()) {
    needKeyToast('run it again');
    return null;
  }
  try {
    const jobs = await loadJobs();
    return await jobs.retryJob(id);
  } catch (err) {
    await reportError(err, 'Couldn’t start it again');
    return null;
  }
}

export async function cancelJob(id: ID): Promise<void> {
  try {
    const jobs = await loadJobs();
    await jobs.cancelJob(id);
    toast({ title: 'Research stopped' });
  } catch (err) {
    await reportError(err, 'Couldn’t stop the research');
  }
}

/** Remove job records. Documents they created are never touched. */
export async function deleteJobs(ids: ID[]): Promise<boolean> {
  try {
    const jobs = await loadJobs();
    for (const id of ids) await jobs.deleteJob(id);
    return true;
  } catch (err) {
    await reportError(err, 'Couldn’t remove the record');
    return false;
  }
}

/** The user has looked at a finished (or failed) run. */
export async function markJobSeen(id: ID): Promise<void> {
  try {
    await db.jobs.update(id, { seen: true });
  } catch {
    /* best effort: the badge simply stays until next time */
  }
}
