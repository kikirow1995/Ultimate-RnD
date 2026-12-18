/** Page shortcuts: ⌘/Ctrl-A select all, Esc leaves selection, Delete trashes (with Undo). */
import { useEffect, useRef } from 'react';
import type { Items } from '../ops';
import { splitKeys } from '../logic/selection';
import type { Selection } from './useSelection';

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function useLibraryKeys(selection: Selection, onTrash: (items: Items) => void) {
  const latest = useRef({ selection, onTrash });
  latest.current = { selection, onTrash };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target)) return;
      // Dialogs and menus own the keyboard while open.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      const { selection: sel, onTrash: trash } = latest.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        sel.selectAll();
      } else if (e.key === 'Escape' && sel.mode) {
        e.preventDefault();
        sel.exit();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (sel.count) {
          e.preventDefault();
          trash(sel.items);
          return;
        }
        const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const key = focused?.closest('[data-item-key]')?.getAttribute('data-item-key');
        if (key) {
          e.preventDefault();
          trash(splitKeys([key]));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
