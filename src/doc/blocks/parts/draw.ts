/**
 * When the heavy blocks (charts, diagrams, tables) are drawn. Those near the screen come first, one
 * at a time so the page never freezes. The rest follow while nobody is scrolling or typing, so find in
 * page, printing and jumps further down work as if everything had been there from the start.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';
import { keepPlace } from './place';

/**
 * How far above and below the screen counts as near, in screens. Chrome adds the two margins below
 * together for the page itself (percentages would even multiply), so they are given in pixels.
 */
const REACH = 0.75;
/** The page has been left alone for this long before anything further away is drawn. */
const QUIET_MS = 600;
/** Breathing space between blocks drawn ahead of time. */
const PAUSE_MS = 120;

interface Waiting {
  draw: () => void;
  near: boolean;
}

/** In page order. */
const waiting = new Map<Element, Waiting>();
let observer: IntersectionObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastInput = 0;
let lastDraw = -Infinity;

const INPUTS = ['scroll', 'wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
const onInput = (e: Event) => {
  const now = performance.now();
  // Right after a block above was drawn, the page is moved along with it: that isn't someone scrolling.
  if (e.type !== 'scroll' || now - lastDraw > 100) lastInput = now;
};

const nextNear = () => [...waiting].find(([, w]) => w.near);

function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(step, ms);
}

function step() {
  let next = nextNear();
  if (!next) {
    if (document.hidden || performance.now() - lastInput < QUIET_MS) return schedule(QUIET_MS);
    next = waiting.entries().next().value;
  }
  if (!next) return;
  leave(next[0]);
  lastDraw = performance.now();
  next[1].draw();
  if (waiting.size) schedule(nextNear() ? 0 : PAUSE_MS);
}

function join(el: Element, draw: () => void): () => void {
  if (!waiting.size) {
    INPUTS.forEach((t) => window.addEventListener(t, onInput, { capture: true, passive: true }));
    lastInput = performance.now();
    schedule(QUIET_MS);
  }
  const reach = `${Math.round(window.innerHeight * REACH)}px 0px`;
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const w = waiting.get(e.target);
        if (w) w.near = e.isIntersecting;
      }
      if (nextNear()) schedule(0);
    },
    // `scrollMargin` does the same inside a panel or sheet that scrolls by itself, where it is known.
    { rootMargin: reach, scrollMargin: reach } as IntersectionObserverInit,
  );
  waiting.set(el, { draw, near: false });
  observer.observe(el);
  return () => leave(el);
}

function leave(el: Element) {
  waiting.delete(el);
  observer?.unobserve(el);
  if (waiting.size) return;
  INPUTS.forEach((t) => window.removeEventListener(t, onInput, { capture: true }));
  clearTimeout(timer);
}

/** Draw every block that is still waiting, now. Inside `flushSync` they are on the page when it returns. */
export function drawEverything(): void {
  for (const [el, w] of [...waiting]) {
    leave(el);
    w.draw();
  }
}

/** Whether the block in `ref` may be drawn yet. Once drawn it stays. */
export function useDrawn(ref: RefObject<Element | null>): boolean {
  const [drawn, setDrawn] = useState(typeof IntersectionObserver === 'undefined');
  useLayoutEffect(() => {
    const el = ref.current;
    if (drawn || !el) return;
    return join(el, () => {
      // The block's own element stays; what is in it is about to be replaced.
      if (el.parentElement) keepPlace(el.parentElement);
      setDrawn(true);
    });
  }, [drawn, ref]);
  return drawn;
}
