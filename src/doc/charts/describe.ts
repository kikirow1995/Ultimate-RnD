/** A one-paragraph text summary of a chart, used as its accessible name. */
import type { ChartSpec } from '../spec';
import { formatFull, formatShare, type ValueFormat } from './format';

const TYPE_NAMES: Record<ChartSpec['type'], string> = {
  bar: 'Bar chart',
  horizontalBar: 'Bar chart',
  stackedBar: 'Stacked bar chart',
  line: 'Line chart',
  area: 'Area chart',
  stackedArea: 'Stacked area chart',
  pie: 'Pie chart',
  donut: 'Donut chart',
  funnel: 'Funnel chart',
  treemap: 'Treemap',
  scatter: 'Scatter chart',
  radar: 'Radar chart',
  gauge: 'Gauge',
  heatmap: 'Heatmap',
};

const list = (items: string[], max = 4) => (items.length > max ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', '));

export function describeChart(spec: ChartSpec): string {
  const fmt: ValueFormat = { valuePrefix: spec.valuePrefix, unit: spec.unit, decimals: spec.decimals };
  const head = `${TYPE_NAMES[spec.type]}${spec.title ? `: ${spec.title}` : ''}.`;
  switch (spec.type) {
    case 'bar':
    case 'horizontalBar':
    case 'stackedBar':
    case 'line':
    case 'area':
    case 'stackedArea': {
      let best: { v: number; x: string; s: string } | null = null;
      for (const s of spec.series)
        s.data.forEach((v, i) => {
          if (v !== null && (best === null || v > best.v)) best = { v, x: spec.x[i], s: s.name };
        });
      const top = best as { v: number; x: string; s: string } | null;
      const span = spec.x.length > 1 ? ` from ${spec.x[0]} to ${spec.x[spec.x.length - 1]}` : '';
      const seriesText = spec.series.length > 1 ? `${spec.series.length} series (${list(spec.series.map((s) => s.name))})` : (spec.series[0]?.name ?? 'One series');
      const peak = top ? ` Highest: ${top.x}, ${formatFull(top.v, fmt)}${spec.series.length > 1 ? ` (${top.s})` : ''}.` : '';
      return `${head} ${seriesText} across ${spec.x.length} ${spec.x.length === 1 ? 'category' : 'categories'}${span}.${peak}`;
    }
    case 'pie':
    case 'donut':
    case 'funnel':
    case 'treemap': {
      const total = spec.data.reduce((a, b) => a + b.value, 0);
      const largest = [...spec.data].sort((a, b) => b.value - a.value)[0];
      return `${head} ${spec.data.length} parts: ${list(spec.data.map((d) => d.name))}.${largest ? ` Largest: ${largest.name}, ${formatFull(largest.value, fmt)} (${formatShare(largest.value, total)}).` : ''}`;
    }
    case 'scatter': {
      const points = spec.series.reduce((a, s) => a + s.points.length, 0);
      return `${head} ${points} points in ${spec.series.length} ${spec.series.length === 1 ? 'series' : 'series'}, ${spec.xLabel ?? 'x'} against ${spec.yLabel ?? 'y'}.`;
    }
    case 'radar':
      return `${head} ${list(spec.series.map((s) => s.name))} compared on ${list(spec.indicators.map((i) => i.name), 8)}.`;
    case 'gauge':
      return `${head} ${spec.label ? `${spec.label}: ` : ''}${formatFull(spec.value, fmt)}${spec.max !== undefined ? ` of ${formatFull(spec.max, fmt)}` : ''}.`;
    case 'heatmap': {
      let best: { v: number; x: string; y: string } | null = null;
      spec.matrix.forEach((row, i) =>
        row.forEach((v, j) => {
          if (v !== null && (best === null || v > best.v)) best = { v, x: spec.x[j], y: spec.y[i] };
        }),
      );
      const top = best as { v: number; x: string; y: string } | null;
      return `${head} ${spec.y.length} rows by ${spec.x.length} columns.${top ? ` Highest: ${top.y}, ${top.x}: ${formatFull(top.v, fmt)}.` : ''}`;
    }
  }
}
