import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Horizontal (and optionally vertical) scroll container with soft edge shadows that show
 * where more content is hidden. It becomes a keyboard-focusable region only when it
 * actually overflows.
 */
export function ScrollArea({
  children,
  className,
  innerClassName,
  label,
  style,
}: {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  /** Accessible name of the scroll region (e.g. "Table: Largest producers"). */
  label?: string;
  style?: CSSProperties;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useLayoutEffect(() => {
    const el = inner.current;
    const wrap = outer.current;
    if (!el || !wrap) return;
    const update = () => {
      const maxX = el.scrollWidth - el.clientWidth;
      const maxY = el.scrollHeight - el.clientHeight;
      wrap.dataset.left = String(el.scrollLeft > 1);
      wrap.dataset.right = String(el.scrollLeft < maxX - 1);
      wrap.dataset.bottom = String(el.scrollTop < maxY - 1);
      setScrollable(maxX > 1 || maxY > 1);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={outer} className={cn('urnd-scroll', className)} style={style}>
      <div
        ref={inner}
        className={cn('urnd-scroll-inner', innerClassName)}
        tabIndex={scrollable ? 0 : undefined}
        role={scrollable ? 'region' : undefined}
        aria-label={scrollable ? label : undefined}
      >
        {children}
      </div>
    </div>
  );
}
