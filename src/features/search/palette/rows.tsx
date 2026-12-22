import type { ReactNode } from 'react';
import { CornerDownLeft, Folder as FolderIcon, Hash, Sparkles, Star } from 'lucide-react';
import { DocCover, FolderGlyph } from '@/components/Brand';
import { Kbd } from '@/components/ui';
import { cn, timeAgo } from '@/lib/utils';
import { Highlight } from '../Highlight';
import type { PaletteItem } from './model';

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl';

const countLabel = (n: number | undefined) => (n ? `${n.toLocaleString('en-GB')} ${n === 1 ? 'document' : 'documents'}` : 'Empty');

function Tile({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'accent' }) {
  return (
    <span
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-[11px]',
        tone === 'accent' ? 'bg-accent-gradient text-on-accent shadow-[0_6px_18px_-8px_var(--accent)]' : 'border border-line bg-surface-2 text-fg-muted',
      )}
      aria-hidden
    >
      {children}
    </span>
  );
}

function Lines({ title, sub, trailing }: { title: ReactNode; sub?: ReactNode; trailing?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate text-[14.5px] leading-snug font-medium text-fg">{title}</span>
        {trailing}
      </span>
      {sub}
    </span>
  );
}

function Path({ path, ranges, className }: { path?: string; ranges?: [number, number][]; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1 text-[12px] text-fg-subtle', className)}>
      <FolderIcon size={11} strokeWidth={2.2} className="shrink-0" aria-hidden />
      <Highlight text={path ?? 'Library'} ranges={ranges} className="truncate" markClassName="bg-accent/15" />
    </span>
  );
}

/** The visible content of one palette row. */
export function RowContent({ item, active }: { item: PaletteItem; active: boolean }) {
  switch (item.type) {
    case 'research':
      return (
        <>
          <Tile tone="accent">
            <Sparkles size={17} strokeWidth={2.2} />
          </Tile>
          <Lines
            title={
              <>
                Research <span className="text-accent-ink">“{item.query}”</span> with Claude
              </>
            }
            sub={<span className="block truncate text-[12.5px] text-fg-subtle">Agents search the web and write it up</span>}
            trailing={
              <span className="hidden shrink-0 items-center gap-1 text-[11.5px] text-fg-subtle sm:flex">
                <Kbd>{MOD_KEY}</Kbd>
                <Kbd>↵</Kbd>
                <span className="ml-0.5">starts now</span>
              </span>
            }
          />
        </>
      );
    case 'action': {
      const Icon = item.action.icon;
      return (
        <>
          <Tile>
            <Icon size={17} strokeWidth={2} className={cn(active && 'text-fg')} />
          </Tile>
          <Lines title={<Highlight text={item.action.label} ranges={item.ranges} />} trailing={
              item.action.shortcut ? (
                <span className="hidden shrink-0 sm:inline-flex">
                  <Kbd>{item.action.shortcut}</Kbd>
                </span>
              ) : null
            } />
        </>
      );
    }
    case 'recent': {
      const { doc } = item;
      return (
        <>
          <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="thumb" className="size-9 shrink-0 rounded-[10px] [&>span]:text-[17px]!" />
          <Lines
            title={doc.title}
            trailing={<span className="hidden max-w-[40%] shrink-0 truncate text-[12px] text-fg-subtle sm:block">{item.path ?? 'Library'}</span>}
            sub={<span className="block truncate text-[12px] text-fg-subtle">{`Opened ${timeAgo(doc.lastOpenedAt ?? doc.updatedAt)}`}</span>}
          />
        </>
      );
    }
    case 'hit': {
      const { hit } = item;
      if (hit.kind === 'doc')
        return (
          <>
            <DocCover hue={hit.hue} seed={hit.title} emoji={hit.emoji} variant="thumb" className="size-9 shrink-0 self-start rounded-[10px] [&>span]:text-[17px]!" />
            <Lines
              title={
                <span className="inline-flex max-w-full items-center gap-1.5">
                  <Highlight text={hit.title} ranges={hit.titleRanges} className="truncate" />
                  {hit.favorite && <Star size={12} className="shrink-0 fill-[#ffc542] text-[#ffc542]" aria-label="Favourite" />}
                </span>
              }
              trailing={<Path path={hit.path} ranges={hit.pathRanges} className="hidden max-w-[38%] shrink-0 sm:flex" />}
              sub={
                <>
                  {hit.snippet && (
                    <Highlight
                      text={hit.snippet}
                      ranges={hit.snippetRanges}
                      className="mt-0.5 line-clamp-2 text-[12.5px] leading-[1.45] text-fg-subtle sm:line-clamp-1"
                      markClassName="bg-accent/15 text-fg-muted"
                    />
                  )}
                  <Path path={hit.path} ranges={hit.pathRanges} className="mt-1 sm:hidden" />
                </>
              }
            />
          </>
        );
      if (hit.kind === 'folder')
        return (
          <>
            <FolderGlyph color={hit.color} emoji={hit.emoji} size={36} />
            <Lines
              title={<Highlight text={hit.title} ranges={hit.titleRanges} />}
              trailing={<span className="shrink-0 text-[12px] text-fg-subtle tabular">{countLabel(hit.count)}</span>}
              sub={<Path path={hit.path} ranges={hit.pathRanges} className="mt-0.5" />}
            />
          </>
        );
      return (
        <>
          <Tile>
            <Hash size={16} strokeWidth={2.2} />
          </Tile>
          <Lines
            title={<Highlight text={hit.title} ranges={hit.titleRanges} />}
            trailing={<span className="shrink-0 text-[12px] text-fg-subtle tabular">{countLabel(hit.count)}</span>}
          />
        </>
      );
    }
  }
}

/** ↵ shown on the selected row (desktop). */
export function EnterHint() {
  return (
    <span className="hidden size-6 shrink-0 place-items-center rounded-md text-fg-faint sm:grid" aria-hidden>
      <CornerDownLeft size={14} />
    </span>
  );
}
