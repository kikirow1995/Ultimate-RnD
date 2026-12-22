import { useEffect, useMemo, useRef } from 'react';
import type { TocItem } from '@/doc/toc';
import { cn } from '@/lib/utils';
import { useScrollSpy } from '../hooks/useScrollSpy';
import { scrollToElement } from '../lib/dom';

/** The nearest ancestor that scrolls on its own (the rail or a sheet body), never the page. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** The list of sources comes after the last section and is reached the same way. */
export const SOURCES_ID = 'doc-sources';

/** The section being read; the source list counts as one. */
export function useActiveSection(toc: TocItem[], version: unknown, hasSources: boolean): string | null {
  const ids = useMemo(() => [...toc.map((t) => t.id), ...(hasSources ? [SOURCES_ID] : [])], [toc, hasSources]);
  return useScrollSpy(ids, version);
}

/**
 * The table of contents with the section being read highlighted. `onJump` lets a sheet
 * close itself before the page scrolls.
 */
export function TocList({ toc, active, onJump, size = 'rail' }: { toc: TocItem[]; active: string | null; onJump?: (id: string) => void; size?: 'rail' | 'sheet' }) {
  const listRef = useRef<HTMLOListElement>(null);
  const minLevel = useMemo(() => Math.min(...toc.map((t) => t.level)), [toc]);
  const sheet = size === 'sheet';

  // Keep the active entry visible in a scrolling list (without scrolling the page).
  useEffect(() => {
    const item = active ? listRef.current?.querySelector<HTMLElement>(`[data-toc-id="${CSS.escape(active)}"]`) : null;
    const scroller = item ? scrollParent(item) : null;
    if (!scroller || !item) return;
    const top = item.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    if (top < scroller.scrollTop + 24) scroller.scrollTop = Math.max(0, top - 48);
    else if (top + item.offsetHeight > scroller.scrollTop + scroller.clientHeight - 24) scroller.scrollTop = top - scroller.clientHeight + item.offsetHeight + 48;
  }, [active]);

  return (
    <ol ref={listRef} className={cn('relative flex flex-col', !sheet && 'border-l border-line')}>
      {toc.map((item) => {
        const current = item.id === active;
        const indent = item.level - minLevel;
        return (
          <li key={item.id}>
            <button
              type="button"
              data-toc-id={item.id}
              aria-current={current ? 'location' : undefined}
              onClick={() => (onJump ? onJump(item.id) : scrollToElement(item.id))}
              className={cn(
                'block w-full text-left transition-colors',
                sheet
                  ? cn(
                      'rounded-[12px] py-2.5 pr-3 text-[15.5px] leading-snug',
                      indent ? 'pl-7 text-[14.5px]' : 'pl-3',
                      current ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-fg hover:bg-surface-2',
                    )
                  : cn(
                      '-ml-px border-l-2 py-[7px] pr-2 text-[13.5px] leading-[1.4]',
                      indent ? 'pl-7 text-[13px]' : 'pl-4',
                      current ? 'border-accent font-medium text-fg' : 'border-transparent text-fg-subtle hover:border-line-strong hover:text-fg',
                    ),
              )}
            >
              {item.text}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
