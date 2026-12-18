import { useId, useState } from 'react';
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FaqSpec } from '../spec';
import { InlineMarkdown } from '../InlineMarkdown';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { Collapse } from './parts/Collapse';

type Item = FaqSpec['items'][number];

function Question({
  item,
  open,
  onToggle,
  sources,
  onCitationClick,
}: {
  item: Item;
  open: boolean;
  onToggle: () => void;
} & Pick<BlockProps, 'sources' | 'onCitationClick'>) {
  const id = useId();
  const buttonId = `${id}q`;
  const panelId = `${id}a`;
  return (
    <li className="border-b border-line last:border-b-0">
      <div role="heading" aria-level={3}>
        <button
          id={buttonId}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="group flex w-full items-start gap-3 py-3.5 text-left transition-colors focus-visible:outline-offset-[-2px]"
        >
          <span
            className={cn(
              'min-w-0 flex-1 pt-[3px] text-[15.5px] leading-snug font-semibold tracking-[-0.005em] transition-colors',
              open ? 'text-fg' : 'text-fg/90 group-hover:text-fg',
            )}
          >
            {item.q}
          </span>
          <span
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full transition-[background,color,transform] duration-300',
              open ? 'rotate-180 bg-accent-soft text-accent-ink' : 'bg-surface-2 text-fg-subtle group-hover:text-fg',
            )}
            aria-hidden
          >
            <ChevronDown size={16} strokeWidth={2.2} />
          </span>
        </button>
      </div>
      <Collapse open={open} id={panelId} labelledBy={buttonId}>
        <div className="pr-10 pb-4 text-[15px] leading-relaxed text-fg-muted">
          <InlineMarkdown text={item.a} sources={sources} onCitationClick={onCitationClick} />
        </div>
      </Collapse>
    </li>
  );
}

export function FaqBlock({ spec, raw, sources, onCitationClick }: BlockProps<'faq'>) {
  const { items } = spec;
  // The first answer starts open so the block shows what it holds.
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const allOpen = open.size === items.length;

  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const toolbar =
    items.length > 1 ? (
      <button
        type="button"
        onClick={() => setOpen(allOpen ? new Set() : new Set(items.map((_, i) => i)))}
        title={allOpen ? 'Collapse all' : 'Expand all'}
        // Icon only on phones, so the frame header stays on one line.
        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg max-sm:w-8 max-sm:px-0"
      >
        {allOpen ? <ChevronsDownUp size={15} aria-hidden /> : <ChevronsUpDown size={15} aria-hidden />}
        <span className="max-sm:sr-only">{allOpen ? 'Collapse all' : 'Expand all'}</span>
      </button>
    ) : undefined;

  return (
    <BlockFrame lang="faq" title={spec.title} raw={raw} sources={sources} onCitationClick={onCitationClick} toolbar={toolbar}>
      <ul className="not-prose -my-1 list-none p-0">
        {items.map((item, i) => (
          <Question
            key={i}
            item={item}
            open={open.has(i)}
            onToggle={() => toggle(i)}
            sources={sources}
            onCitationClick={onCitationClick}
          />
        ))}
      </ul>
    </BlockFrame>
  );
}
