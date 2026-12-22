/**
 * One flashcard: a 3D flip between question and answer (a cross-fade when motion is
 * reduced), swipe left/right to move through the deck, and a hint of the cards beneath.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { InlineMarkdown } from '../../InlineMarkdown';

interface Props {
  front: string;
  back: string;
  flipped: boolean;
  /** Identifies the card so moving to another one animates in. */
  cardKey: string;
  /** Direction of the last move: the new card slides in from that side. */
  dir: 1 | -1;
  /** Cards left beneath this one (draws up to two edges behind it). */
  below: number;
  calm: boolean;
  coarse: boolean;
  label: string;
  onFlip: () => void;
  onSwipe?: (delta: 1 | -1) => void;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

const SWIPE = 64;

export function Flashcard({ front, back, flipped, cardKey, dir, below, calm, coarse, label, onFlip, onSwipe, sources, onCitationClick }: Props) {
  const dragged = useRef(false);
  // The first card is simply there; later cards slide in from the side they came from.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  const long = back.length > 160;
  return (
    <div className="relative pb-3">
      {/* The rest of the deck, peeking out underneath. */}
      {below > 1 && <div aria-hidden className="absolute inset-x-6 top-4 bottom-0 rounded-[22px] border border-line bg-surface-2/70" />}
      {below > 0 && <div aria-hidden className="absolute inset-x-3 top-2 bottom-1.5 rounded-[22px] border border-line bg-surface-2" />}
      <motion.div
        key={cardKey}
        initial={!mounted.current ? false : calm ? { opacity: 0 } : { opacity: 0, x: dir * 56, rotate: dir * 1.5 }}
        animate={{ opacity: 1, x: 0, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34, opacity: { duration: 0.18 } }}
        drag={onSwipe ? 'x' : false}
        dragSnapToOrigin
        dragElastic={0.55}
        dragConstraints={{ left: 0, right: 0 }}
        onPointerDown={() => (dragged.current = false)}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={(_, info) => {
          if (!onSwipe) return;
          if (info.offset.x < -SWIPE || info.velocity.x < -500) onSwipe(1);
          else if (info.offset.x > SWIPE || info.velocity.x > 500) onSwipe(-1);
        }}
        onClick={(e) => {
          if (dragged.current || (e.target as HTMLElement).closest('a, button')) return;
          onFlip();
        }}
        style={{ touchAction: 'pan-y' }}
        className="relative cursor-pointer select-none [perspective:1600px]"
      >
        <div
          tabIndex={0}
          role="group"
          aria-roledescription="flashcard"
          aria-label={label}
          className={cn(
            'grid rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
            !calm && 'transition-transform duration-500 ease-[cubic-bezier(0.2,0.75,0.25,1)] [transform-style:preserve-3d]',
            flipped && !calm && '[transform:rotateY(180deg)]',
          )}
        >
          <Face
            hidden={flipped}
            calm={calm}
            eyebrow="Question"
            hint={coarse ? 'Tap to flip' : 'Click to flip'}
            className="border-line bg-surface-2 bg-[radial-gradient(130%_90%_at_0%_0%,color-mix(in_oklab,var(--accent)_9%,transparent),transparent_62%)]"
          >
            <p className="text-center font-display text-[22px] leading-[1.25] font-semibold tracking-tight text-balance text-fg @min-[30rem]:text-[26px]">
              <InlineMarkdown text={front} sources={sources} onCitationClick={onCitationClick} inline />
            </p>
          </Face>
          <Face
            hidden={!flipped}
            calm={calm}
            eyebrow="Answer"
            accent
            hint={coarse ? 'Tap to see the question' : 'Click to see the question'}
            className={cn(
              'border-[color-mix(in_oklab,var(--accent)_32%,var(--line))] bg-[color-mix(in_oklab,var(--accent)_8%,var(--surface-2))]',
              !calm && '[transform:rotateY(180deg)]',
            )}
          >
            <div className={cn('text-[16.5px] leading-relaxed text-fg @min-[30rem]:text-[17.5px]', long ? 'text-left' : 'text-center text-balance')}>
              <InlineMarkdown text={back} sources={sources} onCitationClick={onCitationClick} inline />
            </div>
          </Face>
        </div>
      </motion.div>
    </div>
  );
}

function Face({
  hidden,
  calm,
  eyebrow,
  hint,
  accent,
  className,
  children,
}: {
  hidden: boolean;
  calm: boolean;
  eyebrow: string;
  hint: string;
  accent?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={hidden}
      inert={hidden}
      className={cn(
        'flex min-h-[14rem] flex-col rounded-[22px] border px-5 pt-4 pb-3.5 shadow-[0_18px_40px_-24px_rgb(0_0_0/0.45)] [grid-area:1/1] @min-[30rem]:min-h-[16rem] @min-[30rem]:px-7',
        calm ? cn('transition-opacity duration-200', hidden && 'opacity-0') : '[backface-visibility:hidden]',
        className,
      )}
    >
      <p className={cn('text-[11.5px] font-semibold tracking-[0.06em] uppercase', accent ? 'text-accent-ink' : 'text-fg-subtle')}>{eyebrow}</p>
      <div className="flex flex-1 items-center justify-center py-5">{children}</div>
      <p aria-hidden className="flex items-center justify-center gap-1.5 text-[12px] text-fg-faint">
        <RotateCw size={12} />
        {hint}
      </p>
    </div>
  );
}
