import { useCallback, useMemo } from 'react';
import { create } from 'zustand';
import { FileDown, FolderX, History, NotebookPen, Star, Trash2, Inbox, type LucideIcon } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { FolderGlyph } from '@/components/Brand';
import { Button, Chip, Page, PageHeader, Skeleton } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type DocSummary, type Folder, type ID } from '@/types';
import { DocCard } from './DocCard';
import { Breadcrumbs } from './components/Breadcrumbs';
import { DOC_GRID, DocCollection, FOLDER_GRID, FolderCollection, Section } from './components/Collections';
import { FileDropOverlay, useFileDropZone } from './components/FileDropOverlay';
import { LibraryActions } from './components/LibraryActions';
import { EmptyFilter, EmptyFolder, EmptyLibrary } from './components/LibraryEmpty';
import { SelectionBar } from './components/SelectionBar';
import { useGridKeyboard } from './hooks/useGridKeyboard';
import { useItemWiring } from './hooks/useItemWiring';
import { useLibraryData, type LibraryData } from './hooks/useLibraryData';
import { useLibraryKeys } from './hooks/useLibraryKeys';
import { useSelection } from './hooks/useSelection';
import { QUICK_FILTERS, applyQuickFilter, quickFilterCounts, recentlyOpened, type QuickFilter } from './logic/filter';
import { docKey, folderKey } from './logic/selection';
import { sortDocs, sortFolders } from './logic/sort';
import { ancestorIds, pathLabel, statsFor } from './logic/tree';
import { addTag, setFavorite, trashItems, type Items } from './ops';
import { openImporter, openMoveSheet, openOrganizer } from './sheets';
import { folderCountsLabel } from './components/FolderCard';

/** Remembered while the app is open, so coming back from a document keeps the filter. */
const useLibraryFilter = create<{ filter: QuickFilter; set: (f: QuickFilter) => void }>()((set) => ({
  filter: 'all',
  set: (filter) => set({ filter }),
}));

const FILTER_EMPTY: Record<Exclude<QuickFilter, 'all'>, { icon: LucideIcon; title: string; text: string }> = {
  favorites: { icon: Star, title: 'No favourites yet', text: 'Tap the star on any document to keep it one tap away.' },
  notes: { icon: NotebookPen, title: 'No notes yet', text: 'Use New → New note to jot something down in any folder.' },
  imported: { icon: FileDown, title: 'Nothing imported yet', text: 'Bring in Markdown, text, web pages, PDFs or Word files with Import files.' },
  unfiled: { icon: Inbox, title: 'Everything is filed', text: 'Every document lives in a folder. Nice and tidy.' },
};

/** The library: folders and documents in one folder (ROOT when folderId is absent). */
export function LibraryPage({ folderId }: { folderId?: string }) {
  const id = folderId && folderId !== ROOT_ID ? folderId : ROOT_ID;
  const data = useLibraryData();
  if (!data) return <LibrarySkeleton />;
  if (id !== ROOT_ID && !data.index.byId.has(id)) return <FolderMissing />;
  return <LibraryView id={id} data={data} />;
}

/** The folder's glyph sized to the surrounding text (large title and compact bar alike). */
function TitleGlyph({ folder }: { folder: Folder }) {
  return (
    <FolderGlyph
      color={folder.color}
      emoji={folder.emoji}
      size={40}
      className="mr-[0.28em] inline-grid! size-[1.04em]! align-[-0.17em] [&>span]:text-[0.42em]! [&>svg]:size-full"
    />
  );
}

function LibraryView({ id, data }: { id: ID; data: LibraryData }) {
  const { index, docs: allDocs, folders: allFolders } = data;
  const folder = id === ROOT_ID ? null : (index.byId.get(id) ?? null);
  const isRoot = !folder;
  const view = useSettings((s) => s.libraryView);
  const sort = useSettings((s) => s.librarySort);
  const storedFilter = useLibraryFilter((s) => s.filter);
  const setFilter = useLibraryFilter((s) => s.set);
  const filter: QuickFilter = isRoot ? storedFilter : 'all';
  const canHover = useMediaQuery('(hover: hover) and (pointer: fine)');
  const onGridKey = useGridKeyboard();

  const ancestors = useMemo(
    () => (folder ? ancestorIds(folder.id, index.byId).flatMap((a) => index.byId.get(a) ?? []) : []),
    [folder, index],
  );
  const childFolders = useMemo(
    () => (filter === 'all' ? sortFolders(index.children.get(id) ?? [], sort, index.activity) : []),
    [filter, index, id, sort],
  );
  const docs = useMemo(
    () => sortDocs(filter === 'all' ? (index.docsByFolder.get(id) ?? []) : applyQuickFilter(allDocs, filter, index.liveFolderIds), sort),
    [filter, index, id, allDocs, sort],
  );
  const order = useMemo(() => [...childFolders.map((f) => folderKey(f.id)), ...docs.map((d) => docKey(d.id))], [childFolders, docs]);
  const selection = useSelection(order);
  const docFolder = useMemo(() => new Map(allDocs.map((d) => [d.id, d.folderId])), [allDocs]);
  const wiring = useItemWiring(selection, docFolder, canHover);
  const recents = useMemo(() => (isRoot && filter === 'all' ? recentlyOpened(allDocs, 10) : []), [isRoot, filter, allDocs]);
  const counts = useMemo(() => quickFilterCounts(allDocs, index.liveFolderIds), [allDocs, index]);
  const folderLabel = useCallback((d: DocSummary) => pathLabel(d.folderId, index.byId), [index]);

  const trash = useCallback(
    (items: Items) =>
      void trashItems(items).then((ok) => {
        if (ok) selection.exit();
      }),
    [selection],
  );
  useLibraryKeys(selection, trash);
  const fileDrag = useFileDropZone((files) => openImporter({ folderId: id, files }), canHover);

  const scopeDocs = isRoot ? allDocs.length : statsFor(index, id).totalDocs;
  const canOrganize = scopeDocs >= 2;
  const libraryEmpty = !allDocs.length && !allFolders.length;
  const folderEmpty = !!folder && !childFolders.length && !docs.length;
  const docById = useMemo(() => new Map(allDocs.map((d) => [d.id, d])), [allDocs]);
  const selectedDocs = useMemo(() => selection.items.docIds.flatMap((d) => docById.get(d) ?? []), [selection.items, docById]);
  const allFavorite = selectedDocs.length > 0 && selectedDocs.every((d) => d.favorite);
  const name = folder?.name ?? 'Library';

  const subtitle = folder
    ? folder.description || folderCountsLabel(statsFor(index, id))
    : libraryEmpty
      ? undefined
      : `${allDocs.length.toLocaleString('en-GB')} ${allDocs.length === 1 ? 'document' : 'documents'} in ${allFolders.length.toLocaleString('en-GB')} ${allFolders.length === 1 ? 'folder' : 'folders'}`;

  return (
    <Page className={cn(selection.mode && 'pb-40 lg:pb-32')}>
      <PageHeader
        title={folder ? <><TitleGlyph folder={folder} />{folder.name}</> : 'Library'}
        eyebrow={folder ? <Breadcrumbs ancestors={ancestors} dropContext={index} /> : undefined}
        back={folder ? paths.library(folder.parentId) : undefined}
        subtitle={subtitle}
        actions={!libraryEmpty && <LibraryActions folderId={id} folder={folder} selection={selection} canOrganize={canOrganize} />}
      >
        {isRoot && !libraryEmpty && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0" role="toolbar" aria-label="Filter documents">
            {QUICK_FILTERS.map((f) => (
              <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
                {f.id !== 'all' && counts[f.id] > 0 && (
                  <span className={cn('tabular text-[12px]', filter === f.id ? 'text-bg/70' : 'text-fg-faint')}>{counts[f.id].toLocaleString('en-GB')}</span>
                )}
              </Chip>
            ))}
          </div>
        )}
      </PageHeader>

      <div className="mt-6 sm:mt-8" onKeyDown={onGridKey}>
        {libraryEmpty ? (
          <EmptyLibrary />
        ) : (
          <>
            {recents.length >= 2 && !selection.mode && (
              <section className="mb-9" aria-label="Recently opened">
                <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
                  <History size={16} className="text-fg-subtle" aria-hidden />
                  Recently opened
                </h2>
                <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-0.5 pb-2 scrollbar-none sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:-mx-10 lg:scroll-px-10 lg:px-10">
                  {recents.map((d) => (
                    <DocCard key={d.id} doc={d} variant="compact" folderLabel={folderLabel(d)} className="w-[272px] shrink-0 snap-start" />
                  ))}
                </div>
              </section>
            )}

            {childFolders.length > 0 && (
              <Section title="Folders" count={childFolders.length}>
                <FolderCollection folders={childFolders} view={view} index={index} wiring={wiring} dropContext={index} />
              </Section>
            )}

            {docs.length > 0 && (
              <Section title={filter === 'all' ? 'Documents' : (QUICK_FILTERS.find((f) => f.id === filter)?.label ?? 'Documents')} count={docs.length}>
                <DocCollection
                  docs={docs}
                  view={view}
                  wiring={wiring}
                  folderLabel={filter === 'all' ? undefined : folderLabel}
                  resetKey={`${id}:${filter}:${sort}`}
                />
              </Section>
            )}

            {folderEmpty && folder && <EmptyFolder folder={folder} folderId={id} canDrop={canHover} />}
            {isRoot && filter !== 'all' && !docs.length && <EmptyFilter {...FILTER_EMPTY[filter]} />}
            {isRoot && filter === 'all' && !docs.length && !childFolders.length && (
              <EmptyFilter icon={Inbox} title="Nothing here" text="Start a research or import files to fill your library." />
            )}
          </>
        )}
      </div>

      <SelectionBar
        open={selection.mode}
        count={selection.count}
        docCount={selection.items.docIds.length}
        allFavorite={allFavorite}
        canOrganize={canOrganize}
        onClose={selection.exit}
        onMove={() => openMoveSheet(selection.items)}
        onFavorite={() => void setFavorite(selection.items.docIds, !allFavorite)}
        onTag={() => void addTag(selection.items.docIds)}
        onOrganize={() => {
          openOrganizer({ folderId: filter === 'all' ? id : ROOT_ID, ...selection.items });
          selection.exit();
        }}
        onTrash={() => trash(selection.items)}
      />
      <FileDropOverlay active={fileDrag} destination={name} />
    </Page>
  );
}

function LibrarySkeleton() {
  return (
    <Page>
      <div className="pt-safe" aria-busy="true" aria-label="Loading library">
        <div className="flex min-h-14 items-center justify-end gap-2 pt-3 lg:pt-6">
          <Skeleton className="h-9 w-24 rounded-[11px]" />
          <Skeleton className="h-9 w-9 rounded-[11px]" />
        </div>
        <Skeleton className="mt-1 h-11 w-48 rounded-xl" />
        <Skeleton className="mt-3 h-4 w-56 rounded-lg" />
        <div className="mt-6 flex gap-2">
          {['w-12', 'w-24', 'w-[72px]', 'w-[90px]'].map((w) => (
            <Skeleton key={w} className={cn('h-9 rounded-full', w)} />
          ))}
        </div>
        <Skeleton className="mt-10 h-4 w-20 rounded-md" />
        <div className={cn(FOLDER_GRID, 'mt-3')}>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[132px] rounded-[20px] sm:h-[148px]" />
          ))}
        </div>
        <Skeleton className="mt-10 h-4 w-24 rounded-md" />
        <div className={cn(DOC_GRID, 'mt-3')}>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[260px] rounded-[20px]" />
          ))}
        </div>
      </div>
    </Page>
  );
}

function FolderMissing() {
  return (
    <Page>
      <PageHeader title="Folder not found" back={paths.library()} />
      <div className="flex flex-col items-center px-6 py-16 text-center animate-fade-up">
        <div className="mb-5 grid size-16 place-items-center rounded-[22px] border border-line bg-surface text-fg-subtle shadow-card">
          <FolderX size={28} strokeWidth={1.8} aria-hidden />
        </div>
        <h2 className="text-[17px] font-semibold text-fg">This folder isn’t here any more</h2>
        <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-fg-muted">It may have been moved to the Bin, or the link is out of date.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => go(paths.library())}>
            Go to Library
          </Button>
          <Button variant="secondary" icon={Trash2} onClick={() => go(paths.trash)}>
            Open the Bin
          </Button>
        </div>
      </div>
    </Page>
  );
}
