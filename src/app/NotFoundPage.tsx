import { Link, useLocation } from 'wouter';
import { Compass, House, LibraryBig, Search } from 'lucide-react';
import { Page } from '@/components/ui';
import { cn } from '@/lib/utils';
import { paths } from './paths';

const linkBase =
  'inline-flex h-11 items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-medium transition-[background,color,filter,transform] active:scale-[0.98]';

/** Any address the app doesn't know: an old bookmark, a mistyped link, a deleted page. */
export function NotFoundPage() {
  const [location] = useLocation();
  return (
    <Page width="reading">
      <div className="flex min-h-[calc(100dvh-var(--tabbar-h)-var(--safe-bottom)-40px)] flex-col items-center justify-center pt-safe text-center animate-fade-up">
        <div className="relative mb-6 grid size-16 place-items-center rounded-[22px] border border-line bg-surface shadow-card" aria-hidden>
          <div className="absolute inset-0 rounded-[22px] bg-accent-gradient opacity-[0.08]" />
          <Compass size={28} strokeWidth={1.75} className="text-accent-ink" />
        </div>
        <p className="text-[13px] font-semibold tracking-[0.08em] text-accent-ink uppercase">Error 404</p>
        <h1 className="mt-2 font-display text-[34px] leading-[1.05] font-medium tracking-[-0.02em] text-balance text-fg sm:text-[42px]">
          Page not found
        </h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-pretty text-fg-muted">
          There’s nothing at <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[13px] break-all text-fg">{location}</code>.
          The link may be mistyped, or what it pointed to has moved.
        </p>
        <div className="mt-7 flex w-full max-w-sm flex-col gap-2 sm:w-auto sm:max-w-none sm:flex-row sm:justify-center">
          <Link
            href={paths.home}
            className={cn(
              linkBase,
              'bg-accent-gradient font-semibold text-on-accent shadow-[0_8px_24px_-10px_color-mix(in_oklab,var(--accent)_70%,transparent)] hover:brightness-110',
            )}
          >
            <House size={18} aria-hidden />
            Back to Home
          </Link>
          <Link href={paths.search} className={cn(linkBase, 'border border-line bg-surface-2 text-fg hover:bg-surface-3')}>
            <Search size={18} aria-hidden />
            Search
          </Link>
          <Link href={paths.library()} className={cn(linkBase, 'text-fg-muted hover:bg-surface-2 hover:text-fg')}>
            <LibraryBig size={18} aria-hidden />
            Library
          </Link>
        </div>
      </div>
    </Page>
  );
}
