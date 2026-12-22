/**
 * Keeps the reader's place. A block above the text being read that turns out a little taller or shorter
 * than the room kept for it would push that text up or down. Most browsers make up for that themselves
 * (scroll anchoring) as long as they hold on to the text and not to the block; in Safari the page is moved
 * along by the same amount.
 */

/** A scroll that is still going (a flick, a glide to a section) is left alone: moving the page would stop it. */
const STILL_MS = 150;
/** For how long a block may still change after it was drawn (a diagram arrives in two steps). */
const SETTLE_MS = 4000;

const heights = new WeakMap<Element, number>();
let keeper: ResizeObserver | null = null;
let lastScroll = -Infinity;
/** Where the last correction left the page, to tell its scroll event from someone scrolling. */
let ours = -1;
let lastY = 0;

function onResize(entries: ResizeObserverEntry[]) {
  const changed: { top: number; bottom: number; grew: number }[] = [];
  for (const { target } of entries) {
    if (!target.isConnected) {
      keeper?.unobserve(target);
      continue;
    }
    const { height, top, bottom } = target.getBoundingClientRect();
    changed.push({ top, bottom, grew: height - (heights.get(target) ?? height) });
    heights.set(target, height);
  }
  // Several may change at once, and each one moves those below it: undo that to see where a block was before.
  // One that began above the screen (or under the top bar) and had text below it in view counts as well.
  const edge = Math.max(1, parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
  let by = 0;
  let moved = 0;
  for (const { top, bottom, grew } of changed.sort((a, b) => a.bottom - b.bottom)) {
    if (top - moved < edge && bottom - moved - grew < window.innerHeight) by += grew;
    moved += grew;
  }
  if (Math.abs(by) < 1 || performance.now() - lastScroll <= STILL_MS) return;
  window.scrollBy(0, by);
  ours = window.scrollY;
}

/** The block's height may be about to change. */
export function keepPlace(block: Element): void {
  // Blocks that wait (`data-still`) or settle are nothing to hold on to: see blocks.css.
  block.setAttribute('data-settling', '');
  setTimeout(() => block.removeAttribute('data-settling'), SETTLE_MS);
  if (typeof ResizeObserver === 'undefined' || typeof CSS === 'undefined' || CSS.supports?.('overflow-anchor', 'auto') !== false) return;
  if (!keeper) {
    keeper = new ResizeObserver(onResize);
    lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const by = Math.abs(y - lastY);
      // More than a screen in one go is a jump (going back to a page, say). It is over by now.
      if (y !== ours && by > 0 && by < window.innerHeight) lastScroll = performance.now();
      lastY = y;
      ours = -1;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  heights.set(block, block.getBoundingClientRect().height);
  keeper.observe(block);
}
