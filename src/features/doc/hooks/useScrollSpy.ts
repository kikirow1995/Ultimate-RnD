import { useEffect, useState } from 'react';
import { onScrollFraction } from './scrollProgress';

/** Distance from the top of the viewport at which a heading counts as "being read". */
export const SPY_LINE = 132;

/** The last heading whose top has passed the reading line (at the very end: the last one on screen). */
function activeAmong(els: HTMLElement[]): string | null {
  const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  const line = atBottom ? window.innerHeight - 1 : SPY_LINE;
  let active: string | null = null;
  for (const el of els) {
    if (el.getBoundingClientRect().top <= line) active = el.id;
    else break;
  }
  return active;
}

/**
 * Scroll-spy for the table of contents. An IntersectionObserver fires when a heading crosses
 * the reading line; the active heading is then worked out from the headings' positions.
 * `version` re-collects the elements when the document is re-rendered (e.g. after an edit).
 */
export function useScrollSpy(ids: readonly string[], version: unknown): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('\u0001');

  useEffect(() => {
    if (!key) {
      setActive(null);
      return;
    }
    const wanted = key.split('\u0001');
    let els: HTMLElement[] = [];
    let io: IntersectionObserver | null = null;
    let frame = 0;
    let tries = 0;
    const update = () => setActive(activeAmong(els));

    // Headings render a frame or two after the content arrives: wait for them.
    const attach = () => {
      els = wanted.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
      if (els.length < wanted.length && tries++ < 40) {
        frame = requestAnimationFrame(attach);
        return;
      }
      io = new IntersectionObserver(update, { rootMargin: `-${SPY_LINE}px 0px 0px 0px`, threshold: [0, 1] });
      els.forEach((el) => io!.observe(el));
      update();
    };
    attach();
    // The last sections may never reach the line: settle them while the page is at the bottom
    // (and once more on the way back up).
    let nearBottom = false;
    const stop = onScrollFraction((f) => {
      const now = f > 0.985;
      if (now || nearBottom) update();
      nearBottom = now;
    });
    return () => {
      cancelAnimationFrame(frame);
      io?.disconnect();
      stop();
    };
  }, [key, version]);

  return active;
}
