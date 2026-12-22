import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { ArrowRight, CircleAlert, PauseCircle, RefreshCw, Telescope } from 'lucide-react';
import { Spinner } from '@/components/ui';
import { paths } from '@/app/paths';
import { ACTIVE_JOB_STATUSES, useActiveJobs, useJob } from '@/db/hooks';
import { isUpdate } from '@/lib/updating';
import { cn, truncate } from '@/lib/utils';
import type { Doc, Job } from '@/types';

type Tone = 'accent' | 'danger' | 'warning';

const TONES: Record<Tone, string> = {
  accent: 'border-accent/25 bg-accent-soft/60',
  danger: 'border-danger/25 bg-danger-soft',
  warning: 'border-warning/25 bg-warning-soft',
};

const ICON_TONES: Record<Tone, string> = { accent: 'text-accent-ink', danger: 'text-danger', warning: 'text-warning' };

function Banner({ tone, icon, title, children, href, cta }: { tone: Tone; icon: ReactNode; title: string; children?: ReactNode; href?: string; cta?: string }) {
  return (
    // On phones the button goes under the text (lined up with it), so the title is not squeezed into a narrow column.
    <div role="status" className={cn('flex flex-wrap items-start gap-x-3 gap-y-3 rounded-[18px] border px-4 py-3.5 animate-fade-up sm:flex-nowrap', TONES[tone])}>
      <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center', ICON_TONES[tone])}>{icon}</span>
      <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2rem)]">
        <p className="text-[14.5px] font-semibold text-fg">{title}</p>
        {children && <p className="mt-0.5 text-[13.5px] leading-snug text-fg-muted">{children}</p>}
      </div>
      {href && cta && (
        <Link
          href={href}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-surface px-3.5 text-[13px] font-semibold text-fg shadow-card ring-1 ring-line hover:bg-surface-2 max-sm:ml-8 sm:-my-1 sm:self-center"
        >
          {cta}
          <ArrowRight size={14} aria-hidden />
        </Link>
      )}
    </div>
  );
}

const PHASE: Partial<Record<Job['status'], string>> = {
  queued: 'Waiting to start',
  planning: 'Planning the research',
  researching: 'Agents are researching',
  writing: 'Writing it up',
  reviewing: 'Checking the facts',
  finalizing: 'Finishing off',
};

/** Live state around the document: still being written, failed, or a run in progress that adds to it or updates it. */
export function StatusBanners({ doc }: { doc: Doc }) {
  const ownJob = useJob(doc.status !== 'ready' ? doc.meta?.jobId : undefined);
  const active = useActiveJobs();
  const followUps = (active ?? []).filter((j) => j.kind === 'deepen' && j.request.append?.docId === doc.id);
  const banners: ReactNode[] = [];

  // Wait for the document's own run to load rather than flash a banner that is about to change.
  const loadingJob = doc.status !== 'ready' && !!doc.meta?.jobId && ownJob === undefined;

  // Imported or old documents can be marked as being written with no run left to write them:
  // there is nothing to wait for, so nothing is said.
  if (doc.status === 'generating' && !loadingJob && ownJob && ownJob.status !== 'done') {
    const href = paths.job(ownJob.id);
    // Only say it is being written while its run is: a paused or stopped run says so.
    if (ownJob.status === 'interrupted') {
      banners.push(
        <Banner key="gen" tone="warning" icon={<PauseCircle size={18} />} title="Writing paused" href={href} cta="Open the run">
          The app was closed while it ran. Open the run to resume it.
        </Banner>,
      );
    } else if (ownJob.status === 'error' || ownJob.status === 'cancelled') {
      banners.push(
        <Banner key="gen" tone="danger" icon={<CircleAlert size={18} />} title="The research stopped before it finished" href={href} cta="Open the run">
          {ownJob.error ? truncate(ownJob.error, 200) : 'What was written so far is below.'}
        </Banner>,
      );
    } else {
      banners.push(
        <Banner key="gen" tone="accent" icon={<Spinner size={17} />} title="This document is still being written" href={href} cta="Watch live">
          {PHASE[ownJob.status] ? `${PHASE[ownJob.status]}. ` : ''}It updates here as soon as it is ready.
        </Banner>,
      );
    }
  } else if (doc.status === 'error' && !loadingJob) {
    const jobId = doc.meta?.jobId;
    banners.push(
      <Banner key="err" tone="danger" icon={<CircleAlert size={18} />} title="The research stopped before it finished" href={jobId ? paths.job(jobId) : undefined} cta="Open the run">
        {ownJob?.error ? truncate(ownJob.error, 200) : jobId ? 'What was written so far is below. Open the run to resume or retry it.' : 'What was written so far is below.'}
      </Banner>,
    );
  }

  for (const job of followUps) {
    const running = ACTIVE_JOB_STATUSES.includes(job.status);
    const update = isUpdate(job);
    banners.push(
      running && update ? (
        <Banner key={job.id} tone="accent" icon={<RefreshCw size={17} />} title="Bringing this document up to date" href={paths.job(job.id)} cta="Watch">
          {PHASE[job.status] ?? 'Working'}. The new version takes its place when it is ready. If you edit it meanwhile, both are kept.
        </Banner>
      ) : running ? (
        <Banner key={job.id} tone="accent" icon={<Telescope size={18} />} title={`Going deeper: ${job.request.topic}`} href={paths.job(job.id)} cta="Watch">
          {PHASE[job.status] ?? 'Working'}. New sections will appear at the end.
        </Banner>
      ) : (
        <Banner key={job.id} tone="warning" icon={<PauseCircle size={18} />} title={update ? 'Update paused' : `Follow-up paused: ${job.request.topic}`} href={paths.job(job.id)} cta="Open">
          The app was closed while it ran. Open it to resume.
        </Banner>
      ),
    );
  }

  if (!banners.length) return null;
  return <div className="doc-print-hide urnd-measure mt-7 flex flex-col gap-2.5">{banners}</div>;
}
