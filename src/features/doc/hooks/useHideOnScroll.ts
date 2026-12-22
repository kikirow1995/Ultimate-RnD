import { useEffect, useState } from 'react';
import { onScrollFraction } from './scrollProgress';

/** A piece of the text in the middle of the screen, and where it is. */
function mark(): { el: Element; top: number } | null {
  const el = document.elementFromPoint?.(window.innerWidth / 2, window.innerHeight / 2);
  return el?.closest('.doc-article') ? { el, top: el.getBoundingClientRect().top } : null;
}

/** Hidden while scrolling down through the text, back on any scroll up and at either end. */
export function useHideOnScroll(enabled = true): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      return;
    }
    let lastY = window.scrollY;
    let last = mark();
    return onScrollFraction((fraction) => {
      const y = window.scrollY;
      if (y === lastY) return;
      // When a block above changes height, the page is moved along so that the text stays put. Nobody
      // scrolled then: what counts is how far the text itself has moved.
      const delta = last?.el.isConnected ? last.top - last.el.getBoundingClientRect().top : y - lastY;
      if (Math.abs(delta) < 6) return;
      lastY = y;
      last = mark();
      setHidden(delta > 0 && y > 160 && fraction < 0.985);
    });
  }, [enabled]);
  return hidden;
}
