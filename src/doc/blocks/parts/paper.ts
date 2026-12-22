/**
 * Printing. On paper a document is light and complete: every chart, diagram and table row is drawn,
 * whatever the reader has scrolled to. The browser takes its picture straight after `beforeprint`, so
 * everything that can be ready by then is drawn at once.
 */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { refreshChartTheme } from '../../charts/theme';
import { drawEverything } from './draw';

let paper = false;
let screenTheme: string | undefined;
const listeners = new Set<() => void>();

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** True while the page is laid out for printing. */
export const isPaper = () => paper;
export const usePaper = () => useSyncExternalStore(subscribe, isPaper, isPaper);

function change(next: boolean, theme: string | undefined) {
  paper = next;
  if (theme) document.documentElement.dataset.theme = theme;
  flushSync(() => {
    if (next) drawEverything();
    refreshChartTheme();
    listeners.forEach((l) => l());
  });
}

export function toPaper(): void {
  if (paper) return;
  screenTheme = document.documentElement.dataset.theme;
  change(true, 'light');
}

/** Back to the reader's theme once the print dialog has closed. */
export function toScreen(): void {
  if (paper) change(false, screenTheme);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', toPaper);
  window.addEventListener('afterprint', toScreen);
}
