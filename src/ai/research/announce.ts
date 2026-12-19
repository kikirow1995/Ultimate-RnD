/**
 * How a run tells the person what happened: a toast inside the app and, when the app is in
 * the background and they asked for it, a system notification.
 */
import type { FriendlyError } from '@/ai/client';
import { go, paths } from '@/app/paths';
import { truncate } from '@/lib/utils';
import { notify } from '@/pwa/system';
import { getSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import type { Job } from '@/types';

/** "Picking up where it left off" toasts still on screen, by job id. */
const resumeToasts = new Map<string, string>();

/** Once a run ends, its resume toast (with its "Cancel" action) no longer applies. */
export function dismissResumeToast(jobId: string): void {
  const id = resumeToasts.get(jobId);
  if (id) useUI.getState().dismissToast(id);
  resumeToasts.delete(jobId);
}

export function announceDone(job: Job): void {
  dismissResumeToast(job.id);
  const docId = job.docId;
  if (!docId) return;
  const extended = job.kind === 'deepen' && job.request.append?.docId === docId;
  const title = extended ? 'New sections added' : 'Research ready';
  toast({
    title,
    description: job.title,
    tone: 'success',
    duration: 8000,
    action: { label: 'Open', onClick: () => go(paths.doc(docId)) },
  });
  if (getSettings().notifyOnComplete) void notify({ title, body: job.title, url: paths.doc(docId), tag: job.id });
}

export function announceError(job: Job, error: FriendlyError): void {
  dismissResumeToast(job.id);
  const title = `Couldn't finish “${truncate(job.title, 48)}”`;
  toast({
    title,
    description: error.message,
    tone: 'danger',
    duration: 10_000,
    action: { label: 'Details', onClick: () => go(paths.job(job.id)) },
  });
  if (getSettings().notifyOnComplete) void notify({ title, body: error.message, url: paths.job(job.id), tag: job.id });
}

export function announceResume(job: Job, onCancel: () => void): void {
  const duration = 8000;
  const id = toast({
    title: 'Picking up where it left off',
    description: job.title,
    tone: 'accent',
    duration,
    action: { label: 'Cancel', onClick: onCancel },
  });
  resumeToasts.set(job.id, id);
  setTimeout(() => {
    if (resumeToasts.get(job.id) === id) resumeToasts.delete(job.id);
  }, duration);
}
