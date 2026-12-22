import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import { Link } from 'wouter';
import { AlertCircle, Clock3, FileDown, Link2, MoreHorizontal, NotebookPen, Pin, Star } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { DocCover } from '@/components/Brand';
import type { MenuItem } from '@/components/ui';
import { cn, PATH_SEPARATOR, timeAgo } from '@/lib/utils';
import type { DocSummary } from '@/types';
import { docMenuItems } from './actions';
import { setFavorite } from './ops';
import { LazyMenu } from './components/LazyMenu';
import { SelectCheck } from './components/SelectCheck';
import { useCardInteractions, type SelectEvent } from './hooks/useCardInteractions';
import { useCanDrag, useDragSource } from './hooks/useDragDrop';
import type { DragPayload } from './logic/dnd';

export interface DocCardProps {
  doc: DocSummary;
  /** grid: cover card; list: dense row; compact: small horizontal card (home rails, search). */
  variant?: 'grid' | 'list' | 'compact';
  /** Show the folder path (e.g. in search results and favourites). */
  folderLabel?: string;
  /** Multi-select mode: a click toggles selection instead of opening. */
  selectable?: boolean;
  selected?: boolean;
  /** Enables selection (⇧/⌘-click, long-press on touch, the checkbox). Receives the triggering event. */
  onSelectedChange?: (selected: boolean, e?: SelectEvent) => void;
  className?: string;
  /** Desktop: reveal a checkbox on hover that starts multi-select (needs onSelectedChange). */
  hoverSelect?: boolean;
  /** Menu for right-click / long-press / "…" (default: docMenuItems). */
  menuItems?: () => MenuItem[];
  /** What dragging the card carries (default: this document). null disables dragging. */
  dragPayload?: (() => DragPayload) | null;
  /** Stagger for the entrance animation, in ms. */
  enterDelay?: number;
}

function meta(doc: DocSummary): string[] {
  const out = [timeAgo(doc.updatedAt)];
  if (doc.wordCount) out.push(`${doc.readingMinutes ?? 1} min read`);
  if (doc.sourceCount) out.push(`${doc.sourceCount} ${doc.sourceCount === 1 ? 'source' : 'sources'}`);
  return out;
}

/** Grid footer facts: when, how long and how many sources. Icons keep them short enough to fit. */
function GridMeta({ doc, brief }: { doc: DocSummary; brief: boolean }) {
  const minutes = doc.readingMinutes ?? 1;
  const sources = doc.sourceCount;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">{timeAgo(doc.updatedAt)}</span>
      {!brief && doc.wordCount ? (
        <span className="inline-flex shrink-0 items-center gap-1" title={`${minutes} min read`}>
          <Clock3 size={12} aria-hidden />
          {minutes} min<span className="sr-only"> read</span>
        </span>
      ) : null}
      {!brief && sources ? (
        <span className="inline-flex shrink-0 items-center gap-1" title={`${sources} ${sources === 1 ? 'source' : 'sources'}`}>
          <Link2 size={12} aria-hidden />
          {sources}
          <span className="sr-only">{sources === 1 ? ' source' : ' sources'}</span>
        </span>
      ) : null}
    </span>
  );
}

function StatusBadge({ doc, className }: { doc: DocSummary; className?: string }) {
  if (doc.status === 'generating')
    return (
      <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full bg-black/45 px-2.5 text-[11.5px] font-semibold text-white backdrop-blur-md', className)}>
        <span className="size-1.5 animate-breathe rounded-full bg-[var(--accent)]" aria-hidden />
        Writing…
      </span>
    );
  if (doc.status === 'error')
    return (
      <span className={cn('inline-flex h-6 items-center gap-1 rounded-full bg-black/45 px-2.5 text-[11.5px] font-semibold text-[#ff8a8a] backdrop-blur-md', className)}>
        <AlertCircle size={12} strokeWidth={2.4} aria-hidden />
        Failed
      </span>
    );
  return null;
}

function KindIcon({ doc }: { doc: DocSummary }) {
  if (doc.kind === 'note') return <NotebookPen size={12.5} className="shrink-0 text-fg-faint" aria-label="Note" />;
  if (doc.kind === 'imported') return <FileDown size={12.5} className="shrink-0 text-fg-faint" aria-label="Imported" />;
  return null;
}

function ProgressHairline({ value, className }: { value: number; className?: string }) {
  if (!(value > 0)) return null;
  return (
    <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-black/25', className)} aria-hidden>
      <div className="h-full rounded-r-full bg-accent-gradient" style={{ width: `${Math.min(100, Math.max(4, value * 100))}%` }} />
    </div>
  );
}

function StarButton({ doc, overlay, className }: { doc: DocSummary; overlay?: boolean; className?: string }) {
  return (
    <button
      type="button"
      data-card-control
      aria-pressed={!!doc.favorite}
      aria-label={doc.favorite ? 'Remove from Favourites' : 'Add to Favourites'}
      title={doc.favorite ? 'Remove from Favourites' : 'Add to Favourites'}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void setFavorite([doc.id], !doc.favorite);
      }}
      className={cn(
        'relative z-10 grid shrink-0 place-items-center rounded-full transition-[opacity,background,transform] duration-150 active:scale-90',
        'before:absolute before:-inset-1.5 before:content-[""] focus-visible:opacity-100',
        overlay ? 'size-8 bg-black/30 text-white backdrop-blur-md hover:bg-black/45' : 'size-8 text-fg-subtle hover:bg-surface-2 hover:text-fg',
        !doc.favorite && 'opacity-0 group-hover/card:opacity-100',
        className,
      )}
    >
      <Star
        size={overlay ? 16 : 17}
        strokeWidth={2.1}
        className={cn(doc.favorite && 'fill-[#ffc542] text-[#ffc542]')}
        aria-hidden
      />
    </button>
  );
}

function MenuButton({ onClick, className, label }: { onClick: (e: React.MouseEvent<HTMLElement>) => void; className?: string; label: string }) {
  return (
    <button
      type="button"
      data-card-control
      aria-label={label}
      aria-haspopup="menu"
      title="More"
      onClick={onClick}
      className={cn(
        'relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg',
        'before:absolute before:-inset-1.5 before:content-[""]',
        className,
      )}
    >
      <MoreHorizontal size={18} aria-hidden />
    </button>
  );
}

/** A document tile with cover art, title, summary snippet, tags and a context menu. */
function DocCardImpl({
  doc,
  variant = 'grid',
  folderLabel,
  selectable,
  selected = false,
  onSelectedChange,
  className,
  hoverSelect,
  menuItems,
  dragPayload,
  enterDelay,
}: DocCardProps) {
  const canDrag = useCanDrag();
  const items = useCallback(() => (menuItems ? menuItems() : docMenuItems(doc, { navigate: go })), [menuItems, doc]);
  const { menu, closeMenu, rootProps, linkProps, openMenuFromButton } = useCardInteractions({
    onSelectedChange,
    selectable,
    selected,
    menuItems: items,
  });
  const getPayload = useCallback(
    () => (dragPayload ? dragPayload() : { docIds: [doc.id], folderIds: [], docFolderIds: [doc.folderId] }),
    [dragPayload, doc.id, doc.folderId],
  );
  const look = useMemo(() => ({ title: doc.title, emoji: doc.emoji, kind: 'doc' as const }), [doc.title, doc.emoji]);
  const drag = useDragSource(getPayload, look, canDrag && dragPayload !== null && !selectable);

  const showCheck = !!onSelectedChange && (selectable || hoverSelect);
  const check = showCheck && (
    <SelectCheck
      checked={selected}
      onChange={(v, e) => onSelectedChange?.(v, e)}
      label={`Select ${doc.title}`}
      tone={variant === 'grid' ? 'overlay' : 'plain'}
      className={cn(!selectable && !selected && 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100')}
    />
  );
  const href = paths.doc(doc.id);
  const style: CSSProperties | undefined = enterDelay ? { animationDelay: `${enterDelay}ms` } : undefined;
  const titleLink = (cls: string) => (
    <Link
      href={href}
      data-grid-item
      {...linkProps}
      className={cn('outline-none after:absolute after:inset-0 after:z-[1] after:content-[""]', cls)}
    >
      {doc.title}
    </Link>
  );
  const root = cn(
    'group/card relative no-select touch-callout-none animate-fade-up',
    'has-[[data-grid-item]:focus-visible]:outline-2 has-[[data-grid-item]:focus-visible]:outline-offset-2 has-[[data-grid-item]:focus-visible]:outline-[var(--focus-ring)]',
    drag.dragging && 'opacity-45',
  );
  const menuEl = <LazyMenu menu={menu} onClose={closeMenu} title={doc.title} />;

  if (variant === 'list') {
    return (
      <div
        {...rootProps}
        {...drag.props}
        style={style}
        className={cn(
          root,
          'flex min-h-[60px] items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors duration-150 sm:px-3',
          selected ? 'bg-accent-soft' : 'hover:bg-surface-2/70',
          className,
        )}
      >
        {showCheck && (selectable || selected) && <div className="flex shrink-0 items-center">{check}</div>}
        <div className="relative shrink-0">
          <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="thumb" className="size-11 rounded-[13px] ring-1 ring-black/5" />
          {/* Outside selection mode the check floats over the thumbnail on hover instead of reserving a column. */}
          {showCheck && !selectable && !selected && <div className="absolute -top-1.5 -left-1.5 hidden sm:block">{check}</div>}
          {doc.pinned && (
            <span className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full border-2 border-bg bg-surface-3 text-fg-muted">
              <Pin size={9} strokeWidth={2.6} aria-label="Pinned" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {titleLink('min-w-0 truncate text-[14.5px] font-semibold tracking-[-0.005em] text-fg')}
            {doc.status === 'generating' && <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-accent" aria-label="Writing" />}
            {doc.status === 'error' && <AlertCircle size={14} className="shrink-0 text-danger" aria-label="Failed" />}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-fg-subtle">
            <KindIcon doc={doc} />
            <span className="truncate">{[folderLabel, ...meta(doc).slice(0, 2)].filter(Boolean).join(' · ')}</span>
          </div>
          {doc.readProgress ? (
            <div className="mt-1.5 h-[3px] w-20 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className="h-full bg-accent-gradient" style={{ width: `${Math.max(6, Math.min(100, doc.readProgress * 100))}%` }} />
            </div>
          ) : null}
        </div>
        {doc.tags.length > 0 && (
          <div className="hidden max-w-[34%] shrink items-center gap-1.5 overflow-hidden md:flex">
            {doc.tags.slice(0, 2).map((t) => (
              <TagChip key={t} tag={t} inert={selectable} />
            ))}
          </div>
        )}
        <StarButton doc={doc} className="hidden sm:grid" />
        {!selectable && <MenuButton onClick={openMenuFromButton} label={`More actions for ${doc.title}`} />}
        {menuEl}
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        {...rootProps}
        {...drag.props}
        style={style}
        className={cn(
          root,
          'flex items-center gap-3 overflow-hidden rounded-[18px] border bg-surface p-2.5 pr-3.5 shadow-card transition-[border-color,transform,box-shadow] duration-200',
          'hover:-translate-y-px hover:border-line-strong',
          selected ? 'border-accent' : 'border-line',
          className,
        )}
      >
        <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="thumb" className="size-12 shrink-0 rounded-[13px]" />
        <div className="min-w-0 flex-1">
          {titleLink('line-clamp-2 text-[14px] leading-snug font-semibold text-fg')}
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-fg-subtle">
            {doc.favorite && <Star size={11} className="shrink-0 fill-[#ffc542] text-[#ffc542]" aria-label="Favourite" />}
            <span className="truncate">{folderLabel ?? meta(doc).slice(0, 2).join(' · ')}</span>
          </div>
        </div>
        {showCheck && check}
        <ProgressHairline value={doc.readProgress ?? 0} className="bg-transparent" />
        {menuEl}
      </div>
    );
  }

  return (
    <div
      {...rootProps}
      {...drag.props}
      style={style}
      className={cn(
        root,
        'flex flex-col overflow-hidden rounded-[20px] border bg-surface shadow-card transition-[transform,box-shadow,border-color] duration-200 ease-out',
        'hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_18px_40px_-24px_rgba(0,0,0,0.65)] light:hover:shadow-[0_16px_36px_-22px_rgba(24,20,12,0.28)]',
        selected ? 'border-accent ring-1 ring-accent' : 'border-line',
        className,
      )}
    >
      <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="card" className="h-[92px] shrink-0 sm:h-[108px]">
        <ProgressHairline value={doc.readProgress ?? 0} />
      </DocCover>
      {/* Controls float over the cover, above the stretched link. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-[92px] flex-col justify-between p-2.5 sm:h-[108px]">
        <div className="flex items-start justify-between">
          <div className="pointer-events-auto flex items-center gap-1.5">
            {check}
            {doc.pinned && !(showCheck && (selectable || selected)) && (
              <span
                className={cn(
                  'pointer-events-none grid size-7 place-items-center rounded-full bg-black/30 text-white backdrop-blur-md',
                  showCheck && 'group-hover/card:hidden',
                )}
                title="Pinned"
              >
                <Pin size={13} strokeWidth={2.4} aria-label="Pinned" />
              </span>
            )}
          </div>
          <div className="pointer-events-auto">{!selectable && <StarButton doc={doc} overlay />}</div>
        </div>
        <div className="flex items-end">
          <StatusBadge doc={doc} />
        </div>
      </div>
      <div className="flex flex-1 flex-col px-4 pt-3 pb-3">
        <h3 className="line-clamp-2 font-display text-[18px] leading-[1.25] font-medium tracking-[-0.01em] text-balance text-fg">
          {titleLink('')}
        </h3>
        {doc.summary ? (
          <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-[1.5] text-fg-muted">{doc.summary}</p>
        ) : doc.subtitle ? (
          <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-[1.5] text-fg-muted">{doc.subtitle}</p>
        ) : null}
        {doc.tags.length > 0 && (
          <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
            {doc.tags.slice(0, 2).map((t) => (
              <TagChip key={t} tag={t} inert={selectable} />
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center gap-2 pt-3">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-fg-subtle tabular">
            <KindIcon doc={doc} />
            {folderLabel && (
              // Cards are narrow: name the folder itself and keep the full path for the tooltip.
              <span className="max-w-[55%] shrink-0 truncate text-fg-muted" title={folderLabel}>
                {folderLabel.split(PATH_SEPARATOR).pop()}
              </span>
            )}
            <GridMeta doc={doc} brief={!!folderLabel} />
          </div>
          {!selectable && <MenuButton onClick={openMenuFromButton} label={`More actions for ${doc.title}`} className="-mr-1.5 -mb-1" />}
        </div>
      </div>
      {menuEl}
    </div>
  );
}

function TagChip({ tag, inert }: { tag: string; inert?: boolean }) {
  return (
    <Link
      href={paths.tag(tag)}
      data-card-control
      tabIndex={inert ? -1 : undefined}
      className={cn(
        'relative z-10 inline-flex h-6 max-w-[140px] items-center rounded-full bg-surface-2 px-2 text-[11.5px] font-medium text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg',
        inert && 'pointer-events-none',
      )}
    >
      <span className="truncate">#{tag}</span>
    </Link>
  );
}

const sameDoc = (a: DocSummary, b: DocSummary) =>
  a === b ||
  (a.id === b.id &&
    a.title === b.title &&
    a.emoji === b.emoji &&
    a.hue === b.hue &&
    a.summary === b.summary &&
    a.subtitle === b.subtitle &&
    a.status === b.status &&
    a.kind === b.kind &&
    a.favorite === b.favorite &&
    a.pinned === b.pinned &&
    a.folderId === b.folderId &&
    a.updatedAt === b.updatedAt &&
    a.readProgress === b.readProgress &&
    a.readingMinutes === b.readingMinutes &&
    a.sourceCount === b.sourceCount &&
    a.tags.join('\u0000') === b.tags.join('\u0000') &&
    !a.wordCount === !b.wordCount);

/** Memoised: library pages render hundreds of cards and Dexie returns fresh objects on every change. */
export const DocCard = memo(DocCardImpl, (prev, next) => {
  for (const key of Object.keys(next) as (keyof DocCardProps)[]) {
    if (key === 'doc') continue;
    if (prev[key] !== next[key]) return false;
  }
  return Object.keys(prev).length === Object.keys(next).length && sameDoc(prev.doc, next.doc);
});
