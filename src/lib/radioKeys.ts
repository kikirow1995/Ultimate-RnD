/** Arrow keys for groups of choices drawn as buttons (`role="radiogroup"` / `role="radio"`). */
import type { KeyboardEvent } from 'react';

/** Next index for arrow-key navigation in a radio group, or null when the key is not a navigation key. */
export function nextRadioIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  const i = Math.min(Math.max(index, 0), count - 1);
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (i + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (i - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * Key handler for the group: arrows, Home and End choose the neighbouring option and move focus
 * to it. Each option takes its `tabIndex` from `radioTabIndex`, so Tab stops once per group.
 */
export function radioGroupKeys<T>(values: readonly T[], current: T | null | undefined, select: (value: T) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = nextRadioIndex(e.key, values.indexOf(current as T), values.length);
    if (next === null) return;
    e.preventDefault();
    select(values[next]);
    const radios = e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
    radios[next]?.focus();
  };
}

/** The one option Tab stops at: the chosen one, or the first while nothing is chosen. */
export function radioTabIndex<T>(values: readonly T[], current: T | null | undefined, value: T): 0 | -1 {
  const stop = values.includes(current as T) ? current : values[0];
  return value === stop ? 0 : -1;
}
