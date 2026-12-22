import { Activity as ActivityIcon, History } from 'lucide-react';
import { HOSTED } from '@/lib/hosted';
import { paths } from '@/app/paths';
import { JobCard } from '@/features/research/JobCard';
import type { JobSummary } from '@/types';
import { Count, Rail, Section, SeeAll } from '../ui';

/** Live research runs: a rail in the main column, a stack in the desktop side column. */
export function InProgress({ jobs, step, stacked }: { jobs: JobSummary[]; step: number; stacked?: boolean }) {
  if (!jobs.length) return null;
  return (
    <Section
      title={
        <>
          In progress <Count n={jobs.length} />
        </>
      }
      icon={ActivityIcon}
      step={step}
      action={<SeeAll href={paths.activity} label="Open Activity" />}
    >
      {stacked ? (
        <div className="space-y-2.5">
          {jobs.slice(0, 4).map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      ) : (
        <Rail>
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} className="h-full" />
          ))}
        </Rail>
      )}
    </Section>
  );
}

/** The last few finished runs (desktop side column). */
export function RecentRuns({ jobs, step }: { jobs: JobSummary[]; step: number }) {
  return (
    <Section title="Recent runs" icon={History} step={step} action={jobs.length ? <SeeAll href={paths.activity} label="See all runs" /> : undefined}>
      {jobs.length ? (
        <div className="-mx-2.5 space-y-0.5">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} variant="row" />
          ))}
        </div>
      ) : (
        <p className="rounded-[18px] border border-dashed border-line px-4 py-5 text-center text-[13px] leading-relaxed text-fg-subtle">
          Finished research runs show up here, with {HOSTED ? 'how many sources they read' : 'what they cost and how many sources they read'}.
        </p>
      )}
    </Section>
  );
}
