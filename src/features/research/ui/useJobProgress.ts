import type { JobSummary } from '@/types';
import { useRuntime } from '@/stores/runtime';
import { useNow, useOnline } from '@/lib/hooks';
import { estimateProgress, fallbackDetail, isActiveStatus, jobTiming, OFFLINE_DETAIL, type JobTiming } from '../lib/progress';

export interface JobProgress {
  live: boolean;
  progress: number;
  detail: string;
  timing: JobTiming;
}

/**
 * Progress, a one-line status and timing for a job card. Reads the runtime store only for
 * running jobs, and only coarse values, so lists stay calm while drafts stream.
 */
export function useJobProgress(job: JobSummary): JobProgress {
  const live = isActiveStatus(job.status);
  const draftChars = useRuntime((s) => (live ? Math.floor((s.jobs[job.id]?.draft.length ?? 0) / 500) * 500 : 0));
  // While the team researches, the saved run says it better: how many agents finished, and how many couldn't.
  const liveDetail = useRuntime((s) => (live && job.status !== 'researching' ? (s.jobs[job.id]?.detail ?? '') : ''));
  const online = useOnline();
  const now = useNow(live ? 1000 : 60_000);
  return {
    live,
    progress: estimateProgress(job, draftChars || undefined),
    detail: live && !online ? OFFLINE_DETAIL : (live && liveDetail) || fallbackDetail(job),
    timing: jobTiming(job, now),
  };
}
