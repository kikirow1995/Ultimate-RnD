import type { TocItem } from '@/doc/toc';
import { Library } from 'lucide-react';
import { useScrollFraction } from '../hooks/scrollProgress';
import { scrollToElement } from '../lib/dom';
import { minutesLeft } from '../logic/reading';
import { cn } from '@/lib/utils';
import { SOURCES_ID, TocList, useActiveSection } from './TocList';

/** Progress through the document: a bar, a percentage and the minutes still to read. */
export function ReadingProgress({ readingMinutes }: { readingMinutes: number | undefined }) {
  const fraction = useScrollFraction(0.01);
  const pct = Math.round(fraction * 100);
  const left = minutesLeft(readingMinutes, fraction);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[12px] text-fg-subtle">
        <span className="tabular">{pct === 100 ? 'Finished' : `${pct}% read`}</span>
        {pct < 100 && left > 0 && <span className="tabular">{left} min left</span>}
      </div>
      <div
        className="mt-2 h-[3px] overflow-hidden rounded-full bg-surface-3"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className="h-full origin-left rounded-full bg-accent transition-transform duration-200" style={{ transform: `scaleX(${fraction})` }} />
      </div>
    </div>
  );
}

/** Desktop: the contents in a sticky right rail with scroll-spy and reading progress. */
export function TocRail({ toc, version, readingMinutes, hasSources }: { toc: TocItem[]; version: unknown; readingMinutes: number | undefined; hasSources: boolean }) {
  const active = useActiveSection(toc, version, hasSources);
  const atSources = active === SOURCES_ID;
  return (
    <aside className="doc-chrome relative hidden xl:block" aria-label="Contents">
      <div className="sticky top-[calc(var(--safe-top)+84px)] flex max-h-[calc(100dvh-var(--safe-top)-108px)] flex-col pt-[34px]">
        <p className="text-[11.5px] font-semibold tracking-[0.1em] text-fg-subtle uppercase">Contents</p>
        <div className="mt-3">
          <ReadingProgress readingMinutes={readingMinutes} />
        </div>
        <nav aria-label="Sections" className="mt-4 -mr-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-3 scrollbar-none">
          <TocList toc={toc} active={active} />
        </nav>
        {hasSources && (
          <button
            type="button"
            onClick={() => scrollToElement(SOURCES_ID)}
            aria-current={atSources ? 'location' : undefined}
            className={cn('mt-3 flex items-center gap-2 self-start rounded-lg py-1 text-[13px] font-medium transition-colors hover:text-fg', atSources ? 'text-fg' : 'text-fg-subtle')}
          >
            <Library size={14} className={atSources ? 'text-accent-ink' : undefined} aria-hidden />
            Sources
          </button>
        )}
      </div>
    </aside>
  );
}
