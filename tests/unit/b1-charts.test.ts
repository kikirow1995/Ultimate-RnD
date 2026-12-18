import { beforeAll, describe, expect, it } from 'vitest';
import { parseBlock, scanFencedBlocks, type ChartSpec } from '@/doc/spec';
import { SAMPLE_DOC } from '@/lib/sample';
import { db } from '@/db/db';
import { seed } from '@/dev/seed';
import { buildChartOption, chartHeight, chartLegend, renderChartSvg } from '@/doc/charts/option';
import { DARK_THEME, LIGHT_THEME } from '@/doc/charts/theme';
import { axisFormatter, formatCompact, formatFull, formatShare } from '@/doc/charts/format';
import { inkOn, mix } from '@/doc/charts/colors';
import { chartToTable, chartToCsv } from '@/doc/charts/table';
import { describeChart } from '@/doc/charts/describe';

type Opt = Record<string, unknown> & { series: Record<string, unknown>[]; legend?: { show?: boolean } };

let specs: { label: string; spec: ChartSpec }[] = [];

const EXTRA: ChartSpec[] = [
  { type: 'line', title: 'Many points', x: Array.from({ length: 150 }, (_, i) => String(1900 + i)), series: [{ name: 'Index', data: Array.from({ length: 150 }, (_, i) => (i % 7 === 0 ? null : 100 + i * 3)) }] },
  { type: 'bar', title: 'Negatives', unit: '%', x: ['A', 'B', 'C'], series: [{ name: 'Change', data: [12, -8, 3] }] },
  { type: 'bar', title: 'Many bars', x: Array.from({ length: 40 }, (_, i) => String(1985 + i)), series: [{ name: 'Units', data: Array.from({ length: 40 }, (_, i) => i * 1200) }] },
  { type: 'line', title: 'Highlight a series', highlight: 'B', x: ['1', '2', '3'], series: [{ name: 'A', data: [1, 2, 3] }, { name: 'B', data: [2, 3, 1] }, { name: 'C', data: [3, 1, 2] }] },
  { type: 'stackedBar', title: 'Nine series', x: ['x', 'y'], series: Array.from({ length: 9 }, (_, i) => ({ name: `S${i + 1}`, data: [i + 1, 9 - i] })) },
  { type: 'donut', title: 'Ten slices', valuePrefix: '$', data: Array.from({ length: 10 }, (_, i) => ({ name: `Slice ${i + 1}`, value: 10 + i })) },
  { type: 'gauge', title: 'No max', value: 812 },
] as ChartSpec[];

beforeAll(async () => {
  await db.delete();
  await db.open();
  await seed();
  const docs = await db.docs.toArray();
  const gallery = docs.find((d) => d.title === 'Block gallery');
  expect(gallery).toBeTruthy();
  for (const [label, content] of [
    ['gallery', gallery!.content],
    ['sample', SAMPLE_DOC.content],
  ] as const) {
    for (const block of scanFencedBlocks(content)) {
      if (block.lang !== 'chart') continue;
      const parsed = parseBlock('chart', block.body);
      if (parsed.ok) specs.push({ label: `${label}: ${parsed.spec.title ?? parsed.spec.type}`, spec: parsed.spec });
    }
  }
  specs = [...specs, ...EXTRA.map((spec) => ({ label: `extra: ${spec.title}`, spec }))];
});

describe('chart options', () => {
  it('covers every chart type in the gallery and sample', () => {
    const types = new Set(specs.map((s) => s.spec.type));
    for (const t of ['bar', 'horizontalBar', 'stackedBar', 'line', 'area', 'stackedArea', 'pie', 'donut', 'funnel', 'treemap', 'scatter', 'radar', 'gauge', 'heatmap'])
      expect(types.has(t as ChartSpec['type'])).toBe(true);
  });

  it('builds for every spec, theme, width and mode without NaN', () => {
    for (const { label, spec } of specs)
      for (const theme of [DARK_THEME, LIGHT_THEME])
        for (const width of [340, 760])
          for (const isStatic of [false, true]) {
            const option = buildChartOption(spec, theme, { width, static: isStatic, htmlLegend: true }) as Opt;
            expect(option.series.length, label).toBeGreaterThan(0);
            const json = JSON.stringify(option);
            expect(json.includes('NaN'), `${label} ${theme.mode} ${width}`).toBe(false);
            expect(chartHeight(spec, width)).toBeGreaterThan(150);
          }
  });

  it('draws a legend only for two or more series, and only in static pictures', () => {
    for (const { label, spec } of specs) {
      const opt = buildChartOption(spec, LIGHT_THEME, { width: 760, static: true }) as Opt;
      const names = 'series' in spec ? spec.series.length : 0;
      if (names < 2) expect(opt.legend?.show ?? false, label).toBe(false);
      const live = buildChartOption(spec, LIGHT_THEME, { width: 760, htmlLegend: true }) as Opt;
      expect(live.legend?.show ?? false, label).toBe(false);
      if (names < 2 && spec.type !== 'pie' && spec.type !== 'donut') expect(chartLegend(spec, LIGHT_THEME, 760), label).toEqual([]);
    }
    const bar = specs.find((s) => s.spec.type === 'bar' && 'series' in s.spec && s.spec.series.length === 2)!.spec;
    expect(chartLegend(bar, DARK_THEME, 760).map((e) => e.color)).toEqual(DARK_THEME.palette.slice(0, 2));
  });

  it('uses the palette in fixed order and folds a ninth series into Other', () => {
    const nine = specs.find((s) => s.label === 'extra: Nine series')!.spec;
    const opt = buildChartOption(nine, DARK_THEME, { width: 760 }) as Opt;
    const named = opt.series.filter((s) => s.name !== '__total');
    expect(named).toHaveLength(8);
    expect(named[7].name).toBe('Other');
  });

  it('rounds only the data end of bars, flipping for negatives', () => {
    const neg = specs.find((s) => s.label === 'extra: Negatives')!.spec;
    const opt = buildChartOption(neg, DARK_THEME, { width: 760 }) as Opt;
    const data = opt.series[0].data as { itemStyle: { borderRadius: number[] } }[];
    expect(data[0].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(data[1].itemStyle.borderRadius).toEqual([0, 0, 4, 4]);
  });

  it('turns bars sideways on narrow charts when a label would be cut short', () => {
    const freq: ChartSpec = { type: 'bar', x: ['Yearly', 'Quarterly', 'Monthly', 'Daily', 'Continuous'], series: [{ name: 'Balance', data: [17908, 18140, 18194, 18221, 18221] }] };
    const short: ChartSpec = { type: 'bar', x: ['Alpha', 'Beta', 'Gamma', 'Delta'], series: [{ name: 'Share', data: [41, 34, 17, 4] }] };
    const yAxis = (spec: ChartSpec, width: number) => (buildChartOption(spec, DARK_THEME, { width }) as Opt).yAxis as { type: string };
    expect(yAxis(freq, 320).type).toBe('category');
    expect(yAxis(freq, 720).type).toBe('value');
    expect(yAxis(short, 320).type).toBe('value');
    expect(chartHeight(freq, 320)).toBeGreaterThanOrEqual(5 * 30);
  });

  it('adds a zoom slider when there are too many bars', () => {
    const many = specs.find((s) => s.label === 'extra: Many bars')!.spec;
    expect((buildChartOption(many, DARK_THEME, { width: 760 }) as Opt).dataZoom).toBeTruthy();
    expect((buildChartOption(many, DARK_THEME, { width: 760, static: true }) as Opt).dataZoom).toBeUndefined();
  });

  it('renders SVG with ECharts SSR', async () => {
    for (const { label, spec } of specs.slice(0, 20)) {
      const svg = await renderChartSvg(spec, LIGHT_THEME, 720);
      expect(svg.startsWith('<svg'), label).toBe(true);
      expect(svg.includes('NaN'), label).toBe(false);
    }
  });
});

describe('number formatting', () => {
  it('formats full, compact and axis values', () => {
    expect(formatFull(76123.4, { valuePrefix: '$', decimals: 0 })).toBe('$76,123');
    expect(formatFull(4.2, { unit: 'bn', valuePrefix: '$' })).toBe('$4.2bn');
    expect(formatFull(12.5, { unit: 'GW' })).toBe('12.5\u00a0GW');
    expect(formatFull(-3, { valuePrefix: '$' })).toBe('\u2212$3');
    expect(formatFull(null)).toBe('–');
    expect(formatCompact(1234, { valuePrefix: '$' })).toBe('$1,234');
    expect(formatCompact(76123, { valuePrefix: '$' })).toBe('$76.1k');
    expect(formatCompact(3_400_000)).toBe('3.4M');
    expect(formatCompact(2_500_000_000, { valuePrefix: '$' })).toBe('$2.5B');
    expect(formatCompact(45000, { unit: 'bn' })).toBe('45,000bn');
    const axis = axisFormatter(150000, { valuePrefix: '$' });
    expect(axis(50000)).toBe('$50k');
    expect(axis(0)).toBe('$0');
    expect(axisFormatter(80, { unit: '%' })(20)).toBe('20%');
    expect(axisFormatter(1, {})(0.25)).toBe('0.25');
    expect(formatShare(1, 3)).toBe('33%');
    expect(formatShare(1, 40)).toBe('2.5%');
  });

  it('picks readable label ink on fills', () => {
    expect(inkOn('#ffffff')).toBe('#15171c');
    expect(inkOn('#1757ac')).toBe('#ffffff');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});

describe('table view, CSV and description', () => {
  it('turns charts into tables and CSV', () => {
    const bar = specs.find((s) => s.spec.type === 'bar' && 'series' in s.spec && s.spec.series.length === 2)!.spec;
    const table = chartToTable(bar);
    expect(table.columns.map((c) => c.label)).toEqual(['Category', '2024', '2025']);
    expect(table.rows[0][0]).toBe('Alpha');
    const csv = chartToCsv(bar);
    expect(csv.split('\n')[0]).toBe('Category,2024,2025');
    expect(csv.split('\n')[1]).toBe('Alpha,42,38');
    for (const { spec } of specs) {
      expect(chartToTable(spec).rows.length).toBeGreaterThan(0);
      expect(describeChart(spec).length).toBeGreaterThan(10);
    }
  });

  it('quotes CSV cells that need it', () => {
    const spec = { type: 'pie', data: [{ name: 'A, "quoted"', value: 1 }, { name: 'B', value: 2 }] } as ChartSpec;
    expect(chartToCsv(spec).split('\n')[1]).toBe('"A, ""quoted""",1,33.3');
  });
});
