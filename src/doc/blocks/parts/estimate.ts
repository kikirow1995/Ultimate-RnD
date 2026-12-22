/**
 * Roughly how tall a block will be on this screen. A block that is not drawn yet keeps this much
 * room, so jumping to a section or back to where someone stopped reading lands in the right place.
 * The numbers follow frame.css, charts.css, datatable.css and Mermaid's own spacing.
 */
import type { ChartSpec, DatatableSpec } from '../../spec';
import { textWidth } from '../../charts/format';
import { plotHeight } from '../../charts/size';

interface Framed {
  title?: string;
  subtitle?: string;
  source?: string;
  note?: string;
}

/** The frame around a block, in px: how wide it is inside, its padding and its title size. */
function frame(compact: boolean) {
  const [w, h] = typeof window === 'undefined' ? [1024, 800] : [window.innerWidth, window.innerHeight];
  const phone = w < 640;
  const [padX, padY, title] = compact ? [26, 26, 16] : phone ? [28, 28, 17.5] : [36, 33, 19];
  return { width: (compact ? Math.min(w - 72, 340) : Math.min(w - 40, 720)) - padX, screen: h, padY, title, stacks: compact || phone };
}

/** Lines `text` takes at a font size in px. */
const lines = (text: string | undefined, size: number, width: number) => (text ? Math.ceil(textWidth(text, size) / width) : 0);

/** The row with the title and the buttons (`tools` px wide). On narrow frames a long title takes the whole row. */
function headHeight({ title, subtitle }: Framed, { width, title: size, stacks }: ReturnType<typeof frame>, tools: number): number {
  // The title's serif is narrower than the interface font.
  const serif = size * 0.87;
  const beside = width - tools - 12;
  const apart = stacks && Math.max(textWidth(title ?? '', serif), textWidth(subtitle ?? '', 13.5)) > beside;
  const room = apart ? width : beside;
  const titles = 3 + (title ? lines(title, serif, room) * size * 1.28 : 22) + (subtitle ? 3 + lines(subtitle, 13.5, room) * 19.6 : 0);
  return apart ? titles + 6 + 31 : Math.max(titles, 31);
}

const footLines = ({ source, note }: Framed, width: number) => lines(source && `Source ${source}`, 12.5, width) + lines(note && `Note ${note}`, 12.5, width);

/** Rows of legend entries above a chart. */
function legendRows(spec: ChartSpec, width: number): number {
  const names = 'series' in spec ? spec.series.map((s) => s.name) : (spec.type === 'pie' || spec.type === 'donut') && width < 520 ? spec.data.map((d) => d.name) : [];
  if (names.length < 2) return 0;
  return Math.ceil(names.slice(0, 8).reduce((w, n) => w + textWidth(n, 12.5) + 37, 0) / width);
}

export function chartRoom(spec: ChartSpec, compact = false): number {
  const f = frame(compact);
  const foot = footLines(spec, f.width);
  return f.padY + headHeight(spec, f, 95) + 14 + legendRows(spec, f.width) * 32 + plotHeight(spec, f.width) * (compact ? 0.85 : 1) + (foot ? 28 + foot * 19 : 0);
}

export function tableRoom(spec: DatatableSpec, compact = false): number {
  const f = frame(compact);
  const foot = footLines({ source: spec.source }, f.width);
  const body = Math.min(compact ? Math.min(f.screen * 0.6, 380) : Math.min(f.screen * 0.7, 520), 37 + spec.rows.length * 39);
  const padding = f.stacks ? 21 : 25;
  return padding + headHeight({ title: spec.title, subtitle: spec.caption }, f, 25) + (spec.rows.length >= 9 ? 54 : 0) + body + 35 + (foot ? padding - 1 + foot * 19 : 0);
}

/** What the frame adds around a drawing: padding, title row, and the line with its name below. */
export const DIAGRAM_FRAME = 120;

export function diagramRoom(code: string, compact = false): number {
  const { width, screen } = frame(compact);
  return DIAGRAM_FRAME + Math.min(screen * 0.75, drawingHeight(code, width));
}

/** Diagrams are laid out by the engine. Until then, their shape is read from the text. */
export function drawingHeight(code: string, width: number): number {
  const body = code.split('\n').filter((l) => l.trim() && !/^\s*(%%|style |classDef |class |click |linkStyle |title |section )/.test(l));
  const count = body.length - 1;
  const fit = (w: number, h: number) => h * Math.min(1, width / w);
  switch (/^\s*([a-z]+)/i.exec(body[0] ?? '')?.[1]) {
    case 'flowchart':
    case 'graph':
    case 'stateDiagram': {
      const { steps, across } = flowShape(body.slice(1));
      const choices = body.filter((l) => /\w\{/.test(l)).length;
      const sideways = /\b(LR|RL)\b/.test(body[0]) && width > 600 && steps * 230 <= width * 1.3;
      return sideways ? fit(steps * 230 - 34, across * 98 - 34) : fit(across * 230 - 34, steps * 97 - 34 + choices * 90);
    }
    case 'sequenceDiagram':
      return (width < 560 ? 162 : 188) + body.filter((l) => /->|-x|-\)|^\s*(note|loop|alt|opt|par|critical|rect)\b/i.test(l)).length * 38;
    case 'mindmap':
      return fit(630, Math.max(60, count * 14));
    case 'quadrantChart':
      return fit(500, 500);
    case 'pie':
      return fit(554, 450);
    default:
      return 90 + count * 22;
  }
}

/** How many boxes a flowchart is deep, and how many its widest step holds. */
function flowShape(edges: string[]): { steps: number; across: number } {
  const next = new Map<string, string[]>();
  for (const line of edges) {
    const groups = line.split(/<?(?:--|-\.|==)(?:[^>|]*?(?:--|\.-|==))?[->.=ox]*(?:\|[^|]*\|)?/).map((g) => g.split('&').flatMap((n) => /^\s*(\[\*\]|[\w-]+)/.exec(n)?.[1] ?? []));
    if (groups.length < 2) continue;
    groups.forEach((g, i) => g.forEach((id) => next.set(id, [...(next.get(id) ?? []), ...(groups[i + 1] ?? [])])));
  }
  // The longest way to each box from the top. Arrows that go back up are left out.
  const step = new Map<string, number>();
  const visit = (id: string, at: number, path: ReadonlySet<string>) => {
    if (path.has(id) || at <= (step.get(id) ?? -1) || at > 40) return;
    step.set(id, at);
    const here = new Set(path).add(id);
    for (const n of next.get(id) ?? []) visit(n, at + 1, here);
  };
  const reached = new Set([...next.values()].flat());
  for (const id of next.keys()) if (!reached.has(id) || !step.size) visit(id, 0, new Set());
  const perStep = new Map<number, number>();
  for (const at of step.values()) perStep.set(at, (perStep.get(at) ?? 0) + 1);
  return { steps: Math.max(1, perStep.size), across: Math.max(1, ...perStep.values()) };
}
