import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/hooks';
import { useLayer } from './layers';

export type SheetSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const desktopWidths: Record<SheetSize, string> = {
  sm: 'sm:max-w-[420px]',
  md: 'sm:max-w-[560px]',
  lg: 'sm:max-w-[720px]',
  xl: 'sm:max-w-[960px]',
  full: 'sm:max-w-[min(1200px,94vw)]',
};

const TABBABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex], [contenteditable="true"]';

/** Whether an element takes up space (test environments without layout count everything as shown). */
function isRendered(el: HTMLElement): boolean {
  return typeof el.checkVisibility === 'function' ? el.checkVisibility() : true;
}

let openCount = 0;

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: SheetSize;
  /** Hide the default header (render your own). */
  bare?: boolean;
  className?: string;
  /** Extra classes for the scrollable body. */
  bodyClassName?: string;
  /** Prevent closing by tapping the backdrop / dragging (e.g. while saving). */
  dismissible?: boolean;
  /** On phones, take (almost) the full height. */
  tall?: boolean;
  /** Accessible name when there is no `title` (e.g. `bare` sheets with their own header). */
  ariaLabel?: string;
  /** Id of an element inside the sheet that names it (alternative to `ariaLabel`). */
  ariaLabelledBy?: string;
}

/**
 * Bottom sheet on phones (drag down to dismiss), centred dialog on larger screens.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  bare,
  className,
  bodyClassName,
  dismissible = true,
  tall,
  ariaLabel,
  ariaLabelledBy,
}: SheetProps) {
  const isDesktop = useMediaQuery('(min-width: 640px)');
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onTop = useLayer(open);
  // The latest values, so re-rendering the parent (a new onClose each render, typing in a field)
  // never re-runs the open/close effect, which would move focus out and back.
  const latest = useRef({ onClose, dismissible });
  useEffect(() => {
    latest.current = { onClose, dismissible };
  });

  // What had focus when it opened, read while rendering: a field inside with autoFocus takes
  // focus during the commit, before any effect could look.
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  wasOpen.current = open;

  useEffect(() => {
    if (!open) return;
    const restoreTo = restoreRef.current;
    openCount++;
    document.documentElement.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (!onTop()) return;
      if (e.key === 'Escape' && latest.current.dismissible) latest.current.onClose();
      if (e.key === 'Tab' && panelRef.current) {
        // Only what Tab can really reach: not the unchosen options of a group, nor anything hidden.
        const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0 && isRendered(el));
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      const el = panelRef.current;
      if (!el || el.contains(document.activeElement)) return;
      const auto = el.querySelector<HTMLElement>('[data-autofocus], [autofocus]');
      (auto ?? el).focus({ preventScroll: true });
    }, 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      openCount = Math.max(0, openCount - 1);
      if (openCount === 0) document.documentElement.style.overflow = '';
      // Back to what opened it; if that has gone (a toast, a menu item), to the page.
      const target = restoreTo?.isConnected && restoreTo !== document.body ? restoreTo : document.getElementById('main');
      target?.focus({ preventScroll: true });
    };
  }, [open, onTop]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (dismissible && (info.offset.y > 120 || info.velocity.y > 600)) onClose();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6" role="presentation">
          <motion.div
            className="absolute inset-0 bg-overlay backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => dismissible && onClose()}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : ariaLabelledBy}
            aria-label={title || ariaLabelledBy ? undefined : ariaLabel}
            tabIndex={-1}
            className={cn(
              'relative flex w-full flex-col overflow-hidden border border-line bg-surface shadow-pop outline-none',
              'rounded-t-[28px] sm:rounded-[24px]',
              tall ? 'max-h-[94dvh] min-h-[70dvh] sm:min-h-0' : 'max-h-[92dvh]',
              'sm:max-h-[86dvh]',
              desktopWidths[size],
              className,
            )}
            initial={isDesktop ? { opacity: 0, scale: 0.96, y: 8 } : { y: '100%' }}
            animate={isDesktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
            exit={isDesktop ? { opacity: 0, scale: 0.97, y: 6 } : { y: '100%' }}
            transition={isDesktop ? { duration: 0.22, ease: [0.16, 1, 0.3, 1] } : { type: 'spring', damping: 34, stiffness: 380 }}
            drag={!isDesktop && dismissible ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            dragListener={!isDesktop}
            onDragEnd={onDragEnd}
          >
            {!isDesktop && (
              <div className="flex shrink-0 justify-center pt-2.5 pb-1" aria-hidden>
                <div className="h-1.5 w-10 rounded-full bg-line-strong" />
              </div>
            )}
            {!bare && (title || description) && (
              <div className="flex shrink-0 items-start gap-3 px-5 pt-3 pb-3 sm:px-6 sm:pt-5">
                <div className="min-w-0 flex-1">
                  {title && (
                    <h2 id={titleId} className="text-[18px] font-semibold tracking-tight text-fg">
                      {title}
                    </h2>
                  )}
                  {description && <div className="mt-1 text-sm text-fg-muted">{description}</div>}
                </div>
                {dismissible && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="-mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    <X size={19} />
                  </button>
                )}
              </div>
            )}
            <div
              className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6', bodyClassName)}
              onPointerDownCapture={(e) => {
                // Let the content scroll on phones without dragging the sheet.
                if (!isDesktop && (e.currentTarget.scrollTop > 0 || (e.target as HTMLElement).closest('input,textarea,select,[data-no-drag]'))) e.stopPropagation();
              }}
            >
              {children}
            </div>
            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 pb-[max(0.875rem,var(--safe-bottom))] sm:px-6 sm:pb-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
