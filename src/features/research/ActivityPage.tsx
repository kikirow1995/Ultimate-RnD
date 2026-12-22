import { useMemo, useState, type ReactNode } from 'react';
import { Activity, BookOpenText, CircleCheck, Play, RotateCcw, Sparkles, Trash2, type LucideIcon } from 'lucide-react';
import type { JobSummary } from '@/types';
import { Button, Chip, EmptyState, IconButton, Page, PageHeader, Skeleton } from '@/components/ui';
import { useJobs } from '@/db/hooks';
import { go, paths } from '@/app/paths';
import { confirmDialog, toast } from '@/stores/ui';
import { useNow } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { JobCard } from './JobCard';
import { InterruptedJobsBanner } from './InterruptedJobsBanner';
import { deleteJobs, markJobSeen, resumeJobs } from './actions';
import { JOB_FILTERS, activitySections, isClearable, type JobFilter } from './lib/group';

const FILTER_EMPTY: Record<JobFilter, { icon: LucideIcon; title: string; description: string }> = {
  all: { icon: Activity, title: 'No research yet', description: 'Runs you start show up here, with live progress.' },
  running: { icon: Activity, title: 'Nothing running right now', description: 'Start a new research run and watch the team work here.' },
  done: { icon: CircleCheck, title: 'No finished research yet', description: 'Finished runs land here, with a link to their document.' },
  unfinished: { icon: CircleCheck, title: 'Nothing left unfinished', description: 'Everything you started has finished. Nice.' },
};

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-0" aria-label={title}>
      <h2 className="mb-3 flex items-baseline gap-2 text-[13px] font-semibold tracking-[0.06em] text-fg-subtle uppercase">
        {title}
        {count != null && <span className="font-medium tabular">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function AttentionActions({ job }: { job: JobSummary }) {
  const [busy, setBusy] = useState(false);
  const resume = async () => {
    setBusy(true);
    await resumeJobs([job.id]);
    setBusy(false);
  };
  return job.status === 'interrupted' ? (
    <Button variant="soft" size="sm" icon={Play} loading={busy} onClick={() => void resume()}>
      Resume
    </Button>
  ) : (
    <Button variant="soft" size="sm" icon={RotateCcw} loading={busy} onClick={() => void resume()}>
      Try again
    </Button>
  );
}

function OpenDoc({ job }: { job: JobSummary }) {
  if (job.status !== 'done' || !job.docId) return null;
  const docId = job.docId;
  return (
    <IconButton
      icon={BookOpenText}
      label="Open document"
      size="sm"
      onClick={() => {
        void markJobSeen(job.id);
        go(paths.doc(docId));
      }}
    />
  );
}

/** Running, interrupted and past research runs. */
export function ActivityPage() {
  const jobs = useJobs(300);
  const [filter, setFilter] = useState<JobFilter>('all');
  const now = useNow(60_000);
  const sections = useMemo(() => (jobs ? activitySections(jobs, filter, now) : null), [jobs, filter, now]);
  const clearable = (jobs ?? []).filter(isClearable);

  const clearFinished = async () => {
    const n = clearable.length;
    const ok = await confirmDialog({
      title: 'Clear finished runs?',
      message: `This removes ${n} ${n === 1 ? 'record' : 'records'} of finished, failed and stopped runs. Your documents stay exactly where they are.`,
      confirmLabel: 'Clear records',
    });
    if (ok && (await deleteJobs(clearable.map((j) => j.id)))) toast({ title: `Cleared ${n} ${n === 1 ? 'record' : 'records'}`, tone: 'success' });
  };

  const newResearch = (
    <Button variant="primary" size="sm" icon={Sparkles} onClick={() => go(paths.newResearch)}>
      New research
    </Button>
  );

  const empty = sections && !sections.running.length && !sections.attention.length && !sections.finished.length;

  return (
    <Page width="reading">
      <PageHeader title="Activity" subtitle="Every research run, live and finished." actions={jobs?.length === 0 ? undefined : newResearch}>
        {!!jobs?.length && (
          <div className="flex items-center gap-2">
            <div className="-mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0" role="group" aria-label="Filter runs">
              {JOB_FILTERS.map((f) => (
                <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                  {sections && sections.counts[f.id] > 0 && (
                    <span className={cn('ml-0.5 tabular', filter === f.id ? 'opacity-85' : 'text-fg-subtle')}>{sections.counts[f.id]}</span>
                  )}
                </Chip>
              ))}
            </div>
            {clearable.length > 0 && (
              <span className="hidden sm:contents">
                <Button variant="ghost" size="sm" icon={Trash2} onClick={() => void clearFinished()}>
                  Clear finished
                </Button>
              </span>
            )}
          </div>
        )}
      </PageHeader>

      <InterruptedJobsBanner className="mt-6" />

      <div className="mt-7">
        {jobs === undefined && (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-2.5">
                <Skeleton className="size-11 rounded-[13px]" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        )}

        {jobs && jobs.length === 0 && <EmptyState icon={Activity} title={FILTER_EMPTY.all.title} description={FILTER_EMPTY.all.description} action={newResearch} />}

        {jobs && jobs.length > 0 && empty && (
          <EmptyState icon={FILTER_EMPTY[filter].icon} title={FILTER_EMPTY[filter].title} description={FILTER_EMPTY[filter].description} className="py-10" />
        )}

        {sections && !empty && (
          <>
            {sections.running.length > 0 && (
              <Section title="Running now" count={sections.running.length}>
                <div className="grid gap-3 sm:grid-cols-2">
                  {sections.running.map((j) => (
                    <JobCard key={j.id} job={j} variant="card" />
                  ))}
                </div>
              </Section>
            )}
            {sections.attention.length > 0 && (
              <Section title="Needs attention" count={sections.attention.length}>
                <div className="card flex flex-col p-1.5">
                  {sections.attention.map((j) => (
                    <JobCard key={j.id} job={j} variant="row" actions={<AttentionActions job={j} />} />
                  ))}
                </div>
              </Section>
            )}
            {sections.finished.map((g) => (
              <Section key={g.key} title={g.label}>
                <div className="card flex flex-col p-1.5">
                  {g.items.map((j) => (
                    <JobCard key={j.id} job={j} variant="row" actions={j.status === 'done' && j.docId ? <OpenDoc job={j} /> : undefined} />
                  ))}
                </div>
              </Section>
            ))}
            {clearable.length > 0 && sections.finished.length > 0 && (
              <div className="mt-6 flex justify-center sm:hidden">
                <Button variant="ghost" size="sm" icon={Trash2} onClick={() => void clearFinished()}>
                  Clear finished records
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
}
