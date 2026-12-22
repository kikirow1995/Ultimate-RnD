import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/hooks';
import { useLayer } from './layers';
import { Sheet } from './Sheet';

export type MenuItem =
  | {
      type?: 'item';
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      danger?: boolean;
      disabled?: boolean;
      /** Right-aligned hint, e.g. a shortcut. */
      hint?: string;
      checked?: boolean;
    }
  | { type: 'separator' }
  | { type: 'label'; label: string };

export interface MenuAnchor {
  x: number;
  y: number;
  /** Width/height of the anchor element (for aligning under a button). */
  w?: number;
  h?: number;
}

/**
 * Controlled menu: a popover at `anchor` on larger screens, an action sheet on phones.
 * Use for context menus (long-press / right-click).
 */
export function MenuPopover({
  open,
  anchor,
  items,
  onClose,
  title,
  align = 'start',
  returnFocus,
}: {
  open: boolean;
  anchor: MenuAnchor | null;
  items: MenuItem[];
  onClose: () => void;
  /** Shown as the action-sheet title on phones. */
  title?: string;
  align?: 'start' | 'end';
  /** The button that opened it: keyboard focus goes back there when the menu closes (by default, what had focus as it opened). */
  returnFocus?: HTMLElement | null;
}) {
  const isDesktop = useMediaQuery('(min-width: 640px)');
  const ref = useRef<HTMLDivElement>(null);
  // On phones it is a sheet, which looks after itself.
  const onTop = useLayer(open && isDesktop);
  // What had focus as it opened, read while rendering (before an item can take focus).
  const openedFrom = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    const el = document.activeElement;
    openedFrom.current = el instanceof HTMLElement && el !== document.body ? el : null;
  }
  wasOpen.current = open;
  const focusBack = () => {
    const el = latest.current.returnFocus ?? openedFrom.current;
    if (el?.isConnected) el.focus({ preventScroll: true });
  };
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [active, setActive] = useState(-1);
  const selectable = items.map((it, i) => ({ it, i })).filter(({ it }) => (it.type ?? 'item') === 'item' && !(it as { disabled?: boolean }).disabled);

  useLayoutEffect(() => {
    if (!open || !anchor || !isDesktop || !ref.current) return;
    const el = ref.current;
    const { width, height } = el.getBoundingClientRect();
    const margin = 8;
    let left = align === 'end' ? anchor.x + (anchor.w ?? 0) - width : anchor.x;
    let top = anchor.y + (anchor.h ?? 0) + 6;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - width - margin;
    if (left < margin) left = margin;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, anchor.y - height - 6);
    setPos({ left, top });
  }, [open, anchor, isDesktop, align, items.length]);

  // The latest props and highlight for the listeners below, which stay bound while it is open.
  const latest = useRef({ onClose, items, active, selectable, returnFocus });
  useLayoutEffect(() => {
    latest.current = { onClose, items, active, selectable, returnFocus };
  });

  // Nothing highlighted each time it opens.
  useEffect(() => {
    if (open) setActive(-1);
  }, [open]);

  useEffect(() => {
    if (!open || !isDesktop) return;
    const back = focusBack;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) latest.current.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!onTop()) return;
      const { onClose, items, active, selectable } = latest.current;
      if (e.key === 'Escape') {
        onClose();
        back();
      }
      // Tab leaves the menu: close it and carry on from the button that opened it.
      if (e.key === 'Tab') {
        onClose();
        back();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = selectable.findIndex((s) => s.i === active);
        const next = e.key === 'ArrowDown' ? (idx + 1) % selectable.length : (idx - 1 + selectable.length) % selectable.length;
        const i = selectable[next]?.i ?? -1;
        setActive(i);
        latest.current.active = i;
        // Real focus on the item, so screen readers announce it.
        ref.current?.querySelector<HTMLElement>(`[data-menu-index="${i}"]`)?.focus({ preventScroll: true });
      }
      // On a focused item, Enter clicks it; this is for an item highlighted by the mouse.
      if (e.key === 'Enter' && active >= 0 && !ref.current?.contains(document.activeElement)) {
        e.preventDefault();
        const it = items[active] as Extract<MenuItem, { onSelect: () => void }>;
        onClose();
        back();
        it.onSelect();
      }
    };
    const onScroll = () => latest.current.onClose();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, isDesktop, onTop]);

  const renderItems = (sheet: boolean) =>
    items.map((it, i) => {
      if (it.type === 'separator') return <div key={i} className="my-1 h-px bg-line" role="separator" />;
      if (it.type === 'label')
        return (
          <div key={i} className="px-3 pt-2 pb-1 text-[11.5px] font-semibold tracking-wide text-fg-subtle uppercase">
            {it.label}
          </div>
        );
      const Icon = it.icon;
      return (
        <button
          key={i}
          type="button"
          role="menuitem"
          tabIndex={sheet ? undefined : -1}
          data-menu-index={i}
          disabled={it.disabled}
          onMouseEnter={() => setActive(i)}
          onClick={() => {
            onClose();
            // Back to what opened the menu first: a dialog this opens hands focus back to there, not to an item that has gone.
            focusBack();
            it.onSelect();
          }}
          className={cn(
            'flex w-full items-center gap-3 rounded-[10px] px-3 text-left transition-colors disabled:opacity-40',
            sheet ? 'h-12 text-[15.5px]' : 'h-9 text-[13.5px]',
            it.danger ? 'text-danger' : 'text-fg',
            active === i ? (it.danger ? 'bg-danger-soft' : 'bg-surface-2') : 'hover:bg-surface-2',
          )}
        >
          {Icon && <Icon size={sheet ? 19 : 16} className={cn('shrink-0', it.danger ? 'text-danger' : 'text-fg-subtle')} aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{it.label}</span>
          {it.checked && <Check size={16} className="text-accent-ink" aria-hidden />}
          {it.hint && <span className="text-[12px] text-fg-subtle">{it.hint}</span>}
        </button>
      );
    });

  if (!isDesktop) {
    return (
      <Sheet open={open} onClose={onClose} title={title} size="sm" bodyClassName="px-3 pb-[max(12px,var(--safe-bottom))]">
        <div role="menu" className="flex flex-col py-1">
          {renderItems(true)}
        </div>
      </Sheet>
    );
  }

  return createPortal(
    <AnimatePresence>
      {open && anchor && (
        <motion.div
          ref={ref}
          role="menu"
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.14 }}
          style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
          className="fixed z-[90] min-w-[220px] max-w-[320px] rounded-[14px] border border-line bg-surface p-1.5 shadow-pop"
        >
          {renderItems(false)}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Uncontrolled dropdown attached to a trigger element:
 *   <Menu items={items}><IconButton icon={MoreHorizontal} label="More" /></Menu>
 */
export function Menu({
  items,
  children,
  align = 'end',
  title,
}: {
  items: MenuItem[];
  children: ReactElement<{ onClick?: (e: React.MouseEvent<HTMLElement>) => void; 'aria-haspopup'?: string; 'aria-expanded'?: boolean }>;
  align?: 'start' | 'end';
  title?: string;
}) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const trigger = cloneElement(children, {
    'aria-haspopup': 'menu',
    'aria-expanded': !!anchor,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      e.preventDefault();
      children.props.onClick?.(e);
      const r = e.currentTarget.getBoundingClientRect();
      setOpener(e.currentTarget);
      setAnchor((cur) => (cur ? null : { x: r.left, y: r.top, w: r.width, h: r.height }));
    },
  });
  return (
    <>
      {trigger}
      <MenuPopover open={!!anchor} anchor={anchor} items={items} onClose={() => setAnchor(null)} align={align} title={title} returnFocus={opener} />
    </>
  );
}
