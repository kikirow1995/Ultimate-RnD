/** Charts as tables: the accessible table view, "Copy CSV" and the HTML export fallback. */
import type { ChartSpec } from '../spec';
import { foldSlices } from './parts';
import { csvNumber, csvText, formatFull, type ValueFormat } from './format';

export interface ChartTableColumn {
  label: string;
  numeric: boolean;
  /** How to display numbers in this column (null: plain text). */
  fmt?: ValueFormat;
  /** Values are percentages computed by us (shares). */
  share?: boolean;
}

export interface ChartTableModel {
  columns: ChartTableColumn[];
  rows: (string | number | null)[][];
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function chartToTable(spec: ChartSpec): ChartTableModel {
  const fmt: ValueFormat = { valuePrefix: spec.valuePrefix, unit: spec.unit, decimals: spec.decimals };
  const num = (label: string, f: ValueFormat | undefined = fmt): ChartTableColumn => ({ label, numeric: true, fmt: f });
  const text = (label: string): ChartTableColumn => ({ label, numeric: false });
  switch (spec.type) {
    case 'bar':
    case 'horizontalBar':
    case 'stackedBar':
    case 'line':
    case 'area':
    case 'stackedArea':
      return {
        columns: [text(spec.xLabel ?? 'Category'), ...spec.series.map((s) => num(s.name))],
        rows: spec.x.map((x, i) => [x, ...spec.series.map((s) => s.data[i] ?? null)]),
      };
    case 'pie':
    case 'donut': {
      const data = foldSlices(spec.data);
      const total = data.reduce((a, b) => a + b.value, 0);
      return {
        columns: [text('Category'), num('Value'), { label: 'Share', numeric: true, share: true }],
        rows: data.map((d) => [d.name, d.value, total ? round1((d.value / total) * 100) : null]),
      };
    }
    case 'funnel': {
      const first = spec.data[0]?.value || 0;
      return {
        columns: [text('Stage'), num('Value'), { label: `Share of ${spec.data[0]?.name ?? 'first stage'}`, numeric: true, share: true }],
        rows: spec.data.map((d) => [d.name, d.value, first ? round1((d.value / first) * 100) : null]),
      };
    }
    case 'treemap':
      return {
        columns: [text('Group'), text('Item'), num('Value')],
        rows: spec.data.flatMap((d) => (d.children?.length ? d.children.map((c) => [d.name, c.name, c.value]) : [[d.name, '', d.value]])),
      };
    case 'scatter':
      return {
        columns: [text('Series'), text('Label'), num(spec.xLabel ?? 'x', { unit: spec.xUnit }), num(spec.yLabel ?? 'y')],
        rows: spec.series.flatMap((s) => s.points.map((p) => [s.name, p.label ?? '', p.x, p.y])),
      };
    case 'radar':
      return {
        columns: [text('Measure'), ...spec.series.map((s) => num(s.name)), num('Scale maximum', {})],
        rows: spec.indicators.map((ind, i) => [ind.name, ...spec.series.map((s) => s.data[i] ?? null), ind.max ?? null]),
      };
    case 'gauge':
      return {
        columns: [text('Measure'), num('Value'), num('Minimum'), num('Maximum')],
        rows: [[spec.label ?? spec.title ?? 'Value', spec.value, spec.min ?? 0, spec.max ?? null]],
      };
    case 'heatmap':
      return {
        columns: [text(''), ...spec.x.map((x) => num(x))],
        rows: spec.y.map((y, i) => [y, ...spec.x.map((_, j) => spec.matrix[i]?.[j] ?? null)]),
      };
  }
}

/** Display text for a table cell. */
export function formatCell(value: string | number | null, column: ChartTableColumn): string {
  if (value === null || value === '') return column.numeric ? '–' : '';
  if (typeof value === 'string') return value;
  if (column.share) return `${value}%`;
  return formatFull(value, column.fmt ?? {});
}

const csvCell = (v: string | number | null) => (typeof v === 'number' ? csvNumber(v) : csvText(v));

export function chartToCsv(spec: ChartSpec): string {
  const table = chartToTable(spec);
  return [table.columns.map((c) => csvCell(c.label)), ...table.rows.map((r) => r.map(csvCell))].map((r) => r.join(',')).join('\n');
}
