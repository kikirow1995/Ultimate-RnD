/** How tall a chart is. Kept apart from the builders so a page can leave room for one before loading them. */
import type { CartesianChartSpec, ChartSpec } from '../spec';
import { textWidth } from './format';

export const NARROW_WIDTH = 520;
/** Text on charts, in px. */
export const FONT_SIZE = 11.5;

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

/** Height that suits the chart type, its data and the available width (without a legend). */
export function plotHeight(spec: ChartSpec, width: number): number {
  const narrow = width < NARROW_WIDTH;
  switch (spec.type) {
    case 'bar':
    case 'stackedBar':
    case 'horizontalBar': {
      if (!shouldFlip(spec, narrow, width)) return narrow ? 260 : 320;
      const perRow = spec.type === 'stackedBar' || spec.series.length === 1 ? 36 : 14 * spec.series.length + 18;
      return Math.min(720, Math.max(170, spec.x.length * perRow + 40));
    }
    case 'line':
    case 'area':
    case 'stackedArea':
      return narrow ? 250 : 310;
    case 'pie':
    case 'donut':
      return narrow ? 260 : 300;
    case 'funnel':
      return Math.min(480, Math.max(190, spec.data.length * 52 + 12));
    case 'treemap':
      return narrow ? 300 : 340;
    case 'scatter':
      return narrow ? 290 : 340;
    case 'radar':
      return narrow ? 300 : 360;
    case 'gauge':
      return narrow ? 210 : 240;
    case 'heatmap':
      return Math.min(640, Math.max(200, spec.y.length * (narrow ? 38 : 44) + 90));
  }
}
