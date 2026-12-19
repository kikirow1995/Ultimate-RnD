import { Link } from 'wouter';
import { ChevronRight, Folder, Hash, Sparkles, Star } from 'lucide-react';
import { paths } from '@/app/paths';
import { DocCover, FolderGlyph } from '@/components/Brand';
import { cn, timeAgo } from '@/lib/utils';
import type { SearchHit } from '../core/engine';
import { Highlight } from '../Highlight';

const row =
  'flex w-full gap-3.5 px-4 text-left outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:shadow-[inset_0_0_0_2px_var(--focus-ring)] active:bg-surface-3';

const docsLabel = (n = 0) => (n ? `${n} ${n === 1 ? 'doc' : 'docs'}` : 'Empty');

export function DocResult({ hit, onOpen }: { hit: SearchHit; onOpen: () => void }) {
  return (
    <Link href={paths.doc(hit.id)} onClick={onOpen} className={cn(row, 'py-3.5')}>
      <DocCover hue={hit.hue} seed={hit.title} emoji={hit.emoji} variant="thumb" className="size-11 shrink-0 rounded-[13px] shadow-card" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1.5">
          <h3 className="line-clamp-2 text-[15.5px] leading-snug font-semibold tracking-[-0.005em] text-fg">
            <Highlight text={hit.title} ranges={hit.titleRanges} />
          </h3>
          {hit.favorite && <Star size={13} className="mt-1 shrink-0 fill-warning text-warning" aria-label="Favourite" />}
        </div>
        {hit.snippet && (
          <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-fg-muted">
            <Highlight text={hit.snippet} ranges={hit.snippetRanges} />
          </p>
        )}
        <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12px] text-fg-subtle">
          <Folder size={12} className="shrink-0" aria-hidden />
          <span className="truncate">{hit.path ? <Highlight text={hit.path} ranges={hit.pathRanges} /> : 'Library'}</span>
          {hit.updatedAt !== undefined && (
            <>
              <span aria-hidden className="text-fg-faint">
                ·
              </span>
              <span className="shrink-0">{timeAgo(hit.updatedAt)}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

export function FolderResult({ hit, onOpen }: { hit: SearchHit; onOpen: () => void }) {
  return (
    <Link href={paths.library(hit.id)} onClick={onOpen} className={cn(row, 'items-center py-3')}>
      <FolderGlyph color={hit.color} emoji={hit.emoji} size={42} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15.5px] font-semibold text-fg">
          <Highlight text={hit.title} ranges={hit.titleRanges} />
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-fg-subtle">
          <span className="truncate">{hit.path ? <Highlight text={hit.path} ranges={hit.pathRanges} /> : 'Library'}</span>
          <span aria-hidden className="text-fg-faint">
            ·
          </span>
          <span className="shrink-0 tabular">{docsLabel(hit.count)}</span>
        </div>
      </div>
      <ChevronRight size={17} className="shrink-0 text-fg-faint" aria-hidden />
    </Link>
  );
}

export function TagResult({ hit, onOpen }: { hit: SearchHit; onOpen: () => void }) {
  return (
    <Link
      href={paths.tag(hit.id)}
      onClick={onOpen}
      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface pr-3.5 pl-3 text-[14px] font-medium text-fg shadow-card transition-colors outline-none hover:border-line-strong focus-visible:shadow-[0_0_0_2px_var(--focus-ring)] active:scale-[0.98]"
    >
      <Hash size={14} strokeWidth={2.4} className="text-accent-ink" aria-hidden />
      <Highlight text={hit.title} ranges={hit.titleRanges} />
      <span className="ml-0.5 tabular text-[12.5px] text-fg-subtle">{hit.count}</span>
    </Link>
  );
}

/** "Research “…” with Claude": the way out when the library doesn't have it. */
export function ResearchCta({ query, onResearch, className }: { query: string; onResearch: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onResearch}
      className={cn(
        'group relative flex w-full items-center gap-3.5 overflow-hidden rounded-[20px] border border-line bg-surface p-3.5 text-left shadow-card transition-[border-color,transform] duration-200 outline-none hover:border-accent/40 focus-visible:shadow-[0_0_0_2px_var(--focus-ring)] active:scale-[0.99]',
        className,
      )}
    >
      <span aria-hidden className="absolute inset-0 bg-accent-gradient opacity-[0.06] transition-opacity group-hover:opacity-[0.1]" />
      <span className="relative grid size-11 shrink-0 place-items-center rounded-[14px] bg-accent-gradient text-on-accent shadow-glow">
        <Sparkles size={19} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-fg">
          Research <span className="text-accent-ink">“{query}”</span> with Claude
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-fg-subtle">Agents search the web and write it up</span>
      </span>
      <ChevronRight size={18} className="relative shrink-0 text-fg-faint transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}
