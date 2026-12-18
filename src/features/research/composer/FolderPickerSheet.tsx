import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, LibraryBig, Search } from 'lucide-react';
import { ROOT_ID, type ID } from '@/types';
import { Input, Sheet, Skeleton } from '@/components/ui';
import { FolderGlyph } from '@/components/Brand';
import { useFolderTree, type FolderNode } from '@/db/hooks';
import { cn } from '@/lib/utils';

interface Row {
  node: FolderNode;
  path: string;
}

function flatten(nodes: FolderNode[], expanded: Set<ID>, all: boolean, parentPath = ''): Row[] {
  const out: Row[] = [];
  for (const node of nodes) {
    const path = parentPath ? `${parentPath} › ${node.folder.name}` : node.folder.name;
    out.push({ node, path });
    if (node.children.length && (all || expanded.has(node.folder.id))) out.push(...flatten(node.children, expanded, all, path));
  }
  return out;
}

/** Ids of the folders above `id`, so the tree opens with the current choice visible. */
function ancestorsOf(id: ID, nodes: FolderNode[], trail: ID[] = []): ID[] | null {
  for (const n of nodes) {
    if (n.folder.id === id) return trail;
    const hit = ancestorsOf(id, n.children, [...trail, n.folder.id]);
    if (hit) return hit;
  }
  return null;
}

/** Pick a folder from the whole tree (with search). ROOT_ID means the top of the library. */
export function FolderPickerSheet({
  open,
  onClose,
  title,
  description,
  value,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  value: ID;
  onPick: (folderId: ID) => void;
}) {
  const tree = useFolderTree();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<ID>>(new Set());
  const seeded = useRef(false);

  // Each time the sheet opens, reveal the current choice and clear the search.
  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current || !tree) return;
    seeded.current = true;
    setExpanded(new Set(value === ROOT_ID ? [] : (ancestorsOf(value, tree.roots) ?? [])));
    setQuery('');
  }, [open, tree, value]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    if (!tree) return [];
    const list = flatten(tree.roots, expanded, !!q);
    return q ? list.filter((r) => r.node.folder.name.toLowerCase().includes(q)) : list;
  }, [tree, expanded, q]);

  const toggle = (id: ID) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const choose = (id: ID) => {
    onPick(id);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={title} description={description} size="md" tall bodyClassName="px-3 pb-[max(16px,var(--safe-bottom))] sm:px-4">
      <div className="sticky top-0 z-10 bg-surface px-1 pt-1 pb-3">
        <Input icon={Search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a folder" aria-label="Find a folder" />
      </div>
      <div role="listbox" aria-label={title} className="flex flex-col gap-0.5">
        {!q && (
          <button
            type="button"
            role="option"
            aria-selected={value === ROOT_ID}
            onClick={() => choose(ROOT_ID)}
            className={cn('flex h-12 items-center gap-3 rounded-[12px] px-2.5 text-left transition-colors', value === ROOT_ID ? 'bg-accent-soft' : 'hover:bg-surface-2')}
          >
            <span className="grid size-[26px] place-items-center rounded-lg bg-surface-3 text-fg-muted">
              <LibraryBig size={15} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-fg">Library (top level)</span>
            {value === ROOT_ID && <Check size={17} className="text-accent-ink" aria-hidden />}
          </button>
        )}
        {!tree &&
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="mx-2.5 my-1.5 h-9 rounded-xl" />)}
        {rows.map(({ node, path }) => {
          const f = node.folder;
          const selected = f.id === value;
          const hasKids = node.children.length > 0;
          const isOpen = expanded.has(f.id);
          return (
            <div key={f.id} className={cn('flex items-center rounded-[12px] transition-colors', selected ? 'bg-accent-soft' : 'hover:bg-surface-2')}>
              <span style={{ width: q ? 0 : Math.min(node.depth, 6) * 18 }} className="shrink-0" aria-hidden />
              {!q && (
                <button
                  type="button"
                  onClick={() => hasKids && toggle(f.id)}
                  tabIndex={hasKids ? 0 : -1}
                  aria-label={hasKids ? `${isOpen ? 'Collapse' : 'Expand'} ${f.name}` : undefined}
                  aria-hidden={!hasKids || undefined}
                  className={cn('grid size-8 shrink-0 place-items-center rounded-lg text-fg-subtle', hasKids ? 'hover:text-fg' : 'invisible')}
                >
                  <ChevronRight size={16} className={cn('transition-transform duration-150', isOpen && 'rotate-90')} />
                </button>
              )}
              <button
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => choose(f.id)}
                className={cn('flex h-12 min-w-0 flex-1 items-center gap-3 pr-2.5 text-left', q && 'pl-2.5')}
              >
                <FolderGlyph color={f.color} emoji={f.emoji} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-medium text-fg">{f.name}</span>
                  {q && <span className="block truncate text-[12px] text-fg-subtle">{path}</span>}
                </span>
                <span className="text-[12px] text-fg-faint tabular">{node.totalDocs || ''}</span>
                {selected && <Check size={17} className="text-accent-ink" aria-hidden />}
              </button>
            </div>
          );
        })}
        {tree && q && !rows.length && <p className="px-3 py-8 text-center text-[14px] text-fg-subtle">No folder matches “{query.trim()}”.</p>}
      </div>
    </Sheet>
  );
}
