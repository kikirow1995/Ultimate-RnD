import { Link } from 'wouter';
import { Search, Sparkles } from 'lucide-react';
import { paths } from '@/app/paths';
import { Wordmark } from '@/components/Brand';
import { QuickResearchBox } from '@/features/research/QuickResearchBox';
import { useNow } from '@/lib/hooks';
import { greeting } from '@/lib/utils';
import type { JobSummary } from '@/types';
import { stagger } from '../ui';
import '../home.css';

/** Phones: brand on the left, search on the right (the tab bar has no search tab). */
export function TopBar() {
  return (
    <div className="pt-safe lg:hidden">
      <div className="flex h-14 items-center justify-between">
        <Wordmark />
        <Link
          href={paths.search}
          aria-label="Search"
          className="grid size-10 place-items-center rounded-full border border-line bg-surface/70 text-fg-muted shadow-card backdrop-blur-md transition-colors hover:text-fg active:scale-95"
        >
          <Search size={19} strokeWidth={2.1} aria-hidden />
        </Link>
      </div>
    </div>
  );
}

/** Greeting, what's happening right now, and the research box, over a slow aurora. */
export function Hero({ active, unseen }: { active: JobSummary[]; unseen: JobSummary[] }) {
  const now = useNow(60_000);
  const date = new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section aria-label="Start research" className="relative isolate pt-3 sm:pt-6 lg:pt-12">
      <div className="home-aurora" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <p className="animate-fade-up text-[13px] font-medium tracking-[0.01em] text-fg-subtle">{date}</p>
      <h1
        className="mt-1.5 max-w-[22ch] animate-fade-up font-display text-[32px] leading-[1.08] font-medium tracking-[-0.02em] text-balance sm:max-w-none sm:text-[44px]"
        style={stagger(1)}
      >
        <span className="text-fg">{greeting(new Date(now))}.</span> <span className="text-fg-subtle">What should we look into?</span>
      </h1>
      <NowLine active={active} unseen={unseen} />
      <div className="mt-5 animate-fade-up sm:mt-7" style={stagger(2)}>
        <QuickResearchBox />
      </div>
    </section>
  );
}

/** Small live pills: runs in progress, documents that just finished. */
function NowLine({ active, unseen }: { active: JobSummary[]; unseen: JobSummary[] }) {
  const running = active.filter((j) => j.status !== 'interrupted');
  if (!running.length && !unseen.length) return null;
  const fresh = unseen.length === 1 && unseen[0].docId ? paths.doc(unseen[0].docId) : paths.activity;
  return (
    <div className="mt-3 flex animate-fade-up flex-wrap gap-2" style={stagger(2)}>
      {running.length > 0 && (
        <Link
          href={paths.activity}
          className="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-surface/80 pr-3 pl-2.5 text-[13px] font-medium text-fg-muted backdrop-blur-md transition-colors hover:border-line-strong hover:text-fg"
        >
          <span className="relative grid size-2.5 place-items-center" aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-accent/60" />
            <span className="relative size-2 rounded-full bg-accent" />
          </span>
          {running.length === 1 ? '1 research run in progress' : `${running.length} research runs in progress`}
        </Link>
      )}
      {unseen.length > 0 && (
        <Link
          href={fresh}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-transparent bg-accent-soft pr-3 pl-2.5 text-[13px] font-medium text-accent-ink transition-colors hover:bg-accent/20"
        >
          <Sparkles size={14} aria-hidden />
          {unseen.length === 1 ? 'A new document is ready' : `${unseen.length} new documents are ready`}
        </Link>
      )}
    </div>
  );
}
