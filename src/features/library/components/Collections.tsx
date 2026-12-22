/**
 * Grids and lists of library items, rendered progressively (thousands of documents stay
 * smooth) and wired for selection, dragging and keyboard navigation.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { DocSummary, Folder } from '@/types';
import { DocCard } from '../DocCard';
import type { SelectEvent } from '../hooks/useCardInteractions';
import { useProgressive } from '../hooks/useProgressive';
import type { DragPayload, DropContext } from '../logic/dnd';
import { docKey, folderKey } from '../logic/selection';
import { statsFor, type LibraryIndex } from '../logic/tree';
import { FolderCard } from './FolderCard';

/** Per-item selection wiring (stable functions per key; see useItemHandlers). */
export interface ItemWiring {
  mode: boolean;
  isSelected: (key: string) => boolean;
  onSelect: (key: string) => (selected: boolean, e?: SelectEvent) => void;
  dragPayload: (key: string) => () => DragPayload;
  hoverSelect: boolean;
}

const stagger = (i: number) => Math.min(i, 12) * 22;
/** Documents rendered at first, and added each time the end of the list nears the viewport. */
const DOC_STEP = 36;

export const DOC_GRID = 'grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 sm:gap-4 md:grid-cols-[repeat(auto-fill,minmax(236px,1fr))]';
export const FOLDER_GRID = 'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-[repeat(auto-fill,minmax(188px,1fr))]';
const LIST = 'flex flex-col gap-0.5 rounded-[22px] border border-line bg-surface/70 p-1.5 shadow-card';

export function DocCollection({
  docs,
  view,
  wiring,
  folderLabel,
  resetKey,
  className,
}: {
  docs: DocSummary[];
  view: 'grid' | 'list';
  wiring?: ItemWiring;
  folderLabel?: (doc: DocSummary) => string | undefined;
  resetKey?: unknown;
  className?: string;
}) {
  const { visible, hasMore, sentinel } = useProgressive(docs, DOC_STEP, resetKey);
  return (
    <>
      <div className={cn(view === 'list' ? LIST : DOC_GRID, className)}>
        {visible.map((d, i) => {
          const key = docKey(d.id);
          return (
            <div key={d.id} data-item-key={key} className="contents">
              <DocCard
                doc={d}
                variant={view}
                folderLabel={folderLabel?.(d)}
                selectable={wiring?.mode}
                selected={wiring?.isSelected(key)}
                onSelectedChange={wiring?.onSelect(key)}
                hoverSelect={wiring?.hoverSelect}
                dragPayload={wiring?.dragPayload(key)}
                // Later pages fade in straight away: a fast scroll shouldn't wait on the stagger.
                enterDelay={i < DOC_STEP ? stagger(i) : 0}
              />
            </div>
          );
        })}
      </div>
      {hasMore && <div ref={sentinel} className="h-24" aria-hidden />}
    </>
  );
}

export function FolderCollection({
  folders,
  view,
  index,
  wiring,
  dropContext,
}: {
  folders: Folder[];
  view: 'grid' | 'list';
  index: LibraryIndex;
  wiring?: ItemWiring;
  dropContext: DropContext | null;
}) {
  return (
    <div className={view === 'list' ? LIST : FOLDER_GRID}>
      {folders.map((f, i) => {
        const key = folderKey(f.id);
        return (
          <div key={f.id} data-item-key={key} className="contents">
            <FolderCard
              folder={f}
              stats={statsFor(index, f.id)}
              variant={view === 'list' ? 'row' : 'card'}
              selectable={wiring?.mode}
              selected={wiring?.isSelected(key)}
              onSelectedChange={wiring?.onSelect(key)}
              hoverSelect={wiring?.hoverSelect}
              dragPayload={wiring?.dragPayload(key)}
              dropContext={dropContext}
              enterDelay={stagger(i)}
            />
          </div>
        );
      })}
    </div>
  );
}

export function Section({ title, count, action, children, className }: { title: string; count?: number; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mt-8 first:mt-0', className)} aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-baseline gap-2 text-[15px] font-semibold tracking-tight text-fg">
          {title}
          {count != null && <span className="text-[13px] font-medium text-fg-faint tabular">{count.toLocaleString('en-GB')}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
