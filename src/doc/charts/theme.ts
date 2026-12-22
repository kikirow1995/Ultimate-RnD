/**
 * Chart colours and fonts, read from the app's CSS variables, with a live store that
 * follows theme and accent changes on <html>.
 */
import { useSyncExternalStore } from 'react';
import type { ChartTheme } from './option';

export const DARK_THEME: ChartTheme = {
  mode: 'dark',
  palette: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  surface: '#14161b',
  ink: '#eef0f3',
  inkMuted: '#9c9fa6',
  grid: '#262931',
  axis: '#3c404a',
  fontFamily: "'Inter Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export const LIGHT_THEME: ChartTheme = {
  mode: 'light',
  palette: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  surface: '#ffffff',
  ink: '#191919',
  inkMuted: '#666666',
  grid: '#ececec',
  axis: '#c2c2c2',
  fontFamily: DARK_THEME.fontFamily,
};

/** Read the current theme from CSS variables on <html>. */
export function readChartTheme(): ChartTheme {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return DARK_THEME;
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const mode: ChartTheme['mode'] = root.dataset.theme === 'light' ? 'light' : 'dark';
  const fallback = mode === 'light' ? LIGHT_THEME : DARK_THEME;
  const v = (name: string, alt: string) => css.getPropertyValue(name).trim() || alt;
  const sans = css.getPropertyValue('--font-sans').trim();
  return {
    mode,
    palette: fallback.palette.map((c, i) => v(`--chart-${i + 1}`, c)),
    surface: v('--chart-surface', fallback.surface),
    ink: v('--chart-ink', fallback.ink),
    inkMuted: v('--chart-ink-2', fallback.inkMuted),
    grid: v('--chart-grid', fallback.grid),
    axis: v('--chart-axis', fallback.axis),
    fontFamily: sans || fallback.fontFamily,
  };
}

/* Live store: one MutationObserver for every chart on the page. */
let current: ChartTheme | null = null;
let key = '';
const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;

/** Read the theme again now, for when the page can't wait to be told that it changed (printing). */
export function refreshChartTheme() {
  const next = readChartTheme();
  const nextKey = JSON.stringify(next);
  if (nextKey === key) return;
  key = nextKey;
  current = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!observer && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => refreshChartTheme());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent', 'class', 'style'] });
    // The theme may have changed while nothing was listening.
    queueMicrotask(refreshChartTheme);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && observer) {
      observer.disconnect();
      observer = null;
    }
  };
}

function snapshot(): ChartTheme {
  if (!current) {
    current = readChartTheme();
    key = JSON.stringify(current);
  }
  return current;
}

/** The chart theme, re-rendering when the app's theme or accent changes. */
export function useChartTheme(): ChartTheme {
  return useSyncExternalStore(subscribe, snapshot, () => DARK_THEME);
}
