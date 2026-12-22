/**
 * Mermaid, loaded on first use and rendered with the app's theme. Diagram text cannot change
 * the theme, fonts or security settings (they are "secure" keys), and the SVG is checked once
 * more before it reaches the page.
 */
import { safeHref } from '@/lib/utils';
import type { DiagramTokens } from './mermaidTheme';
import { buildThemeVariables } from './mermaidTheme';

type MermaidApi = (typeof import('mermaid'))['default'];

let loading: Promise<MermaidApi> | null = null;

/** The Mermaid module (a separate chunk), loaded once. A failed load is retried next time. */
export function loadMermaid(): Promise<MermaidApi> {
  loading ??= import('mermaid').then(
    (m) => m.default,
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

/** Keys diagram text may not set through front matter or %%{init}%% directives. */
const SECURE_KEYS = [
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'maxEdges',
  'suppressErrorRendering',
  'theme',
  'themeVariables',
  'themeCSS',
  'darkMode',
  'fontFamily',
  'fontSize',
];

export interface RenderedDiagram {
  svg: string;
  width: number;
  height: number;
  diagramType: string;
}

/** Wait (briefly) for web fonts so labels are measured with the font they are drawn in. */
async function fontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
}

/** Columns narrower than this (phones) get compact sequence diagrams. */
const COMPACT_BELOW = 560;

/**
 * Narrower participants, tighter gaps, wrapped messages and no repeated participant row:
 * a three-person exchange fits a phone at nearly full text size instead of about half.
 */
const COMPACT_SEQUENCE = { width: 96, actorMargin: 20, diagramMarginX: 6, mirrorActors: false, wrap: true };

export async function renderDiagram(
  code: string,
  { id, tokens, availableWidth }: { id: string; tokens: DiagramTokens; availableWidth?: number },
): Promise<RenderedDiagram> {
  const mermaid = await loadMermaid();
  await fontsReady();
  const compact = availableWidth !== undefined && availableWidth < COMPACT_BELOW;
  const out = await mermaid.render(id, code, {
    availableWidth,
    config: {
      theme: 'base',
      themeVariables: buildThemeVariables(tokens),
      fontFamily: tokens.fontFamily,
      securityLevel: 'strict',
      secure: SECURE_KEYS,
      ...(compact && { sequence: COMPACT_SEQUENCE }),
    },
  });
  return { svg: sanitizeSvg(out.svg), width: out.width, height: out.height, diagramType: out.diagramType };
}

/** Mermaid turns left-to-right drawings that don't fit top-to-bottom, but only for budgets under 640px. */
const MERMAID_TURNS_BELOW = 640;
/** In narrower columns it may do so at once; in wider ones both versions are compared first. */
const TURN_BELOW = 600;

/**
 * Render for a column `width` px wide. A left-to-right drawing that would have to shrink a lot
 * to fit is also tried top-to-bottom, and the version with the larger text wins.
 */
export async function renderFitted(code: string, { id, tokens, width }: { id: string; tokens: DiagramTokens; width: number }): Promise<RenderedDiagram> {
  const first = await renderDiagram(code, { id, tokens, availableWidth: width <= TURN_BELOW ? width : Math.max(width, MERMAID_TURNS_BELOW) });
  if (width <= TURN_BELOW || first.width <= width * 1.3) return first;
  const turned = await renderDiagram(code, { id: `${id}t`, tokens, availableWidth: TURN_BELOW });
  const scale = (d: RenderedDiagram) => Math.min(1, width / d.width, 760 / d.height);
  return turned.width < first.width && scale(turned) > scale(first) * 1.2 ? turned : first;
}

const PICTURE = /^data:image\/(png|jpe?g|gif|webp);/;

/** `href`, or the older `xlink:href`. */
const hrefOf = (el: Element) => (el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').trim();

/**
 * Defence in depth on top of Mermaid's strict mode, before the SVG is inserted into the page: no
 * scripts, event handlers or script/data URLs; links open a new tab and only go to web pages (never
 * around the app); and pictures are never fetched from elsewhere.
 */
export function sanitizeSvg(svg: string): string {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return svg;
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return '';
  for (const el of Array.from(root.querySelectorAll('script, iframe, object, embed'))) el.remove();
  for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
      const link = name === 'href' || name.endsWith(':href') || name === 'src';
      const unsafeLink = /^(javascript|vbscript):/.test(value) || (value.startsWith('data:') && !PICTURE.test(value));
      if (name.startsWith('on') || (link && unsafeLink)) el.removeAttribute(attr.name);
    }
  }
  for (const a of Array.from(root.querySelectorAll('a'))) {
    const href = safeHref(hrefOf(a));
    if (!href) {
      a.replaceWith(...Array.from(a.childNodes));
      continue;
    }
    a.removeAttribute('xlink:href');
    a.setAttribute('href', href);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  }
  for (const el of Array.from(root.querySelectorAll('image, feImage, img, use'))) {
    const src = el.localName === 'img' ? (el.getAttribute('src') ?? '') : hrefOf(el);
    if (el.localName === 'use' ? !src.startsWith('#') : !PICTURE.test(src.toLowerCase())) el.remove();
  }
  return new XMLSerializer().serializeToString(root);
}

export interface DiagramError {
  message: string;
  /** 1-based line of the problem, when Mermaid knows it. */
  line?: number;
  /** Full message with the source excerpt (for repairs). */
  detail: string;
}

export function describeDiagramError(e: unknown): DiagramError {
  if (e && typeof e === 'object') {
    const err = e as { message?: unknown; shortMessage?: unknown; line?: unknown; code?: unknown };
    const detail = typeof err.message === 'string' ? err.message : String(e);
    const line = typeof err.line === 'number' && err.line > 0 ? err.line : undefined;
    let message = typeof err.shortMessage === 'string' && err.shortMessage ? err.shortMessage : (detail.split('\n')[0] ?? detail);
    if (err.code === 'UNSUPPORTED_DIAGRAM') message = 'Mermaid does not recognise this kind of diagram. Check the first line (for example “flowchart LR”).';
    return { message, line: err.code === 'UNSUPPORTED_DIAGRAM' ? undefined : line, detail };
  }
  return { message: String(e), detail: String(e) };
}
