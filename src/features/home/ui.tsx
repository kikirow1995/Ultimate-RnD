import { Children, useId, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { SectionTitle } from '@/components/ui';
import { cn } from '@/lib/utils';

/** Entrance stagger: each block fades up a beat after the one before. */
export const stagger = (step: number): CSSProperties => ({ animationDelay: `${Math.min(step, 10) * 55}ms` });

export function Section({
  title,
  icon,
  action,
  step = 0,
  className,
  children,
}: {
  title: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  /** Position in the entrance stagger. */
  step?: number;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('animate-fade-up', className)} style={stagger(step)}>
      <SectionTitle icon={icon} action={action}>
        <span id={id} className="flex items-center gap-2">
          {title}
        </span>
      </SectionTitle>
      {children}
    </section>
  );
}

/** "Open Library ›": where a section carries on. The label says where, so it makes sense on its own. */
export function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="-mr-1.5 inline-flex h-8 items-center gap-0.5 rounded-full pr-1.5 pl-2.5 text-[13px] font-medium text-accent-ink transition-colors hover:bg-accent-soft"
    >
      {label}
      <ChevronRight size={15} aria-hidden />
    </Link>
  );
}

export const Count = ({ n }: { n: number }) => <span className="tabular text-[13px] font-medium text-fg-subtle">{n}</span>;

/** Larger screens show this many rail cards until "Show all". */
export const RAIL_PREVIEW = 4;

/** "Show all 7" / "Show less" for a rail (larger screens only: phones swipe through all). */
export function ExpandToggle({ count, expanded, onToggle }: { count: number; expanded: boolean; onToggle: () => void }) {
  if (count <= RAIL_PREVIEW) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="-mr-1.5 hidden h-8 items-center rounded-full px-2.5 text-[13px] font-medium text-accent-ink transition-colors hover:bg-accent-soft sm:inline-flex"
    >
      {expanded ? 'Show less' : `Show all ${count}`}
    </button>
  );
}

/**
 * Cards in a row: a swipeable, snapping rail on phones (bleeding to the screen edges), a
 * two-column grid of the first four (or all, when `expanded`) on larger screens.
 */
export function Rail({ children, expanded, className }: { children: ReactNode; expanded?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        '-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-0.5 pb-2 scrollbar-none',
        'sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0',
        !expanded && 'sm:[&>*:nth-child(n+5)]:hidden',
        // An odd card out spans the row instead of leaving a hole.
        'sm:[&>*:nth-child(odd):last-child]:col-span-2',
        className,
      )}
    >
      {Children.map(children, (child) => (
        <div className={cn('shrink-0 snap-start sm:w-auto sm:min-w-0', Children.count(children) > 1 ? 'w-[min(80vw,320px)]' : 'w-full')}>{child}</div>
      ))}
    </div>
  );
}
