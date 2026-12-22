import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useIsPresent, useReducedMotion } from 'motion/react';
import { useLocation } from 'wouter';
import { Search, SearchX, X } from 'lucide-react';
import { paths } from '@/app/paths';
import { Kbd, Spinner } from '@/components/ui';
import { useFolders, useRecentDocs } from '@/db/hooks';
import { folderPathLabel } from '@/db/repo';
import { useDebounced, useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { useInstallState } from '@/pwa/install';
import { resolvedTheme, useSettings } from '@/stores/settings';
import { ROOT_ID } from '@/types';
import { paletteActions } from '../actions';
import { addRecentSearch } from '../recent';
import { openComposerWith, researchNow } from '../research';
import { hitHref } from '../links';
import { useSearch } from '../searchIndex';
import { PALETTE_LIMITS, buildPaletteGroups, defaultIndex, flatten, jumpGroup, type PaletteItem } from './model';
import { EnterHint, MOD_KEY, RowContent } from './rows';

function summary(items: PaletteItem[], query: string): string {
  if (!query.trim()) return '';
  const hits = items.filter((i) => i.type === 'hit').length;
  return hits ? `${hits} ${hits === 1 ? 'match' : 'matches'} in your library` : 'No matches in your library';
}

/**
 * The palette itself: a centred dialog on desktop, a full-screen sheet on phones.
 * Focus stays in the field; arrows move the selection, Tab jumps between groups.
 */
export function PaletteDialog({ onClose }: { onClose: (opts?: { restoreFocus?: boolean }) => void }) {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ key: string; index: number } | null>(null);
  const isDesktop = useMediaQuery('(min-width: 640px)');
  const reduceSetting = useSettings((s) => s.reduceMotion);
  const reduce = useReducedMotion() || reduceSetting;
  const theme = resolvedTheme(useSettings((s) => s.theme));
  const { installed } = useInstallState();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  const search = useSearch(query, { limit: 14, perKind: { doc: PALETTE_LIMITS.doc, folder: PALETTE_LIMITS.folder, tag: PALETTE_LIMITS.tag } });
  const recentDocs = useRecentDocs(PALETTE_LIMITS.recent);
  const folders = useFolders();
  const actions = useMemo(() => paletteActions({ theme, installed }), [theme, installed]);
  const recent = useMemo(
    () => (recentDocs ?? []).map((doc) => ({ doc, path: folders && doc.folderId !== ROOT_ID ? folderPathLabel(doc.folderId, folders) || undefined : undefined })),
    [recentDocs, folders],
  );
  const groups = useMemo(() => buildPaletteGroups({ query, hits: search.hits, recent, actions }), [query, search.hits, recent, actions]);
  const items = useMemo(() => flatten(groups), [groups]);
  // A new query (or new results for it) resets the selection to the best row.
  const selectionKey = `${query}\u0000${search.query}\u0000${search.mode}`;
  const index = selection?.key === selectionKey ? Math.min(selection.index, items.length - 1) : defaultIndex(groups, search.mode, query);
  const select = (i: number) => setSelection({ key: selectionKey, index: i });
  const optionId = (i: number) => `${baseId}-opt-${i}`;
  const announce = useDebounced(summary(items, search.query), 600);
  const typed = query.trim().length > 0;
  const searching = typed && search.status !== 'ready';
  const nothing = typed && !searching && items.length === 1;

  // Reopened while still closing, the dialog is reused rather than mounted again: take focus
  // and lock the page each time it is (re)presented.
  const present = useIsPresent();
  useEffect(() => {
    if (!present) return;
    inputRef.current?.focus({ preventScroll: true });
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = previous;
    };
  }, [present]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, items]);

  const run = (item: PaletteItem, now = false) => {
    if (item.type === 'research') {
      onClose();
      if (now) researchNow(item.query);
      else openComposerWith(item.query);
      return;
    }
    if (typed) addRecentSearch(query);
    onClose();
    if (item.type === 'hit') navigate(hitHref(item.hit));
    else if (item.type === 'recent') navigate(paths.doc(item.doc.id));
    else void item.action.run();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const count = items.length;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        if (!count) return;
        e.preventDefault();
        select((index + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
        break;
      case 'Tab':
        e.preventDefault();
        select(jumpGroup(groups, index, e.shiftKey ? -1 : 1));
        break;
      case 'Enter':
        e.preventDefault();
        if ((e.metaKey || e.ctrlKey) && typed) {
          onClose();
          researchNow(query);
        } else if (items[index]) run(items[index]);
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onClose({ restoreFocus: true });
        break;
    }
  };

  let offset = 0;
  const transition = reduce ? { duration: 0 } : { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div className="fixed inset-0 z-[85] flex justify-center sm:items-start sm:px-6 sm:pt-[12vh]" role="presentation">
      <motion.div
        className="absolute inset-0 hidden bg-overlay backdrop-blur-[6px] sm:block"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduce ? 0 : 0.16 }}
        onClick={() => onClose({ restoreFocus: true })}
        aria-hidden
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Search and commands"
        onKeyDown={onKeyDown}
        className={cn(
          'relative flex w-full flex-col overflow-hidden bg-bg sm:max-w-[680px] sm:rounded-[22px] sm:border sm:border-line sm:bg-surface sm:shadow-pop',
          'h-dvh sm:h-auto',
        )}
        initial={isDesktop ? { opacity: 0, scale: 0.97, y: -8 } : { opacity: 0, y: 28 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={isDesktop ? { opacity: 0, scale: 0.98, y: -4, transition: { duration: 0.12 } } : { opacity: 0, y: 28, transition: { duration: 0.16 } }}
        transition={transition}
      >
        {/* Field */}
        <div className="flex shrink-0 items-center gap-2 border-b border-line pt-safe pr-2 pl-4 sm:pt-0 sm:pr-3 sm:pl-5">
          <Search size={19} strokeWidth={2.1} className="shrink-0 text-fg-subtle" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${baseId}-list`}
            aria-activedescendant={items[index] ? optionId(index) : undefined}
            aria-autocomplete="list"
            aria-label="Search your library or type a command"
            placeholder={isDesktop ? 'Search or ask Claude to research…' : 'Search or ask Claude…'}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            className="h-14 min-w-0 flex-1 bg-transparent text-[17px] text-fg outline-none placeholder:text-fg-subtle sm:h-[60px] sm:text-[17px]"
          />
          {typed && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="grid size-8 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onClose({ restoreFocus: true })}
            className="h-10 shrink-0 rounded-full px-2.5 text-[15px] font-medium text-accent-ink sm:hidden"
          >
            Cancel
          </button>
          <span className="hidden sm:inline-flex">
            <Kbd>esc</Kbd>
          </span>
        </div>

        {/* Results */}
        <div
          ref={listRef}
          id={`${baseId}-list`}
          role="listbox"
          aria-label="Results"
          onMouseDown={(e) => e.preventDefault()}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 pb-[max(0.5rem,var(--safe-bottom))] sm:h-[min(460px,60dvh)] sm:flex-none sm:pb-2"
        >
          {groups.map((group) => {
            const start = offset;
            offset += group.items.length;
            const headingId = `${baseId}-${group.id}`;
            return (
              <div key={group.id} role="group" aria-labelledby={group.label ? headingId : undefined} aria-label={group.label ? undefined : 'Ask Claude'}>
                {group.label && (
                  <div id={headingId} className="px-5 pt-3 pb-1.5 text-[11px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">
                    {group.label}
                  </div>
                )}
                {group.items.map((item, k) => {
                  const i = start + k;
                  const active = i === index;
                  return (
                    <div
                      key={item.key}
                      id={optionId(i)}
                      role="option"
                      aria-selected={active}
                      onMouseMove={() => i !== index && select(i)}
                      onClick={(e) => run(item, e.metaKey || e.ctrlKey)}
                      className={cn(
                        'mx-2 flex cursor-pointer items-center gap-3 rounded-[13px] px-3 py-2 transition-colors duration-75',
                        item.type === 'hit' && item.hit.kind === 'doc' ? 'min-h-[58px]' : 'min-h-[50px]',
                        active ? (item.type === 'research' ? 'bg-accent-soft' : 'bg-surface-2') : 'active:bg-surface-2',
                      )}
                    >
                      <RowContent item={item} active={active} />
                      {active && <EnterHint />}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {searching && (
            <div className="flex items-center gap-2.5 px-5 py-4 text-[13.5px] text-fg-subtle">
              <Spinner size={15} />
              {/* The first search in a big library has to read it all once. */}
              Getting your library ready to search…
            </div>
          )}
          {nothing && (
            <div className="flex flex-col items-center px-6 pt-10 pb-6 text-center animate-fade-in">
              <span className="grid size-12 place-items-center rounded-2xl border border-line bg-surface-2 text-fg-subtle">
                <SearchX size={21} aria-hidden />
              </span>
              <p className="mt-3 text-[15px] font-semibold text-fg">Nothing in your library matches</p>
              <p className="mt-1 max-w-[34ch] text-[13.5px] leading-relaxed text-fg-muted">
                Try different words, or {isDesktop ? 'press ↵' : 'tap above'} and Claude will research it for you.
              </p>
            </div>
          )}
        </div>

        {/* Hints */}
        <div className="hidden shrink-0 items-center gap-4 border-t border-line px-5 py-2.5 text-[12px] text-fg-subtle sm:flex">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            to move
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd>
            to open
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Tab</Kbd>
            next section
          </span>
          {typed && (
            <span className="ml-auto flex items-center gap-1.5 text-accent-ink">
              <Kbd>{MOD_KEY}</Kbd>
              <Kbd>↵</Kbd>
              research now
            </span>
          )}
        </div>
        <div aria-live="polite" className="sr-only">
          {announce}
        </div>
      </motion.div>
    </div>
  );
}
