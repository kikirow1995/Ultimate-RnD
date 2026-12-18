/** Scatter, radar, gauge and heatmap charts. */
import type { GaugeChartSpec, HeatmapChartSpec, RadarChartSpec, ScatterChartSpec } from '../spec';
import { alpha, inkOn, mix, ramp } from './colors';
import {
  axisLabelStyle,
  axisNameStyle,
  baseOption,
  escapeRich,
  splitLineStyle,
  staticLegend,
  tipHeader,
  tipRows,
  tooltipBase,
  type BuildContext,
  type Option,
} from './common';
import { axisFormatter, compactFrom, formatCompact, formatFull } from './format';

/** A round number at or above v (1, 2, 2.5, 5 × 10^k). */
export function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export function buildScatter(spec: ScatterChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const series = spec.series.slice(0, 8);
  const xs = series.flatMap((s) => s.points.map((p) => p.x));
  const ys = series.flatMap((s) => s.points.map((p) => p.y));
  const xFmt = { unit: spec.xUnit };
  const labelled = series.reduce((a, s) => a + s.points.filter((p) => p.label).length, 0);
  const alwaysLabel = labelled > 0 && labelled <= 10;
  const { legend, height: legendH } = staticLegend(ctx, series.map((s) => s.name), 'circle');
  const size = ctx.narrow ? 10 : 11;
  const option: Option = {
    ...baseOption(ctx),
    legend: { ...legend, data: series.map((s) => s.name) },
    grid: { left: 2, right: 14, top: legendH + (spec.yLabel ? 30 : 14), bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'all' },
    xAxis: {
      type: 'value',
      scale: true,
      splitNumber: ctx.narrow ? 4 : 6,
      axisLine: { show: true, lineStyle: { color: theme.axis } },
      axisTick: { show: false },
      axisLabel: { ...axisLabelStyle(ctx), formatter: axisFormatter(Math.max(...xs.map(Math.abs)), xFmt), hideOverlap: true },
      // Horizontal gridlines only: a full lattice competes with the dots.
      splitLine: { show: false },
      name: spec.xLabel,
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: axisNameStyle(ctx),
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: ctx.narrow ? 4 : 5,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...axisLabelStyle(ctx), formatter: axisFormatter(Math.max(...ys.map(Math.abs)), fmt), hideOverlap: true },
      splitLine: splitLineStyle(ctx),
      name: spec.yLabel,
      nameLocation: 'end',
      nameGap: 12,
      nameTextStyle: axisNameStyle(ctx, { align: 'left', padding: [0, 0, 0, -2] }),
    },
    series: series.map((s, i) => {
      const color = theme.palette[i % theme.palette.length];
      return {
        type: 'scatter',
        name: s.name,
        symbolSize: size,
        data: s.points.map((p) => ({ value: [p.x, p.y], name: p.label ?? '' })),
        itemStyle: { color, borderColor: theme.surface, borderWidth: 1.5, opacity: 0.95 },
        label: {
          show: alwaysLabel,
          position: 'top',
          distance: 6,
          color: theme.inkMuted,
          fontSize: 11.5,
          fontFamily: theme.fontFamily,
          formatter: (p: { name: string }) => escapeRich(p.name),
        },
        labelLayout: { hideOverlap: true },
        emphasis: {
          scale: 1.4,
          label: {
            show: true,
            color: theme.ink,
            fontWeight: 650,
            formatter: (p: { name: string; seriesName: string }) => escapeRich(p.name || p.seriesName),
          },
        },
      };
    }),
  };
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { name: string; seriesName: string; value: [number, number]; color: string }) =>
        tipHeader(p.name || p.seriesName, theme) +
        tipRows(
          [
            { color: p.color, shape: 'dot', value: formatFull(p.value[1], fmt), label: spec.yLabel ?? 'y' },
            { value: formatFull(p.value[0], xFmt), label: spec.xLabel ?? 'x' },
            ...(p.name && series.length > 1 ? [{ value: '', label: p.seriesName }] : []),
          ],
          theme,
        ),
    });
  }
  return option;
}

export function buildRadar(spec: RadarChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const series = spec.series.slice(0, 8);
  const peak = Math.max(0, ...series.flatMap((s) => s.data.map((v) => v ?? 0)));
  const shared = niceCeil(peak * 1.05);
  const indicators = spec.indicators.map((ind) => ({ name: ind.name, max: ind.max ?? shared }));
  const { legend, height: legendH } = staticLegend(ctx, series.map((s) => s.name), 'line');
  const option: Option = {
    ...baseOption(ctx),
    legend: { ...legend, data: series.map((s) => s.name) },
    radar: {
      indicator: indicators,
      shape: 'polygon',
      splitNumber: 4,
      radius: ctx.narrow ? '62%' : '72%',
      center: ['50%', legendH ? `${54 + legendH / 8}%` : '53%'],
      axisName: { color: theme.inkMuted, fontSize: 12, fontFamily: theme.fontFamily },
      axisNameGap: 8,
      splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      splitArea: { show: true, areaStyle: { color: ['transparent', alpha(theme.ink, theme.mode === 'dark' ? 0.025 : 0.02)] } },
      axisLine: { lineStyle: { color: theme.grid } },
    },
    series: [
      {
        type: 'radar',
        symbol: 'circle',
        symbolSize: 6,
        data: series.map((s, i) => {
          const color = theme.palette[i % theme.palette.length];
          return {
            name: s.name,
            value: s.data.map((v) => v ?? 0),
            lineStyle: { width: 2, color },
            itemStyle: { color, borderColor: theme.surface, borderWidth: 1.5 },
            areaStyle: { color: alpha(color, series.length > 1 ? 0.1 : 0.16) },
          };
        }),
        emphasis: { lineStyle: { width: 2.5 } },
      },
    ],
  };
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { name: string; value: number[]; color: string }) =>
        tipHeader(p.name, theme) + tipRows(indicators.map((ind, k) => ({ value: formatFull(p.value[k], fmt), label: ind.name })), theme),
    });
  }
  return option;
}

export function buildGauge(spec: GaugeChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const min = spec.min ?? 0;
  const max = spec.max ?? (fmt.unit?.trim() === '%' ? 100 : niceCeil(Math.max(spec.value, min + 1) * 1.25));
  const width = ctx.narrow ? 13 : 16;
  const color = theme.palette[0];
  const track = theme.mode === 'dark' ? mix(theme.surface, '#ffffff', 0.08) : mix(theme.surface, '#000000', 0.06);
  return {
    ...baseOption(ctx),
    series: [
      {
        type: 'gauge',
        startAngle: 215,
        endAngle: -35,
        min,
        max,
        splitNumber: 1,
        radius: ctx.narrow ? '86%' : '90%',
        center: ['50%', '57%'],
        progress: { show: true, roundCap: true, width, itemStyle: { color } },
        axisLine: { roundCap: true, lineStyle: { width, color: [[1, track]] } },
        pointer: { show: false },
        anchor: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          show: true,
          distance: -width - 16,
          color: theme.inkMuted,
          fontSize: 11,
          fontFamily: theme.fontFamily,
          formatter: (v: number) => formatCompact(v, fmt),
        },
        title: {
          show: !!spec.label,
          offsetCenter: [0, '30%'],
          color: theme.inkMuted,
          fontSize: 13,
          fontFamily: theme.fontFamily,
        },
        detail: {
          show: true,
          valueAnimation: ctx.animate,
          offsetCenter: [0, '-4%'],
          color: theme.ink,
          fontSize: ctx.narrow ? 32 : 40,
          fontWeight: 600,
          fontFamily: theme.fontFamily,
          formatter: (v: number) => formatFull(v, fmt),
        },
        data: [{ value: spec.value, name: spec.label ?? '' }],
      },
    ],
  };
}

/** Sequential single-hue ramp: low values recede towards the surface, high values are strongest. */
export function heatRamp(ctx: BuildContext): string[] {
  const { theme } = ctx;
  const base = theme.palette[0];
  return theme.mode === 'dark'
    ? [mix(theme.surface, base, 0.16), mix(theme.surface, base, 0.5), base, mix(base, '#ffffff', 0.42)]
    : [mix(theme.surface, base, 0.1), mix(theme.surface, base, 0.42), base, mix(base, '#000000', 0.36)];
}

export function buildHeatmap(spec: HeatmapChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const values = spec.matrix.flat().filter((v): v is number => v !== null && v !== undefined);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const stops = heatRamp(ctx);
  const colorOf = (v: number) => ramp(stops, max === min ? 1 : (v - min) / (max - min));
  const cells = spec.x.length * spec.y.length;
  const showLabels = cells <= (ctx.narrow ? 48 : 120);
  const data: Option[] = [];
  spec.matrix.forEach((row, yi) =>
    row.forEach((v, xi) => {
      if (v === null || v === undefined) return;
      data.push({ value: [xi, yi, v], label: { color: inkOn(colorOf(v)) } });
    }),
  );
  const option: Option = {
    ...baseOption(ctx),
    grid: { left: 2, right: 4, top: 6, bottom: 48, outerBoundsMode: 'same', outerBoundsContain: 'all' },
    xAxis: {
      type: 'category',
      data: spec.x,
      position: 'top',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...axisLabelStyle(ctx), hideOverlap: true, interval: 'auto' },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'category',
      data: spec.y,
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...axisLabelStyle(ctx), width: ctx.narrow ? 84 : 140, overflow: 'truncate' },
      splitLine: { show: false },
    },
    visualMap: {
      type: 'continuous',
      min,
      max,
      dimension: 2,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 2,
      itemWidth: 10,
      itemHeight: ctx.narrow ? 150 : 220,
      text: [formatCompact(max, fmt), formatCompact(min, fmt)],
      textGap: 10,
      textStyle: { color: theme.inkMuted, fontSize: 11.5, fontFamily: theme.fontFamily },
      inRange: { color: stops },
      hoverLink: !ctx.isStatic,
    },
    series: [
      {
        type: 'heatmap',
        name: spec.title ?? 'Value',
        data,
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 5 },
        label: {
          show: showLabels,
          fontSize: 11.5,
          fontWeight: 550,
          fontFamily: theme.fontFamily,
          formatter: (p: { value: [number, number, number] }) => formatCompact(p.value[2], fmt, compactFrom(Math.max(Math.abs(min), Math.abs(max)))),
        },
        emphasis: { itemStyle: { borderColor: theme.ink, borderWidth: 1.5 } },
      },
    ],
  };
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { value: [number, number, number] }) =>
        tipHeader(`${spec.y[p.value[1]]} · ${spec.x[p.value[0]]}`, theme) +
        tipRows([{ color: colorOf(p.value[2]), value: formatFull(p.value[2], fmt), label: spec.title ?? 'Value' }], theme),
    });
  }
  return option;
}
