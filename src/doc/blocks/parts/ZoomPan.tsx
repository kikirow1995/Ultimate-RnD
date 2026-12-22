/**
 * Pan and zoom surface for a rendered diagram: drag to move, pinch or scroll to zoom at the
 * pointer, double-tap or double-click to zoom in, and +, −, 0 and arrow keys. Listeners are
 * native so a drag here never starts the bottom sheet's drag-to-dismiss.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export interface ZoomPanHandle {
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
}

interface Props {
  svg: string;
  width: number;
  height: number;
  label: string;
  /** Called with the scale in percent (100 = natural size) whenever it changes. */
  onScale?: (percent: number) => void;
  className?: string;
}

interface View {
  x: number;
  y: number;
  k: number;
}

const STEP = 1.4;
const PAD = 24;

export const ZoomPan = forwardRef<ZoomPanHandle, Props>(function ZoomPan({ svg, width, height, label, onScale, className }, ref) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const fitted = useRef<View>({ x: 0, y: 0, k: 1 });
  /** Once someone pans or zooms, resizing no longer re-fits the diagram. */
  const touched = useRef(false);
  const scaleCb = useRef(onScale);
  useLayoutEffect(() => {
    scaleCb.current = onScale;
  });

  const apply = useCallback((v: View, animate = false) => {
    view.current = v;
    const el = content.current;
    if (el) {
      el.style.transition = animate ? 'transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
      el.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.k})`;
    }
    scaleCb.current?.(Math.round(v.k * 100));
  }, []);

  const zoomAt = useCallback(
    (px: number, py: number, factor: number, animate = false) => {
      const v = view.current;
      const min = Math.min(fitted.current.k, 1) * 0.5;
      const max = Math.max(6, fitted.current.k * 4);
      const k = Math.min(max, Math.max(min, v.k * factor));
      const r = k / v.k;
      touched.current = true;
      apply({ k, x: px - (px - v.x) * r, y: py - (py - v.y) * r }, animate);
    },
    [apply],
  );

  const refit = useCallback(
    (animate = false) => {
      const el = viewport.current;
      if (!el || !width || !height) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      // Fill the screen, but do not blow a small diagram up past twice its size.
      const k = Math.max(0.05, Math.min((vw - PAD * 2) / width, (vh - PAD * 2) / height, 2));
      fitted.current = { k, x: (vw - width * k) / 2, y: (vh - height * k) / 2 };
      if (!touched.current || animate) apply(fitted.current, animate);
    },
    [width, height, apply],
  );

  useLayoutEffect(() => {
    touched.current = false;
    refit();
    const el = viewport.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => refit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [refit, svg]);

  const centre = () => {
    const el = viewport.current;
    return el ? ([el.clientWidth / 2, el.clientHeight / 2] as const) : ([0, 0] as const);
  };

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomAt(...centre(), STEP, true),
    zoomOut: () => zoomAt(...centre(), 1 / STEP, true),
    fit: () => {
      touched.current = false;
      refit(true);
    },
  }));

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { mid: [number, number]; dist: number } | null = null;
    let travel = 0;
    let lastTap = { t: 0, x: 0, y: 0 };

    const local = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const pinchNow = () => {
      const [a, b] = [...pointers.values()];
      return { mid: [(a.x + b.x) / 2, (a.y + b.y) / 2] as [number, number], dist: Math.hypot(a.x - b.x, a.y - b.y) };
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Keep the sheet (and anything else above) from treating this as its own drag.
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      const [x, y] = local(e);
      pointers.set(e.pointerId, { x, y });
      if (pointers.size === 1) travel = 0;
      pinch = pointers.size === 2 ? pinchNow() : null;
      el.dataset.dragging = '';
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const [x, y] = local(e);
      pointers.set(e.pointerId, { x, y });
      const v = view.current;
      if (pointers.size === 1) {
        travel += Math.abs(x - prev.x) + Math.abs(y - prev.y);
        touched.current = true;
        apply({ ...v, x: v.x + x - prev.x, y: v.y + y - prev.y });
      } else if (pointers.size === 2 && pinch) {
        const now = pinchNow();
        travel = Infinity;
        const min = Math.min(fitted.current.k, 1) * 0.5;
        const max = Math.max(6, fitted.current.k * 4);
        const k = Math.min(max, Math.max(min, v.k * (now.dist / Math.max(1, pinch.dist))));
        const r = k / v.k;
        touched.current = true;
        // Zoom about the old midpoint, then follow the midpoint as the fingers move.
        apply({ k, x: now.mid[0] - (pinch.mid[0] - v.x) * r, y: now.mid[1] - (pinch.mid[1] - v.y) * r });
        pinch = now;
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      pinch = pointers.size === 2 ? pinchNow() : null;
      if (pointers.size > 0) return;
      delete el.dataset.dragging;
      if (e.type !== 'pointerup' || travel > 8) return;
      const [x, y] = local(e);
      const now = performance.now();
      if (now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
        lastTap = { t: 0, x: 0, y: 0 };
        if (view.current.k > fitted.current.k * 1.6) {
          touched.current = false;
          apply(fitted.current, true);
        } else zoomAt(x, y, 2, true);
      } else lastTap = { t: now, x, y };
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = local(e);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // Trackpad pinches arrive as ctrl+wheel with small deltas: zoom faster for those.
      zoomAt(x, y, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0018)));
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [apply, zoomAt]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const v = view.current;
    const pan = (dx: number, dy: number) => {
      touched.current = true;
      apply({ ...v, x: v.x + dx, y: v.y + dy }, true);
    };
    const actions: Record<string, () => void> = {
      '+': () => zoomAt(...centre(), STEP, true),
      '=': () => zoomAt(...centre(), STEP, true),
      '-': () => zoomAt(...centre(), 1 / STEP, true),
      '0': () => {
        touched.current = false;
        refit(true);
      },
      ArrowLeft: () => pan(60, 0),
      ArrowRight: () => pan(-60, 0),
      ArrowUp: () => pan(0, 60),
      ArrowDown: () => pan(0, -60),
    };
    const action = actions[e.key];
    if (!action || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    action();
  };

  return (
    <div
      ref={viewport}
      tabIndex={0}
      role="group"
      aria-roledescription="zoomable diagram"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        // Position (and so size) comes from `className`, e.g. "absolute inset-0".
        'cursor-grab touch-none overflow-hidden outline-none select-none data-[dragging]:cursor-grabbing',
        'focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-inset',
        className,
      )}
    >
      <div ref={content} className="absolute top-0 left-0 origin-top-left" style={{ width, height }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
});
