import type { LucideIcon } from 'lucide-react';
import { CircleCheck, CirclePause, CircleX, Clock, Square } from 'lucide-react';
import type { JobStatus } from '@/types';
import { cn } from '@/lib/utils';
import { STATUS_LABEL, isActiveStatus } from '../lib/progress';

type Tone = 'accent' | 'success' | 'danger' | 'warning' | 'neutral';

const TONE: Record<Tone, string> = {
  accent: 'bg-accent-soft text-accent-ink',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  neutral: 'bg-surface-2 text-fg-muted border border-line',
};

const META: Record<JobStatus, { tone: Tone; icon?: LucideIcon }> = {
  queued: { tone: 'neutral', icon: Clock },
  planning: { tone: 'accent' },
  researching: { tone: 'accent' },
  writing: { tone: 'accent' },
  reviewing: { tone: 'accent' },
  finalizing: { tone: 'accent' },
  done: { tone: 'success', icon: CircleCheck },
  error: { tone: 'danger', icon: CircleX },
  cancelled: { tone: 'neutral', icon: Square },
  interrupted: { tone: 'warning', icon: CirclePause },
};

/** Job status with a live, breathing dot and a soft sheen while the run is working. */
export function StatusPill({ status, size = 'md', className }: { status: JobStatus; size?: 'sm' | 'md'; className?: string }) {
  const { tone, icon: Icon } = META[status];
  const live = isActiveStatus(status) && status !== 'queued';
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center overflow-hidden rounded-full font-semibold whitespace-nowrap',
        size === 'sm' ? 'h-6 gap-1.5 px-2 text-[11.5px]' : 'h-7 gap-2 px-2.5 text-[12.5px]',
        TONE[tone],
        className,
      )}
    >
      {live && (
        <span
          className="pointer-events-none absolute inset-0 animate-shimmer bg-no-repeat opacity-70"
          style={{
            backgroundImage: 'linear-gradient(90deg, transparent, color-mix(in oklab, var(--accent) 22%, transparent), transparent)',
            backgroundSize: '120px 100%',
          }}
          aria-hidden
        />
      )}
      {live ? (
        <span className="relative flex size-2 shrink-0" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative size-2 rounded-full bg-accent" />
        </span>
      ) : Icon ? (
        <Icon size={size === 'sm' ? 13 : 14} strokeWidth={2.3} className="relative shrink-0" aria-hidden />
      ) : null}
      <span key={status} className="relative animate-fade-in">
        {STATUS_LABEL[status]}
      </span>
    </span>
  );
}
