/** Chart downloads: SVG and PNG pictures with the title and source, and CSV data. */
import type { ChartSpec } from '../spec';
import { downloadBlob, slugify } from '@/lib/utils';
import { chartHeight, renderChartSvg, type ChartTheme } from './option';
import { chartToCsv } from './table';

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);

/** Citation markers and Markdown emphasis do not belong in a picture caption. */
const plain = (s: string) => s.replace(/\s*\[\d[\d\s,–-]*\]/g, '').replace(/[*_`]/g, '').trim();

export function chartFileBase(spec: ChartSpec): string {
  return slugify(spec.title ?? `${spec.type} chart`) || 'chart';
}

/** A standalone picture: background, title, subtitle, the chart and its source line. */
export async function chartPictureSvg(spec: ChartSpec, theme: ChartTheme, width = 880): Promise<{ svg: string; width: number; height: number }> {
  const pad = 28;
  const inner = width - pad * 2;
  const chartH = chartHeight(spec, inner, { static: true });
  const chart = await renderChartSvg(spec, theme, inner, chartH);
  const font = theme.fontFamily.replace(/"/g, "'");
  let y = pad;
  const parts: string[] = [];
  if (spec.title) {
    y += 20;
    parts.push(`<text x="${pad}" y="${y}" fill="${theme.ink}" font-family="${xml(font)}" font-size="20" font-weight="650">${xml(plain(spec.title))}</text>`);
    y += 10;
  }
  if (spec.subtitle) {
    y += 16;
    parts.push(`<text x="${pad}" y="${y}" fill="${theme.inkMuted}" font-family="${xml(font)}" font-size="13.5">${xml(plain(spec.subtitle))}</text>`);
    y += 6;
  }
  y += spec.title || spec.subtitle ? 14 : 0;
  parts.push(`<g transform="translate(${pad} ${y})">${chart}</g>`);
  y += chartH;
  const foot = [spec.source && `Source: ${plain(spec.source)}`, spec.note && plain(spec.note)].filter(Boolean) as string[];
  for (const line of foot) {
    y += 20;
    parts.push(`<text x="${pad}" y="${y}" fill="${theme.inkMuted}" font-family="${xml(font)}" font-size="12">${xml(line)}</text>`);
  }
  const height = y + pad;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" rx="0" fill="${theme.surface}"/>${parts.join('')}</svg>`;
  return { svg, width, height };
}

export async function downloadChartSvg(spec: ChartSpec, theme: ChartTheme): Promise<void> {
  const { svg } = await chartPictureSvg(spec, theme);
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${chartFileBase(spec)}.svg`);
}

export async function downloadChartPng(spec: ChartSpec, theme: ChartTheme, scale = 2): Promise<void> {
  const { svg, width, height } = await chartPictureSvg(spec, theme);
  const img = new Image();
  img.decoding = 'async';
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not create the image');
  downloadBlob(blob, `${chartFileBase(spec)}.png`);
}

export function downloadChartCsv(spec: ChartSpec): void {
  downloadBlob(new Blob([chartToCsv(spec)], { type: 'text/csv;charset=utf-8' }), `${chartFileBase(spec)}.csv`);
}
