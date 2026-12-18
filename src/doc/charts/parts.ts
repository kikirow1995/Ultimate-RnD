/** Parts of a whole: pie, donut, funnel, treemap. */
import type { PartChartSpec } from '../spec';
import { inkOn, mix } from './colors';
import { baseOption, escapeRich, staticLegend, tipHeader, tipRows, tooltipBase, type BuildContext, type Option, type TipRow } from './common';
import { compactFrom, formatCompact, formatFull, formatShare } from './format';

type Item = PartChartSpec['data'][number];

const SLICE_CAP = 8;

/** Slices beyond eight fold into "Other" (the smallest ones). */
export function foldSlices(data: Item[]): Item[] {
  const positive = data.filter((d) => d.value > 0);
  if (positive.length <= SLICE_CAP) return positive;
  const ranked = [...positive].sort((a, b) => b.value - a.value);
  const keep = new Set(ranked.slice(0, SLICE_CAP - 1));
  const rest = positive.filter((d) => !keep.has(d));
  return [...positive.filter((d) => keep.has(d)), { name: 'Other', value: rest.reduce((a, b) => a + b.value, 0) }];
}

export function buildPie(spec: PartChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const data = foldSlices(spec.data);
  const total = data.reduce((a, b) => a + b.value, 0);
  const donut = spec.type === 'donut';
  // Outside labels need room; narrow charts label percentages inside and name slices in the legend.
  const outside = !ctx.narrow;
  const { legend, height: legendH } = staticLegend({ ...ctx, htmlLegend: ctx.htmlLegend || outside }, data.map((d) => d.name), 'roundRect');
  const radius = outside ? (donut ? ['46%', '72%'] : ['0%', '72%']) : donut ? ['50%', '80%'] : ['0%', '80%'];
  const center = ['50%', legendH ? `${50 + (legendH / 2 / 300) * 100}%` : '50%'];

  const option: Option = {
    ...baseOption(ctx),
    legend: { ...legend, data: data.map((d) => d.name) },
    series: [
      {
        type: 'pie',
        name: spec.title ?? 'Share',
        radius,
        center,
        startAngle: 90,
        clockwise: true,
        avoidLabelOverlap: true,
        minShowLabelAngle: outside ? 3 : 14,
        data: data.map((d, i) => {
          const color = theme.palette[i % theme.palette.length];
          return {
            name: d.name,
            value: d.value,
            itemStyle: { color },
            label: outside ? undefined : { color: inkOn(color) },
          };
        }),
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: donut ? 5 : 3 },
        label: outside
          ? {
              show: true,
              position: 'outside',
              formatter: (p: { name: string; value: number }) => `{name|${escapeRich(p.name)}}\n{pct|${formatShare(p.value, total)}}`,
              rich: {
                name: { color: theme.inkMuted, fontSize: 12, lineHeight: 17, fontFamily: theme.fontFamily },
                pct: { color: theme.ink, fontSize: 13, fontWeight: 650, lineHeight: 17, fontFamily: theme.fontFamily },
              },
              alignTo: 'none',
              bleedMargin: 6,
            }
          : {
              show: true,
              position: 'inside',
              formatter: (p: { value: number }) => formatShare(p.value, total),
              fontSize: 12,
              fontWeight: 650,
              fontFamily: theme.fontFamily,
            },
        labelLine: { show: outside, length: 10, length2: 12, smooth: 0.2, lineStyle: { color: theme.axis, width: 1 } },
        labelLayout: { hideOverlap: true },
        emphasis: { scale: true, scaleSize: 5, label: { show: true } },
      },
    ],
  };
  if (donut) {
    option.graphic = [
      {
        type: 'group',
        left: 'center',
        top: center[1],
        bounding: 'raw',
        children: [
          {
            type: 'text',
            style: {
              text: formatCompact(total, fmt),
              x: 0,
              y: -10,
              align: 'center',
              verticalAlign: 'middle',
              fill: theme.ink,
              font: `650 ${ctx.narrow ? 19 : 22}px ${theme.fontFamily}`,
            },
          },
          {
            type: 'text',
            style: { text: 'Total', x: 0, y: 13, align: 'center', verticalAlign: 'middle', fill: theme.inkMuted, font: `500 12px ${theme.fontFamily}` },
          },
        ],
      },
    ];
  }
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { name: string; value: number; color: string }) =>
        tipHeader(p.name, theme) + tipRows([{ color: p.color, value: formatFull(p.value, fmt), label: `${formatShare(p.value, total)} of total` }], theme),
    });
  }
  return option;
}

export function buildFunnel(spec: PartChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const data = spec.data;
  const first = data[0]?.value || 1;
  const steps = Math.max(1, data.length - 1);
  const from = compactFrom(Math.max(0, ...data.map((d) => Math.abs(d.value))));
  const base = theme.palette[0];
  const colorAt = (i: number) => mix(base, theme.surface, (i / steps) * (theme.mode === 'dark' ? 0.5 : 0.52));
  const option: Option = {
    ...baseOption(ctx),
    series: [
      {
        type: 'funnel',
        name: spec.title ?? 'Funnel',
        sort: 'none',
        gap: 3,
        left: ctx.narrow ? '2%' : '8%',
        right: ctx.narrow ? '2%' : '8%',
        top: 6,
        bottom: 6,
        minSize: ctx.narrow ? '42%' : '26%',
        maxSize: '100%',
        funnelAlign: 'center',
        data: data.map((d, i) => {
          const color = colorAt(i);
          // Rich text does not inherit the label colour, so each token gets it.
          const ink = inkOn(color);
          return { name: d.name, value: d.value, itemStyle: { color }, label: { color: ink, rich: { name: { color: ink }, val: { color: ink } } } };
        }),
        itemStyle: { borderWidth: 0 },
        label: {
          show: true,
          position: 'inside',
          formatter: (p: { name: string; value: number; dataIndex: number }) =>
            `{name|${escapeRich(p.name)}}  {val|${formatCompact(p.value, fmt, from)}${p.dataIndex ? ` · ${formatShare(p.value, first)}` : ''}}`,
          rich: {
            name: { fontSize: 12.5, fontWeight: 650, fontFamily: theme.fontFamily },
            val: { fontSize: 12.5, fontWeight: 450, fontFamily: theme.fontFamily, opacity: 0.88 },
          },
          overflow: 'truncate',
        },
        labelLine: { show: false },
        emphasis: { label: { show: true } },
      },
    ],
  };
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { name: string; value: number; dataIndex: number; color: string }) => {
        const prev = p.dataIndex > 0 ? data[p.dataIndex - 1] : undefined;
        const rows: TipRow[] = [{ color: p.color, value: formatFull(p.value, fmt), label: data[0] && p.dataIndex ? `${formatShare(p.value, first)} of ${data[0].name}` : 'First stage' }];
        if (prev) rows.push({ value: formatShare(p.value, prev.value), label: `of ${prev.name}` });
        return tipHeader(p.name, theme) + tipRows(rows, theme);
      },
    });
  }
  return option;
}

export function buildTreemap(spec: PartChartSpec, ctx: BuildContext): Option {
  const { theme, fmt } = ctx;
  const total = spec.data.reduce((a, b) => a + (b.children?.length ? b.children.reduce((x, c) => x + c.value, 0) : b.value), 0);
  const from = compactFrom(total);
  // Rich text does not inherit the label colour, so each token gets it.
  const label = (color: string) => {
    const ink = inkOn(color);
    return { color: ink, rich: { name: { color: ink }, val: { color: ink } } };
  };
  const data = spec.data.map((d, i) => {
    const color = theme.palette[i % theme.palette.length];
    if (!d.children?.length) return { name: d.name, value: d.value, itemStyle: { color }, label: label(color) };
    const sum = d.children.reduce((a, c) => a + c.value, 0);
    return {
      name: d.name,
      value: sum || d.value,
      itemStyle: { color, borderColor: color, borderWidth: 3, gapWidth: 2, borderRadius: 6 },
      upperLabel: { show: true, height: 24, color: inkOn(color) },
      children: d.children.map((c, k) => {
        const shade = mix(color, theme.surface, Math.min(0.5, k * 0.16));
        return { name: c.name, value: c.value, itemStyle: { color: shade, borderRadius: 4 }, label: label(shade) };
      }),
    };
  });
  const option: Option = {
    ...baseOption(ctx),
    series: [
      {
        type: 'treemap',
        name: spec.title ?? 'Total',
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        squareRatio: 0.9,
        data,
        itemStyle: { borderColor: theme.surface, borderWidth: 0, gapWidth: 3, borderRadius: 6 },
        label: {
          show: true,
          position: 'insideTopLeft',
          padding: [7, 9],
          formatter: (p: { name: string; value: number }) => `{name|${escapeRich(p.name)}}\n{val|${formatCompact(p.value, fmt, from)}}`,
          rich: {
            name: { fontSize: 12.5, fontWeight: 650, lineHeight: 17, fontFamily: theme.fontFamily },
            val: { fontSize: 12, lineHeight: 16, fontFamily: theme.fontFamily, opacity: 0.85 },
          },
          overflow: 'truncate',
        },
        upperLabel: {
          show: false,
          padding: [0, 9],
          fontSize: 12,
          fontWeight: 650,
          fontFamily: theme.fontFamily,
          formatter: (p: { name: string; value: number }) => `${p.name}  ·  ${formatCompact(p.value, fmt, from)}`,
        },
        levels: [{ itemStyle: { gapWidth: 3, borderWidth: 0 } }, { itemStyle: { gapWidth: 2 } }],
        emphasis: { disabled: true },
      },
    ],
  };
  if (!ctx.isStatic) {
    option.tooltip = tooltipBase(ctx, {
      trigger: 'item',
      formatter: (p: { name: string; value: number; color: string; treePathInfo?: { name: string }[] }) => {
        const path = (p.treePathInfo ?? []).slice(1).map((t) => t.name);
        return tipHeader(path.join(' › ') || p.name, theme) + tipRows([{ color: p.color, value: formatFull(p.value, fmt), label: `${formatShare(p.value, total)} of total` }], theme);
      },
    });
  }
  return option;
}
