import type { CSSProperties } from 'react';
import type { AgentStatus, Job } from '@/types';
import { agentHue } from '@/components/Brand';
import { cn } from '@/lib/utils';

/** The same lit-sphere gradient as AgentOrb, for small or decorative orbs. */
export function orbStyle(index: number, glow = false): CSSProperties {
  const h = agentHue(index);
  return {
    background: `radial-gradient(circle at 32% 28%, hsl(${h} 100% 78%), hsl(${h} 85% 52%) 45%, hsl(${(h + 30) % 360} 80% 28%))`,
    boxShadow: glow ? `0 0 18px hsl(${h} 95% 60% / 0.45)` : '0 1px 4px rgba(0,0,0,0.28)',
  };
}

const RING: Partial<Record<AgentStatus, string>> = {
  running: 'ring-2 ring-accent/70',
  done: 'ring-2 ring-success/70',
  error: 'ring-2 ring-danger/70',
  declined: 'ring-2 ring-danger/50',
};

/** A small agent orb without badges (stacks, the composer's team preview). */
export function PlainOrb({
  index,
  size = 24,
  status,
  ring = true,
  className,
  style,
}: {
  index: number;
  size?: number;
  status?: AgentStatus;
  /** Show the status as a coloured ring. */
  ring?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        'inline-block shrink-0 rounded-full',
        ring && 'ring-offset-2 ring-offset-surface',
        status === 'waiting' && 'opacity-40 grayscale',
        ring && status && RING[status],
        className,
      )}
      style={{ width: size, height: size, ...orbStyle(index, status === 'running'), ...style }}
      aria-hidden
    />
  );
}

/** Overlapping orbs for a job's agents (up to `max`, then "+N"). */
export function OrbStack({ job, max = 5, size = 20, className }: { job: { agents: { status: AgentStatus }[] } & { request: Pick<Job['request'], 'agents'> }; max?: number; size?: number; className?: string }) {
  const total = Math.max(job.agents.length, job.request.agents);
  const shown = Math.min(total, max);
  return (
    <span className={cn('inline-flex items-center', className)} aria-label={`${total} ${total === 1 ? 'agent' : 'agents'}`}>
      <span className="flex -space-x-1.5">
        {Array.from({ length: shown }, (_, i) => (
          <span key={i} className="rounded-full border-2 border-surface">
            <PlainOrb index={i} size={size} status={job.agents[i]?.status ?? 'waiting'} ring={false} />
          </span>
        ))}
      </span>
      {total > shown && <span className="ml-1.5 text-[11.5px] font-semibold text-fg-subtle tabular">+{total - shown}</span>}
    </span>
  );
}
