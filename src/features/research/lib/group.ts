/**
 * Sorting research runs into the Activity page's sections: running now, needs attention,
 * and finished runs grouped by day.
 */
import type { JobSummary } from '@/types';
import { timeAgo } from '@/lib/utils';
import { isActiveStatus } from './progress';

/** 'unfinished': failed, stopped and paused runs. */
export type JobFilter = 'all' | 'running' | 'done' | 'unfinished';

export const JOB_FILTERS: { id: JobFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'done', label: 'Done' },
  { id: 'unfinished', label: 'Unfinished' },
];

export function matchesFilter(job: Pick<JobSummary, 'status'>, filter: JobFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'running':
      return isActiveStatus(job.status);
    case 'done':
      return job.status === 'done';
    case 'unfinished':
      return job.status === 'error' || job.status === 'cancelled' || job.status === 'interrupted';
  }
}

/** Paused runs, and failures the user has not looked at yet. */
export function needsAttention(job: Pick<JobSummary, 'status' | 'seen'>): boolean {
  return job.status === 'interrupted' || (job.status === 'error' && !job.seen);
}

/** Records "Clear finished" removes (never running or resumable runs). */
export function isClearable(job: Pick<JobSummary, 'status'>): boolean {
  return job.status === 'done' || job.status === 'error' || job.status === 'cancelled';
}

export const finishedTime = (job: Pick<JobSummary, 'finishedAt' | 'updatedAt' | 'createdAt'>): number =>
  job.finishedAt ?? job.updatedAt ?? job.createdAt;

/**
 * The time shown for a run in lists. Paused runs show when they started: the moment they
 * were marked paused is just when the app was next opened.
 */
export function whenLabel(job: Pick<JobSummary, 'status' | 'startedAt' | 'finishedAt' | 'updatedAt' | 'createdAt'>, now = Date.now()): string {
  if (job.status !== 'interrupted') return timeAgo(finishedTime(job), now);
  const t = timeAgo(job.startedAt ?? job.createdAt, now);
  return `Started ${t === 'Yesterday' ? 'yesterday' : t}`;
}

export type DayKey = 'today' | 'yesterday' | 'week' | 'earlier';

export interface DayGroup<T> {
  key: DayKey;
  label: string;
  items: T[];
}

const DAY_LABEL: Record<DayKey, string> = { today: 'Today', yesterday: 'Yesterday', week: 'This week', earlier: 'Earlier' };

export function dayKey(ts: number, now: number): DayKey {
  const n = new Date(now);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).getTime();
  const week = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6).getTime();
  if (ts >= today) return 'today';
  if (ts >= yesterday) return 'yesterday';
  if (ts >= week) return 'week';
  return 'earlier';
}

/** Newest first, grouped Today / Yesterday / This week / Earlier (empty groups dropped). */
export function groupByDay<T>(items: T[], timeOf: (item: T) => number, now: number): DayGroup<T>[] {
  const order: DayKey[] = ['today', 'yesterday', 'week', 'earlier'];
  const buckets = new Map<DayKey, T[]>(order.map((k) => [k, []]));
  for (const item of [...items].sort((a, b) => timeOf(b) - timeOf(a))) buckets.get(dayKey(timeOf(item), now))!.push(item);
  return order.filter((k) => buckets.get(k)!.length).map((k) => ({ key: k, label: DAY_LABEL[k], items: buckets.get(k)! }));
}

export interface ActivitySections {
  running: JobSummary[];
  attention: JobSummary[];
  finished: DayGroup<JobSummary>[];
  counts: Record<JobFilter, number>;
}

export function activitySections(jobs: JobSummary[], filter: JobFilter, now: number): ActivitySections {
  const counts = Object.fromEntries(JOB_FILTERS.map((f) => [f.id, jobs.filter((j) => matchesFilter(j, f.id)).length])) as Record<JobFilter, number>;
  const visible = jobs.filter((j) => matchesFilter(j, filter));
  const running = visible.filter((j) => isActiveStatus(j.status)).sort((a, b) => b.createdAt - a.createdAt);
  const attention = visible.filter(needsAttention).sort((a, b) => b.updatedAt - a.updatedAt);
  const rest = visible.filter((j) => !isActiveStatus(j.status) && !needsAttention(j));
  return { running, attention, finished: groupByDay(rest, finishedTime, now), counts };
}
