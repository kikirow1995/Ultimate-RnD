/**
 * How a run tells the person what happened: a toast inside the app and, when the app is in
 * the background and they asked for it, a system notification. Several runs often finish or
 * resume together (opening the app does that), so toasts of one kind that would be on screen
 * at the same time are combined into one.
 */
import type { FriendlyError } from '@/ai/client';
import { currentPath } from '@/app/location';
import { go, paths } from '@/app/paths';
import { isUpdate } from '@/lib/updating';
import { truncate } from '@/lib/utils';
import { notify } from '@/pwa/system';
import { getSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import type { Job } from '@/types';

type ToastInput = Parameters<typeof toast>[0];

const VIEW_ACTIVITY = { label: 'View', onClick: () => go(paths.activity) };

/** One kind of announcement: at most one toast on screen, standing for every job announced meanwhile. */
class Announcements {
  private toastId: string | null = null;
  private jobs = new Set<string>();

  constructor(private readonly many: (count: number) => ToastInput) {}

  add(jobId: string, one: ToastInput): void {
    const showing = this.toastId !== null && useUI.getState().toasts.some((t) => t.id === this.toastId);
    if (!showing) this.jobs = new Set();
    else if (this.toastId) useUI.getState().dismissToast(this.toastId);
    this.jobs.add(jobId);
    this.toastId = toast(this.jobs.size > 1 ? { ...this.many(this.jobs.size), action: VIEW_ACTIVITY, duration: one.duration } : one);
  }

  /** The toast no longer applies to this job; it goes once it applies to none. */
  drop(jobId: string): void {
    if (!this.jobs.delete(jobId) || this.jobs.size || !this.toastId) return;
    useUI.getState().dismissToast(this.toastId);
    this.toastId = null;
  }
}

const finished = new Announcements((n) => ({ title: `${n} research runs are finished`, description: 'Their documents are in your Library.', tone: 'success' }));
const failed = new Announcements((n) => ({ title: `${n} research runs couldn’t finish`, description: 'Open Activity to see why, and to try again.', tone: 'danger' }));
const resumed = new Announcements((n) => ({ title: `Picking up ${n} research runs`, description: 'They carry on from where they stopped.', tone: 'accent' }));

/** Once a run ends, its resume toast (with its "Cancel" action) no longer applies. */
export function dismissResumeToast(jobId: string): void {
  resumed.drop(jobId);
}

/** The run's own page is open at the top, where the result has just appeared: a toast would only repeat it. */
function resultInView(jobId: string): boolean {
  return document.visibilityState === 'visible' && currentPath() === paths.job(jobId) && window.scrollY < 200;
}

export function announceDone(job: Job): void {
  dismissResumeToast(job.id);
  const docId = job.docId;
  if (!docId) return;
  const extended = job.kind === 'deepen' && job.request.append?.docId === docId;
  const title = !extended ? 'Research ready' : isUpdate(job) ? 'Brought up to date' : 'New sections added';
  if (!resultInView(job.id)) {
    finished.add(job.id, {
      title,
      description: job.title,
      tone: 'success',
      duration: 8000,
      action: { label: 'Open', onClick: () => go(paths.doc(docId)) },
    });
  }
  if (getSettings().notifyOnComplete) void notify({ title, body: job.title, url: paths.doc(docId), tag: job.id });
}

export function announceError(job: Job, error: FriendlyError): void {
  dismissResumeToast(job.id);
  const title = `Couldn’t finish “${truncate(job.title, 48)}”`;
  if (!resultInView(job.id)) {
    failed.add(job.id, {
      title,
      description: error.message,
      tone: 'danger',
      duration: 10_000,
      action: { label: 'Details', onClick: () => go(paths.job(job.id)) },
    });
  }
  if (getSettings().notifyOnComplete) void notify({ title, body: error.message, url: paths.job(job.id), tag: job.id });
}

export function announceResume(job: Job, onCancel: () => void): void {
  resumed.add(job.id, {
    title: 'Picking up where it left off',
    description: job.title,
    tone: 'accent',
    duration: 8000,
    action: { label: 'Cancel', onClick: onCancel },
  });
}
