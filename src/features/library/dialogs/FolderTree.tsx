/**
 * Folder tree picker used by the move sheet: searchable, expandable, keyboard friendly,
 * with disabled rows for invalid destinations and an inline "new folder" row.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronRight, CornerDownLeft, LibraryBig } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { cn } from '@/lib/utils';
import { ROOT_ID, type ID } from '@/types';
import { treeIndent, type TreeRow } from '../logic/tree';

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[4px] bg-accent-soft px-0.5 text-accent-ink">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export interface PickerRowState {
  disabled: boolean;
  current: boolean;
  count?: number;
}

interface Props {
  rows: TreeRow[];
  query: string;
  selected: ID | null;
  onSelect: (id: ID) => void;
  onToggle: (id: ID) => void;
  rowState: (id: ID) => PickerRowState;
  /** Show the inline "new folder" input under this parent (ROOT_ID = top level). */
  creatingIn: ID | null;
  onCreate: (name: string) => void;
  onCancelCreate: () => void;
  /** Label for the top-level row. */
  rootLabel?: ReactNode;
}

const INDENT = 18;

function NewFolderRow({ depth, onCreate, onCancel }: { depth: number; onCreate: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <form
      className="flex h-12 items-center gap-2 pr-2"
      style={{ paddingLeft: 10 + treeIndent(depth, INDENT) + 22 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onCreate(name.trim());
      }}
    >
      <FolderGlyph color="blue" size={24} />
      <input
        ref={ref}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        onBlur={() => !name.trim() && onCancel()}
        placeholder="Folder name"
        aria-label="New folder name"
        maxLength={80}
        className="h-9 min-w-0 flex-1 rounded-[10px] border border-accent/60 bg-surface-2 px-3 text-[15px] text-fg outline-none placeholder:text-fg-faint focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_18%,transparent)]"
      />
      <button
        type="submit"
        disabled={!name.trim()}
        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-accent-gradient px-3 text-[13px] font-semibold text-on-accent disabled:opacity-40"
      >
        <CornerDownLeft size={14} aria-hidden />
        Create
      </button>
    </form>
  );
}

export function FolderTreePicker({ rows, query, selected, onSelect, onToggle, rowState, creatingIn, onCreate, onCancelCreate, rootLabel }: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const el = items[i];
    const id = el.dataset.id!;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1)]?.focus();
    } else if (e.key === 'ArrowRight' && el.getAttribute('aria-expanded') === 'false') {
      e.preventDefault();
      onToggle(id);
    } else if (e.key === 'ArrowLeft' && el.getAttribute('aria-expanded') === 'true') {
      e.preventDefault();
      onToggle(id);
    }
  };

  const renderRow = (id: ID, depth: number, label: ReactNode, glyph: ReactNode, opts: { hasChildren?: boolean; expanded?: boolean; match?: boolean }) => {
    const st = rowState(id);
    const isSel = selected === id;
    return (
      <div
        key={id}
        role="treeitem"
        data-id={id}
        tabIndex={isSel || (!selected && id === ROOT_ID) ? 0 : -1}
        aria-level={depth + 1}
        aria-selected={isSel}
        aria-disabled={st.disabled || undefined}
        aria-expanded={opts.hasChildren && !query ? !!opts.expanded : undefined}
        onClick={() => !st.disabled && onSelect(id)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !st.disabled) {
            e.preventDefault();
            onSelect(id);
          }
        }}
        className={cn(
          'group relative flex h-12 cursor-pointer items-center gap-2 rounded-[12px] pr-3 outline-none transition-colors sm:h-11',
          'focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
          isSel ? 'bg-accent-soft' : 'hover:bg-surface-2',
          st.disabled && 'cursor-not-allowed opacity-40 hover:bg-transparent',
        )}
        style={{ paddingLeft: 6 + treeIndent(depth, INDENT) }}
      >
        {opts.hasChildren && !query ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={opts.expanded ? 'Collapse' : 'Expand'}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(id);
            }}
            className="grid size-7 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-3 hover:text-fg"
          >
            <ChevronRight size={15} className={cn('transition-transform duration-200', opts.expanded && 'rotate-90')} aria-hidden />
          </button>
        ) : (
          <span className="w-7 shrink-0" aria-hidden />
        )}
        {glyph}
        <span className={cn('min-w-0 flex-1 truncate text-[14.5px]', isSel ? 'font-semibold text-fg' : 'text-fg', opts.match === false && query && 'text-fg-muted')}>
          {label}
        </span>
        {st.current && <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">Current</span>}
        {!st.current && st.count != null && st.count > 0 && <span className="shrink-0 text-[12px] text-fg-faint tabular">{st.count}</span>}
        {isSel && <Check size={17} strokeWidth={2.6} className="shrink-0 text-accent-ink" aria-hidden />}
      </div>
    );
  };

  return (
    <div ref={listRef} role="tree" aria-label="Folders" onKeyDown={onKeyDown} className="flex flex-col gap-0.5">
      {!query &&
        renderRow(
          ROOT_ID,
          0,
          rootLabel ?? 'Library (top level)',
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-surface-3 text-fg-muted">
            <LibraryBig size={14} aria-hidden />
          </span>,
          {},
        )}
      {creatingIn === ROOT_ID && <NewFolderRow depth={0} onCreate={onCreate} onCancel={onCancelCreate} />}
      {rows.map((r) => (
        <div key={r.folder.id} className="contents">
          {renderRow(
            r.folder.id,
            query ? r.depth : r.depth + 1,
            <Highlight text={r.folder.name} query={query} />,
            <FolderGlyph color={r.folder.color} emoji={r.folder.emoji} size={26} />,
            { hasChildren: r.hasChildren, expanded: r.expanded, match: r.match },
          )}
          {creatingIn === r.folder.id && <NewFolderRow depth={r.depth + 2} onCreate={onCreate} onCancel={onCancelCreate} />}
        </div>
      ))}
    </div>
  );
}
