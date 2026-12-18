import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { useLocation } from 'wouter';
import { useUI } from '@/stores/ui';
import { PaletteDialog } from './palette/PaletteDialog';
import { warmSearchIndex } from './searchIndex';

/**
 * ⌘K palette: search documents/folders/tags and run commands. Open state: useUI().paletteOpen.
 * Mounted once in App (which also binds ⌘/Ctrl-K and "/").
 */
export function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPaletteOpen);
  const [location] = useLocation();
  const opener = useRef<HTMLElement | null>(null);

  // Build the search index while the browser is idle, so the first search is instant.
  useEffect(() => warmSearchIndex(), []);

  // Remember what had focus before opening (synchronously, before the field takes it).
  useEffect(
    () =>
      useUI.subscribe((s, prev) => {
        if (s.paletteOpen && !prev.paletteOpen) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }),
    [],
  );

  // Navigating elsewhere (back button, a link) closes it.
  const shownAt = useRef(location);
  useEffect(() => {
    if (!open) shownAt.current = location;
    else if (shownAt.current !== location) setOpen(false);
  }, [open, location, setOpen]);

  const close = useCallback(
    (opts?: { restoreFocus?: boolean }) => {
      setOpen(false);
      const el = opener.current;
      opener.current = null;
      if (opts?.restoreFocus && el?.isConnected) requestAnimationFrame(() => el.focus({ preventScroll: true }));
    },
    [setOpen],
  );

  return createPortal(<AnimatePresence>{open && <PaletteDialog key="palette" onClose={close} />}</AnimatePresence>, document.body);
}
