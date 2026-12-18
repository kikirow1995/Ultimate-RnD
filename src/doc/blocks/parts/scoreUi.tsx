/** Shared pieces of the scorecard: tinted score pills, the top-pick badge, the scale legend. */
import type { CSSProperties } from 'react';
import { Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatScore, strength, type ScorecardModel } from './scorecard';

/**
 * Sequential tint (one hue, light → strong) for a score's strength. Text stays in the text
 * ink; the tint only supports the number printed on it.
 */
export function tintStyle(s: number): CSSProperties {
  return { backgroundColor: `color-mix(in oklab, var(--chart-1) ${Math.round(10 + s * 52)}%, transparent)` };
}

export function ScorePill({ score, model, className }: { score: number | null; model: ScorecardModel; className?: string }) {
  if (score === null)
    return (
      <span className={cn('inline-grid h-7 min-w-9 place-items-center text-[14px] text-fg-faint', className)}>
        <span aria-hidden>–</span>
        <span className="sr-only">No score</span>
      </span>
    );
  return (
    <span
      className={cn('inline-grid h-7 min-w-9 place-items-center rounded-lg px-2 text-[13.5px] font-semibold text-fg tabular', className)}
      style={tintStyle(strength(score, model.max, model.higherIsBetter))}
    >
      {formatScore(score)}
    </span>
  );
}

export function TopPickBadge({ joint, className }: { joint: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-accent-gradient pr-2.5 pl-2 text-[11.5px] font-semibold whitespace-nowrap text-on-accent shadow-[0_4px_14px_-6px_var(--accent)]',
        className,
      )}
    >
      <Trophy size={12.5} strokeWidth={2.4} aria-hidden />
      {joint ? 'Joint top pick' : 'Top pick'}
    </span>
  );
}

/** "Scores out of 10 · higher is better · weighted" with a five-step tint legend. */
export function ScaleLegend({ model }: { model: ScorecardModel }) {
  const steps = [0.1, 0.3, 0.5, 0.7, 0.9];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-fg-subtle">
      <span>
        Scores out of {formatScore(model.max)} · {model.higherIsBetter ? 'higher' : 'lower'} is better
        {model.weighted ? ' · total weighted by importance' : ''}
      </span>
      <span className="inline-flex items-center gap-1.5" aria-hidden>
        Weaker
        <span className="inline-flex gap-0.5">
          {steps.map((s) => (
            <span key={s} className="h-2.5 w-4 rounded-[3px]" style={tintStyle(s)} />
          ))}
        </span>
        Stronger
      </span>
    </div>
  );
}

/** Thin bar for a total or a score (length = strength). */
export function StrengthBar({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('relative block h-1.5 overflow-hidden rounded-full bg-surface-3', className)} aria-hidden>
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-[var(--chart-1)] transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }}
      />
    </span>
  );
}
