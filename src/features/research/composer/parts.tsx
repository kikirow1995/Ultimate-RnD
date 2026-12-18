import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Section title with an optional one-line hint and trailing element. */
export function SectionHeading({ title, hint, trailing, id }: { title: string; hint?: ReactNode; trailing?: ReactNode; id?: string }) {
  return (
    <div className="mb-3.5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className="text-[17px] font-semibold tracking-[-0.01em] text-fg">
          {title}
        </h2>
        {hint && <p className="mt-0.5 text-[13.5px] leading-snug text-fg-subtle">{hint}</p>}
      </div>
      {trailing}
    </div>
  );
}

/** A soft square tile holding an icon (row leading visuals). */
export function IconTile({ icon: Icon, tone = 'neutral', className }: { icon: LucideIcon; tone?: 'neutral' | 'accent'; className?: string }) {
  return (
    <span
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-[11px] ring-1 transition-colors',
        tone === 'accent' ? 'bg-accent-soft text-accent-ink ring-accent/30' : 'bg-surface-2 text-fg-muted ring-line',
        className,
      )}
      aria-hidden
    >
      <Icon size={18} strokeWidth={1.9} />
    </span>
  );
}

/**
 * Arrow-key handling for a radiogroup of buttons (role="radio"): moves the selection and
 * focus, wrapping at the ends.
 */
export function radioKeyDown<T>(values: T[], current: T, onChange: (v: T) => void, groupRef: RefObject<HTMLElement | null>) {
  return (e: KeyboardEvent) => {
    const i = values.indexOf(current);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % values.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + values.length) % values.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = values.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(values[next]);
    requestAnimationFrame(() => groupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
}

/** Shared look for selectable option cards. */
export const optionCard = (selected: boolean) =>
  cn(
    'relative rounded-[18px] border transition-[border-color,background,box-shadow,transform] duration-150 active:scale-[0.985]',
    selected
      ? 'border-accent/60 bg-accent-soft/60 shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_12%,transparent)]'
      : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2/60',
  );
