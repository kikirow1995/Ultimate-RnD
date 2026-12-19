/**
 * Building blocks shared by every settings section (and the onboarding flow):
 * grouped cards with hairline rows, switch rows, icon tiles, notes and
 * keyboard support for custom radio groups.
 */
import { createContext, useContext, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Switch } from '@/components/ui';
import { cn } from '@/lib/utils';

/**
 * The level a section's own headings start at: h3 on a desktop (under the "Settings" h1 and the
 * section's h2), h2 on a phone, where the section's name is the page's h1.
 */
export const SectionLevel = createContext<2 | 3>(3);

/** A heading at the section's level, or one below it with `sub`. */
export function SectionHeading({ sub = false, className, children }: { sub?: boolean; className?: string; children: ReactNode }) {
  const Tag = `h${useContext(SectionLevel) + (sub ? 1 : 0)}` as 'h2' | 'h3' | 'h4';
  return <Tag className={className}>{children}</Tag>;
}

/** A titled card of rows, iOS-settings style: title above, optional footnote below. */
export function SettingsGroup({
  title,
  footer,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  /** Small print under the card. */
  footer?: ReactNode;
  /** Element at the right of the title row. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('min-w-0', className)}>
      {(title || action) && (
        <div className="mb-2 flex min-h-6 items-end justify-between gap-3 px-1">
          {title && <SectionHeading className="text-[13px] font-semibold tracking-[-0.005em] text-fg-muted">{title}</SectionHeading>}
          {action}
        </div>
      )}
      <div className={cn('card divide-y divide-line overflow-hidden', bodyClassName)}>{children}</div>
      {footer && <div className="mt-2 px-1 text-[12.5px] leading-relaxed text-fg-subtle">{footer}</div>}
    </section>
  );
}

/** One row: label and description on the left, a control on the right (or below with `stack`). */
export function SettingsRow({
  label,
  description,
  children,
  stack,
  htmlFor,
  icon: Icon,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Put the control under the label (wide controls such as selects). */
  stack?: boolean;
  /** Id of the control, so the label is clickable. */
  htmlFor?: string;
  icon?: LucideIcon;
  className?: string;
}) {
  const LabelTag = htmlFor ? 'label' : 'div';
  return (
    <div
      className={cn(
        'flex gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5',
        stack ? 'flex-col' : 'flex-wrap items-center justify-between',
        className,
      )}
    >
      <div className={cn('flex min-w-0 gap-3', stack ? 'w-full' : 'min-w-[12rem] flex-1')}>
        {Icon && <Icon size={18} strokeWidth={1.9} className="mt-0.5 shrink-0 text-fg-subtle" aria-hidden />}
        <div className="min-w-0">
          <LabelTag htmlFor={htmlFor} className="block text-[14.5px] font-medium text-fg">
            {label}
          </LabelTag>
          {description && <div className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</div>}
        </div>
      </div>
      {children != null && <div className={cn('min-w-0', stack ? 'w-full' : 'shrink-0')}>{children}</div>}
    </div>
  );
}

/** A labelled switch inside a group. */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="px-4 py-3.5 sm:px-5">
      <Switch label={label} description={description} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

/** Rounded square with a white icon on a tint (iOS settings style). */
export function IconTile({ icon: Icon, tint, size = 30, className }: { icon: LucideIcon; tint: string; size?: number; className?: string }) {
  const style: CSSProperties = { width: size, height: size, background: tint, borderRadius: size * 0.3 };
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]', className)} style={style} aria-hidden>
      <Icon size={Math.round(size * 0.56)} strokeWidth={2.1} />
    </span>
  );
}

export type NoteTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const noteTones: Record<NoteTone, string> = {
  neutral: 'bg-surface-2 text-fg-muted [&_svg]:text-fg-subtle',
  accent: 'bg-accent-soft text-fg-muted [&_svg]:text-accent-ink',
  success: 'bg-success-soft text-fg-muted [&_svg]:text-success',
  warning: 'bg-warning-soft text-fg-muted [&_svg]:text-warning',
  danger: 'bg-danger-soft text-fg-muted [&_svg]:text-danger',
};

/** A soft, icon-led note for explanations and status messages. */
export function Note({
  icon: Icon,
  tone = 'neutral',
  title,
  children,
  className,
  role,
}: {
  icon: LucideIcon;
  tone?: NoteTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
}) {
  return (
    <div className={cn('flex gap-3 rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed', noteTones[tone], className)} role={role}>
      <Icon size={17} strokeWidth={2} className="mt-[3px] shrink-0" aria-hidden />
      <div className="min-w-0">
        {title && <p className="font-semibold text-fg">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5')}>{children}</div>}
      </div>
    </div>
  );
}

/** Next index for arrow-key navigation in a radio group, or null when the key is not a navigation key. */
export function nextRadioIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  const i = Math.min(Math.max(index, 0), count - 1);
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (i + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (i - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * Keyboard handler for a custom `role="radiogroup"`: arrows / Home / End select and focus
 * the neighbouring radio (each radio should use `tabIndex={selected ? 0 : -1}`).
 */
export function radioGroupKeys<T>(values: readonly T[], current: T, select: (value: T) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const next = nextRadioIndex(e.key, values.indexOf(current), values.length);
    if (next === null) return;
    e.preventDefault();
    select(values[next]);
    const radios = e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
    radios[next]?.focus();
  };
}
