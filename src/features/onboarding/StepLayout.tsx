/** Shared frame for onboarding steps: centred content and a bottom action bar that stays in reach. */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function StepLayout({
  children,
  footer,
  wide = false,
  className,
}: {
  children: ReactNode;
  footer?: ReactNode;
  /** 760px instead of 640px, for steps with grids of cards. */
  wide?: boolean;
  className?: string;
}) {
  const width = wide ? 'max-w-[760px]' : 'max-w-[640px]';
  return (
    <div className="flex min-h-[calc(100dvh-var(--safe-top)-3.5rem)] flex-col">
      <div className={cn('mx-auto flex w-full flex-1 flex-col justify-center px-5 pt-4 pb-8 sm:px-8 sm:pt-8 sm:pb-12', width, className)}>
        {children}
      </div>
      {footer && (
        <div data-bottom-bar className="glass hairline-t sticky bottom-0 z-10 pb-safe">
          <div className={cn('mx-auto flex w-full flex-col items-stretch gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-center sm:px-8 sm:py-4', width)}>
            {footer}
          </div>
        </div>
      )}
    </div>
  );
}

export function StepHeading({ icon: Icon, title, subtitle }: { icon?: LucideIcon; title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="mb-7 text-center sm:mb-9">
      {Icon && (
        <span className="relative mx-auto mb-5 grid size-14 place-items-center rounded-[20px] border border-line bg-surface shadow-card" aria-hidden>
          <span className="absolute inset-0 rounded-[20px] bg-accent-gradient opacity-[0.12]" />
          <Icon size={25} strokeWidth={1.9} className="relative text-accent-ink" />
        </span>
      )}
      <h1
        data-step-heading
        tabIndex={-1}
        className="font-display text-[32px] leading-[1.08] font-medium tracking-[-0.02em] text-balance text-fg outline-none sm:text-[40px]"
      >
        {title}
      </h1>
      {subtitle && <p className="mx-auto mt-3 max-w-[520px] text-[15.5px] leading-relaxed text-pretty text-fg-muted">{subtitle}</p>}
    </div>
  );
}
