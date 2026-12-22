import { useLocation } from 'wouter';
import { ChevronDown, ChevronLeft, Ellipsis, MessageCircle, NotebookPen, PenLine, Sparkles, SquarePen, Star, Telescope } from 'lucide-react';
import { Button, IconButton, Menu } from '@/components/ui';
import { paths } from '@/app/paths';
import { toggleFavorite } from '@/db/repo';
import { useIsDesktop } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useScrolledPast, useScrollFraction } from '../hooks/scrollProgress';
import { scrollBehavior } from '../lib/dom';
import { useDocMenu } from './useDocMenu';

/** Favourite on/off with a confirmation (used by the star and the F shortcut). */
export async function flipFavourite(doc: Pick<Doc, 'id' | 'favorite'>): Promise<void> {
  try {
    await toggleFavorite(doc.id);
    toast({ title: doc.favorite ? 'Removed from Favourites' : 'Added to Favourites', tone: 'success' });
  } catch {
    toast({ title: 'Couldn’t update Favourites', tone: 'danger' });
  }
}

/** Thin accent line along the bottom of the bar: how far through the document you are. */
function ReadingProgressBar() {
  const fraction = useScrollFraction(0.002);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]" aria-hidden>
      <div
        className="h-full origin-left bg-accent transition-transform duration-150 ease-out motion-reduce:transition-none"
        style={{ transform: `scaleX(${fraction})` }}
      />
    </div>
  );
}

function FavouriteButton({ doc, glass }: { doc: Doc; glass?: boolean }) {
  return (
    <IconButton
      icon={Star}
      label={doc.favorite ? 'Remove from Favourites (F)' : 'Add to Favourites (F)'}
      aria-pressed={!!doc.favorite}
      variant={glass ? 'glass' : 'ghost'}
      onClick={() => void flipFavourite(doc)}
      className={cn('rounded-full', doc.favorite && '[&_svg]:fill-current text-warning hover:text-warning')}
    />
  );
}

function DesktopActions({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  const more = useDocMenu(doc, 'desktop');
  const canDeepen = doc.status === 'ready' && !!doc.content.trim();
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        size="sm"
        variant={ui.panel === 'ask' ? 'soft' : 'ghost'}
        icon={MessageCircle}
        aria-pressed={ui.panel === 'ask'}
        title="Ask about this document (A)"
        onClick={() => ui.togglePanel('ask')}
      >
        Ask
      </Button>
      <Button
        size="sm"
        variant={ui.panel === 'notes' ? 'soft' : 'ghost'}
        icon={NotebookPen}
        aria-pressed={ui.panel === 'notes'}
        title="Your private notes"
        onClick={() => ui.togglePanel('notes')}
      >
        Notes
      </Button>
      <Menu
        align="end"
        items={[
          { label: 'Edit with AI', icon: Sparkles, hint: 'E', onSelect: () => ui.openSheet('ai-edit') },
          { label: 'Edit Markdown', icon: SquarePen, hint: 'M', onSelect: () => ui.setEditor(true) },
        ]}
      >
        <Button size="sm" variant="ghost" icon={PenLine} iconRight={ChevronDown}>
          Edit
        </Button>
      </Menu>
      {canDeepen && (
        <Button size="sm" variant="ghost" icon={Telescope} title="Research a follow-up and add it here (D)" onClick={() => ui.openSheet('deeper')}>
          Go deeper
        </Button>
      )}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden />
      <FavouriteButton doc={doc} />
      <Menu items={more} align="end">
        <IconButton icon={Ellipsis} label="More" className="rounded-full" />
      </Menu>
    </div>
  );
}

/**
 * Fixed top bar. Transparent over the cover, frosted with the title once you scroll; the
 * reading-progress line runs along its bottom edge.
 */
export function DocTopBar({ doc }: { doc: Doc }) {
  const isDesktop = useIsDesktop();
  const scrolled = useScrolledPast(isDesktop ? 120 : 150);
  const [, navigate] = useLocation();

  const back = () => {
    if (window.history.length > 1) window.history.back();
    else navigate(paths.library(doc.folderId));
  };
  const toTop = () => window.scrollTo({ top: 0, behavior: scrollBehavior() });
  // Over the phone cover the buttons need their own glass; on the frosted bar they don't.
  const glass = !isDesktop && !scrolled;

  return (
    <div className="doc-chrome fixed inset-x-0 top-0 z-40 lg:right-[var(--doc-push)] lg:left-[var(--sidebar-w)]">
      <div
        className={cn(
          'relative pt-safe transition-[background-color,box-shadow] duration-200',
          scrolled ? 'bg-bg-elev/94 shadow-[0_1px_0_var(--line)] backdrop-blur-xl backdrop-saturate-150' : 'bg-transparent',
        )}
      >
        <div className="flex h-14 items-center gap-1.5 px-2.5 sm:px-4 lg:h-[60px] lg:px-5">
          <IconButton icon={ChevronLeft} label="Back" variant={glass ? 'glass' : 'ghost'} onClick={back} className="rounded-full" />
          <div className={cn('min-w-0 flex-1 transition-opacity duration-200', scrolled ? 'opacity-100' : 'pointer-events-none opacity-0')}>
            <button
              type="button"
              onClick={toTop}
              tabIndex={scrolled ? 0 : -1}
              aria-hidden={!scrolled}
              title="Back to top"
              className="flex max-w-full min-w-0 items-center gap-2 rounded-[10px] px-1.5 py-1 text-left transition-colors hover:bg-surface-2"
            >
              {doc.emoji && <span className="shrink-0 text-[17px] leading-none">{doc.emoji}</span>}
              <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-fg">{doc.title}</span>
            </button>
          </div>
          {isDesktop ? <DesktopActions doc={doc} /> : <FavouriteButton doc={doc} glass={glass} />}
        </div>
        {scrolled && <ReadingProgressBar />}
      </div>
    </div>
  );
}
