import type { ReactNode } from 'react';
import { ChevronLeft, Coins, Globe, MoreHorizontal, Timer, Users, type LucideIcon } from 'lucide-react';
import type { Job } from '@/types';
import { Badge, IconButton, Menu, ProgressBar, type MenuItem } from '@/components/ui';
import { DocCover } from '@/components/Brand';
import { isUpdate } from '@/lib/updating';
import { HOSTED } from '@/lib/hosted';
import { cn, formatUsd, hashHue } from '@/lib/utils';
import { useScrolled } from '../ui/hooks';
import { FROSTED } from '../ui/surfaces';
import { StatusPill } from '../ui/StatusPill';
import { agentCounts, OFFLINE_DETAIL, spokenStatus, type JobTiming } from '../lib/progress';
import { formatClock, formatRemaining, formatTook } from '../lib/estimate';
import { KeepOpenNote } from './KeepOpenNote';
import { PhaseStepper } from './PhaseStepper';

/** Sticky bar: back, the run's title once scrolled, a contextual action and a menu. */
export function MissionTopBar({ job, onBack, action, menu }: { job: Job; onBack: () => void; action?: ReactNode; menu: MenuItem[] }) {
  const scrolled = useScrolled(8);
  const showTitle = useScrolled(100);
  return (
    <header className={cn('sticky top-0 z-30 pt-safe transition-[background,box-shadow] duration-200', scrolled && `${FROSTED} hairline-b`)}>
      <div className="mx-auto flex h-14 max-w-[1180px] items-center gap-2 px-2 sm:px-4 lg:px-8">
        <IconButton icon={ChevronLeft} label="Back" onClick={onBack} />
        <div className={cn('flex min-w-0 flex-1 items-center gap-2 transition-[opacity,transform] duration-200', showTitle ? 'opacity-100' : 'pointer-events-none translate-y-1 opacity-0')} aria-hidden={!showTitle}>
          <span className="text-[17px] leading-none" aria-hidden>
            {job.emoji ?? '🔭'}
          </span>
          <span className="truncate text-[15px] font-semibold text-fg">{job.title}</span>
          <span className="hidden sm:contents">
            <StatusPill status={job.status} size="sm" />
          </span>
        </div>
        {action}
        <Menu items={menu} title={job.title}>
          <IconButton icon={MoreHorizontal} label="More actions" />
        </Menu>
      </div>
    </header>
  );
}

/** `small`: four in a row on a phone, once the numbers have stopped moving. */
function Stat({ icon: Icon, label, value, small }: { icon: LucideIcon; label: string; value: ReactNode; small: boolean }) {
  return (
    <div className={cn('min-w-0 rounded-[14px] bg-surface-2/70 py-2.5 ring-1 ring-line sm:px-3', small ? 'px-2 max-sm:text-center' : 'px-3')}>
      <dt className={cn('flex items-center gap-1.5 text-[11.5px] font-medium text-fg-subtle', small && 'max-sm:justify-center max-sm:text-[11px]')}>
        <Icon size={13} className={cn(small && 'max-sm:hidden')} aria-hidden />
        {label}
      </dt>
      <dd className={cn('mt-0.5 truncate font-semibold text-fg tabular sm:text-[16px]', small ? 'text-[14px]' : 'text-[16px]')}>{value}</dd>
    </div>
  );
}

/**
 * Title, status, live numbers, overall progress and the stage stepper. On a phone it gets out
 * of the way once the run is over, so that the panel below it (what happened, what to do
 * next) is on the screen too.
 */
export function MissionHero({
  job,
  timing,
  progress,
  detail,
  remaining,
  offline,
}: {
  job: Job;
  timing: JobTiming;
  progress: number;
  detail: string;
  remaining?: number;
  /** The device is offline: the run waits for the connection to come back. */
  offline: boolean;
}) {
  const hue = hashHue(job.title);
  const counts = agentCounts(job);
  const live = timing.live;
  const topic = job.request.topic;
  const subtitle = job.plan?.subtitle || (topic.trim().toLowerCase() !== job.title.trim().toLowerCase() ? topic : '');
  const finished = job.status === 'done';
  return (
    <section className="relative isolate overflow-hidden rounded-[28px] border border-line bg-surface p-5 shadow-card sm:p-7" aria-labelledby="mission-title">
      <div
        aria-hidden
        className={cn('pointer-events-none absolute -top-24 -left-20 -z-10 size-[360px] rounded-full opacity-60 blur-3xl', live && 'animate-breathe')}
        style={{ background: `radial-gradient(circle, hsl(${hue} 90% 60% / 0.22), transparent 65%)` }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -bottom-32 -z-10 size-[340px] rounded-full opacity-50 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--accent) 22%, transparent), transparent 65%)' }}
      />

      <div className="flex items-start gap-4">
        <DocCover hue={hue} seed={job.title} emoji={job.emoji ?? '🔭'} variant="thumb" className="size-14 shrink-0 rounded-[17px] shadow-card sm:size-16" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={job.status} />
            {job.kind === 'deepen' && <Badge tone="accent">{isUpdate(job) ? 'Update' : 'Follow-up'}</Badge>}
            {!!job.resumeCount && <Badge>Resumed {job.resumeCount === 1 ? 'once' : `${job.resumeCount} times`}</Badge>}
          </div>
          <h1 id="mission-title" className="mt-2 font-display text-[27px] leading-[1.12] font-medium tracking-[-0.02em] text-balance text-fg sm:text-[36px]">
            {job.title}
          </h1>
          {subtitle && <p className="mt-1.5 line-clamp-2 text-[14.5px] leading-snug text-fg-muted">{subtitle}</p>}
        </div>
      </div>

      <dl className={cn('mt-5 grid gap-1.5 sm:gap-2', HOSTED ? 'grid-cols-3' : live ? 'grid-cols-2 max-sm:gap-2 sm:grid-cols-4' : 'grid-cols-4', finished && 'max-sm:hidden')}>
        <Stat small={!live} icon={Timer} label={live ? 'Elapsed' : finished ? 'Took' : 'Ran for'} value={live ? formatClock(timing.elapsed) : formatTook(timing.elapsed)} />
        {!HOSTED && <Stat small={!live} icon={Coins} label={live ? 'Cost so far' : 'Cost'} value={formatUsd(job.usage.costUsd)} />}
        <Stat
          small={!live}
          icon={Users}
          label="Agents"
          value={
            counts.total ? (
              <>
                {counts.done} of {counts.total}
                <span className={cn(!live && 'max-sm:sr-only')}> done</span>
              </>
            ) : (
              '—'
            )
          }
        />
        <Stat small={!live} icon={Globe} label="Sources" value={job.sources.length} />
      </dl>

      <p className="sr-only" role="status">
        {spokenStatus(job, offline)}
      </p>
      {!finished && (
        <div className="mt-5">
          <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
            <p data-detail className={cn('min-w-0 truncate', offline ? 'font-medium text-warning' : 'text-fg-muted')}>
              {offline ? OFFLINE_DETAIL : detail}
            </p>
            <p className="shrink-0 font-semibold text-fg tabular">{Math.round(progress * 100)}%</p>
          </div>
          <ProgressBar label="Research progress" value={progress} className="mt-2" />
          {(offline || remaining !== undefined) && (
            <p className="mt-1.5 text-[12.5px] text-fg-subtle">{offline ? 'It carries on by itself once you’re back online.' : formatRemaining(remaining!)}</p>
          )}
          {live && <KeepOpenNote />}
        </div>
      )}

      <PhaseStepper job={job} className={cn('mt-6', !live && 'max-sm:hidden')} />
    </section>
  );
}
