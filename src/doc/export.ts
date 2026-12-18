/**
 * Document exports: Markdown (Research Markdown with a numbered source list), a standalone
 * offline HTML file (inline CSS, charts and diagrams as SVG, maths as MathML, no scripts)
 * and JSON.
 */
import type { Doc, Source } from '@/types';
import { safeHref } from '@/lib/utils';
import { extractToc } from './toc';
import { headingIdsByLine } from './markdown/analyze';
import { exportCss, type ExportAccent, type ExportTheme } from './markdown/exportStyles';
import { escapeHtml as esc, staticMarkdown } from './markdown/staticHtml';
import { staticBlock, type StaticBlockContext } from './markdown/staticBlocks';
import { DARK_THEME, LIGHT_THEME, readChartTheme } from './charts/theme';
import type { DiagramTokens } from './blocks/parts/mermaidTheme';

const sortedSources = (doc: Doc): Source[] => [...(doc.sources ?? [])].sort((a, b) => a.n - b.n);

/** Drop a leading "# Title" line that repeats the document title. */
function bodyOf(doc: Doc): string {
  const content = doc.content ?? '';
  const m = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(content);
  const same = (a: string) => a.replace(/[*_`]/g, '').trim().toLowerCase() === doc.title.trim().toLowerCase();
  return m && same(m[1]) ? content.slice(m[0].length).replace(/^\s*\n/, '') : content;
}

const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/* ───────── Markdown ───────── */

const mdText = (s: string) => s.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>])/g, '\\$1').trim();

/** Markdown file: title, subtitle, summary, takeaways, body and a numbered source list. */
export function exportMarkdown(doc: Doc): string {
  const parts: string[] = [`# ${mdText(doc.title || 'Untitled')}`];
  if (doc.subtitle?.trim()) parts.push(`*${mdText(doc.subtitle)}*`);
  if (doc.summary?.trim()) parts.push(`## Summary\n\n${doc.summary.trim()}`);
  const takeaways = (doc.takeaways ?? []).map((t) => t.trim()).filter(Boolean);
  if (takeaways.length) parts.push(`## Key takeaways\n\n${takeaways.map((t) => `- ${t.replace(/\s*\n\s*/g, ' ')}`).join('\n')}`);
  const body = bodyOf(doc).trim();
  if (body) parts.push(body);
  const sources = sortedSources(doc);
  if (sources.length) {
    const lines = sources.map((s) => {
      const title = mdText(s.title || domainOf(s.url) || s.url);
      const href = safeHref(s.url);
      const meta = [s.site || domainOf(s.url), s.pageAge].filter(Boolean).join(', ');
      return `[${s.n}] ${href ? `[${title}](<${href.replace(/>/g, '%3E')}>)` : title}${meta ? ` — ${mdText(meta)}` : ''}`;
    });
    parts.push(`## Sources\n\n${lines.join('\n\n')}`);
  }
  return `${parts.join('\n\n')}\n`;
}

/* ───────── HTML ───────── */

const liveTheme = (): ExportTheme =>
  typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|hsla?\([\d\s.,%/a-z]+\)|oklch\([\d\s.,%/a-z]+\))$/i;

/** The reader's accent colour (for the live theme only), so links match the app. */
function liveAccent(): Partial<ExportAccent> {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return {};
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => {
    const v = style.getPropertyValue(name).trim();
    return SAFE_COLOR.test(v) ? v : undefined;
  };
  return { accent: read('--accent'), accentInk: read('--accent-ink') };
}

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FIXED_TOKENS: Record<ExportTheme, DiagramTokens> = {
  dark: {
    dark: true,
    surface: '#14161b',
    surface2: '#1a1d24',
    surface3: '#23272f',
    line: '#232529',
    lineStrong: '#303237',
    fg: '#eef0f3',
    fgMuted: '#a7adb9',
    fgSubtle: '#7f8694',
    accent: '#ff7a45',
    onAccent: '#1a0b05',
    warning: '#fbb315',
    chart: DARK_THEME.palette.slice(0, 8),
    fontFamily: SANS,
  },
  light: {
    dark: false,
    surface: '#ffffff',
    surface2: '#f2f1ec',
    surface3: '#e8e6e0',
    line: '#ebeae8',
    lineStrong: '#dcdbd9',
    fg: '#15171c',
    fgMuted: '#535864',
    fgSubtle: '#686d78',
    accent: '#ff7a45',
    onAccent: '#1a0b05',
    warning: '#b26b00',
    chart: LIGHT_THEME.palette.slice(0, 8),
    fontFamily: SANS,
  },
};

let diagramSeq = 0;

/** Mermaid → SVG with the app's diagram theme; null when Mermaid cannot run here. */
async function diagramSvg(code: string, theme: ExportTheme, width?: number): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    const [{ renderDiagram }, { readDiagramTokens }] = await Promise.all([import('./blocks/parts/mermaidRender'), import('./blocks/parts/mermaidTheme')]);
    const tokens = theme === liveTheme() ? readDiagramTokens() : FIXED_TOKENS[theme];
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000));
    const out = await Promise.race([renderDiagram(code, { id: `urnd-export-diagram-${++diagramSeq}`, tokens, availableWidth: width }), timeout]);
    return out?.svg ?? null;
  } catch (err) {
    console.warn('[export] a diagram was exported as its source', err);
    return null;
  }
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function sourcesHtml(sources: Source[]): string {
  if (!sources.length) return '';
  const items = sources
    .map((s) => {
      const href = safeHref(s.url);
      const title = esc(s.title || domainOf(s.url) || s.url);
      const link = href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title;
      const meta = [s.site || domainOf(s.url), s.pageAge].filter(Boolean).map((m) => esc(String(m)));
      return `<li id="src-${s.n}" value="${s.n}">${link}${meta.length ? `<span class="src-meta">${meta.join(' · ')}</span>` : ''}</li>`;
    })
    .join('');
  return `<section class="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2><ol>${items}</ol></section>`;
}

/**
 * A standalone, offline HTML file: inlined CSS, charts pre-rendered to SVG (ECharts SSR),
 * Mermaid diagrams as SVG, interactive blocks rendered in their static form, sources list.
 * With `theme` the file uses that theme; without, it follows the reader's system setting.
 */
export async function exportHtml(doc: Doc, opts?: { theme?: 'light' | 'dark' }): Promise<string> {
  const forced = opts?.theme;
  const themes: ExportTheme[] = forced ? [forced] : ['light', 'dark'];
  const live = liveTheme();
  const sources = sortedSources(doc);
  const md = staticMarkdown(new Set(sources.map((s) => s.n)));
  const body = bodyOf(doc);

  const ctx: StaticBlockContext = {
    md,
    themes,
    chartTheme: (t) => (t === live ? readChartTheme() : t === 'dark' ? DARK_THEME : LIGHT_THEME),
    diagram: diagramSvg,
  };
  const content = await md.document(body, { ids: headingIdsByLine(body), render: (lang, raw) => staticBlock(lang, raw, ctx) });

  const title = doc.title?.trim() || 'Untitled';
  const meta = [
    doc.updatedAt ? `<span>Updated ${esc(DATE.format(doc.updatedAt))}</span>` : '',
    doc.readingMinutes ? `<span>${Math.max(1, Math.round(doc.readingMinutes))} min read</span>` : '',
    sources.length ? `<span>${sources.length} ${sources.length === 1 ? 'source' : 'sources'}</span>` : '',
  ].join('');
  const takeaways = (doc.takeaways ?? []).filter((t) => t.trim());
  const summary =
    doc.summary?.trim() || takeaways.length
      ? `<section class="doc-summary">${doc.summary?.trim() ? `<h2>Summary</h2>${md.block(doc.summary)}` : ''}${
          takeaways.length ? `<h2>Key takeaways</h2><ul>${takeaways.map((t) => `<li>${md.inline(t)}</li>`).join('')}</ul>` : ''
        }</section>`
      : '';
  const toc = extractToc(body).filter((t) => t.level <= 2);
  const nav =
    toc.length >= 3
      ? `<nav class="doc-toc" aria-labelledby="toc-title"><h2 id="toc-title">Contents</h2><ol>${toc
          .map((t) => `<li><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`)
          .join('')}</ol></nav>`
      : '';
  const accents = { [live]: liveAccent() };
  const css = exportCss({ theme: forced, accents });

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`,
    `<meta name="color-scheme" content="${forced ?? 'light dark'}">`,
    '<meta name="generator" content="Ultimate R&amp;D">',
    `<title>${esc(title)}</title>`,
    `<style>${css}</style>`,
    '</head>',
    '<body>',
    '<main class="page">',
    '<article>',
    `<header class="doc-head"><h1>${esc(title)}</h1>${doc.subtitle?.trim() ? `<p class="doc-sub">${md.inline(doc.subtitle)}</p>` : ''}${meta ? `<p class="doc-meta">${meta}</p>` : ''}${summary}${nav}</header>`,
    `<div class="doc-body">${content}</div>`,
    sourcesHtml(sources),
    '</article>',
    `<footer class="doc-foot">Exported from Ultimate R&amp;D on ${esc(DATE.format(Date.now()))}</footer>`,
    '</main>',
    '</body>',
    '</html>',
  ].join('\n');
}

/* ───────── JSON & file names ───────── */

/** The document as JSON (the same shape the backup format uses for one doc). */
export function exportJson(doc: Doc): string {
  return JSON.stringify({ format: 'ultimate-rnd/doc', version: 1, doc }, null, 2);
}

/** File-name-safe base name for exports (keeps letters of every script). */
export function exportFileBase(doc: Doc): string {
  const base = (doc.title ?? '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\p{M}\- ]+/gu, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  if (!base) return 'document';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? `${base}-document` : base;
}
