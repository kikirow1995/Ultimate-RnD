/**
 * Public chart API: theme, ECharts option builder (pure, no DOM) and SVG rendering.
 * The builders follow the app's dataviz rules: fixed palette order, one value axis,
 * thin marks with rounded data ends, recessive grid, text in text inks, legend only
 * for two or more series, values that lead in tooltips.
 */
import type { ChartSpec } from '../spec';
import { buildCartesian, shouldFlip } from './cartesian';
import type { BuildContext } from './common';
import { buildFunnel, buildPie, buildTreemap, foldSlices } from './parts';
import { buildGauge, buildHeatmap, buildRadar, buildScatter } from './others';

export { readChartTheme, useChartTheme } from './theme';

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

export interface ChartBuildOptions {
  /** A static picture (export): no tooltips or zoom, legend drawn inside the chart. */
  static?: boolean;
  /** Container width in px (layout decisions: label placement, bar orientation, zoom). */
  width?: number;
  /** Entrance animation (default: on for interactive charts). */
  animate?: boolean;
  /** The legend is rendered in HTML beside the chart (interactive view). */
  htmlLegend?: boolean;
}

export const NARROW_WIDTH = 520;

/**
 * Build the ECharts option for a spec. Pure function (no DOM) so it also powers SVG
 * export via ECharts server-side rendering.
 */
export function buildChartOption(spec: ChartSpec, theme: ChartTheme, opts?: ChartBuildOptions): Record<string, unknown> {
  const width = Math.max(160, opts?.width ?? 720);
  const isStatic = !!opts?.static;
  const ctx: BuildContext = {
    theme,
    width,
    narrow: width < NARROW_WIDTH,
    isStatic,
    animate: opts?.animate ?? !isStatic,
    htmlLegend: !!opts?.htmlLegend && !isStatic,
    fmt: { valuePrefix: spec.valuePrefix, unit: spec.unit, decimals: spec.decimals },
  };
  switch (spec.type) {
    case 'bar':
    case 'horizontalBar':
    case 'stackedBar':
    case 'line':
    case 'area':
    case 'stackedArea':
      return buildCartesian(spec, ctx);
    case 'pie':
    case 'donut':
      return buildPie(spec, ctx);
    case 'funnel':
      return buildFunnel(spec, ctx);
    case 'treemap':
      return buildTreemap(spec, ctx);
    case 'scatter':
      return buildScatter(spec, ctx);
    case 'radar':
      return buildRadar(spec, ctx);
    case 'gauge':
      return buildGauge(spec, ctx);
    case 'heatmap':
      return buildHeatmap(spec, ctx);
  }
}

/** Height that suits the chart type, its data and the available width. */
export function chartHeight(spec: ChartSpec, width: number, opts: { compact?: boolean; static?: boolean } = {}): number {
  const narrow = width < NARROW_WIDTH;
  let h: number;
  switch (spec.type) {
    case 'bar':
    case 'stackedBar':
    case 'horizontalBar':
      if (shouldFlip(spec, narrow, width)) {
        const perRow = spec.type === 'stackedBar' || spec.series.length === 1 ? 36 : 14 * spec.series.length + 18;
        h = Math.min(720, Math.max(170, spec.x.length * perRow + 40));
      } else h = narrow ? 260 : 320;
      break;
    case 'line':
    case 'area':
    case 'stackedArea':
      h = narrow ? 250 : 310;
      break;
    case 'pie':
    case 'donut':
      h = narrow ? 260 : 300;
      break;
    case 'funnel':
      h = Math.min(480, Math.max(190, spec.data.length * 52 + 12));
      break;
    case 'treemap':
      h = narrow ? 300 : 340;
      break;
    case 'scatter':
      h = narrow ? 290 : 340;
      break;
    case 'radar':
      h = narrow ? 300 : 360;
      break;
    case 'gauge':
      h = narrow ? 210 : 240;
      break;
    case 'heatmap':
      h = Math.min(640, Math.max(200, spec.y.length * (narrow ? 38 : 44) + 90));
      break;
  }
  if (opts.static && legendNames(spec).length > 1) h += 30;
  return Math.round(opts.compact ? h * 0.85 : h);
}

export interface LegendEntry {
  name: string;
  color: string;
  shape: 'box' | 'line' | 'dot';
}

function legendNames(spec: ChartSpec): string[] {
  switch (spec.type) {
    case 'pie':
    case 'donut':
      return foldSlices(spec.data).map((d) => d.name);
    case 'funnel':
    case 'treemap':
    case 'gauge':
    case 'heatmap':
      return [];
    default:
      return spec.series.slice(0, 8).map((s) => s.name);
  }
}

/** Entries for the HTML legend of the interactive view (empty when no legend is needed). */
export function chartLegend(spec: ChartSpec, theme: ChartTheme, width: number): LegendEntry[] {
  const names = legendNames(spec);
  if (names.length < 2) return [];
  // Wide pies label every slice directly, so they need no legend.
  if ((spec.type === 'pie' || spec.type === 'donut') && width >= NARROW_WIDTH) return [];
  const shape: LegendEntry['shape'] =
    spec.type === 'line' || spec.type === 'area' || spec.type === 'radar' ? 'line' : spec.type === 'scatter' ? 'dot' : 'box';
  return names.map((name, i) => ({ name, color: theme.palette[i % theme.palette.length], shape }));
}

/** Render a chart to an SVG string (ECharts SSR). Used by HTML export and downloads. */
export async function renderChartSvg(spec: ChartSpec, theme: ChartTheme, width = 720, height = chartHeight(spec, width, { static: true })): Promise<string> {
  const { echarts } = await import('./echarts');
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
  try {
    chart.setOption(buildChartOption(spec, theme, { static: true, width, animate: false }) as Parameters<typeof chart.setOption>[0]);
    return chart.renderToSVGString();
  } finally {
    chart.dispose();
  }
}
