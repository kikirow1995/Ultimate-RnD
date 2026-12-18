import { useMemo, useRef } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StatsSpec } from '../spec';
import { InlineMarkdown } from '../InlineMarkdown';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { formatPart, splitNumeric } from './parts/countUp';
import { useCalmMotion, useCountUp, useSeen } from './parts/hooks';

type StatItem = StatsSpec['items'][number];
type Trend = NonNullable<StatItem['trend']>;

/*
 * Tiles share one card, separated by hairlines. Rows stay balanced: two per row on narrow
 * containers (an odd count gives the first tile the whole row), up to three on medium
 * and four on wide containers.
 */
const NARROW: Record<number, string> = { 12: 'col-span-12', 6: 'col-span-6' };
const MEDIUM: Record<number, string> = {
  12: '@min-[30rem]:col-span-12',
  6: '@min-[30rem]:col-span-6',
  4: '@min-[30rem]:col-span-4',
};
const WIDE: Record<number, string> = {
  12: '@min-[42rem]:col-span-12',
  6: '@min-[42rem]:col-span-6',
  4: '@min-[42rem]:col-span-4',
  3: '@min-[42rem]:col-span-3',
};

/** Column span (of 12) for each tile when rows hold at most `perRow` tiles, balanced. */
function balancedSpans(n: number, perRow: number): number[] {
  const rows = Math.ceil(n / perRow);
  const base = Math.floor(n / rows);
  const extra = n % rows;
  const spans: number[] = [];
  for (let r = 0; r < rows; r++) {
    const k = base + (r < extra ? 1 : 0);
    for (let i = 0; i < k; i++) spans.push(12 / k);
  }
  return spans;
}

function narrowSpans(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (n % 2 === 1 && i === 0 ? 12 : 6));
}

const TREND: Record<Trend, { icon: LucideIcon; word: string }> = {
  up: { icon: ArrowUpRight, word: 'Rising' },
  down: { icon: ArrowDownRight, word: 'Falling' },
  flat: { icon: ArrowRight, word: 'Steady' },
};

/** Trend from the author, or from the sign of the change ("+18%", "−4 pts", "0%"). */
function trendOf(item: StatItem): Trend | undefined {
  if (item.trend) return item.trend;
  const m = /^\s*([+\-\u2212])?\s*\$?(\d+(?:[.,]\d+)?)/.exec(item.change ?? '');
  if (!m) return undefined;
  if (Number(m[2].replace(',', '.')) === 0) return 'flat';
  if (m[1] === '+') return 'up';
  if (m[1]) return 'down';
  return undefined;
}

/** True for notes made only of citations, such as "[3]" or "[2, 5][7]". */
function citesOnly(note: string | undefined): boolean {
  return !!note && /^\s*(?:\[\d{1,3}(?:\s*[,–-]\s*\d{1,3})*\][\s,;]*)+$/.test(note);
}

const SENTIMENT_TONE = {
  positive: 'bg-success-soft text-success',
  negative: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-2 text-fg-muted',
} as const;

/** Whether the tile shows a change chip (an explicit change or a trend). */
function hasChange(item: StatItem): boolean {
  return !!item.change || !!trendOf(item);
}

const ROW_SPAN: Record<number, string> = { 2: 'row-span-2', 3: 'row-span-3', 4: 'row-span-4' };

function Delta({ item }: { item: StatItem }) {
  const trend = trendOf(item);
  if (!hasChange(item)) return null;
  const sentiment = item.sentiment ?? 'neutral';
  const Icon = trend ? TREND[trend].icon : null;
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1 self-start rounded-full pr-2.5 pl-2 text-[12.5px] font-semibold tabular',
        SENTIMENT_TONE[sentiment],
        !Icon && 'pl-2.5',
      )}
    >
      {Icon && <Icon size={14} strokeWidth={2.5} aria-hidden className="shrink-0" />}
      <span className="truncate">{item.change ?? TREND[trend!].word}</span>
      <span className="sr-only">
        {[trend && item.change ? TREND[trend].word.toLowerCase() : '', sentiment !== 'neutral' ? `${sentiment} change` : '']
          .filter(Boolean)
          .map((s) => `, ${s}`)
          .join('')}
      </span>
    </span>
  );
}

/** The value, counting up from zero the first time it scrolls into view. */
function StatValue({ text, animate }: { text: string; animate: boolean }) {
  const parts = useMemo(() => (animate ? splitNumeric(text) : null), [text, animate]);
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useSeen(ref, { disabled: !parts });
  const current = useCountUp(parts?.value ?? 0, !!parts && seen);
  if (!parts || (seen && current === parts.value)) return <span ref={ref}>{text}</span>;
  return (
    <span ref={ref} className="relative inline-block">
      {/* Reserves the final width so the tile never reflows while counting; printed as is. */}
      <span className="invisible print:visible" aria-hidden>
        {text}
      </span>
      <span className="absolute inset-0 tabular print:hidden" aria-hidden>
        {formatPart(current, parts)}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

export function StatsBlock({ spec, raw, sources, onCitationClick, streaming, compact }: BlockProps<'stats'>) {
  const calm = useCalmMotion();
  const { items } = spec;
  const n = items.length;
  const narrow = narrowSpans(n);
  const medium = balancedSpans(n, 3);
  const wide = balancedSpans(n, 4);
  const single = n === 1;
  // Each tile spans the same rows (label, value, change, note) of a shared subgrid, so values
  // and notes line up across a row even when one label wraps and its neighbour does not.
  const showChange = items.some((it) => hasChange(it) || citesOnly(it.note));
  const showNote = items.some((it) => !!it.note && !citesOnly(it.note));
  const rowSpan = ROW_SPAN[2 + Number(showChange) + Number(showNote)];

  return (
    <BlockFrame lang="stats" title={spec.title} raw={raw} sources={sources} onCitationClick={onCitationClick} bleed>
      <div className="not-prose @container">
        <ul className="grid grid-cols-12 overflow-hidden" aria-label={spec.title ?? 'Key figures'}>
          {items.map((item, i) => {
            const hero = single || (narrow[i] === 12 && n > 1);
            const cites = citesOnly(item.note) ? item.note : undefined;
            return (
              <li
                key={i}
                className={cn(
                  'grid min-w-0 grid-rows-subgrid gap-2 px-4 py-4 shadow-[-1px_0_0_0_var(--line),0_-1px_0_0_var(--line)]',
                  rowSpan,
                  '@min-[30rem]:px-5 @min-[30rem]:py-5',
                  NARROW[narrow[i]],
                  MEDIUM[medium[i]],
                  WIDE[wide[i]],
                )}
              >
                <p className="text-[12.5px] leading-snug font-medium text-fg-muted">{item.label}</p>
                <p
                  className={cn(
                    'font-display leading-[1.05] font-medium tracking-[-0.02em] text-fg [overflow-wrap:anywhere]',
                    compact ? 'text-[24px]' : single ? 'text-[44px]' : hero ? 'text-[38px] @min-[30rem]:text-[32px]' : 'text-[30px] @min-[42rem]:text-[32px]',
                  )}
                >
                  <StatValue text={item.value} animate={!streaming && !calm} />
                </p>
                {showChange && (
                  // A note that is only citations ("[3]") sits beside the change, not on its own line.
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 self-start">
                    <Delta item={item} />
                    {cites && (
                      <span className="text-[12px] leading-none text-fg-subtle">
                        <InlineMarkdown text={cites} sources={sources} onCitationClick={onCitationClick} inline />
                      </span>
                    )}
                  </div>
                )}
                {showNote && (
                  <div className="text-[12px] leading-snug text-fg-subtle">
                    {item.note && !cites && <InlineMarkdown text={item.note} sources={sources} onCitationClick={onCitationClick} inline />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </BlockFrame>
  );
}
