/**
 * Shared pointer/keyboard behaviour for document and folder cards:
 * - right-click, the "…" button or the context-menu key open the card's menu;
 * - on touch, a long press enters multi-select (when the page supports it) or opens the menu;
 * - in selection mode (or with ⇧ / ⌘ / Ctrl) a click toggles selection instead of opening;
 * - Space toggles selection on the focused card.
 */
import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { MenuAnchor, MenuItem } from '@/components/ui';
import { useLongPress } from '@/lib/hooks';

export type SelectEvent = MouseEvent | KeyboardEvent;

export interface CardInteractionOptions {
  /** The page supports multi-select. Called with the requested state and the triggering event. */
  onSelectedChange?: (selected: boolean, e?: SelectEvent) => void;
  /** Selection mode is on: plain clicks toggle. */
  selectable?: boolean;
  selected?: boolean;
  /** Built lazily when the menu opens. */
  menuItems: () => MenuItem[];
}

const isControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-card-control]');

export function useCardInteractions({ onSelectedChange, selectable, selected, menuItems }: CardInteractionOptions) {
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; items: MenuItem[] } | null>(null);
  const pointerType = useRef('mouse');
  const lastLongPress = useRef(0);
  const opts = useRef({ onSelectedChange, selected, menuItems });
  opts.current = { onSelectedChange, selected, menuItems };

  const openMenu = useCallback((anchor: MenuAnchor) => setMenu({ anchor, items: opts.current.menuItems() }), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const longPress = useLongPress((pos) => {
    const now = Date.now();
    // Android fires both the timer and a contextmenu event for one press.
    if (now - lastLongPress.current < 900) return;
    lastLongPress.current = now;
    const { onSelectedChange: change, selected: isSelected } = opts.current;
    if (pointerType.current !== 'mouse' && change) {
      if (!isSelected) change(true);
      return;
    }
    openMenu(pos);
  });

  const rootProps = {
    onPointerDown: (e: PointerEvent) => {
      pointerType.current = e.pointerType;
      if (!isControl(e.target)) longPress.onPointerDown(e);
    },
    onPointerMove: longPress.onPointerMove,
    onPointerUp: longPress.onPointerUp,
    onPointerCancel: longPress.onPointerCancel,
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      if (e.clientX === 0 && e.clientY === 0) {
        // Opened from the keyboard (context-menu key / Shift+F10).
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        openMenu({ x: r.left + 16, y: r.top + 16 });
        return;
      }
      if (pointerType.current === 'mouse') lastLongPress.current = 0;
      longPress.onContextMenu(e);
    },
    onClickCapture: (e: MouseEvent) => {
      if (isControl(e.target)) return;
      if (longPress.wasLongPress()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!onSelectedChange) return;
      if (selectable || e.shiftKey || e.metaKey || e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        onSelectedChange(!selected, e);
      }
    },
  };

  const linkProps = {
    draggable: false,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === ' ' && onSelectedChange) {
        e.preventDefault();
        onSelectedChange(!selected, e);
      }
    },
  };

  /** For the visible "…" button. */
  const openMenuFromButton = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    if (menu) setMenu(null);
    else openMenu({ x: r.left, y: r.top, w: r.width, h: r.height });
  };

  return { menu, closeMenu, rootProps, linkProps, openMenuFromButton };
}
