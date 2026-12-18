import { useId, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TimelineSpec } from '../spec';
import { InlineMarkdown } from '../InlineMarkdown';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { useCalmMotion, useSeen } from './parts/hooks';

type Item = TimelineSpec['items'][number];

/** Width of the date column: tight for years, roomier for "March 2024" or "Q3 2025". */
function dateColumn(items: Item[]): string {
  const longest = Math.max(...items.map((i) => i.date.length));
  return longest <= 4 ? '3.25rem' : longest <= 8 ? '5rem' : longest <= 12 ? '6.5rem' : '8rem';
}

/** Longer timelines start collapsed to this many items. */
const COLLAPSED_COUNT = 6;
const COLLAPSE_ABOVE = 8;

function Milestone({
  item,
  last,
  index,
  reveal,
  sources,
  onCitationClick,
}: {
  item: Item;
  last: boolean;
  index: number;
  reveal: boolean;
} & Pick<BlockProps, 'sources' | 'onCitationClick'>) {
  const hl = !!item.highlight;
  return (
    <li
      className={cn(
        'relative grid grid-cols-[22px_minmax(0,1fr)] gap-x-3 pb-6 last:pb-0',
        '@min-[34rem]:grid-cols-[var(--date-w)_22px_minmax(0,1fr)] @min-[34rem]:gap-x-4',
        reveal && 'animate-fade-up',
      )}
      style={reveal ? { animationDelay: `${Math.min(index, 8) * 55}ms` } : undefined}
    >
      {/* Date column on wide containers (the eyebrow inside the content takes over on narrow ones). */}
      <p
        className={cn(
          'hidden pt-[3px] text-right text-[13px] font-semibold tracking-wide tabular @min-[34rem]:block',
          hl ? 'text-accent-ink' : 'text-fg-subtle',
        )}
      >
        {item.date}
      </p>

      {/* Rail: the dot sits on the first line; the line runs on to the next dot. */}
      <div className="relative flex justify-center" aria-hidden>
        {!last && <span className="absolute top-[22px] -bottom-[29px] w-[2px] rounded-full bg-line-strong" />}
        <span
          className={cn(
            'relative mt-[5px] grid size-[14px] place-items-center rounded-full',
            hl
              ? 'bg-accent-gradient shadow-[0_0_0_4px_var(--accent-soft),0_0_18px_-2px_var(--accent)]'
              : 'border-2 border-line-strong bg-surface',
          )}
        >
          {hl && <span className="size-[5px] rounded-full bg-on-accent/70" />}
        </span>
      </div>

      <div className={cn('min-w-0', hl && '-mx-3 -mt-2 rounded-2xl bg-accent-soft px-3 pt-2 pb-2.5')}>
        <p
          className={cn(
            'mb-0.5 text-[12.5px] font-semibold tracking-wide tabular @min-[34rem]:hidden',
            hl ? 'text-accent-ink' : 'text-fg-subtle',
          )}
        >
          {item.date}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <p className="text-[15.5px] leading-snug font-semibold tracking-[-0.005em] text-fg">{item.title}</p>
          {item.tag && (
            <span className="inline-flex h-5 items-center rounded-full border border-line bg-surface-2 px-2 text-[11px] font-medium text-fg-muted">
              {item.tag}
            </span>
          )}
        </div>
        {item.description && (
          <div className="mt-1 text-[14px] leading-relaxed text-fg-muted">
            <InlineMarkdown text={item.description} sources={sources} onCitationClick={onCitationClick} inline />
          </div>
        )}
      </div>
    </li>
  );
}

export function TimelineBlock({ spec, raw, sources, onCitationClick, streaming }: BlockProps<'timeline'>) {
  const { items } = spec;
  const collapsible = items.length > COLLAPSE_ABOVE;
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const calm = useCalmMotion();
  const listRef = useRef<HTMLOListElement>(null);
  const animate = !streaming && !calm;
  const seen = useSeen(listRef, { threshold: 0.15, disabled: !animate });
  const shown = collapsible && !expanded ? items.slice(0, COLLAPSED_COUNT) : items;
  const hidden = items.length - COLLAPSED_COUNT;

  return (
    <BlockFrame lang="timeline" title={spec.title} raw={raw} sources={sources} onCitationClick={onCitationClick}>
      <div className="not-prose @container">
        <ol
          ref={listRef}
          id={listId}
          className={cn('relative m-0 list-none p-0', animate && !seen && 'opacity-0 print:opacity-100')}
          style={{ '--date-w': dateColumn(items) } as CSSProperties}
          aria-label={spec.title ?? 'Timeline'}
        >
          {shown.map((item, i) => (
            <Milestone
              key={i}
              item={item}
              index={i}
              last={i === shown.length - 1 && !(collapsible && !expanded)}
              reveal={animate && seen}
              sources={sources}
              onCitationClick={onCitationClick}
            />
          ))}
        </ol>
        {collapsible && (
          <div className={cn('relative', !expanded && '-mt-10 pt-10')}>
            {!expanded && (
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-transparent to-[var(--surface)]"
                aria-hidden
              />
            )}
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((v) => !v)}
              className="relative mt-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
            >
              {expanded ? 'Show fewer' : `Show all ${items.length} milestones`}
              <ChevronDown size={15} strokeWidth={2.2} className={cn('transition-transform duration-200', expanded && 'rotate-180')} aria-hidden />
              {!expanded && <span className="sr-only">({hidden} more)</span>}
            </button>
          </div>
        )}
      </div>
    </BlockFrame>
  );
}
