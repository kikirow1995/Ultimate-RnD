import { Link } from 'wouter';
import type { JobSummary } from '@/types';
import { ProgressRing } from '@/components/ui';
import { useActiveJobs } from '@/db/hooks';
import { paths } from '@/app/paths';
import { JobCard } from './JobCard';
import { useJobProgress } from './ui/useJobProgress';
import { STATUS_LABEL, isActiveStatus } from './lib/progress';

const MAX = 4;

function RingLink({ job }: { job: JobSummary }) {
  const { progress } = useJobProgress(job);
  const label = `${job.title}: ${STATUS_LABEL[job.status]}, ${Math.round(progress * 100)}%`;
  return (
    <Link href={paths.job(job.id)} aria-label={label} title={label} className="grid size-11 place-items-center rounded-[12px] transition-colors hover:bg-surface-2/70">
      <ProgressRing value={progress} size={32} stroke={3} indeterminate={job.status === 'queued'}>
        <span className="text-[14px] leading-none" aria-hidden>
          {job.emoji ?? '🔭'}
        </span>
      </ProgressRing>
    </Link>
  );
}

/** Running research runs, shown in the desktop sidebar (nothing when idle). */
export function SidebarJobs({ collapsed }: { collapsed?: boolean }) {
  const jobs = useActiveJobs();
  const running = (jobs ?? []).filter((j) => isActiveStatus(j.status));
  if (!running.length) return null;
  const shown = running.slice(0, MAX);
  const more = running.length - shown.length;

  if (collapsed) {
    return (
      <nav className="hairline-t flex shrink-0 flex-col items-center gap-0.5 px-2 py-2.5" aria-label="Running research">
        {shown.map((j) => (
          <RingLink key={j.id} job={j} />
        ))}
        {more > 0 && (
          <Link href={paths.activity} className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-fg-subtle hover:text-fg" aria-label={`${more} more running`}>
            +{more}
          </Link>
        )}
      </nav>
    );
  }

  return (
    <section className="hairline-t shrink-0 px-3 pt-2.5 pb-2" aria-labelledby="sidebar-running">
      <div className="mb-1 flex h-7 items-center justify-between pr-1 pl-2.5">
        <h2 id="sidebar-running" className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.08em] text-fg-faint uppercase">
          <span className="size-1.5 animate-breathe rounded-full bg-accent" aria-hidden />
          Running
        </h2>
        <Link href={paths.activity} className="text-[11.5px] font-medium text-fg-subtle hover:text-fg">
          {more > 0 ? `All ${running.length}` : 'Activity'}
        </Link>
      </div>
      <div className="flex flex-col gap-0.5">
        {shown.map((j) => (
          <JobCard key={j.id} job={j} variant="mini" />
        ))}
      </div>
    </section>
  );
}
