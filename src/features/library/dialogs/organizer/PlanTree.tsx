/** Read-only folder tree for the organiser's before/after review, with changes highlighted. */
import { useState } from 'react';
import { ArrowRight, ChevronRight, FileText } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { Badge } from '@/components/ui';
import type { PreviewNode } from '@/db/organize';
import { cn } from '@/lib/utils';
import type { FolderColor, ID } from '@/types';
import { folderHint } from '../../logic/plan';
import { treeIndent } from '../../logic/tree';

export interface PlanTreeProps {
  root: PreviewNode;
  mode: 'before' | 'after';
  open: ReadonlySet<string>;
  onToggle: (ref: string) => void;
  colorOf: (ref: string) => FolderColor | undefined;
  /** Before view: the name of the folder a moving document goes to. */
  destinationOf?: (docId: ID) => string | undefined;
  /** Before view: folders the plan removes. */
  removed?: ReadonlySet<string>;
  /** After view: a renamed folder's old name. */
  oldNameOf?: (ref: string) => string | undefined;
  /** Before view: a renamed folder's new name. */
  newNameOf?: (ref: string) => string | undefined;
  /** Before view: where a moving folder goes. */
  folderDestinationOf?: (ref: string) => string | undefined;
}

const DOC_CAP = 40;
const INDENT = 18;
const pill = 'h-5! shrink-0 px-2! text-[11px]!';

export function PlanTree(props: PlanTreeProps) {
  const empty = !props.root.children.length && !props.root.docs.length;
  return (
    <div role="tree" aria-label={props.mode === 'after' ? 'Proposed structure' : 'Current structure'} className="flex flex-col py-1">
      {empty ? <p className="px-3 py-6 text-center text-[13.5px] text-fg-subtle">Nothing here yet.</p> : <Level node={props.root} depth={0} {...props} />}
    </div>
  );
}

function Level({ node, depth, ...p }: PlanTreeProps & { node: PreviewNode; depth: number }) {
  const [showAll, setShowAll] = useState(false);
  // Changes first, so they're visible without scrolling through long folders.
  const docs = [...node.docs].sort((a, b) => Number(b.moved) - Number(a.moved));
  const visible = showAll ? docs : docs.slice(0, DOC_CAP);
  return (
    <>
      {node.children.map((c) => (
        <FolderRow key={c.ref} node={c} depth={depth} {...p} />
      ))}
      {visible.map((d) => {
        const dest = p.mode === 'before' && d.moved ? p.destinationOf?.(d.id) : undefined;
        return (
          <div
            key={d.id}
            role="treeitem"
            aria-selected={false}
            className={cn(
              'flex min-h-9 items-center gap-2 rounded-[10px] py-1 pr-2 text-[13.5px]',
              d.moved ? 'bg-accent-soft/55 text-fg' : 'text-fg-muted',
            )}
            style={{ paddingLeft: 8 + treeIndent(depth, INDENT) + 21 }}
          >
            <span className="grid size-[22px] shrink-0 place-items-center text-[14px] leading-none" aria-hidden>
              {d.emoji ?? <FileText size={14} className="text-fg-subtle" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{d.title}</span>
            {d.moved &&
              (dest ? (
                <span className="flex max-w-[45%] shrink-0 items-center gap-1 text-[11.5px] font-medium text-accent-ink">
                  <ArrowRight size={12} aria-hidden />
                  <span className="truncate">{dest}</span>
                </span>
              ) : (
                <Badge tone="accent" className={pill}>
                  Moved here
                </Badge>
              ))}
          </div>
        );
      })}
      {docs.length > DOC_CAP && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="self-start rounded-lg py-1.5 pr-2 text-[12.5px] font-medium text-accent-ink hover:underline"
          style={{ paddingLeft: 8 + treeIndent(depth, INDENT) + 21 }}
        >
          Show {(docs.length - DOC_CAP).toLocaleString('en-GB')} more
        </button>
      )}
    </>
  );
}

function FolderRow({ node, depth, ...p }: PlanTreeProps & { node: PreviewNode; depth: number }) {
  const isOpen = p.open.has(node.ref);
  const hasContent = node.children.length > 0 || node.docs.length > 0;
  const removed = p.removed?.has(node.ref);
  const after = p.mode === 'after';
  const hint = folderHint(node, p.mode, p);
  return (
    <div role="treeitem" aria-expanded={hasContent ? isOpen : undefined} aria-selected={false}>
      <button
        type="button"
        onClick={() => hasContent && p.onToggle(node.ref)}
        className={cn(
          'flex min-h-10 w-full items-center gap-2 rounded-[12px] py-1 pr-2 text-left transition-colors',
          hasContent ? 'hover:bg-surface-2' : 'cursor-default',
          node.isNew && 'bg-success-soft/50',
        )}
        style={{ paddingLeft: 4 + treeIndent(depth, INDENT) }}
      >
        <ChevronRight
          size={15}
          aria-hidden
          className={cn('shrink-0 text-fg-faint transition-transform duration-200', isOpen && 'rotate-90', !hasContent && 'invisible')}
        />
        <FolderGlyph color={p.colorOf(node.ref)} emoji={node.emoji} size={26} />
        <span className={cn('min-w-0 truncate text-[14px] font-medium', removed ? 'text-fg-subtle line-through' : 'text-fg')}>{node.name}</span>
        {hint && <span className="hidden min-w-0 truncate text-[12px] text-fg-subtle sm:inline">{hint}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {node.isNew && (
            <Badge tone="success" className={pill}>
              New
            </Badge>
          )}
          {node.renamed && (
            <Badge tone="info" className={pill}>
              {after ? 'Renamed' : 'Renaming'}
            </Badge>
          )}
          {node.moved && (
            <Badge tone="accent" className={pill}>
              {after ? 'Moved' : 'Moving'}
            </Badge>
          )}
          {removed && (
            <Badge tone="danger" className={pill}>
              Removing
            </Badge>
          )}
          {node.docs.length > 0 && <span className="w-6 text-right text-[12px] text-fg-faint tabular">{node.docs.length}</span>}
        </span>
      </button>
      {isOpen && (
        <div role="group" className="animate-fade-up [animation-duration:180ms]">
          <Level node={node} depth={depth + 1} {...p} />
        </div>
      )}
    </div>
  );
}
