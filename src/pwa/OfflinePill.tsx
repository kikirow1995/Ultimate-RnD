/**
 * A small glass pill while the device is offline (at the top on phones, at the bottom on larger
 * screens, clear of each page's own buttons): reading works, research needs a connection. Shows "Back online" briefly when the connection returns.
 * After a few seconds it shrinks to "Offline" so it never sits on top of page controls for long
 * (tap, or hover with a mouse, to read the details again).
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { Wifi, WifiOff } from 'lucide-react';
import { useOnline } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type Phase = 'hidden' | 'offline' | 'back';

const COMPACT_AFTER = 6000;
const BACK_ONLINE_FOR = 2600;

export function OfflinePill({ forceOffline }: { forceOffline?: boolean } = {}) {
  const online = useOnline() && !forceOffline;
  const reduce = useReducedMotionConfig();
  const [phase, setPhase] = useState<Phase>(online ? 'hidden' : 'offline');
  const [expanded, setExpanded] = useState(true);
  const [hover, setHover] = useState(false);
  const wasOffline = useRef(!online);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setPhase('offline');
      setExpanded(true);
      setHover(false);
      const t = setTimeout(() => setExpanded(false), COMPACT_AFTER);
      return () => clearTimeout(t);
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setPhase('back');
    const t = setTimeout(() => setPhase('hidden'), BACK_ONLINE_FOR);
    return () => clearTimeout(t);
  }, [online]);

  const showText = expanded || hover || phase === 'back';

  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 lg:top-auto lg:bottom-6 lg:left-[var(--sidebar-w,0px)]',
        // Phones and tablets: under the top bar while it spells things out, between the bar's buttons once it is small.
        showText ? 'top-[calc(var(--safe-top)+60px)]' : 'top-[calc(var(--safe-top)+10px)]',
      )}
      role="status"
      aria-live="polite"
    >
      <AnimatePresence>
        {phase !== 'hidden' && (
          <motion.button
            key="pill"
            type="button"
            onClick={() => phase === 'offline' && setExpanded((v) => !v)}
            onHoverStart={() => setHover(true)}
            onHoverEnd={() => setHover(false)}
            aria-expanded={phase === 'offline' ? showText : undefined}
            aria-label={phase === 'offline' && !showText ? 'Offline. Tap for details.' : undefined}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
            transition={{ type: 'spring', damping: 26, stiffness: 340 }}
            layout={!reduce}
            className={cn(
              'glass pointer-events-auto flex max-w-full items-center gap-2 overflow-hidden rounded-full border py-1.5 pr-3.5 pl-2.5 text-[13px] shadow-pop',
              phase === 'back' ? 'border-success/40' : 'border-line-strong',
            )}
          >
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full',
                phase === 'back' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
              )}
              aria-hidden
            >
              {phase === 'back' ? <Wifi size={14} strokeWidth={2.4} /> : <WifiOff size={14} strokeWidth={2.4} />}
            </span>
            <motion.span layout={!reduce} className="min-w-0 text-left leading-snug">
              {phase === 'back' ? (
                <span className="font-semibold text-fg">Back online</span>
              ) : (
                <>
                  <span className="font-semibold text-fg">Offline</span>
                  {showText && <span className="text-fg-muted"> · Reading works. Research needs a connection.</span>}
                </>
              )}
            </motion.span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
