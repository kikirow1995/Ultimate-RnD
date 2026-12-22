/** Expandable folder tree for the desktop sidebar (drop target for drag and drop). */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { ChevronRight, CornerLeftUp, FolderPlus, MoreHorizontal } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { go, paths } from '@/app/paths';
import { FolderGlyph } from '@/components/Brand';
import { db } from '@/db/db';
import { cn } from '@/lib/utils';
import { ROOT_ID, type Folder, type ID } from '@/types';
import { folderMenuItems } from './actions';
import { LazyMenu } from './components/LazyMenu';
import { useCardInteractions } from './hooks/useCardInteractions';
import { useCanDrag, useDragSource, useDropTarget } from './hooks/useDragDrop';
import { useExpanded } from './hooks/useExpanded';
import { useDirectDocCounts, useFolderIndex } from './hooks/useLibraryData';
import { getCurrentDrag, type DropContext } from './logic/dnd';
import { ancestorIds, subtreeTotals, treeIndent, visibleTreeRows, type TreeRow } from './logic/tree';
import { openFolderEditor, openImporter } from './sheets';

const STORAGE_KEY = 'urnd-sidebar-folders-open';
const INDENT = 14;
const COLLAPSED_MAX = 9;

/** The folder the current screen is in: the open folder, or the folder of the open document. */
function useActiveFolder(): { id: ID | null; viaDoc: boolean } {
  const [location] = useLocation();
  const folderMatch = /^\/library\/([^/]+)/.exec(location);
  const docId = /^\/doc\/([^/]+)/.exec(location)?.[1];
  const docFolder = useLiveQuery(async () => (docId ? ((await db.docList.get(decodeURIComponent(docId)))?.folderId ?? null) : null), [docId]);
  if (folderMatch) return { id: decodeURIComponent(folderMatch[1]), viaDoc: false };
  if (docId && docFolder && docFolder !== ROOT_ID) return { id: docFolder, viaDoc: true };
  return { id: null, viaDoc: false };
}

/** True while library items (not files) are being dragged anywhere on the page. */
function useItemDragActive(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const start = () => setActive(!!getCurrentDrag());
    const end = () => setActive(false);
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, []);
  return active;
}

export function SidebarFolderTree({ collapsed }: { collapsed?: boolean }) {
  const index = useFolderIndex();
  const direct = useDirectDocCounts();
  const totals = useMemo(() => (index && direct ? subtreeTotals(index.children, direct) : null), [index, direct]);
  const active = useActiveFolder();
  const { expanded, toggle, expandAll } = useExpanded(STORAGE_KEY);
  const dragging = useItemDragActive();
  const ctx = useMemo<DropContext | null>(() => (index ? { byId: index.byId, children: index.children } : null), [index]);

  // Reveal the active folder once each time it changes (the user may collapse it again).
  const revealed = useRef<ID | null>(null);
  useEffect(() => {
    if (!index || !active.id || revealed.current === active.id) return;
    revealed.current = active.id;
    expandAll(ancestorIds(active.id, index.byId));
  }, [index, active.id, expandAll]);

  const rows = useMemo(() => (index ? visibleTreeRows(index, expanded) : []), [index, expanded]);

  if (!index) {
    return (
      <div className="flex flex-col gap-1.5 px-1 pt-1" aria-hidden>
        {[70, 54, 62].map((w) => (
          <div key={w} className="flex h-8 items-center gap-2 px-2">
            <div className="skeleton size-5 rounded-md" />
            <div className="skeleton h-3 rounded" style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
    );
  }

  if (collapsed) return <CollapsedTree folders={index.children.get(ROOT_ID) ?? []} activeId={active.id} ctx={ctx} />;

  if (!rows.length) {
    return (
      <button
        type="button"
        onClick={() => void openFolderEditor({ parentId: ROOT_ID })}
        className="mt-1 flex w-full items-center gap-2.5 rounded-[12px] border border-dashed border-line-strong px-3 py-3 text-left text-[13px] text-fg-subtle transition-colors hover:border-accent/50 hover:text-fg"
      >
        <FolderPlus size={17} className="shrink-0" aria-hidden />
        <span>Folders you create show up here.</span>
      </button>
    );
  }

  return (
    <Tree
      rows={rows}
      totals={totals}
      activeId={active.id}
      viaDoc={active.viaDoc}
      ctx={ctx}
      toggle={toggle}
      showTopLevelTarget={dragging}
    />
  );
}

function Tree({
  rows,
  totals,
  activeId,
  viaDoc,
  ctx,
  toggle,
  showTopLevelTarget,
}: {
  rows: TreeRow[];
  totals: Map<ID, number> | null;
  activeId: ID | null;
  viaDoc: boolean;
  ctx: DropContext | null;
  toggle: (id: ID, open?: boolean) => void;
  showTopLevelTarget: boolean;
}) {
  const reduce = useReducedMotionConfig();
  const [focusId, setFocusId] = useState<ID | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const tabbable = rows.some((r) => r.folder.id === focusId) ? focusId : (rows.find((r) => r.folder.id === activeId)?.folder.id ?? rows[0]?.folder.id);

  const focusRow = (id: ID) => {
    setFocusId(id);
    container.current?.querySelector<HTMLElement>(`[data-tree-link="${CSS.escape(id)}"]`)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const i = rows.findIndex((r) => r.folder.id === (document.activeElement as HTMLElement | null)?.dataset.treeLink);
    if (i < 0) return;
    const row = rows[i];
    let next: ID | undefined;
    if (e.key === 'ArrowDown') next = rows[i + 1]?.folder.id;
    else if (e.key === 'ArrowUp') next = rows[i - 1]?.folder.id;
    else if (e.key === 'Home') next = rows[0]?.folder.id;
    else if (e.key === 'End') next = rows[rows.length - 1]?.folder.id;
    else if (e.key === 'ArrowRight') {
      if (row.hasChildren && !row.expanded) toggle(row.folder.id, true);
      else if (row.expanded) next = rows[i + 1]?.folder.id;
    } else if (e.key === 'ArrowLeft') {
      if (row.expanded) toggle(row.folder.id, false);
      else next = rows.slice(0, i).reverse().find((r) => r.depth === row.depth - 1)?.folder.id;
    } else return;
    e.preventDefault();
    if (next) focusRow(next);
  };

  return (
    <div ref={container} role="tree" aria-label="Folders" onKeyDown={onKeyDown} className="flex flex-col">
      <AnimatePresence initial={false}>
        {showTopLevelTarget && (
          <motion.div
            key="__top"
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <TopLevelTarget ctx={ctx} />
          </motion.div>
        )}
        {rows.map((r) => (
          <motion.div
            key={r.folder.id}
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <TreeItem
              row={r}
              count={totals?.get(r.folder.id) ?? 0}
              active={r.folder.id === activeId}
              viaDoc={viaDoc}
              ctx={ctx}
              toggle={toggle}
              tabbable={r.folder.id === tabbable}
              onFocusRow={setFocusId}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

const TreeItem = memo(function TreeItem({
  row,
  count,
  active,
  viaDoc,
  ctx,
  toggle,
  tabbable,
  onFocusRow,
}: {
  row: TreeRow;
  count: number;
  active: boolean;
  viaDoc: boolean;
  ctx: DropContext | null;
  toggle: (id: ID, open?: boolean) => void;
  tabbable: boolean;
  onFocusRow: (id: ID) => void;
}) {
  const { folder, depth, hasChildren, expanded } = row;
  const canDrag = useCanDrag();
  const items = useCallback(() => folderMenuItems(folder, { navigate: go }), [folder]);
  const { menu, closeMenu, rootProps, openMenuFromButton } = useCardInteractions({ menuItems: items });
  const getPayload = useCallback(() => ({ docIds: [], folderIds: [folder.id] }), [folder.id]);
  const look = useMemo(() => ({ title: folder.name, emoji: folder.emoji, kind: 'folder' as const }), [folder.name, folder.emoji]);
  const drag = useDragSource(getPayload, look, canDrag);
  const drop = useDropTarget(folder.id, ctx, {
    onFiles: (files) => openImporter({ folderId: folder.id, files }),
    // Spring-loaded: hovering a closed folder while dragging opens it.
    onHold: () => hasChildren && !expanded && toggle(folder.id, true),
  });
  const accepting = drop.state === 'ok' || drop.state === 'files';

  return (
    <div role="none">
      <div
        {...rootProps}
        {...drag.props}
        {...drop.props}
        className={cn(
          'group/row relative flex h-9 items-center rounded-[10px] text-[14px] transition-colors duration-150',
          active && !viaDoc ? 'bg-surface-2 font-medium text-fg' : active ? 'bg-surface-2/55 text-fg' : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
          accepting && 'bg-accent-soft text-fg ring-1 ring-accent/60',
          drop.state === 'invalid' && 'opacity-50',
          drag.dragging && 'opacity-45',
        )}
        style={{ paddingLeft: 2 + treeIndent(depth, INDENT) }}
      >
        {active && !viaDoc && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-accent" aria-hidden />}
        <button
          type="button"
          tabIndex={-1}
          data-card-control
          aria-label={expanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
          onClick={() => toggle(folder.id)}
          className={cn('grid size-6 shrink-0 place-items-center rounded-md text-fg-faint transition-colors hover:bg-surface-3 hover:text-fg', !hasChildren && 'invisible')}
        >
          <ChevronRight size={14} strokeWidth={2.2} className={cn('transition-transform duration-200', expanded && 'rotate-90')} aria-hidden />
        </button>
        <Link
          href={paths.library(folder.id)}
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={hasChildren ? expanded : undefined}
          aria-selected={active}
          data-tree-link={folder.id}
          draggable={false}
          tabIndex={tabbable ? 0 : -1}
          onFocus={() => onFocusRow(folder.id)}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-[10px] pr-1.5 pl-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <FolderGlyph color={folder.color} emoji={folder.emoji} size={22} className={cn('transition-transform duration-200', accepting && 'scale-115 -rotate-6')} />
          <span className="min-w-0 flex-1 truncate">{folder.name}</span>
          {count > 0 && <span className="text-[11.5px] font-normal text-fg-faint tabular group-hover/row:hidden">{count.toLocaleString('en-GB')}</span>}
        </Link>
        <button
          type="button"
          data-card-control
          tabIndex={-1}
          aria-label={`More actions for ${folder.name}`}
          onClick={openMenuFromButton}
          className="mr-1 hidden size-6 shrink-0 place-items-center rounded-md text-fg-subtle transition-colors group-hover/row:grid hover:bg-surface-3 hover:text-fg"
        >
          <MoreHorizontal size={15} aria-hidden />
        </button>
      </div>
      <LazyMenu menu={menu} onClose={closeMenu} title={folder.name} />
    </div>
  );
});

function TopLevelTarget({ ctx }: { ctx: DropContext | null }) {
  const drop = useDropTarget(ROOT_ID, ctx);
  const accepting = drop.state === 'ok';
  return (
    <div
      {...drop.props}
      className={cn(
        'mb-1 flex h-9 items-center gap-2 rounded-[10px] border border-dashed px-2.5 text-[13px] transition-colors',
        accepting ? 'border-accent bg-accent-soft text-fg' : 'border-line-strong text-fg-subtle',
        drop.state === 'same' && 'opacity-50',
      )}
    >
      <CornerLeftUp size={15} aria-hidden />
      Move to the top level
    </div>
  );
}

/** Collapsed sidebar: top-level folders as icons (with tooltips), still drop targets. */
function CollapsedTree({ folders, activeId, ctx }: { folders: Folder[]; activeId: ID | null; ctx: DropContext | null }) {
  const shown = folders.slice(0, COLLAPSED_MAX);
  return (
    <div className="flex flex-col items-center gap-1 pt-1" aria-label="Folders">
      {shown.map((f) => (
        <CollapsedItem key={f.id} folder={f} active={f.id === activeId} ctx={ctx} />
      ))}
      {folders.length > COLLAPSED_MAX && (
        <Link
          href={paths.library()}
          title={`${folders.length - COLLAPSED_MAX} more folders`}
          className="grid h-9 w-full place-items-center rounded-[10px] text-[12px] font-semibold text-fg-subtle hover:bg-surface-2/60 hover:text-fg"
        >
          +{folders.length - COLLAPSED_MAX}
        </Link>
      )}
    </div>
  );
}

function CollapsedItem({ folder, active, ctx }: { folder: Folder; active: boolean; ctx: DropContext | null }) {
  const drop = useDropTarget(folder.id, ctx, { onFiles: (files) => openImporter({ folderId: folder.id, files }) });
  const accepting = drop.state === 'ok' || drop.state === 'files';
  return (
    <Link
      href={paths.library(folder.id)}
      title={folder.name}
      aria-label={folder.name}
      aria-current={active ? 'page' : undefined}
      {...drop.props}
      className={cn(
        'relative grid h-10 w-full place-items-center rounded-[10px] transition-colors',
        active ? 'bg-surface-2' : 'hover:bg-surface-2/60',
        accepting && 'bg-accent-soft ring-1 ring-accent/60',
      )}
    >
      {active && <span className="absolute top-2.5 bottom-2.5 -left-2 w-[3px] rounded-r-full bg-accent" aria-hidden />}
      <FolderGlyph color={folder.color} emoji={folder.emoji} size={26} />
    </Link>
  );
}
