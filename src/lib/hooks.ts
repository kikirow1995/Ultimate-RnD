import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Subscribe to a CSS media query. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** ≥1024px: sidebar layout. */
export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)');

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/** Re-render every `ms` (for elapsed timers). Pass 0 to pause. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ms) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

type HotkeyHandler = (e: KeyboardEvent) => void;

/**
 * Global keyboard shortcuts. Keys like "mod+k" (⌘ on Mac, Ctrl elsewhere), "/", "n", "escape".
 * Plain-letter shortcuts are ignored while typing in a field.
 */
export function useHotkeys(map: Record<string, HotkeyHandler>, deps: unknown[] = []) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      for (const [combo, handler] of Object.entries(ref.current)) {
        const parts = combo.toLowerCase().split('+');
        const key = parts.pop()!;
        const needMod = parts.includes('mod');
        const needShift = parts.includes('shift');
        const needAlt = parts.includes('alt');
        const mod = e.metaKey || e.ctrlKey;
        if (needMod !== mod || needShift !== e.shiftKey || needAlt !== e.altKey) continue;
        if (e.key.toLowerCase() !== key) continue;
        if (typing && !needMod && key !== 'escape') continue;
        e.preventDefault();
        handler(e);
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Long-press (touch) / right-click (mouse) to open a context menu. */
export function useLongPress(onLongPress: (pos: { x: number; y: number }) => void, ms = 480) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clear();
      timer.current = setTimeout(() => {
        fired.current = true;
        onLongPress(start.current!);
        if ('vibrate' in navigator) navigator.vibrate?.(8);
      }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clear();
      onLongPress({ x: e.clientX, y: e.clientY });
    },
    /** Call in onClick: true when the click was the end of a long press (ignore it). */
    wasLongPress: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
  };
}

/** Keep a value from the previous render. */
export function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref.current;
}
