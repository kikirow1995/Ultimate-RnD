import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownToLine, CornerLeftUp, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { scrollBehavior } from '../lib/dom';
import { onScrollFraction } from '../hooks/scrollProgress';
import { onSourceRequest } from '../lib/sourceJump';

const SHOW_BACK_FOR_MS = 14_000;

function Pill({ children, label }: { children: ReactNode; label: string }) {
  return (
    <motion.div
      role="region"
      aria-label={label}
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.97 }}
      transition={{ type: 'spring', damping: 30, stiffness: 420 }}
      className="pointer-events-auto flex h-11 items-center rounded-full border border-line bg-bg-elev/92 pr-1 pl-1 text-[14px] font-medium text-fg shadow-pop backdrop-blur-xl"
    >
      {children}
    </motion.div>
  );
}

/** "Back to the text" after a citation jumped down to the Sources list. */
function useBackToText(): [number | null, () => void] {
  const [fromY, setFromY] = useState<number | null>(null);

  useEffect(() => onSourceRequest((jump) => setFromY(jump.fromY > 200 ? jump.fromY : null)), []);

  useEffect(() => {
    if (fromY === null) return;
    const hide = window.setTimeout(() => setFromY(null), SHOW_BACK_FOR_MS);
    // Once the jump has finished, scrolling back up by hand also clears it.
    let armed = false;
    const arm = window.setTimeout(() => (armed = true), 1200);
    const stop = onScrollFraction(() => {
      if (armed && Math.abs(window.scrollY - fromY) < 240) setFromY(null);
    });
    return () => {
      window.clearTimeout(hide);
      window.clearTimeout(arm);
      stop();
    };
  }, [fromY]);

  return [fromY, () => setFromY(null)];
}

/**
 * Floating helpers above the toolbar: "Continue where you left off" when a half-read
 * document opens, and "Back to the text" after jumping to a source.
 */
export function ReadingPills({ offer, onResume, onDismiss }: { offer: number | null; onResume: () => void; onDismiss: () => void }) {
  const [fromY, clearBack] = useBackToText();

  const back = () => {
    if (fromY !== null) window.scrollTo({ top: fromY, behavior: scrollBehavior() });
    clearBack();
  };

  return (
    <div
      className={cn(
        'doc-chrome pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4',
        'bottom-[calc(var(--safe-bottom)+86px)] lg:right-[var(--doc-push)] lg:bottom-7 lg:left-[var(--sidebar-w)]',
      )}
    >
      <AnimatePresence>
        {fromY !== null ? (
          <Pill key="back" label="Back to the text">
            <button type="button" onClick={back} className="flex h-9 items-center gap-2 rounded-full px-3.5 hover:bg-surface-2">
              <CornerLeftUp size={16} className="text-accent-ink" aria-hidden />
              Back to the text
            </button>
          </Pill>
        ) : offer !== null ? (
          <Pill key="continue" label="Continue reading">
            <button type="button" onClick={onResume} className="flex h-9 items-center gap-2 rounded-full px-3.5 hover:bg-surface-2">
              <ArrowDownToLine size={16} className="text-accent-ink" aria-hidden />
              Continue where you left off
              <span className="text-fg-subtle tabular">{Math.round(offer * 100)}%</span>
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss"
              className="grid size-9 place-items-center rounded-full text-fg-subtle hover:bg-surface-2 hover:text-fg"
            >
              <X size={16} aria-hidden />
            </button>
          </Pill>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
