/** Small hooks shared by the interactive blocks. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useReducedMotion } from 'motion/react';
import { useSettings } from '@/stores/settings';
import { easeOut } from './countUp';

/** True when motion should be minimal: the OS preference or the in-app setting. */
export function useCalmMotion(): boolean {
  const os = useReducedMotion();
  const app = useSettings((s) => s.reduceMotion);
  return !!os || app;
}

/**
 * Becomes true once the element has scrolled into view (and stays true).
 * Falls back to true where IntersectionObserver is missing.
 */
export function useSeen<T extends Element>(ref: RefObject<T | null>, { threshold = 0.35, disabled = false } = {}): boolean {
  const [seen, setSeen] = useState(disabled);
  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (disabled || !el || typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold, disabled, seen]);
  return seen;
}

/** Animate 0 → target once `run` turns true. Returns the current value. */
export function useCountUp(target: number, run: boolean, duration = 1100): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!run) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(target * easeOut(t));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, run, duration]);
  return value;
}

/** Content-box width of an element, kept up to date with a ResizeObserver. */
export function useElementWidth<T extends HTMLElement>(ref: RefObject<T | null>): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

const subscribeAppearance = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
  return () => mo.disconnect();
};
const appearanceSnapshot = () => `${document.documentElement.dataset.theme ?? 'dark'}:${document.documentElement.dataset.accent ?? ''}`;

/** "dark:solar"-style key that changes whenever the theme or accent changes. */
export function useAppearanceKey(): string {
  return useSyncExternalStore(subscribeAppearance, appearanceSnapshot, () => 'dark:');
}

/**
 * Text for an aria-live region: silent on first render, then follows `text` once it changes,
 * `delay` ms after the last change (so dragging a slider is not read out step by step).
 */
export function useAnnouncement(text: string, delay = 300): string {
  const initial = useRef(text);
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (text === initial.current && !said) return;
    const t = setTimeout(() => setSaid(text), delay);
    return () => clearTimeout(t);
  }, [text, said, delay]);
  return said;
}
