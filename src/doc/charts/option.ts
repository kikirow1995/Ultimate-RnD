// STUB — to be replaced by the document-renderer agent (B1). Keep the export names and signatures.
import type { ChartSpec } from '../spec';

/** Colours and fonts charts use, resolved from the app's CSS variables. */
export interface ChartTheme {
  mode: 'dark' | 'light';
  /** Categorical palette in fixed order (--chart-1..8). */
  palette: string[];
  surface: string;
  ink: string;
  inkMuted: string;
  grid: string;
  axis: string;
  fontFamily: string;
}

/** Read the current theme from CSS variables on <html>. */
export function readChartTheme(): ChartTheme {
  return {
    mode: 'dark',
    palette: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    surface: '#14161b',
    ink: '#eef0f3',
    inkMuted: '#a7adb9',
    grid: 'rgba(255,255,255,0.08)',
    axis: 'rgba(255,255,255,0.2)',
    fontFamily: 'Inter Variable, system-ui, sans-serif',
  };
}

/**
 * Build the ECharts option for a spec. Pure function (no DOM) so it also powers SVG
 * export via ECharts server-side rendering.
 */
export function buildChartOption(spec: ChartSpec, theme: ChartTheme, opts?: { static?: boolean; width?: number }): Record<string, unknown> {
  void spec;
  void theme;
  void opts;
  return {};
}

/** Render a chart to an SVG string (ECharts SSR). Used by HTML export. */
export async function renderChartSvg(spec: ChartSpec, theme: ChartTheme, width = 720, height = 380): Promise<string> {
  void spec;
  void theme;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
}
