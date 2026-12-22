/** Layout pieces for Settings → Data, matching the settings cards (title above, hairline rows). */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/features/settings/ui';
import { cn } from '@/lib/utils';

export function Group({ title, footer, children, className }: { title: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0', className)}>
      <SectionHeading className="mb-2 px-1 text-[13px] font-semibold tracking-[-0.005em] text-fg-muted">{title}</SectionHeading>
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
      {footer && <div className="mt-2 px-1 text-[12.5px] leading-relaxed text-fg-subtle">{footer}</div>}
    </section>
  );
}

export function Row({
  icon: Icon,
  label,
  description,
  children,
  footer,
  tone = 'neutral',
  className,
}: {
  icon: LucideIcon;
  label: ReactNode;
  description?: ReactNode;
  /** Controls at the right. */
  children?: ReactNode;
  /** Extra content under the whole row, aligned with the text. */
  footer?: ReactNode;
  tone?: 'neutral' | 'danger';
  className?: string;
}) {
  return (
    <div className={cn('px-4 py-3.5 sm:px-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-[12rem] flex-1 gap-3">
          <Icon size={18} strokeWidth={1.9} className={cn('mt-0.5 shrink-0', tone === 'danger' ? 'text-danger' : 'text-fg-subtle')} aria-hidden />
          <div className="min-w-0">
            <div className={cn('text-[14.5px] font-medium', tone === 'danger' ? 'text-danger' : 'text-fg')}>{label}</div>
            {description && <div className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</div>}
          </div>
        </div>
        {children != null && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
      </div>
      {footer && <div className="mt-2.5 pl-[30px]">{footer}</div>}
    </div>
  );
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-2 px-3.5 py-3">
      <div className="text-[20px] leading-none font-semibold tracking-tight text-fg tabular-nums">{value}</div>
      <div className="mt-1.5 truncate text-[12.5px] text-fg-subtle">{label}</div>
    </div>
  );
}

/** "1 document" / "3 documents". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}
