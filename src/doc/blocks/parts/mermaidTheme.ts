/**
 * Mermaid theme built from the app's design tokens, so diagrams match the current theme
 * (dark or light), accent and fonts. Mermaid needs plain colours, so tokens are resolved to
 * hex (translucent ones are composited over the surface they sit on).
 */

export interface DiagramTokens {
  dark: boolean;
  surface: string;
  surface2: string;
  surface3: string;
  line: string;
  lineStrong: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  accent: string;
  onAccent: string;
  warning: string;
  /** Categorical chart colours (--chart-1 … --chart-8). */
  chart: string[];
  fontFamily: string;
}

type Rgb = [number, number, number];

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export const toHex = ([r, g, b]: Rgb) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/**
 * Parse "#abc", "#aabbcc", "#aabbccdd", "rgb(1, 2, 3)", "rgba(1,2,3,.5)", "rgb(1 2 3 / 50%)" and
 * "color(srgb 0.1 0.2 0.3 / 0.5)" into channels and alpha. Anything else gives null.
 */
export function parseColor(input: string): { rgb: Rgb; alpha: number } | null {
  const s = input.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (full.length !== 6 && full.length !== 8) return null;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return { rgb: [n(0), n(2), n(4)], alpha: full.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^(rgba?|color)\((.*)\)$/.exec(s);
  if (!fn) return null;
  let body = fn[2].trim();
  const srgb = fn[1] === 'color';
  if (srgb) {
    if (!body.startsWith('srgb ')) return null;
    body = body.slice(5);
  }
  const [channels, alphaPart] = body.includes('/') ? body.split('/') : [body, undefined];
  const parts = channels.split(/[\s,]+/).filter(Boolean);
  const alphaText = alphaPart ?? (parts.length === 4 ? parts.pop() : undefined);
  if (parts.length !== 3) return null;
  const channel = (p: string) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : srgb ? parseFloat(p) * 255 : parseFloat(p));
  const rgb = parts.map(channel) as Rgb;
  const alpha = alphaText === undefined ? 1 : alphaText.trim().endsWith('%') ? parseFloat(alphaText) / 100 : parseFloat(alphaText);
  if (rgb.some((v) => !Number.isFinite(v)) || !Number.isFinite(alpha)) return null;
  return { rgb, alpha: Math.min(1, Math.max(0, alpha)) };
}

/** `a` mixed into `b`: amount 1 is all `a`, 0 is all `b` (sRGB). */
export function mix(a: string, b: string, amount: number): string {
  const pa = parseColor(a)?.rgb ?? [128, 128, 128];
  const pb = parseColor(b)?.rgb ?? [128, 128, 128];
  return toHex(pa.map((v, i) => v * amount + pb[i] * (1 - amount)) as Rgb);
}

/** A colour as opaque hex, compositing any transparency over `over`. */
export function opaque(color: string, over: string): string {
  const c = parseColor(color);
  if (!c) return over;
  return c.alpha >= 1 ? toHex(c.rgb) : mix(toHex(c.rgb), over, c.alpha);
}

/** Mermaid `themeVariables` for the "base" theme. */
export function buildThemeVariables(t: DiagramTokens): Record<string, unknown> {
  const node = mix(t.accent, t.surface2, t.dark ? 0.14 : 0.1);
  const nodeBorder = mix(t.accent, t.surface2, t.dark ? 0.62 : 0.7);
  const note = mix(t.warning, t.surface2, t.dark ? 0.14 : 0.12);
  const chart = t.chart.length ? t.chart : [t.accent];
  // Soft section fills for mind maps and timelines, with readable text on top.
  const tints = chart.map((c) => mix(c, t.surface, t.dark ? 0.34 : 0.22));
  const inkOnChart = t.dark ? '#0b0d10' : '#ffffff';
  return {
    darkMode: t.dark,
    background: t.surface,
    fontFamily: t.fontFamily,
    fontSize: '14px',
    primaryColor: node,
    primaryBorderColor: nodeBorder,
    primaryTextColor: t.fg,
    secondaryColor: t.surface3,
    secondaryBorderColor: t.lineStrong,
    secondaryTextColor: t.fg,
    tertiaryColor: t.surface2,
    tertiaryBorderColor: t.lineStrong,
    tertiaryTextColor: t.fg,
    lineColor: t.fgSubtle,
    textColor: t.fg,
    titleColor: t.fg,
    mainBkg: node,
    nodeBorder,
    nodeTextColor: t.fg,
    clusterBkg: t.surface2,
    clusterBorder: t.lineStrong,
    edgeLabelBackground: t.surface,
    noteBkgColor: note,
    noteBorderColor: mix(t.warning, t.surface2, 0.45),
    noteTextColor: t.fg,
    actorBkg: node,
    actorBorder: nodeBorder,
    actorTextColor: t.fg,
    actorLineColor: t.lineStrong,
    signalColor: t.fgMuted,
    signalTextColor: t.fg,
    labelBoxBkgColor: t.surface3,
    labelBoxBorderColor: t.lineStrong,
    labelTextColor: t.fg,
    loopTextColor: t.fg,
    activationBkgColor: t.surface3,
    activationBorderColor: t.lineStrong,
    sequenceNumberColor: t.onAccent,
    pieStrokeColor: t.surface,
    pieOuterStrokeColor: t.surface,
    pieStrokeWidth: '2px',
    pieOuterStrokeWidth: '2px',
    pieSectionTextColor: inkOnChart,
    pieTitleTextColor: t.fg,
    pieLegendTextColor: t.fgMuted,
    cScale: tints,
    cScaleInv: chart,
    cScaleLabel: tints.map(() => t.fg),
    seriesColorArray: chart,
    plotColorArray: chart,
    git: chart,
    gitInv: tints,
    gitBranchLabel: chart.map(() => inkOnChart),
    dropShadow: 'none',
    radius: '10px',
  };
}

const FALLBACK_DARK: DiagramTokens = {
  dark: true,
  surface: '#14161b',
  surface2: '#1a1d24',
  surface3: '#23272f',
  line: '#24272d',
  lineStrong: '#33363c',
  fg: '#eef0f3',
  fgMuted: '#a7adb9',
  fgSubtle: '#7f8694',
  accent: '#ff7a45',
  onAccent: '#1a0b05',
  warning: '#fbb315',
  chart: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  fontFamily: 'Inter, system-ui, sans-serif',
};

let known: { look: string; tokens: DiagramTokens } | null = null;

/** The current tokens (dark/light, accent, fonts), read again only when the look of the app changes. */
export function readDiagramTokens(): DiagramTokens {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return FALLBACK_DARK;
  const root = document.documentElement;
  const look = ['data-theme', 'data-accent', 'class', 'style'].map((a) => root.getAttribute(a)).join('|');
  if (known?.look !== look) known = { look, tokens: resolveTokens(root) };
  return known.tokens;
}

function resolveTokens(root: HTMLElement): DiagramTokens {
  const style = getComputedStyle(root);
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    // Resolve through `color` so every syntax comes back as rgb()/rgba()/color(srgb …).
    const read = (name: string, fallback: string) => {
      if (!style.getPropertyValue(name).trim()) return fallback;
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color || fallback;
    };
    const dark = (root.dataset.theme ?? 'dark') !== 'light';
    const f = FALLBACK_DARK;
    const surface = opaque(read('--surface', f.surface), dark ? '#000000' : '#ffffff');
    const over = (name: string, fallback: string) => opaque(read(name, fallback), surface);
    return {
      dark,
      surface,
      surface2: over('--surface-2', f.surface2),
      surface3: over('--surface-3', f.surface3),
      line: over('--line', f.line),
      lineStrong: over('--line-strong', f.lineStrong),
      fg: over('--fg', f.fg),
      fgMuted: over('--fg-muted', f.fgMuted),
      fgSubtle: over('--fg-subtle', f.fgSubtle),
      accent: over('--accent', f.accent),
      onAccent: over('--on-accent', f.onAccent),
      warning: over('--warning', f.warning),
      chart: f.chart.map((c, i) => over(`--chart-${i + 1}`, c)),
      fontFamily: getComputedStyle(document.body).fontFamily || f.fontFamily,
    };
  } finally {
    probe.remove();
  }
}

const NAMES: [RegExp, string][] = [
  [/^flowchart|^graph/i, 'Flowchart'],
  [/^sequence/i, 'Sequence diagram'],
  [/^class/i, 'Class diagram'],
  [/^state/i, 'State diagram'],
  [/^er/i, 'Entity relationship diagram'],
  [/^gantt/i, 'Gantt chart'],
  [/^pie/i, 'Pie chart'],
  [/^mindmap/i, 'Mind map'],
  [/^timeline/i, 'Timeline'],
  [/^journey/i, 'User journey'],
  [/^quadrant/i, 'Quadrant chart'],
  [/^xychart/i, 'Chart'],
  [/^sankey/i, 'Sankey diagram'],
  [/^git/i, 'Git graph'],
  [/^requirement/i, 'Requirement diagram'],
  [/^block/i, 'Block diagram'],
  [/^architecture/i, 'Architecture diagram'],
  [/^kanban/i, 'Kanban board'],
];

/** A readable name for Mermaid's diagram type ("flowchart-v2" → "Flowchart"). */
export function diagramName(type: string | undefined): string {
  if (!type) return 'Diagram';
  return NAMES.find(([re]) => re.test(type))?.[1] ?? 'Diagram';
}
