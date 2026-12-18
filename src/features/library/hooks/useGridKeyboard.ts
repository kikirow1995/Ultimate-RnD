/**
 * Arrow-key focus movement across cards laid out in a responsive grid (or a list).
 * Works from geometry, so it adapts to any column count and spans sections.
 */
import { useCallback, type KeyboardEvent } from 'react';

const SELECTOR = '[data-grid-item]';

function nextInDirection(items: HTMLElement[], current: HTMLElement, key: string): HTMLElement | undefined {
  const i = items.indexOf(current);
  if (key === 'ArrowRight') return items[i + 1];
  if (key === 'ArrowLeft') return items[i - 1];
  if (key === 'Home') return items[0];
  if (key === 'End') return items[items.length - 1];
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const down = key === 'ArrowDown';
  let bestRow = down ? Infinity : -Infinity;
  const rows = new Map<number, HTMLElement[]>();
  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const top = Math.round(r.top);
    if (down ? r.top >= cur.bottom - 4 : r.bottom <= cur.top + 4) {
      if (down ? top < bestRow : top > bestRow) bestRow = top;
      rows.set(top, [...(rows.get(top) ?? []), el]);
    }
  }
  const row = rows.get(bestRow);
  if (!row) return undefined;
  return row.reduce((best, el) => {
    const r = el.getBoundingClientRect();
    const b = best.getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - cx) < Math.abs(b.left + b.width / 2 - cx) ? el : best;
  });
}

/** onKeyDown for a container whose focusable cards carry `data-grid-item`. */
export function useGridKeyboard() {
  return useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const current = (e.target as HTMLElement).closest<HTMLElement>(SELECTOR);
    if (!current) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(SELECTOR));
    const next = nextInDirection(items, current, e.key);
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  }, []);
}
