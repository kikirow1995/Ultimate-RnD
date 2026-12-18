/**
 * One shared, rAF-throttled listener for how far the page is scrolled. Components subscribe
 * with a precision so they re-render only when the rounded value changes (the progress bar
 * at 0.1%, the contents rail at 1%), never on every scroll event.
 */
import { useSyncExternalStore } from 'react';
import { scrollFraction } from '../logic/reading';

const listeners = new Set<() => void>();
let fraction = 0;
let frame = 0;
let resize: ResizeObserver | null = null;

function measure(): void {
  const el = document.documentElement;
  const next = scrollFraction(window.scrollY, el.scrollHeight, window.innerHeight);
  if (next === fraction) return;
  fraction = next;
  listeners.forEach((l) => l());
}

function schedule(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    measure();
  });
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  if (listeners.size === 1) {
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // Content that grows (charts loading, an edit) changes the fraction without a scroll.
    if (typeof ResizeObserver !== 'undefined') {
      resize = new ResizeObserver(schedule);
      resize.observe(document.body);
    }
    measure();
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size) return;
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    resize?.disconnect();
    resize = null;
    cancelAnimationFrame(frame);
    frame = 0;
  };
}

/** The current fraction, measured now. */
export function readScrollFraction(): number {
  const el = document.documentElement;
  return scrollFraction(window.scrollY, el.scrollHeight, window.innerHeight);
}

/** Subscribe outside React (e.g. to persist the reading position). */
export function onScrollFraction(cb: (fraction: number) => void): () => void {
  return subscribe(() => cb(fraction));
}

/** How far the page is scrolled (0..1), rounded to `step`. */
export function useScrollFraction(step = 0.001): number {
  return useSyncExternalStore(
    subscribe,
    () => Math.round(fraction / step) * step,
    () => 0,
  );
}

/** True once the page is scrolled further than `px`; re-renders only when that flips. */
export function useScrolledPast(px: number): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.scrollY > px,
    () => false,
  );
}
