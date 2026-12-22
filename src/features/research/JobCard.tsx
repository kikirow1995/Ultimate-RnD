import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { ChevronRight } from 'lucide-react';
import { paths } from '@/app/paths';
import type { JobSummary } from '@/types';
import { DocCover } from '@/components/Brand';
import { ProgressBar, ProgressRing } from '@/components/ui';
import { HOSTED } from '@/lib/hosted';
import { cn, formatUsd, hashHue } from '@/lib/utils';
import { StatusPill } from './ui/StatusPill';
import { OrbStack } from './ui/Orbs';
import { useJobProgress } from './ui/useJobProgress';
import { STATUS_LABEL } from './lib/progress';
import { whenLabel } from './lib/group';
import { formatClock } from './lib/estimate';

const unseen = (job: JobSummary) => job.status === 'done' && !job.seen;

function Thumb({ job, className }: { job: JobSummary; className: string }) {
  return <DocCover hue={hashHue(job.title)} seed={job.title} emoji={job.emoji ?? '🔭'} variant="thumb" className={cn('shrink-0', className)} />;
}

/** The whole card is the link; actions sit above it so they stay clickable. */
function Overlay({ job, label }: { job: JobSummary; label: string }) {
  return (
    <Link
      href={paths.job(job.id)}
      aria-label={label}
      className="absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
    />
  );
}

function NewDot() {
  return <span className="size-2 shrink-0 rounded-full bg-accent shadow-[0_0_10px_var(--accent)]" aria-label="New" role="img" />;
}

/** A research run with live progress. card: home rail; row: activity list; mini: sidebar. */
export function JobCard({
  job,
  variant = 'card',
  className,
  actions,
}: {
  job: JobSummary;
  variant?: 'card' | 'row' | 'mini';
  className?: string;
  /** Extra buttons (e.g. Resume), shown above the card's link. */
  actions?: ReactNode;
}) {
  const { live, progress, detail, timing } = useJobProgress(job);
  const pct = Math.round(progress * 100);
  const status = STATUS_LABEL[job.status];

  if (variant === 'mini') {
    return (
      <Link
        href={paths.job(job.id)}
        className={cn('flex items-center gap-2.5 rounded-[12px] px-2 py-1.5 transition-colors hover:bg-surface-2/70', className)}
        aria-label={`${job.title}: ${status}, ${pct}%`}
      >
        <ProgressRing value={progress} size={30} stroke={3} indeterminate={job.status === 'queued'}>
          <span className="text-[13px] leading-none" aria-hidden>
            {job.emoji ?? '🔭'}
          </span>
        </ProgressRing>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-fg">{job.title}</span>
          <span className="block truncate text-[11.5px] text-fg-subtle tabular">
            {status} · {pct}%
          </span>
        </span>
      </Link>
    );
  }

  if (variant === 'row') {
    const meta = live
      ? [detail, formatClock(timing.elapsed)]
      : [whenLabel(job), job.sourceCount ? `${job.sourceCount} ${job.sourceCount === 1 ? 'source' : 'sources'}` : '', job.usage.costUsd && !HOSTED ? formatUsd(job.usage.costUsd) : ''];
    return (
      <article className={cn('group relative flex items-center gap-3 rounded-[16px] px-2.5 py-2.5 transition-colors hover:bg-surface-2/70', className)}>
        <Overlay job={job} label={`${job.title}: ${status}`} />
        <Thumb job={job} className="size-11 rounded-[13px]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {/* On a phone the action button leaves the title little room: two lines, not one cut short. */}
            <h3 className="text-[14.5px] font-medium text-fg max-sm:line-clamp-2 max-sm:leading-snug sm:truncate">{job.title}</h3>
            {unseen(job) && <NewDot />}
          </div>
          <p className="truncate text-[12.5px] text-fg-subtle tabular">
            {/* Phones have no room for the pill; "done" goes without saying. */}
            {!live && job.status !== 'done' && <span className="font-medium text-fg-muted sm:hidden">{status} · </span>}
            {meta.filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="hidden sm:contents">
          <StatusPill status={job.status} size="sm" />
        </span>
        {actions && <div className="relative z-20 flex shrink-0 items-center gap-1.5">{actions}</div>}
        {!actions && <ChevronRight size={16} className="shrink-0 text-fg-faint transition-transform group-hover:translate-x-0.5" aria-hidden />}
      </article>
    );
  }

  return (
    <article
      className={cn(
        'group relative flex flex-col rounded-[22px] border bg-surface p-4 shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-line-strong',
        live ? 'border-accent/25' : 'border-line',
        className,
      )}
    >
      <Overlay job={job} label={`${job.title}: ${status}, ${pct}%`} />
      <div className="flex items-start gap-3">
        <Thumb job={job} className="size-11 rounded-[13px]" />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold text-fg">{job.title}</h3>
          <p className="mt-0.5 truncate text-[12.5px] text-fg-subtle">{detail}</p>
        </div>
        {unseen(job) && <NewDot />}
      </div>
      {live && (
        <div className="mt-3.5">
          <ProgressBar label={`Progress of ${job.title}`} value={progress} indeterminate={job.status === 'queued'} />
        </div>
      )}
      <div className="mt-3.5 flex items-center gap-3">
        <StatusPill status={job.status} size="sm" />
        <OrbStack job={job} size={18} max={4} />
        <span className="ml-auto text-[12px] text-fg-subtle tabular">{live ? `${formatClock(timing.elapsed)} · ${pct}%` : whenLabel(job)}</span>
      </div>
      {actions && <div className="relative z-20 mt-3.5 flex flex-wrap gap-2">{actions}</div>}
    </article>
  );
}
