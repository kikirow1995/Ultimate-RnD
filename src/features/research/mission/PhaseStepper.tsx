import { Check, FolderInput, ListTree, PenLine, Search, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { Job, JobPhase } from '@/types';
import { cn } from '@/lib/utils';
import { PHASE_STEPS, currentPhaseIndex } from '../lib/progress';

const ICONS: Record<JobPhase, LucideIcon> = { plan: ListTree, research: Search, write: PenLine, review: ShieldCheck, finalize: FolderInput };

type StepState = 'done' | 'current' | 'halted' | 'todo';

const SR: Record<StepState, string> = { done: 'done', current: 'in progress', halted: 'stopped here', todo: 'not started' };

/** Plan → Research → Write → Review → File, with the current stage glowing. */
export function PhaseStepper({ job, className }: { job: Pick<Job, 'status' | 'phase'>; className?: string }) {
  const current = currentPhaseIndex(job);
  const halted = job.status === 'error' || job.status === 'cancelled' || job.status === 'interrupted';
  const haltTone = job.status === 'error' ? 'danger' : 'warning';
  return (
    <ol className={cn('grid grid-cols-5', className)} aria-label="Stages">
      {PHASE_STEPS.map((step, i) => {
        const state: StepState = i < current ? 'done' : i === current ? (halted ? 'halted' : 'current') : 'todo';
        const Icon = state === 'done' ? Check : ICONS[step.key];
        return (
          <li key={step.key} className="relative flex flex-col items-center gap-2 text-center" aria-current={state === 'current' ? 'step' : undefined}>
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-[17px] right-[calc(50%+24px)] left-[calc(-50%+24px)] h-[2px] rounded-full transition-colors duration-500',
                  i <= current ? 'bg-accent-gradient' : 'bg-line',
                )}
              />
            )}
            <span className="relative grid size-9 place-items-center">
              {state === 'current' && <span className="absolute inset-0 animate-pulse-ring rounded-full border-2 border-accent/60" aria-hidden />}
              <span
                className={cn(
                  'relative grid size-9 place-items-center rounded-full border-2 transition-[background,border-color,color] duration-300',
                  state === 'done' && 'border-transparent bg-accent-gradient text-on-accent',
                  state === 'current' && 'border-accent bg-accent-soft text-accent-ink shadow-[0_0_18px_-2px_color-mix(in_oklab,var(--accent)_60%,transparent)]',
                  state === 'halted' && haltTone === 'danger' && 'border-danger/60 bg-danger-soft text-danger',
                  state === 'halted' && haltTone === 'warning' && 'border-warning/60 bg-warning-soft text-warning',
                  state === 'todo' && 'border-line bg-surface-2 text-fg-faint',
                )}
              >
                <Icon size={15} strokeWidth={state === 'done' ? 3 : 2.1} aria-hidden />
              </span>
            </span>
            <span className={cn('text-[12px] font-medium', state === 'todo' ? 'text-fg-faint' : state === 'done' ? 'text-fg-muted' : 'text-fg')}>
              {step.label}
              <span className="sr-only">, {SR[state]}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
