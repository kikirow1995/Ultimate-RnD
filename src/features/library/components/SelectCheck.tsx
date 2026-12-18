import { Check } from 'lucide-react';
import type { MouseEvent } from 'react';
import { cn } from '@/lib/utils';

/**
 * Round selection checkbox for cards. `overlay` sits on cover art (always legible);
 * `plain` sits on a surface. The hit area extends beyond the 24px circle.
 */
export function SelectCheck({
  checked,
  onChange,
  label,
  tone = 'plain',
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean, e: MouseEvent) => void;
  label: string;
  tone?: 'overlay' | 'plain';
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      data-card-control
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange(!checked, e);
      }}
      className={cn(
        'relative z-10 grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] transition-[background,border-color,transform,opacity] duration-150 active:scale-90',
        'before:absolute before:-inset-2.5 before:content-[""]',
        checked
          ? 'border-transparent bg-accent text-on-accent shadow-[0_2px_10px_-2px_color-mix(in_oklab,var(--accent)_70%,transparent)]'
          : tone === 'overlay'
            ? 'border-white/85 bg-black/25 text-transparent backdrop-blur-sm hover:bg-black/40'
            : 'border-line-strong bg-surface text-transparent hover:border-fg-subtle',
        className,
      )}
    >
      <Check size={14} strokeWidth={3.2} aria-hidden />
    </button>
  );
}
