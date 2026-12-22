import { useId, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export { Spinner } from './Spinner';

/* ───────────── Progress ───────────── */

export function ProgressRing({
  value,
  size = 40,
  stroke = 3.5,
  className,
  children,
  indeterminate,
}: {
  /** 0..1 */
  value: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: ReactNode;
  indeterminate?: boolean;
}) {
  // A unique id per ring: a shared id breaks every ring once the first one is inside a hidden subtree.
  const gradientId = `ring-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={cn('relative inline-grid place-items-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className={cn('-rotate-90', indeterminate && 'animate-spin')} aria-hidden>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={indeterminate ? c * 0.72 : c * (1 - v)}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.16,1,0.3,1)' }}
        />
      </svg>
      {children != null && <div className="absolute inset-0 grid place-items-center text-[11px] font-semibold tabular">{children}</div>}
    </div>
  );
}

export function ProgressBar({ value, label, className, indeterminate }: { value: number; /** What is progressing, for screen readers. */ label: string; className?: string; indeterminate?: boolean }) {
  return (
    <div
      className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-surface-3', className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}
    >
      <div
        className={cn('absolute inset-y-0 left-0 rounded-full bg-accent-gradient', indeterminate && 'animate-indeterminate')}
        style={{
          width: indeterminate ? '40%' : `${Math.max(2, Math.min(100, value * 100))}%`,
          transition: 'width 600ms cubic-bezier(0.16,1,0.3,1)',
        }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />;
}

/* ───────────── Badges ───────────── */

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-2 text-fg-muted border-line',
  accent: 'bg-accent-soft text-accent-ink border-transparent',
  success: 'bg-success-soft text-success border-transparent',
  warning: 'bg-warning-soft text-warning border-transparent',
  danger: 'bg-danger-soft text-danger border-transparent',
  info: 'bg-info-soft text-info border-transparent',
};

export function Badge({
  tone = 'neutral',
  icon: Icon,
  children,
  className,
  dot,
}: {
  tone?: BadgeTone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
  /** Show a pulsing status dot. */
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-current animate-breathe" aria-hidden />}
      {Icon && <Icon size={13} strokeWidth={2.2} aria-hidden className="shrink-0" />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A selectable pill (filters, tags, quick options). */
export function Chip({
  selected,
  onClick,
  icon: Icon,
  children,
  className,
  title,
}: {
  selected?: boolean;
  onClick?: () => void;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={selected}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors active:scale-[0.97]',
        selected
          ? 'border-transparent bg-fg text-bg'
          : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
        className,
      )}
    >
      {Icon && <Icon size={15} strokeWidth={2} aria-hidden />}
      {children}
    </button>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong bg-surface-2 px-1.5 font-sans text-[11px] font-medium text-fg-subtle',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/* ───────────── Empty state ───────────── */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  art,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** Custom illustration instead of the icon. */
  art?: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-up', className)}>
      {art ??
        (Icon && (
          <div className="relative mb-5 grid size-16 place-items-center rounded-[22px] border border-line bg-surface shadow-card">
            <div className="absolute inset-0 rounded-[22px] bg-accent-gradient opacity-[0.08]" />
            <Icon size={26} strokeWidth={1.75} className="text-accent-ink" aria-hidden />
          </div>
        ))}
      <h3 className="text-[17px] font-semibold tracking-tight text-fg">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-fg-muted">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

/* ───────────── Section heading ───────────── */

export function SectionTitle({
  children,
  action,
  className,
  icon: Icon,
}: {
  children: ReactNode;
  action?: ReactNode;
  className?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
        {Icon && <Icon size={16} className="text-fg-subtle" aria-hidden />}
        {children}
      </h2>
      {action}
    </div>
  );
}
