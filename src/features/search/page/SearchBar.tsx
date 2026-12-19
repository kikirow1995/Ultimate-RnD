import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Chip } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { KindCounts, SearchFilter } from './state';

const FILTERS: { id: SearchFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'doc', label: 'Documents' },
  { id: 'folder', label: 'Folders' },
  { id: 'tag', label: 'Tags' },
];

interface SearchBarProps {
  query: string;
  onQuery: (query: string) => void;
  /** Enter pressed: remember the search and put the keyboard away. */
  onSubmit: () => void;
  filter: SearchFilter;
  onFilter: (filter: SearchFilter) => void;
  /** Result counts for the filter chips; null hides the chips. */
  counts: KindCounts | null;
}

/** The page's centred column (the same measure as `<Page width="reading">`). */
export const COLUMN = 'mx-auto w-full max-w-[820px] px-4 sm:px-6 lg:px-10';

/**
 * The sticky search field. It scrolls with the page title, then pins to the top as a
 * full-width glass bar (the area under the status bar included).
 */
export function SearchBar({ query, onQuery, onSubmit, filter, onFilter, counts }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Focus on a fresh visit only: coming back to earlier results shouldn't pop the keyboard.
  const initialQuery = useRef(query);
  useEffect(() => {
    if (!initialQuery.current) inputRef.current?.focus({ preventScroll: true });
  }, []);

  const total = counts ? counts.doc + counts.folder + counts.tag : 0;

  return (
    <>
      <div ref={sentinel} aria-hidden className="h-px" />
      <div
        className={cn(
          'sticky top-0 z-30 mt-[calc(-1*var(--safe-top))] pt-[calc(var(--safe-top)+10px)] pb-3 transition-[background-color,box-shadow] duration-200',
          stuck && 'glass hairline-b',
        )}
      >
        <div className={COLUMN}>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
              inputRef.current?.blur();
            }}
            className="flex items-center gap-2"
          >
            <label
              className={cn(
                'group flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border bg-surface pr-1.5 pl-4 shadow-card transition-[border-color,box-shadow] duration-200 sm:h-14 sm:rounded-[18px] sm:pl-5',
                focused
                  ? 'shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)] dark:border-accent/80 light:border-accent-ink'
                  : 'border-line hover:border-line-strong',
              )}
            >
              <Search size={19} strokeWidth={2.1} className={cn('shrink-0 transition-colors', focused ? 'text-accent-ink' : 'text-fg-subtle')} aria-hidden />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder="Documents, folders, tags…"
                aria-label="Search your library"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-fg-subtle sm:text-[17px] [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    onQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="grid size-9 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <X size={16} />
                </button>
              )}
            </label>
            {(focused || query) && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  onQuery('');
                  inputRef.current?.blur();
                }}
                className="h-11 shrink-0 animate-fade-in rounded-full px-1.5 text-[15px] font-medium text-accent-ink sm:hidden"
              >
                Cancel
              </button>
            )}
          </form>

          {counts && (
            <div role="group" aria-label="Show" className="-mx-4 mt-3 flex gap-2 overflow-x-auto scrollbar-none px-4 sm:mx-0 sm:px-0">
              {FILTERS.map((f) => {
                const n = f.id === 'all' ? total : counts[f.id];
                return (
                  <Chip key={f.id} selected={filter === f.id} onClick={() => onFilter(f.id)} className={cn(!n && filter !== f.id && 'opacity-55')}>
                    {f.label}
                    <span className="tabular opacity-60">{n}</span>
                  </Chip>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
