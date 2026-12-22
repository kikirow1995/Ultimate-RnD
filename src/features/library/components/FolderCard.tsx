import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import { Link } from 'wouter';
import { Download, MoreHorizontal } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { FolderGlyph, folderColorVar } from '@/components/Brand';
import type { MenuItem } from '@/components/ui';
import { cn, formatNumber, timeAgo } from '@/lib/utils';
import type { Folder } from '@/types';
import { folderMenuItems } from '../actions';
import { openImporter } from '../sheets';
import { useCardInteractions, type SelectEvent } from '../hooks/useCardInteractions';
import { useCanDrag, useDragSource, useDropTarget } from '../hooks/useDragDrop';
import type { DragPayload, DropContext } from '../logic/dnd';
import type { FolderStats } from '../logic/tree';
import { LazyMenu } from './LazyMenu';
import { SelectCheck } from './SelectCheck';

export interface FolderCardProps {
  folder: Folder;
  stats: FolderStats;
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (selected: boolean, e?: SelectEvent) => void;
  hoverSelect?: boolean;
  /** Folder structure used to validate drops. */
  dropContext: DropContext | null;
  dragPayload?: () => DragPayload;
  menuItems?: () => MenuItem[];
  enterDelay?: number;
  className?: string;
  /** card: grid tile; row: dense list row. */
  variant?: 'card' | 'row';
}

export function folderCountsLabel(stats: Pick<FolderStats, 'totalDocs' | 'subfolderCount'>): string {
  const parts: string[] = [];
  if (stats.totalDocs) parts.push(`${formatNumber(stats.totalDocs)} ${stats.totalDocs === 1 ? 'document' : 'documents'}`);
  if (stats.subfolderCount) parts.push(`${formatNumber(stats.subfolderCount)} ${stats.subfolderCount === 1 ? 'folder' : 'folders'}`);
  return parts.join(' · ') || 'Empty';
}

function FolderCardImpl({
  folder,
  stats,
  selectable,
  selected = false,
  onSelectedChange,
  hoverSelect,
  dropContext,
  dragPayload,
  menuItems,
  enterDelay,
  className,
  variant = 'card',
}: FolderCardProps) {
  const canDrag = useCanDrag();
  const items = useCallback(() => (menuItems ? menuItems() : folderMenuItems(folder, { navigate: go })), [menuItems, folder]);
  const { menu, closeMenu, rootProps, linkProps, openMenuFromButton } = useCardInteractions({
    onSelectedChange,
    selectable,
    selected,
    menuItems: items,
  });
  const getPayload = useCallback(() => (dragPayload ? dragPayload() : { docIds: [], folderIds: [folder.id] }), [dragPayload, folder.id]);
  const look = useMemo(() => ({ title: folder.name, emoji: folder.emoji, kind: 'folder' as const }), [folder.name, folder.emoji]);
  const drag = useDragSource(getPayload, look, canDrag && !selectable);
  const drop = useDropTarget(folder.id, dropContext, { onFiles: (files) => openImporter({ folderId: folder.id, files }) });
  const tint = folderColorVar(folder.color);
  const over = drop.state;
  const accepting = over === 'ok' || over === 'files';
  const style: CSSProperties = {
    backgroundImage: `linear-gradient(155deg, color-mix(in oklab, ${tint} ${accepting ? 22 : 11}%, transparent) 0%, transparent 62%)`,
    ...(enterDelay ? { animationDelay: `${enterDelay}ms` } : {}),
  };

  const check = onSelectedChange && (selectable || hoverSelect) && (
    <SelectCheck
      checked={selected}
      onChange={(v, e) => onSelectedChange(v, e)}
      label={`Select ${folder.name}`}
      className={cn(variant === 'card' && 'm-1', !selectable && !selected && 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100')}
    />
  );
  const menuButton = !selectable && (
    <button
      type="button"
      data-card-control
      aria-label={`More actions for ${folder.name}`}
      aria-haspopup="menu"
      title="More"
      onClick={openMenuFromButton}
      className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:bg-surface-2 hover:text-fg"
    >
      <MoreHorizontal size={18} aria-hidden />
    </button>
  );
  const status =
    over === 'files' ? (
      <span className="inline-flex items-center gap-1 font-medium text-accent-ink">
        <Download size={12.5} aria-hidden /> Import here
      </span>
    ) : over === 'ok' ? (
      <span className="font-medium text-accent-ink">Move here</span>
    ) : null;
  const link = (cls: string) => (
    <Link
      href={paths.library(folder.id)}
      data-grid-item
      {...linkProps}
      className={cn('outline-none after:absolute after:inset-0 after:z-[1]', cls)}
    >
      {folder.name}
    </Link>
  );
  const focusRing =
    'has-[[data-grid-item]:focus-visible]:outline-2 has-[[data-grid-item]:focus-visible]:outline-offset-2 has-[[data-grid-item]:focus-visible]:outline-[var(--focus-ring)]';

  if (variant === 'row') {
    return (
      <div
        {...rootProps}
        {...drag.props}
        {...drop.props}
        style={enterDelay ? { animationDelay: `${enterDelay}ms` } : undefined}
        className={cn(
          'group/card relative flex min-h-[60px] items-center gap-3 rounded-2xl px-2.5 py-2 no-select touch-callout-none animate-fade-up transition-colors duration-150 sm:px-3',
          focusRing,
          selected ? 'bg-accent-soft' : 'hover:bg-surface-2/70',
          accepting && 'bg-accent-soft ring-2 ring-accent/70',
          over === 'invalid' && 'opacity-60',
          drag.dragging && 'opacity-45',
          className,
        )}
      >
        {check && (selectable || selected) && <div className="flex shrink-0 items-center">{check}</div>}
        <div className="relative shrink-0">
          <FolderGlyph color={folder.color} emoji={folder.emoji} size={44} className={cn('transition-transform', accepting && 'scale-110')} />
          {/* Outside selection mode the check floats over the glyph on hover instead of reserving a column. */}
          {check && !selectable && !selected && <div className="absolute -top-1.5 -left-1.5 hidden sm:block">{check}</div>}
        </div>
        <div className="min-w-0 flex-1">
          {link('block truncate text-[14.5px] font-semibold text-fg')}
          <p className="mt-0.5 truncate text-[12.5px] text-fg-subtle tabular">
            {status ?? `${folderCountsLabel(stats)} · ${timeAgo(stats.lastActivity || folder.updatedAt)}`}
          </p>
        </div>
        {menuButton}
        <LazyMenu menu={menu} onClose={closeMenu} title={folder.name} />
      </div>
    );
  }

  return (
    <div
      {...rootProps}
      {...drag.props}
      {...drop.props}
      style={style}
      className={cn(
        'group/card relative flex min-h-[132px] flex-col rounded-[20px] border bg-surface p-3.5 shadow-card no-select touch-callout-none animate-fade-up sm:min-h-[148px] sm:p-4',
        'transition-[transform,box-shadow,border-color,background-color] duration-200 ease-out',
        'hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_18px_40px_-24px_rgba(0,0,0,0.65)] light:hover:shadow-[0_16px_36px_-22px_rgba(24,20,12,0.28)]',
        focusRing,
        selected ? 'border-accent ring-1 ring-accent' : 'border-line',
        accepting && '-translate-y-0.5 border-accent ring-2 ring-accent/70',
        over === 'invalid' && 'border-danger/50 opacity-70',
        drag.dragging && 'opacity-45',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <FolderGlyph
          color={folder.color}
          emoji={folder.emoji}
          size={46}
          className={cn('-mt-0.5 -ml-0.5 transition-transform duration-200 ease-out', accepting && 'scale-110 -rotate-3')}
        />
        <div className="-mt-1 -mr-1.5 flex items-center gap-0.5">
          {check}
          {menuButton}
        </div>
      </div>
      <div className="mt-auto pt-3">
        {link('line-clamp-2 text-[15px] leading-snug font-semibold tracking-[-0.01em] text-fg after:rounded-[20px]')}
        {status ? (
          <p className="mt-1 truncate text-[12.5px] text-fg-subtle tabular">{status}</p>
        ) : (
          // One line: the time drops out whole when the counts leave no room for it (no "just n…").
          <p className="mt-1 flex h-[18px] flex-wrap overflow-hidden text-[12.5px] leading-[18px] text-fg-subtle tabular">
            <span className="max-w-full truncate">{folderCountsLabel(stats)}</span>
            <span className="hidden whitespace-pre min-[400px]:inline"> · {timeAgo(stats.lastActivity || folder.updatedAt)}</span>
          </p>
        )}
      </div>
      <LazyMenu menu={menu} onClose={closeMenu} title={folder.name} />
    </div>
  );
}

export const FolderCard = memo(FolderCardImpl);
