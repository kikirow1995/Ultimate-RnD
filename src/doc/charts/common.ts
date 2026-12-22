/** Shared option pieces: build context, tooltips, axes, static legend. */
import type { ChartTheme } from './option';
import type { ValueFormat } from './format';
import { textWidth } from './format';
import { alpha, mix } from './colors';
import { FONT_SIZE } from './size';

export type Option = Record<string, unknown>;

export interface BuildContext {
  theme: ChartTheme;
  /** Container width in px. */
  width: number;
  /** Phone-sized container. */
  narrow: boolean;
  /** A static picture (SVG/PNG export): no tooltips, no zoom, legend drawn in the chart. */
  isStatic: boolean;
  animate: boolean;
  /** The legend is rendered in HTML next to the chart (interactive view). */
  htmlLegend: boolean;
  fmt: ValueFormat;
}

export const escapeHtml = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** Muted version of a series colour, used when another series or category is highlighted. */
export const muted = (color: string, theme: ChartTheme) => mix(color, theme.surface, theme.mode === 'dark' ? 0.62 : 0.66);

export function baseOption(ctx: BuildContext): Option {
  const { theme } = ctx;
  return {
    backgroundColor: 'transparent',
    textStyle: { fontFamily: theme.fontFamily, color: theme.inkMuted, fontSize: FONT_SIZE },
    animation: ctx.animate,
    animationDuration: 650,
    animationEasing: 'cubicOut',
    animationDurationUpdate: 350,
    color: theme.palette,
    aria: { enabled: false },
  };
}

/** Tooltip container shared by every chart type. */
export function tooltipBase(ctx: BuildContext, extra: Option = {}): Option {
  const { theme } = ctx;
  const bg = theme.mode === 'dark' ? mix(theme.surface, '#ffffff', 0.055) : '#ffffff';
  return {
    show: true,
    confine: true,
    appendTo: () => document.body,
    className: 'urnd-chart-tip',
    backgroundColor: bg,
    borderColor: theme.mode === 'dark' ? alpha('#ffffff', 0.1) : alpha('#000000', 0.08),
    borderWidth: 1,
    padding: [9, 12, 10],
    textStyle: { color: theme.ink, fontFamily: theme.fontFamily, fontSize: 12.5 },
    extraCssText: `border-radius:12px;box-shadow:0 10px 30px -8px rgba(0,0,0,${theme.mode === 'dark' ? 0.6 : 0.18});max-width:320px;white-space:normal;`,
    transitionDuration: 0.18,
    ...extra,
  };
}

export function tipHeader(text: string, theme: ChartTheme): string {
  return `<div style="font-weight:600;color:${theme.ink};margin-bottom:6px;font-size:12.5px;line-height:1.35">${escapeHtml(text)}</div>`;
}

export interface TipRow {
  color?: string;
  shape?: 'box' | 'line' | 'dot';
  value: string;
  label: string;
  strong?: boolean;
}

/** Rows lead with the value (strong), the label follows; line series get a line key. */
export function tipRows(rows: TipRow[], theme: ChartTheme): string {
  const cells = rows
    .map((r) => {
      const key = !r.color
        ? '<span></span>'
        : r.shape === 'line'
          ? `<span style="display:inline-block;width:12px;height:2.5px;border-radius:2px;background:${r.color}"></span>`
          : r.shape === 'dot'
            ? `<span style="display:inline-block;width:9px;height:9px;border-radius:99px;background:${r.color}"></span>`
            : `<span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${r.color}"></span>`;
      const weight = r.strong === false ? 500 : 650;
      return `${key}<span style="font-weight:${weight};color:${theme.ink};font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap">${escapeHtml(r.value)}</span><span style="color:${theme.inkMuted};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px">${escapeHtml(r.label)}</span>`;
    })
    .join('');
  return `<div style="display:grid;grid-template-columns:auto auto 1fr;column-gap:8px;row-gap:4px;align-items:center;font-size:12.5px;line-height:1.35">${cells}</div>`;
}

export function tipDivider(theme: ChartTheme): string {
  return `<div style="height:1px;background:${theme.grid};margin:7px 0 6px"></div>`;
}

/** Shared axis styling: recessive lines, text in text inks. */
export function axisLabelStyle(ctx: BuildContext): Option {
  return { color: ctx.theme.inkMuted, fontSize: FONT_SIZE, fontFamily: ctx.theme.fontFamily };
}

export function splitLineStyle(ctx: BuildContext): Option {
  return { show: true, lineStyle: { color: ctx.theme.grid, width: 1, type: 'solid' } };
}

export function axisNameStyle(ctx: BuildContext, extra: Option = {}): Option {
  return { color: ctx.theme.inkMuted, fontSize: FONT_SIZE, fontFamily: ctx.theme.fontFamily, ...extra };
}

/**
 * Legend drawn inside the chart (static pictures only; the interactive view renders an
 * HTML legend). Returns the option and the height it takes.
 */
export function staticLegend(ctx: BuildContext, names: string[], icon: 'roundRect' | 'line' | 'circle'): { legend: Option; height: number } {
  if (names.length < 2 || ctx.htmlLegend) return { legend: { show: false }, height: 0 };
  const itemW = icon === 'line' ? 14 : 10;
  const gap = 18;
  let rows = 1;
  let x = 0;
  for (const n of names) {
    const w = itemW + 6 + textWidth(n, 12) + gap;
    if (x + w > ctx.width && x > 0) {
      rows++;
      x = 0;
    }
    x += w;
  }
  return {
    legend: {
      show: true,
      top: 0,
      left: 0,
      icon: icon === 'line' ? 'path://M0,0 L14,0 L14,2.5 L0,2.5 Z' : icon,
      itemWidth: itemW,
      itemHeight: icon === 'line' ? 2.5 : 10,
      itemGap: gap,
      textStyle: { color: ctx.theme.inkMuted, fontSize: 12, fontFamily: ctx.theme.fontFamily },
      data: names,
      selectedMode: false,
    },
    height: rows * 22 + 8,
  };
}

/** ECharts rich text treats {, } and | specially. */
export const escapeRich = (s: string) => s.replace(/[{}|]/g, ' ');

/** Text wrapped to a max character count (for long category labels). */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
