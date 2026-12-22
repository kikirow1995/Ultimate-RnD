/** Pinned and favourite documents, one tap away. */
import { useCallback, useMemo } from 'react';
import { Pin, Star } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, Page, PageHeader, Skeleton } from '@/components/ui';
import { useFavoriteDocs, usePinnedDocs } from '@/db/hooks';
import { useSettings } from '@/stores/settings';
import type { DocSummary } from '@/types';
import { DOC_GRID, DocCollection, Section } from './components/Collections';
import { ViewToggle } from './components/ViewToggle';
import { useGridKeyboard } from './hooks/useGridKeyboard';
import { useFolderIndex } from './hooks/useLibraryData';
import { sortDocs } from './logic/sort';
import { pathLabel } from './logic/tree';

export function FavoritesPage() {
  const favourites = useFavoriteDocs();
  const pinned = usePinnedDocs();
  const index = useFolderIndex();
  const sort = useSettings((s) => s.librarySort);
  const view = useSettings((s) => s.libraryView);
  const onGridKey = useGridKeyboard();
  const folderLabel = useCallback((d: DocSummary) => (index ? pathLabel(d.folderId, index.byId) : undefined), [index]);

  const loading = favourites === undefined || pinned === undefined;
  const pinnedSorted = useMemo(() => sortDocs(pinned ?? [], sort, { pinnedFirst: false }), [pinned, sort]);
  const favSorted = useMemo(() => sortDocs((favourites ?? []).filter((d) => !d.pinned), sort, { pinnedFirst: false }), [favourites, sort]);
  const total = pinnedSorted.length + favSorted.length;

  return (
    <Page>
      <PageHeader
        title="Favourites"
        subtitle={loading || !total ? undefined : `${total} ${total === 1 ? 'document' : 'documents'} you keep close`}
        actions={total > 0 && <ViewToggle />}
      />
      <div className="mt-6 sm:mt-8" onKeyDown={onGridKey}>
        {loading ? (
          <div className={DOC_GRID} aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[260px] rounded-[20px]" />
            ))}
          </div>
        ) : !total ? (
          <EmptyFavourites />
        ) : (
          <>
            {pinnedSorted.length > 0 && (
              <Section title="Pinned" count={pinnedSorted.length}>
                <DocCollection docs={pinnedSorted} view={view} folderLabel={folderLabel} resetKey={`pinned:${sort}`} />
              </Section>
            )}
            {favSorted.length > 0 && (
              <Section title="Favourites" count={favSorted.length}>
                <DocCollection docs={favSorted} view={view} folderLabel={folderLabel} resetKey={`fav:${sort}`} />
              </Section>
            )}
          </>
        )}
      </div>
    </Page>
  );
}

function EmptyFavourites() {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center animate-fade-up">
      <div className="relative mb-6 h-[92px] w-[120px]" aria-hidden>
        <div className="absolute top-3 left-1 grid size-14 -rotate-12 place-items-center rounded-[18px] border border-line bg-surface shadow-card">
          <Pin size={22} className="text-fg-subtle" />
        </div>
        <div className="absolute top-0 right-1 grid size-[72px] rotate-6 place-items-center rounded-[22px] border border-line bg-surface shadow-card animate-float">
          <Star size={34} className="fill-[#ffc542] text-[#ffc542] drop-shadow-[0_4px_12px_rgba(255,197,66,0.45)]" />
        </div>
      </div>
      <h2 className="text-[18px] font-semibold text-fg">No favourites yet</h2>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-fg-muted">
        Tap the star on any document to keep it here. Pin the ones you use every day to keep them at the top.
      </p>
      <Button variant="secondary" className="mt-6" onClick={() => go(paths.library())}>
        Browse your Library
      </Button>
    </div>
  );
}
