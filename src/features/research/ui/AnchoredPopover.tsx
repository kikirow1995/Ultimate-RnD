import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useLayer } from '@/components/ui/layers';

/**
 * A popover pinned under (or above, when there is no room) a trigger element. Closes on
 * Escape and outside clicks, follows the trigger while the page scrolls. Desktop only:
 * phones use a Sheet for the same content.
 */
export function AnchoredPopover({
  open,
  anchorRef,
  onClose,
  children,
  minWidth = 360,
  maxHeight = 460,
  label,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  minWidth?: number;
  maxHeight?: number;
  label?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onTop = useLayer(open);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; height: number; above: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      if (!a) return;
      const margin = 10;
      const width = Math.min(Math.max(a.width, minWidth), window.innerWidth - margin * 2);
      const left = Math.min(Math.max(margin, a.left), window.innerWidth - width - margin);
      const below = window.innerHeight - a.bottom - margin - 6;
      const aboveSpace = a.top - margin - 6;
      const above = below < Math.min(maxHeight, 320) && aboveSpace > below;
      const height = Math.min(maxHeight, above ? aboveSpace : below);
      const top = above ? a.top - 6 - height : a.bottom + 6;
      setPos({ left, top, width, height, above });
    };
    place();
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      place();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open, anchorRef, minWidth, maxHeight]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onTop()) {
        onClose();
        anchorRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, anchorRef, onTop]);

  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          initial={{ opacity: 0, scale: 0.97, y: pos.above ? 6 : -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.height, transformOrigin: pos.above ? 'bottom left' : 'top left' }}
          className="fixed z-[90] flex flex-col overflow-hidden rounded-[18px] border border-line bg-surface shadow-pop"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
