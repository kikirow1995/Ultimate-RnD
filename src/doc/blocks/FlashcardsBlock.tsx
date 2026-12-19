import { useLayoutEffect, useReducer, useRef, type KeyboardEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, PartyPopper, RefreshCw, RotateCcw, RotateCw, Shuffle } from 'lucide-react';
import { Button, IconButton, Kbd, ProgressRing } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import type { FlashcardsSpec } from '../spec';
import { deckReducer, deckSummary, initDeck, isDone, type Mark } from './parts/deck';
import { Flashcard } from './parts/Flashcard';
import { useAnnouncement, useCalmMotion } from './parts/hooks';

export function FlashcardsBlock({ spec, raw, sources, onCitationClick }: BlockProps<'flashcards'>) {
  return (
    <BlockFrame lang="flashcards" title={spec.title} raw={raw} sources={sources} onCitationClick={onCitationClick}>
      {/* A changed deck starts fresh. */}
      <Deck key={raw} cards={spec.cards} sources={sources} onCitationClick={onCitationClick} />
    </BlockFrame>
  );
}

interface DeckProps {
  cards: FlashcardsSpec['cards'];
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

const pill =
  'inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[13px] px-3 text-[14px] font-medium whitespace-nowrap transition-[background-color,border-color,transform] active:scale-[0.98] @min-[30rem]:flex-none @min-[30rem]:px-5';

const plain = (md: string) => md.replace(/[*_`#>]/g, '').replace(/\[(\d[\d,\s–-]*)\]/g, '').trim();

function Deck({ cards, sources, onCitationClick }: DeckProps) {
  const [s, dispatch] = useReducer(deckReducer, cards.length, initDeck);
  const calm = useCalmMotion();
  const coarse = useMediaQuery('(pointer: coarse)');
  const done = isDone(s);
  const n = s.order.length;
  const card = cards[s.order[s.pos] ?? 0];
  const { known, again, total } = deckSummary(s);
  const practising = n < s.count;
  const go = (delta: 1 | -1) => dispatch({ type: 'go', delta });
  const flip = () => dispatch({ type: 'flip' });
  const mark = (m: Mark) => dispatch({ type: 'mark', mark: m });

  // Moving, flipping and marking replace the focused card or button with a new one. Keep
  // keyboard focus in the deck (on the card, or on the next thing to press) instead of
  // letting it fall back to the page, where Space would scroll and arrows do nothing.
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRef<'card' | 'action' | null>(null);
  const keep = (where: 'card' | 'action') => {
    if (root.current?.contains(document.activeElement)) refocus.current = where;
  };
  useLayoutEffect(() => {
    const want = refocus.current;
    refocus.current = null;
    const el = root.current;
    const active = document.activeElement;
    // Still on something usable in the deck (a button that just became disabled doesn't count).
    if (!want || !el || (active && active !== document.body && el.contains(active) && !active.matches(':disabled'))) return;
    el.querySelector<HTMLElement>(want === 'card' ? '[aria-roledescription="flashcard"]' : '[data-deck-action]')?.focus({ preventScroll: true });
  });

  const said = useAnnouncement(
    done
      ? `Deck finished. You knew ${known} of ${total}.`
      : s.flipped
        ? `Answer: ${plain(card.back)}`
        : `Card ${s.pos + 1} of ${n}: ${plain(card.front)}`,
    150,
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (done) return;
      e.preventDefault();
      keep('card');
      go(e.key === 'ArrowRight' ? 1 : -1);
    } else if ((e.key === ' ' || e.key === 'Enter') && !done && !target.closest('button, a')) {
      e.preventDefault();
      flip();
    }
  };

  return (
    <div ref={root} className="not-prose @container" onKeyDown={onKeyDown}>
      <div className="mx-auto flex max-w-[36rem] flex-col gap-3">
        <div className="flex min-h-9 items-center justify-between gap-2">
          <p className="text-[13px] text-fg-muted tabular" aria-hidden={done}>
            {done ? (
              <span className="font-medium text-fg">Round complete</span>
            ) : (
              <>
                <span className="font-semibold text-fg">{s.pos + 1}</span> / {n}
                {practising && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-accent-ink">Practice round</span>}
              </>
            )}
          </p>
          {s.count > 1 && (
            <button
              type="button"
              aria-pressed={s.shuffled}
              onClick={() => dispatch({ type: 'shuffle' })}
              className={cn(
                '-mr-2 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors',
                s.shuffled ? 'bg-accent-soft text-accent-ink' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
              )}
            >
              <Shuffle size={14} aria-hidden />
              Shuffle
            </button>
          )}
        </div>

        {done ? (
          <Summary
            known={known}
            again={again}
            total={total}
            onPractise={() => {
              keep('action');
              dispatch({ type: 'practise' });
            }}
            onRestart={() => {
              keep('action');
              dispatch({ type: 'restart' });
            }}
          />
        ) : (
          <>
            <Flashcard
              front={card.front}
              back={card.back}
              flipped={s.flipped}
              cardKey={`${s.order.join('.')}:${s.pos}`}
              dir={s.dir}
              below={n - 1 - s.pos}
              calm={calm}
              coarse={coarse}
              label={`Card ${s.pos + 1} of ${n}, ${s.flipped ? 'answer' : 'question'} side`}
              onFlip={flip}
              onSwipe={n > 1 ? go : undefined}
              sources={sources}
              onCitationClick={onCitationClick}
            />
            <div className="flex items-center justify-between gap-2">
              <IconButton
                icon={ChevronLeft}
                label="Previous card"
                variant="secondary"
                disabled={s.pos === 0}
                onClick={() => {
                  keep('card');
                  go(-1);
                }}
              />
              <div className="flex min-w-0 flex-1 justify-center gap-2">
                {s.flipped ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        keep('action');
                        mark('again');
                      }}
                      className={cn(pill, 'border border-line bg-surface-2 text-fg hover:bg-surface-3')}
                    >
                      <RotateCcw size={17} aria-hidden />
                      Again
                    </button>
                    <button
                      type="button"
                      data-deck-action
                      onClick={() => {
                        keep('action');
                        mark('know');
                      }}
                      className={cn(pill, 'border border-success/25 bg-success-soft text-success hover:border-success/50')}
                    >
                      <Check size={17} aria-hidden />
                      Know it
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-deck-action
                    onClick={() => {
                      keep('action');
                      flip();
                    }}
                    className={cn(pill, 'bg-accent-soft text-accent-ink hover:bg-accent/20 @min-[30rem]:px-6')}
                  >
                    <RotateCw size={17} aria-hidden />
                    Show answer
                  </button>
                )}
              </div>
              <IconButton
                icon={ChevronRight}
                label="Next card"
                variant="secondary"
                disabled={s.pos >= n - 1}
                onClick={() => {
                  keep('card');
                  go(1);
                }}
              />
            </div>
            <Progress order={s.order} pos={s.pos} marks={s.marks} />
            <p className="hidden items-center justify-center gap-1.5 text-[11.5px] text-fg-faint [@media(hover:hover)_and_(pointer:fine)]:flex">
              <Kbd>Space</Kbd> flip
              <span className="mx-1" />
              <Kbd>←</Kbd>
              <Kbd>→</Kbd> move
            </p>
          </>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

/** Position dots for small decks (marked cards filled), a slim bar for big ones. */
function Progress({ order, pos, marks }: { order: number[]; pos: number; marks: Partial<Record<number, Mark>> }) {
  if (order.length < 2) return null;
  if (order.length > 18)
    return (
      <div aria-hidden className="mx-auto h-1 w-40 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-accent-gradient transition-[width] duration-300" style={{ width: `${((pos + 1) / order.length) * 100}%` }} />
      </div>
    );
  return (
    <div aria-hidden className="flex items-center justify-center gap-1.5">
      {order.map((card, p) => (
        <span
          key={card}
          className={cn(
            'h-1.5 rounded-full transition-all duration-300',
            p === pos ? 'w-5 bg-accent' : cn('w-1.5', marks[card] ? 'bg-fg-subtle' : 'bg-line-strong'),
          )}
        />
      ))}
    </div>
  );
}

function Summary({ known, again, total, onPractise, onRestart }: { known: number; again: number; total: number; onPractise: () => void; onRestart: () => void }) {
  const share = total ? known / total : 0;
  const all = known === total;
  return (
    <div className="flex animate-fade-up flex-col items-center gap-4 rounded-[22px] border border-line bg-surface-2 bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_oklab,var(--accent)_10%,transparent),transparent_65%)] px-6 pt-7 pb-6 text-center">
      <ProgressRing value={share} size={88} stroke={7}>
        {all ? <PartyPopper size={28} className="text-accent-ink" aria-hidden /> : <span className="text-[18px] font-semibold text-fg">{Math.round(share * 100)}%</span>}
      </ProgressRing>
      <div>
        <p className="font-display text-[24px] leading-tight font-semibold tracking-tight text-fg">
          {all ? `You knew all ${total}` : `You knew ${known} of ${total}`}
        </p>
        <p className="mt-1 text-[14px] text-fg-muted">
          {all ? 'Every card is marked as known.' : `${again} ${again === 1 ? 'card' : 'cards'} to practise again.`}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {again > 0 && (
          <Button variant="primary" icon={RotateCcw} onClick={onPractise} data-deck-action>
            Practise {again} again
          </Button>
        )}
        <Button variant="secondary" icon={RefreshCw} onClick={onRestart} data-deck-action={again > 0 ? undefined : true}>
          Start over
        </Button>
      </div>
    </div>
  );
}
