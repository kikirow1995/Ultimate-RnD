/** Bar, horizontal bar, stacked bar, line, area and stacked area charts. */
import type { CartesianChartSpec } from '../spec';
import { alpha } from './colors';
import {
  FONT_SIZE,
  axisLabelStyle,
  axisNameStyle,
  baseOption,
  clip,
  escapeRich,
  muted,
  splitLineStyle,
  staticLegend,
  tipDivider,
  tipHeader,
  tipRows,
  tooltipBase,
  type BuildContext,
  type Option,
  type TipRow,
} from './common';
import { axisFormatter, compactFrom, formatCompact, formatFull, textWidth } from './format';

const TIME_LIKE = /^(?:(?:19|20)\d{2}(?:[-/ ]?(?:Q[1-4]|H[12]|\d{1,2}))?|Q[1-4](?:\s*(?:19|20)?\d{2})?|H[12]|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|FY\s?\d{2,4})\b/i;

export const isTimeLike = (labels: string[]) => labels.length > 0 && labels.every((l) => TIME_LIKE.test(l.trim()));

/**
 * Should a vertical bar chart turn sideways so its category labels stay readable? With the
 * chart width known, a narrow chart also turns when a label would be cut short under its bar.
 */
export function shouldFlip(spec: CartesianChartSpec, narrow: boolean, width?: number): boolean {
  if (spec.type === 'horizontalBar') return true;
  if (spec.type !== 'bar' && spec.type !== 'stackedBar') return false;
  if (isTimeLike(spec.x) || spec.x.length > 24) return false;
  const lengths = spec.x.map((l) => l.length);
  const longest = Math.max(...lengths);
  const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  if (longest > 18 || avg > 11) return true;
  if (!narrow) return false;
  if (spec.x.length > 6 && avg > 4) return true;
  if (width === undefined) return false;
  const slot = (width - 60) / spec.x.length;
  return spec.x.some((l) => textWidth(l, FONT_SIZE) > slot * 0.92);
}

const SERIES_CAP = 8;

/** More than eight series fold into "Other" (summed), never into generated colours. */
function foldSeries(spec: CartesianChartSpec): CartesianChartSpec['series'] {
  if (spec.series.length <= SERIES_CAP) return spec.series;
  const keep = spec.series.slice(0, SERIES_CAP - 1);
  const rest = spec.series.slice(SERIES_CAP - 1);
  const other = spec.x.map((_, i) => {
    const vals = rest.map((s) => s.data[i]).filter((v): v is number => v !== null && v !== undefined);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  });
  return [...keep, { name: 'Other', data: other }];
}

export function buildCartesian(spec: CartesianChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const series = spec.type === 'line' || spec.type === 'area' ? spec.series.slice(0, SERIES_CAP) : foldSeries(spec);
  const n = spec.x.length;
  const isBar = spec.type === 'bar' || spec.type === 'stackedBar' || spec.type === 'horizontalBar';
  const isArea = spec.type === 'area' || spec.type === 'stackedArea';
  const stacked = spec.type === 'stackedBar' || spec.type === 'stackedArea';
  const horizontal = isBar && shouldFlip(spec, ctx.narrow, ctx.width);
  const multi = series.length > 1;
  const colors = series.map((_, i) => theme.palette[i % theme.palette.length]);

  const hiSeries = spec.highlight ? series.findIndex((s) => s.name === spec.highlight) : -1;
  const hiCat = hiSeries === -1 && spec.highlight ? spec.x.indexOf(spec.highlight) : -1;

  // Value extents (stacks add up).
  let lo = 0;
  let hi = 0;
  let dataMin = Infinity;
  const totals = spec.x.map((_, i) => series.reduce((sum, s) => sum + (s.data[i] ?? 0), 0));
  if (stacked) {
    spec.x.forEach((_, i) => {
      let pos = 0;
      let neg = 0;
      for (const s of series) {
        const v = s.data[i];
        if (v === null || v === undefined) continue;
        if (v >= 0) pos += v;
        else neg += v;
      }
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    });
    dataMin = lo;
  } else {
    for (const s of series)
      for (const v of s.data) {
        if (v === null || v === undefined) continue;
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
        dataMin = Math.min(dataMin, v);
      }
  }
  const maxAbs = Math.max(Math.abs(hi), Math.abs(lo));
  const fullStack = stacked && lo >= 0 && fmt.unit?.trim() === '%' && hi > 99 && hi <= 100.5;
  // Labels on marks share one notation ("8.2k" beside "12.4k").
  const from = compactFrom(maxAbs);
  // Lines may leave zero out when the values sit in a narrow band far from it.
  const zeroBased = isBar || isArea || !(dataMin > 0 && dataMin > hi * 0.45);

  const labelBars = isBar && !multi && n <= (horizontal ? 24 : ctx.narrow ? 8 : 14);
  const totalLabels = isBar && stacked && multi && n <= (ctx.narrow ? 8 : 14);
  const endLabels = !isBar && !ctx.narrow ? (multi ? series.length <= 4 && series.every((s) => s.name.length <= 16) && !stacked : true) : !isBar && !multi;

  // Space for direct labels at line ends.
  let rightPad = 10;
  if (endLabels && !isBar) {
    const texts = multi ? series.map((s) => s.name) : [formatCompact(lastValue(series[0].data), fmt, from)];
    rightPad = Math.max(...texts.map((t) => textWidth(t, 11.5))) + 16;
  }
  if (labelBars && horizontal) rightPad = Math.max(rightPad, textWidth(formatCompact(hi, fmt, from), 11.5) + 14);
  if (totalLabels && horizontal) rightPad = Math.max(rightPad, textWidth(formatCompact(Math.max(...totals), fmt, from), 11.5) + 14);

  // Zoom when there are more categories than fit.
  const perBar = multi && !stacked ? series.length : 1;
  const fitCount = horizontal ? Infinity : isBar ? Math.floor((ctx.narrow ? 14 : 30) / perBar) : ctx.narrow ? 60 : 120;
  const zoom = !ctx.isStatic && n > fitCount;
  const { legend, height: legendH } = staticLegend(ctx, series.map((s) => s.name), isBar || (isArea && stacked) ? 'roundRect' : 'line');

  const unitInTicks = !fmt.unit || fmt.unit.length <= 3;
  const valueName = [spec.yLabel, !unitInTicks && fmt.unit ? `(${fmt.unit})` : ''].filter(Boolean).join(' ');
  const valueFormatter = axisFormatter(maxAbs, fmt, { unit: unitInTicks });
  const hideValueAxis = labelBars && horizontal;

  // Bars label every category when the slots are wide enough (truncating long labels);
  // otherwise ECharts thins the labels. A fixed label width plus hideOverlap hides far too
  // many labels, so the two never go together.
  const slot = (ctx.width - 60) / Math.min(n, fitCount);
  const labelEvery = horizontal || (isBar && slot >= 44);
  const categoryAxis: Option = {
    type: 'category',
    data: spec.x,
    inverse: horizontal,
    boundaryGap: isBar,
    axisLine: { show: !horizontal || lo < 0, lineStyle: { color: theme.axis, width: 1 } },
    axisTick: { show: false },
    axisLabel: {
      ...axisLabelStyle(ctx),
      margin: horizontal ? 10 : 9,
      hideOverlap: horizontal || !labelEvery,
      interval: labelEvery ? 0 : 'auto',
      width: horizontal ? (ctx.narrow ? 112 : 190) : labelEvery ? Math.max(36, slot * 0.92) : undefined,
      overflow: horizontal ? 'break' : labelEvery ? 'truncate' : 'none',
      lineHeight: 14,
      formatter: (v: string) => (hiCat >= 0 && v === spec.x[hiCat] ? `{hi|${clip(escapeRich(v), 60)}}` : clip(escapeRich(v), 60)),
      rich: { hi: { color: theme.ink, fontWeight: 650, fontSize: 11.5, fontFamily: theme.fontFamily } },
    },
    name: horizontal ? undefined : spec.xLabel,
    nameLocation: 'middle',
    nameGap: 28,
    nameTextStyle: axisNameStyle(ctx),
    splitLine: { show: false },
  };
  const valueAxis: Option = {
    type: 'value',
    min: spec.yMin ?? (zeroBased && lo >= 0 ? 0 : undefined),
    // Shares stacked to 100% end at 100%, not at the next nice tick (120%).
    max: spec.yMax ?? (fullStack ? 100 : undefined),
    interval: fullStack && spec.yMin === undefined && spec.yMax === undefined ? (ctx.narrow ? 25 : 20) : undefined,
    scale: !zeroBased,
    splitNumber: ctx.narrow ? 4 : 5,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { ...axisLabelStyle(ctx), show: !hideValueAxis, formatter: valueFormatter, hideOverlap: true },
    splitLine: { ...splitLineStyle(ctx), show: !hideValueAxis },
    name: horizontal ? undefined : valueName || undefined,
    nameLocation: 'end',
    nameGap: 12,
    nameTextStyle: axisNameStyle(ctx, { align: 'left', padding: [0, 0, 0, -2] }),
  };
  if (horizontal && (spec.xLabel || valueName)) {
    valueAxis.name = valueName || undefined;
    valueAxis.nameLocation = 'middle';
    valueAxis.nameGap = 26;
  }

  const barWidth = multi && !stacked ? (ctx.narrow ? 14 : 20) : ctx.narrow ? 22 : 28;
  const out: Option[] = series.map((s, si) => {
    const color = colors[si];
    const dim = hiSeries >= 0 && si !== hiSeries;
    const seriesColor = dim ? muted(color, theme) : color;
    if (isBar) {
      return {
        type: 'bar',
        name: s.name,
        stack: stacked ? 'total' : undefined,
        barMaxWidth: barWidth,
        barMinHeight: 0,
        barGap: '0%',
        barCategoryGap: multi && !stacked ? '30%' : '42%',
        data: s.data.map((v, i) => {
          if (v === null || v === undefined) return '-';
          const dimCat = hiCat >= 0 && i !== hiCat;
          return {
            value: v,
            itemStyle: { color: dimCat ? muted(color, theme) : seriesColor, borderRadius: barRadius(series, si, i, v, stacked, horizontal) },
          };
        }),
        itemStyle: { borderColor: theme.surface, borderWidth: multi ? 2 : 0 },
        emphasis: { disabled: true },
        label: labelBars
          ? {
              show: true,
              position: horizontal ? 'right' : 'top',
              distance: 6,
              color: theme.ink,
              fontSize: 11.5,
              fontWeight: 600,
              fontFamily: theme.fontFamily,
              formatter: (p: { value: number }) => formatCompact(p.value, fmt, from),
            }
          : undefined,
        z: dim ? 1 : 2,
      };
    }
    // Stacked areas are solid bands split by surface-coloured lines (the 2px gap between
    // fills); a single area is a soft gradient under its line.
    const solid = isArea && stacked;
    const area = isArea
      ? solid
        ? { color: seriesColor, opacity: theme.mode === 'dark' ? 0.9 : 0.92 }
        : {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: alpha(seriesColor, theme.mode === 'dark' ? 0.3 : 0.22) },
                { offset: 1, color: alpha(seriesColor, 0.01) },
              ],
            },
          }
      : undefined;
    const points = s.data.filter((v) => v !== null && v !== undefined).length;
    return {
      type: 'line',
      name: s.name,
      stack: stacked ? 'total' : undefined,
      data: s.data.map((v) => (v === null || v === undefined ? '-' : v)),
      smooth: spec.smooth ? 0.35 : false,
      showSymbol: points <= 1 || (n <= 12 && !multi && !isArea),
      symbol: 'circle',
      symbolSize: n <= 12 && !multi ? 7 : 8,
      connectNulls: false,
      lineStyle: solid
        ? { width: 1.5, color: theme.surface, join: 'round' }
        : { width: hiSeries === si ? 2.75 : dim ? 1.75 : 2, color: seriesColor, cap: 'round', join: 'round' },
      itemStyle: { color: seriesColor, borderColor: theme.surface, borderWidth: 2 },
      areaStyle: area,
      emphasis: {
        focus: multi ? 'series' : 'none',
        blurScope: 'coordinateSystem',
        scale: 1.3,
        lineStyle: solid ? { width: 1.5, color: theme.surface } : { width: hiSeries === si ? 2.75 : 2 },
      },
      blur: { lineStyle: { opacity: solid ? 1 : 0.25 }, itemStyle: { opacity: 0.25 }, areaStyle: { opacity: solid ? 0.28 : 0.08 }, endLabel: { opacity: 0.35 } },
      endLabel: endLabels
        ? {
            show: true,
            distance: 7,
            color: dim ? theme.inkMuted : theme.ink,
            fontSize: 11.5,
            fontWeight: 600,
            fontFamily: theme.fontFamily,
            formatter: multi ? (p: { seriesName: string }) => p.seriesName : () => formatCompact(lastValue(s.data), fmt, from),
          }
        : undefined,
      labelLayout: multi ? { moveOverlap: 'shiftY' } : undefined,
      markLine:
        si === 0 && hiCat >= 0
          ? {
              silent: true,
              symbol: 'none',
              animation: false,
              lineStyle: { color: theme.axis, type: [4, 4], width: 1 },
              label: { show: false },
              data: [{ xAxis: hiCat }],
            }
          : undefined,
      z: hiSeries === si ? 3 : 2,
    };
  });

  if (totalLabels) {
    out.push({
      type: 'bar',
      name: '__total',
      stack: 'total',
      data: totals.map(() => 0),
      barMaxWidth: barWidth,
      itemStyle: { color: 'transparent' },
      silent: true,
      legendHoverLink: false,
      tooltip: { show: false },
      label: {
        show: true,
        position: horizontal ? 'right' : 'top',
        distance: 6,
        color: theme.ink,
        fontSize: 11.5,
        fontWeight: 600,
        fontFamily: theme.fontFamily,
        formatter: (p: { dataIndex: number }) => formatCompact(totals[p.dataIndex], fmt, from),
      },
    });
  }

  const option: Option = {
    ...baseOption(ctx),
    legend: { ...legend, data: series.map((s) => s.name) },
    grid: {
      left: 2,
      right: rightPad,
      top: legendH + (valueAxis.name && !horizontal ? 30 : 14),
      bottom: (zoom ? 38 : 4) + (horizontal && valueAxis.name ? 4 : 0),
      outerBoundsMode: 'same',
      outerBoundsContain: 'all',
    },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series: out,
  };

  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'axis',
      axisPointer: isBar
        ? { type: 'shadow', shadowStyle: { color: alpha(theme.ink, theme.mode === 'dark' ? 0.06 : 0.045) }, z: 0 }
        : { type: 'line', lineStyle: { color: theme.axis, width: 1 }, label: { show: false }, z: 0 },
      formatter: (params: { seriesIndex: number; seriesName: string; dataIndex: number; value: unknown; axisValueLabel?: string; name?: string }[]) => {
        const list = params.filter((p) => p.seriesName !== '__total');
        if (!list.length) return '';
        const i = list[0].dataIndex;
        const rows: TipRow[] = list.map((p) => ({
          color: colors[p.seriesIndex],
          shape: isBar || (isArea && stacked) ? 'box' : 'line',
          value: formatFull(typeof p.value === 'number' ? p.value : null, fmt),
          label: multi ? p.seriesName : (spec.yLabel ?? p.seriesName),
        }));
        let html = tipHeader(spec.x[i] ?? list[0].name ?? '', theme) + tipRows(rows, theme);
        if (stacked && list.length > 1) html += tipDivider(theme) + tipRows([{ value: formatFull(totals[i], fmt), label: 'Total' }], theme);
        return html;
      },
    });
  }
  if (zoom) {
    const window = Math.max(4, fitCount);
    const atEnd = isTimeLike(spec.x);
    option.dataZoom = [
      {
        type: 'slider',
        xAxisIndex: 0,
        startValue: atEnd ? n - window : 0,
        endValue: atEnd ? n - 1 : window - 1,
        height: 18,
        bottom: 6,
        left: 8,
        right: rightPad,
        brushSelect: false,
        showDetail: false,
        borderColor: 'transparent',
        backgroundColor: alpha(theme.ink, 0.04),
        fillerColor: alpha(theme.palette[0], 0.16),
        handleSize: '100%',
        handleStyle: { color: theme.surface, borderColor: theme.axis, borderWidth: 1 },
        moveHandleSize: 0,
        dataBackground: { lineStyle: { color: theme.axis, width: 1 }, areaStyle: { color: alpha(theme.ink, 0.06) } },
        selectedDataBackground: { lineStyle: { color: theme.palette[0], width: 1 }, areaStyle: { color: alpha(theme.palette[0], 0.12) } },
        textStyle: { color: theme.inkMuted },
      },
    ];
  }
  return option;
}

function lastValue(data: (number | null)[]): number | null {
  for (let i = data.length - 1; i >= 0; i--) if (data[i] !== null && data[i] !== undefined) return data[i];
  return null;
}

/** Round only the data end of each bar (the end away from the baseline); stacks round their outermost segment. */
function barRadius(series: CartesianChartSpec['series'], si: number, i: number, v: number, stacked: boolean, horizontal: boolean): number[] {
  const r = 4;
  const positive = v >= 0;
  let outer = true;
  if (stacked) {
    for (let k = si + 1; k < series.length; k++) {
      const w = series[k].data[i];
      if (w !== null && w !== undefined && w !== 0 && w >= 0 === positive) outer = false;
    }
  }
  if (!outer) return [0, 0, 0, 0];
  // [top-left, top-right, bottom-right, bottom-left]
  if (horizontal) return positive ? [0, r, r, 0] : [r, 0, 0, r];
  return positive ? [r, r, 0, 0] : [0, 0, r, r];
}
