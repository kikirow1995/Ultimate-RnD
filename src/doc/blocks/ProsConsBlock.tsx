import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Scale, ThumbsDown, ThumbsUp, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProsConsSpec } from '../spec';
import { InlineMarkdown } from '../InlineMarkdown';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { useElementWidth } from './parts/hooks';

type Item = ProsConsSpec['items'][number];
type Cite = Pick<BlockProps, 'sources' | 'onCitationClick'>;

/** Below this container width, several items switch to tabs. */
const TABS_BELOW = 540;

const KIND = {
  pros: { label: 'Pros', header: ThumbsUp, mark: Check, tone: 'text-success', soft: 'bg-success-soft' },
  cons: { label: 'Cons', header: ThumbsDown, mark: X, tone: 'text-danger', soft: 'bg-danger-soft' },
} as const;

function Points({ kind, points, panel, ...cite }: { kind: keyof typeof KIND; points: string[]; panel: boolean } & Cite) {
  const k = KIND[kind];
  const Header: LucideIcon = k.header;
  const Mark: LucideIcon = k.mark;
  return (
    <section className={cn('min-w-0', panel && cn('rounded-2xl p-4', k.soft))} aria-label={k.label}>
      <p className={cn('mb-2.5 flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.06em] uppercase', k.tone)} aria-hidden>
        <Header size={14} strokeWidth={2.3} />
        {k.label}
        <span className="font-medium text-fg-subtle tabular">· {points.length}</span>
      </p>
      {points.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {points.map((p, i) => (
            <li key={i} className="flex gap-2.5 text-[14.5px] leading-snug text-fg">
              <span
                className={cn('mt-[1px] grid size-[18px] shrink-0 place-items-center rounded-full', panel ? 'bg-surface/70' : k.soft, k.tone)}
                aria-hidden
              >
                <Mark size={12} strokeWidth={3} />
              </span>
              <span className="min-w-0">
                <InlineMarkdown text={p} inline {...cite} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-fg-subtle">None noted</p>
      )}
    </section>
  );
}

function Verdict({ text, boxed, ...cite }: { text: string; boxed: boolean } & Cite) {
  return (
    <div className={cn('flex gap-2.5', boxed ? 'rounded-2xl border border-line bg-surface-2/60 px-4 py-3' : 'border-t border-line pt-3')}>
      <Scale size={16} strokeWidth={2} className="mt-[2px] shrink-0 text-accent-ink" aria-hidden />
      <p className="min-w-0 text-[14px] leading-snug text-fg">
        <span className="mr-1.5 font-semibold">Verdict:</span>
        <InlineMarkdown text={text} inline {...cite} />
      </p>
    </div>
  );
}

/** One subject: pros and cons side by side on tinted panels. */
function Single({ item, ...cite }: { item: Item } & Cite) {
  return (
    <div className="@container flex flex-col gap-3">
      {item.name && <p className="font-display text-[19px] leading-tight font-semibold tracking-[-0.01em] text-fg">{item.name}</p>}
      <div className="grid gap-3 @min-[30rem]:grid-cols-2">
        <Points kind="pros" points={item.pros} panel {...cite} />
        <Points kind="cons" points={item.cons} panel {...cite} />
      </div>
      {item.verdict && <Verdict text={item.verdict} boxed {...cite} />}
    </div>
  );
}

/** One option among several. */
function OptionCard({ item, index, framed, ...cite }: { item: Item; index: number; framed: boolean } & Cite) {
  return (
    <article
      className={cn('flex min-w-0 flex-col gap-4', framed && 'rounded-2xl border border-line bg-surface-2/40 p-4 pb-3.5')}
      aria-label={item.name ?? `Option ${index + 1}`}
    >
      {framed && (
        <p className="font-display text-[19px] leading-tight font-semibold tracking-[-0.01em] text-fg">{item.name ?? `Option ${index + 1}`}</p>
      )}
      <Points kind="pros" points={item.pros} panel={false} {...cite} />
      <Points kind="cons" points={item.cons} panel={false} {...cite} />
      {item.verdict && (
        <div className="mt-auto">
          <Verdict text={item.verdict} boxed={!framed} {...cite} />
        </div>
      )}
    </article>
  );
}

/** Several options on a narrow screen: a segmented switcher with one option at a time. */
function Tabs({ items, ...cite }: { items: Item[] } & Cite) {
  const [active, setActive] = useState(0);
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (active + delta + items.length) % items.length;
    if (!delta && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    setActive(to);
    tabs.current[to]?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Options" className="flex gap-1 rounded-[14px] border border-line bg-surface-2 p-1" onKeyDown={onKey}>
        {items.map((item, i) => (
          <button
            key={i}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            id={`${base}t${i}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls={`${base}p${i}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={cn(
              'min-h-9 flex-1 rounded-[10px] px-2.5 py-1.5 text-[13px] leading-tight font-medium transition-all duration-150',
              i === active ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-1 ring-line' : 'text-fg-subtle hover:text-fg',
            )}
          >
            {item.name ?? `Option ${i + 1}`}
          </button>
        ))}
      </div>
      <div
        key={active}
        id={`${base}p${active}`}
        role="tabpanel"
        aria-labelledby={`${base}t${active}`}
        className="animate-fade-in"
      >
        <OptionCard item={items[active]} index={active} framed={false} {...cite} />
      </div>
    </div>
  );
}

export function ProsConsBlock({ spec, raw, sources, onCitationClick }: BlockProps<'proscons'>) {
  const { items } = spec;
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const cite = { sources, onCitationClick };
  const narrow = width !== undefined && width < TABS_BELOW;
  // Odd counts get three columns where there is room, so no card is left on its own.
  const columns = items.length !== 2 && items.length !== 4 && (width ?? 0) >= 640 ? 'grid-cols-3' : 'grid-cols-2';

  return (
    <BlockFrame lang="proscons" title={spec.title} raw={raw} {...cite}>
      <div ref={ref} className="not-prose">
        {items.length === 1 ? (
          <Single item={items[0]} {...cite} />
        ) : narrow && items.length <= 4 ? (
          <Tabs items={items} {...cite} />
        ) : (
          <div className={cn('grid gap-3', narrow ? 'grid-cols-1' : columns)}>
            {items.map((item, i) => (
              <OptionCard key={i} item={item} index={i} framed {...cite} />
            ))}
          </div>
        )}
      </div>
    </BlockFrame>
  );
}
