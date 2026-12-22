import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from '@/components/ui';
import type { Source } from '@/types';
import { clamp } from '@/lib/utils';
import { CitationContext } from './context';
import { isTouchLike } from './dom';
import { SourceDetail, SourceRows } from './SourceCard';

/** Split cited numbers into pills: runs of three or more consecutive numbers collapse ("4–6"). */
export function citationPills(numbers: number[]): number[][] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const pills: number[][] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 3) pills.push(run);
    else run.forEach((n) => pills.push([n]));
    run = [];
  };
  for (const n of sorted) {
    if (run.length && n !== run[run.length - 1] + 1) flush();
    run.push(n);
  }
  flush();
  return pills;
}

/** A citation group such as [2, 5] or [4-6], rendered as superscript source pills. */
export function CitationGroup({ numbers }: { numbers: number[] }) {
  const pills = useMemo(() => citationPills(numbers), [numbers]);
  return (
    <sup className="cite">
      {/* Word joiner: no line break between the cited word and its pills. */}
      {'\u2060'}
      {pills.map((p) => (
        <CitePill key={p[0]} numbers={p} group={numbers} />
      ))}
    </sup>
  );
}

type Mode = 'peek' | 'pinned';

/** Only one card is open at a time across the whole page. */
let active: { close: () => void } | null = null;

const OPEN_DELAY = 120;
const CLOSE_DELAY = 160;

/** Sources for some citation numbers, in order, skipping numbers the document doesn't have. */
const lookup = (numbers: readonly number[], byNumber: ReadonlyMap<number, Source>) =>
  numbers.map((n) => byNumber.get(n)).filter((s): s is Source => !!s);

/** "4–6", "2, 3" or "1, 4–6": a citation group as people read it. */
export function citationLabel(numbers: readonly number[]): string {
  return citationPills([...numbers])
    .map((p) => (p.length > 1 ? `${p[0]}–${p[p.length - 1]}` : String(p[0])))
    .join(', ');
}

/** One pill. `group` is every number of the citation it belongs to (all of [2, 3]). */
function CitePill({ numbers, group }: { numbers: number[]; group: number[] }) {
  const { byNumber, onCitationClick } = useContext(CitationContext);
  const sources = lookup(numbers, byNumber);
  const [mode, setMode] = useState<Mode | null>(null);
  const [sheet, setSheet] = useState(false);
  const pill = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const cardId = useId();
  const self = useRef({ close: () => setMode(null) }).current;

  const range = numbers.length > 1;
  const label = range ? `${numbers[0]}–${numbers[numbers.length - 1]}` : String(numbers[0]);
  const first = sources[0];
  const aria = range
    ? `Sources ${numbers[0]} to ${numbers[numbers.length - 1]}`
    : `Source ${numbers[0]}${first?.title ? `: ${first.title}` : ''}`;

  const open = (m: Mode) => {
    window.clearTimeout(timer.current);
    if (active && active !== self) active.close();
    active = self;
    setMode(m);
  };
  const close = (restoreFocus = false) => {
    window.clearTimeout(timer.current);
    if (active === self) active = null;
    setMode(null);
    if (restoreFocus) pill.current?.focus({ preventScroll: true });
  };
  const later = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (active === self) active = null;
    },
    [self],
  );

  // Pinned cards close on outside press or Escape; focus moves into the card.
  useEffect(() => {
    if (mode !== 'pinned') return;
    card.current?.focus({ preventScroll: true });
    const onDown = (e: globalThis.PointerEvent) => {
      const t = e.target as Node;
      if (card.current?.contains(t) || pill.current?.contains(t)) return;
      if (active === self) active = null;
      setMode(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [mode, self]);

  const onPillEnter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || mode === 'pinned') return;
    later(() => open('peek'), mode ? 0 : OPEN_DELAY);
  };
  const onPillLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    if (mode === 'peek') later(() => close(), CLOSE_DELAY);
    else window.clearTimeout(timer.current);
  };
  const onClick = () => {
    if (onCitationClick) {
      close();
      onCitationClick(numbers[0], group);
      return;
    }
    if (isTouchLike()) {
      close();
      setSheet(true);
      return;
    }
    if (mode === 'pinned') close(true);
    else open('pinned');
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && mode) {
      e.stopPropagation();
      close(true);
    }
  };

  if (!sources.length) return <span className="cite-missing">[{label}]</span>;

  return (
    <>
      <button
        ref={pill}
        type="button"
        className="cite-pill"
        data-open={mode ? '' : undefined}
        aria-label={aria}
        // (A page that opens its own list of sources has the pill say nothing about that.)
        aria-haspopup={onCitationClick ? undefined : 'dialog'}
        aria-expanded={onCitationClick ? undefined : mode === 'pinned' || sheet}
        aria-controls={mode === 'pinned' ? cardId : undefined}
        onPointerEnter={onPillEnter}
        onPointerLeave={onPillLeave}
        onFocus={(e) => {
          // Where a tap opens a sheet, focus also lands here when that closes: no card then.
          if (e.currentTarget.matches(':focus-visible') && !mode && !isTouchLike()) open('peek');
        }}
        onBlur={(e) => {
          if (mode === 'peek' && !card.current?.contains(e.relatedTarget as Node | null)) close();
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        <span className="sr-only">[</span>
        {label}
        <span className="sr-only">]</span>
      </button>
      {mode &&
        createPortal(
          <CitationCard
            ref={card}
            id={cardId}
            anchor={pill}
            sources={sources}
            pinned={mode === 'pinned'}
            onEnter={() => window.clearTimeout(timer.current)}
            onLeave={() => mode === 'peek' && later(() => close(), CLOSE_DELAY)}
            onClose={() => close(true)}
          />,
          document.body,
        )}
      {sheet && <GroupSheet group={group} byNumber={byNumber} onClose={() => setSheet(false)} />}
    </>
  );
}

/** Touch screens: every source of the tapped citation ([2, 3] lists both), in a sheet. */
function GroupSheet({ group, byNumber, onClose }: { group: number[]; byNumber: ReadonlyMap<number, Source>; onClose: () => void }) {
  const sources = lookup(group, byNumber);
  const many = sources.length > 1;
  return (
    <Sheet open onClose={onClose} title={many ? `Sources ${citationLabel(sources.map((s) => s.n))}` : `Source ${sources[0]?.n ?? ''}`} size="sm">
      <div className="cite-sheet">{many ? <SourceRows sources={sources} /> : sources[0] && <SourceDetail source={sources[0]} showNumber={false} />}</div>
    </Sheet>
  );
}

function CitationCard({
  ref,
  id,
  anchor,
  sources,
  pinned,
  onEnter,
  onLeave,
  onClose,
}: {
  ref: RefObject<HTMLDivElement | null>;
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
  sources: Source[];
  pinned: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current;
      const c = ref.current;
      if (!a || !c) return;
      const r = a.getBoundingClientRect();
      const w = c.offsetWidth;
      const h = c.offsetHeight;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      let top = r.bottom + 8;
      let side = 'bottom';
      if (top + h > vh - 8 && r.top - 8 - h >= 8) {
        top = r.top - 8 - h;
        side = 'top';
      }
      const left = clamp(r.left + r.width / 2 - w / 2, 8, Math.max(8, vw - w - 8));
      c.style.left = `${Math.round(left)}px`;
      c.style.top = `${Math.round(top)}px`;
      c.dataset.side = side;
    };
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [anchor, ref]);

  return (
    <div
      ref={ref}
      id={id}
      className="cite-card"
      role={pinned ? 'dialog' : 'tooltip'}
      aria-label={sources.length > 1 ? 'Sources' : `Source ${sources[0].n}`}
      tabIndex={-1}
      data-pinned={pinned ? '' : undefined}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onEnter()}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onLeave()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {sources.length > 1 ? <SourceRows sources={sources} /> : <SourceDetail source={sources[0]} />}
    </div>
  );
}
