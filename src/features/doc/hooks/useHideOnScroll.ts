import { useEffect, useState } from 'react';
import { onScrollFraction } from './scrollProgress';

/** Hidden while scrolling down through the text, back on any scroll up and at either end. */
export function useHideOnScroll(enabled = true): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      return;
    }
    let lastY = window.scrollY;
    return onScrollFraction((fraction) => {
      const y = window.scrollY;
      const delta = y - lastY;
      if (Math.abs(delta) < 6) return;
      lastY = y;
      setHidden(delta > 0 && y > 160 && fraction < 0.985);
    });
  }, [enabled]);
  return hidden;
}
