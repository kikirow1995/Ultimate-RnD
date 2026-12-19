import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, Search } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { paths } from '@/app/paths';
import { cn } from '@/lib/utils';

/**
 * Page wrapper: centred content column with consistent gutters, bottom padding that
 * clears the phone tab bar, and safe-area awareness.
 */
export function Page({
  children,
  className,
  width = 'default',
}: {
  children: ReactNode;
  className?: string;
  /** 'reading' ≈ 760px, 'default' ≈ 1180px, 'wide' = full. */
  width?: 'reading' | 'default' | 'wide';
}) {
  return (
    <div
      className={cn(
        'mx-auto w-full px-4 pb-tabbar sm:px-6 lg:px-10',
        width === 'reading' && 'max-w-[820px]',
        width === 'default' && 'max-w-[1240px]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Global search, for phones and tablets (the sidebar and ⌘K cover larger screens). Sized like
 * the small header buttons next to it, with a 44px touch area.
 */
function SearchLink() {
  return (
    <Link
      href={paths.search}
      aria-label="Search"
      title="Search"
      className="relative grid size-9 shrink-0 place-items-center rounded-[11px] border border-line bg-surface-2 text-fg transition-[background-color,transform] duration-150 after:absolute after:-inset-1 after:content-[''] hover:bg-surface-3 active:scale-95 lg:hidden"
    >
      <Search size={17} strokeWidth={2.1} aria-hidden />
    </Link>
  );
}

/**
 * Large-title header. As the page scrolls, a compact glass bar with the title fades in
 * at the top (iOS-style). `back` shows a back button (href or history).
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  back,
  actions,
  search = true,
  className,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Small line above the title (e.g. breadcrumbs). */
  eyebrow?: ReactNode;
  /** Back target: a path, or true for history.back(). */
  back?: string | true;
  actions?: ReactNode;
  /** Phones and tablets: a search button before the actions (the tab bar has no search tab). */
  search?: boolean;
  className?: string;
  /** Extra content under the title (filters, tabs). */
  children?: ReactNode;
}) {
  const [, navigate] = useLocation();
  const sentinel = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setCompact(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goBack = () => {
    if (back === true) {
      if (history.length > 1) history.back();
      else navigate('/');
    } else if (back) navigate(back);
  };

  return (
    <>
      {/* Compact bar */}
      {/* Hidden (and inert, so its copies of the controls can't take focus) until the large title scrolls away. */}
      <div
        className={cn(
          'fixed inset-x-0 top-0 z-40 transition-[opacity,transform] duration-200 lg:left-[var(--sidebar-w,0px)]',
          compact ? 'opacity-100' : 'pointer-events-none -translate-y-1 opacity-0',
        )}
        aria-hidden={!compact}
        inert={!compact}
      >
        <div className="glass hairline-b pt-safe">
          <div className="mx-auto flex h-12 max-w-[1240px] items-center gap-2 px-3 sm:px-6 lg:px-10">
            {back && (
              <button
                type="button"
                onClick={goBack}
                className="grid size-9 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
                aria-label="Back"
              >
                <ChevronLeft size={21} />
              </button>
            )}
            <div className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{title}</div>
            {(actions || search) && (
              <div className="flex shrink-0 items-center gap-1">
                {search && <SearchLink />}
                {actions}
              </div>
            )}
          </div>
        </div>
      </div>

      <header className={cn('pt-safe', className)}>
        <div className="flex min-h-14 items-center justify-between gap-2 pt-3 lg:pt-6">
          {back ? (
            <button
              type="button"
              onClick={goBack}
              className="-ml-2 inline-flex h-10 items-center gap-0.5 rounded-full pr-3 pl-1.5 text-[15px] font-medium text-accent-ink hover:bg-surface-2"
            >
              <ChevronLeft size={21} />
              Back
            </button>
          ) : (
            <span />
          )}
          {(actions || search) && (
            <div className="flex items-center gap-1">
              {search && <SearchLink />}
              {actions}
            </div>
          )}
        </div>
        {eyebrow && <div className="mt-1 text-[13px] text-fg-subtle">{eyebrow}</div>}
        <h1 className="mt-1 font-display text-[34px] leading-[1.05] font-medium tracking-[-0.02em] text-balance text-fg sm:text-[42px]">
          {title}
        </h1>
        {subtitle && <div className="mt-2 max-w-2xl text-[15px] leading-relaxed text-fg-muted">{subtitle}</div>}
        <div ref={sentinel} className="h-px" />
        {children && <div className="mt-5">{children}</div>}
      </header>
    </>
  );
}
