/** A live summary of the default research team and what a report costs with it. */
import { agentHue } from '@/components/Brand';
import { EFFORT_INFO } from '@/lib/models';
import { cn } from '@/lib/utils';
import { DEPTH_PRESETS, useSettings } from '@/stores/settings';
import { formatCostRange } from '../format';
import { DEPTH_NOUN, estimateFor, modelsSummary } from './team';
import { HOSTED } from '@/lib/hosted';

/** Row of small glowing orbs, one per agent. */
export function AgentDots({ count, max = 12, size = 14, className }: { count: number; max?: number; size?: number; className?: string }) {
  const n = Math.max(0, Math.min(count, max));
  return (
    <span className={cn('inline-flex items-center', className)} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const h = agentHue(i);
        return (
          <span
            key={i}
            className="rounded-full ring-2 ring-surface animate-fade-in"
            style={{
              width: size,
              height: size,
              marginLeft: i === 0 ? 0 : -size * 0.28,
              background: `radial-gradient(circle at 32% 28%, hsl(${h} 100% 78%), hsl(${h} 85% 52%) 48%, hsl(${(h + 30) % 360} 80% 30%))`,
            }}
          />
        );
      })}
    </span>
  );
}

export function TeamSummary({ className }: { className?: string }) {
  const d = useSettings((s) => s.defaults);
  const cost = formatCostRange(estimateFor(d));
  return (
    <div
      className={cn(
        'glass relative flex items-center gap-3.5 overflow-hidden rounded-[18px] border border-line px-4 py-3 shadow-card sm:px-5',
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-0 bg-accent-gradient opacity-[0.06]" aria-hidden />
      <AgentDots count={d.agents} size={16} className="relative hidden sm:inline-flex" />
      <div className="relative min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold text-fg">
          {d.agents} {d.agents === 1 ? 'agent' : 'agents'} · {modelsSummary(d)}
        </p>
        <p className="truncate text-[12.5px] text-fg-subtle">
          {EFFORT_INFO[d.effort].label} effort · {DEPTH_PRESETS[d.depth].label.toLowerCase()}
        </p>
      </div>
      {!HOSTED && <div className="relative shrink-0 text-right" aria-live="polite">
        <p key={cost} className="text-[15px] font-semibold text-fg tabular animate-fade-in">
          {cost}
        </p>
        <p className="text-[11.5px] text-fg-subtle">
          <span className="sr-only">Estimated cost of {DEPTH_NOUN[d.depth]}: </span>
          <span aria-hidden>est. per report</span>
        </p>
      </div>}
    </div>
  );
}
