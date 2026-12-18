import { Fragment, useState } from 'react';
import { Link } from 'wouter';
import { ChevronRight, Folder as FolderIcon, LibraryBig, MoreHorizontal } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { MenuPopover, type MenuAnchor } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { ROOT_ID, type Folder, type ID } from '@/types';
import { useDropTarget } from '../hooks/useDragDrop';
import type { DropContext } from '../logic/dnd';

function Crumb({ id, label, dropContext, root }: { id: ID; label: string; dropContext: DropContext | null; root?: boolean }) {
  const drop = useDropTarget(id, dropContext);
  const accepting = drop.state === 'ok';
  return (
    <Link
      href={paths.library(id)}
      {...drop.props}
      className={cn(
        '-mx-1 inline-flex h-7 max-w-[180px] min-w-0 items-center gap-1.5 rounded-lg px-1.5 font-medium text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg',
        accepting && 'bg-accent-soft text-accent-ink ring-1 ring-accent/60',
        drop.state === 'invalid' && 'text-danger/70',
      )}
    >
      {root && <LibraryBig size={14} className="shrink-0" aria-hidden />}
      <span className="truncate">{label}</span>
    </Link>
  );
}

const Sep = () => <ChevronRight size={14} className="shrink-0 text-fg-faint" aria-hidden />;

/**
 * "Library › Work › Clients" — every level is a link (and a drop target on desktop).
 * On phones the middle collapses into "…", which lists the hidden levels.
 */
export function Breadcrumbs({ ancestors, dropContext }: { ancestors: Folder[]; dropContext: DropContext | null }) {
  const narrow = !useMediaQuery('(min-width: 640px)');
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const collapse = narrow && ancestors.length > 1;
  const hidden = collapse ? ancestors.slice(0, -1) : [];
  const shown = collapse ? ancestors.slice(-1) : ancestors;

  return (
    <nav aria-label="Folder path" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
      <Crumb id={ROOT_ID} label="Library" dropContext={dropContext} root />
      {collapse && (
        <>
          <Sep />
          <button
            type="button"
            aria-label={`Show ${hidden.length} more ${hidden.length === 1 ? 'level' : 'levels'}`}
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setAnchor({ x: r.left, y: r.top, w: r.width, h: r.height });
            }}
            className="-mx-0.5 grid h-7 w-8 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg"
          >
            <MoreHorizontal size={16} />
          </button>
          <MenuPopover
            open={!!anchor}
            anchor={anchor}
            onClose={() => setAnchor(null)}
            title="Go to folder"
            items={hidden.map((f) => ({ label: f.name, icon: FolderIcon, onSelect: () => go(paths.library(f.id)) }))}
          />
        </>
      )}
      {shown.map((f) => (
        <Fragment key={f.id}>
          <Sep />
          <Crumb id={f.id} label={f.name} dropContext={dropContext} />
        </Fragment>
      ))}
    </nav>
  );
}
