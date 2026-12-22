/**
 * Static (script-free) HTML for every rich block, used by the HTML export: charts as SVG
 * pictures with their data in a <details>, diagrams as SVG, and plain-HTML forms of the
 * interactive blocks (FAQ and quiz answers in <details>, calculators with their default
 * results).
 */
import { evaluateFormula } from '../formula';
import { parseBlock, type BlockLang, type BlockSpecs, type ChartSpec } from '../spec';
import type { ChartTheme } from '../charts/option';
import { renderChartSvg } from '../charts/option';
import { chartToTable, formatCell } from '../charts/table';
import { describeChart } from '../charts/describe';
import { formatFull } from '../charts/format';
import { barGeometry, buildTable, initialSort, numWidthCh, sortRows } from '../charts/datatable';
import type { ExportTheme } from './exportStyles';
import { escapeHtml as esc, type StaticMarkdown } from './staticHtml';

export interface StaticBlockContext {
  md: StaticMarkdown;
  /** Themes pictures are drawn for: one when the export forces a theme, else light and dark. */
  themes: ExportTheme[];
  chartTheme(theme: ExportTheme): ChartTheme;
  /**
   * A Mermaid diagram as SVG markup, or null when it cannot be drawn. With `width`, it is laid
   * out for a column that wide (phones: left-to-right drawings turn top-to-bottom).
   */
  diagram(code: string, theme: ExportTheme, width?: number): Promise<string | null>;
}

const NAMES: Record<BlockLang, string> = {
  chart: 'Chart',
  datatable: 'Data table',
  stats: 'Key figures',
  timeline: 'Timeline',
  mermaid: 'Diagram',
  scorecard: 'Scorecard',
  proscons: 'Pros and cons',
  faq: 'Questions and answers',
  calculator: 'Calculator',
  flashcards: 'Flashcards',
  quiz: 'Quiz',
};

const NOUNS: Record<BlockLang, string> = {
  chart: 'chart',
  datatable: 'table',
  stats: 'set of key figures',
  timeline: 'timeline',
  mermaid: 'diagram',
  scorecard: 'scorecard',
  proscons: 'comparison',
  faq: 'list of questions',
  calculator: 'calculator',
  flashcards: 'set of flashcards',
  quiz: 'quiz',
};

interface FrameParts {
  title?: string;
  subtitle?: string;
  source?: string;
  note?: string;
  body: string;
  label?: string;
}

function frame(lang: BlockLang, md: StaticMarkdown, p: FrameParts): string {
  const head = p.title
    ? `<figcaption class="block-head"><p class="block-title">${md.inline(p.title)}</p>${p.subtitle ? `<p class="block-sub">${md.inline(p.subtitle)}</p>` : ''}</figcaption>`
    : `<figcaption class="block-head"><p class="block-eyebrow">${NAMES[lang]}</p>${p.subtitle ? `<p class="block-sub">${md.inline(p.subtitle)}</p>` : ''}</figcaption>`;
  const line = (label: string, text?: string) =>
    text?.trim() ? `<p><b>${label}</b>${md.inline(text.replace(new RegExp(`^\\s*${label}\\s*:\\s*`, 'i'), ''))}</p>` : '';
  const foot = p.source?.trim() || p.note?.trim() ? `<footer class="block-foot">${line('Source', p.source)}${line('Note', p.note)}</footer>` : '';
  const label = p.label ? ` aria-label="${esc(p.label)}"` : '';
  return `<figure class="block block-${lang}"${label}>${head}${p.body}${foot}</figure>`;
}

/** Pictures in one or two themes (the stylesheet shows the one matching the reader's). */
function themed(ctx: StaticBlockContext, pics: string[]): string {
  return ctx.themes.length > 1 ? pics.map((svg, i) => `<div class="only-${ctx.themes[i]}">${svg}</div>`).join('') : (pics[0] ?? '');
}

/** ECharts' fixed-size SVG → one that scales with the page. */
export function fitSvg(svg: string): string {
  return svg.replace(/<svg\b([^>]*)>/, (_, attrs: string) => {
    const w = /\bwidth="([\d.]+)"/.exec(attrs)?.[1];
    const h = /\bheight="([\d.]+)"/.exec(attrs)?.[1];
    let rest = attrs.replace(/\s(width|height)="[^"]*"/g, '');
    if (w && h && !/\bviewBox=/.test(rest)) rest += ` viewBox="0 0 ${w} ${h}"`;
    return `<svg${rest} width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`;
  });
}

/** Belt and braces for third-party SVG: no scripts, event handlers or script URLs. */
export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#');
}

function tableHtml(head: string[], rows: string[][], numeric: boolean[], rowHeader = true): string {
  const th = head.map((h, i) => `<th scope="col"${numeric[i] ? ' class="num"' : ''}>${h}</th>`).join('');
  const body = rows
    .map(
      (r) =>
        `<tr>${r
          .map((c, i) => (i === 0 && rowHeader && !numeric[0] ? `<th scope="row">${c}</th>` : `<td${numeric[i] ? ' class="num"' : ''}>${c}</td>`))
          .join('')}</tr>`,
    )
    .join('');
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/* ───────── Blocks ───────── */

/** Wide pictures for tablets and computers, narrow ones (larger text) for phones. */
const WIDE = 720;
const NARROW = 380;

async function chart(spec: ChartSpec, ctx: StaticBlockContext): Promise<string> {
  const pics = await Promise.all(
    ctx.themes.map(async (t) => {
      const [wide, narrow] = await Promise.all([renderChartSvg(spec, ctx.chartTheme(t), WIDE), renderChartSvg(spec, ctx.chartTheme(t), NARROW)]);
      return `<div class="pic-wide">${fitSvg(wide)}</div><div class="pic-narrow">${fitSvg(narrow)}</div>`;
    }),
  );
  const table = chartToTable(spec);
  const data = tableHtml(
    table.columns.map((c) => esc(c.label)),
    table.rows.map((r) => r.map((v, i) => esc(formatCell(v, table.columns[i])))),
    table.columns.map((c) => c.numeric),
  );
  const description = describeChart(spec);
  const body = `<div class="chart-pic" role="img" aria-label="${esc(description)}">${themed(ctx, pics)}</div><details><summary>Show the data</summary>${data}</details>`;
  return frame('chart', ctx.md, { title: spec.title, subtitle: spec.subtitle, source: spec.source, note: spec.note, body });
}

function datatable(spec: BlockSpecs['datatable'], md: StaticMarkdown): string {
  const model = buildTable(spec);
  const sort = initialSort(spec, model.columns);
  const rows = sort ? sortRows(model.rows, sort, model.columns) : model.rows;
  // Bar columns reserve the widest number so every bar starts at the same place.
  const numW = model.columns.map((col, i) => (col.bar ? Math.max(...model.rows.map((r) => numWidthCh(r.text[i]))) : 0));
  const cells = rows.map((row) =>
    model.columns.map((col, i) => {
      const v = row.cells[i];
      if (v === null) return '–';
      if (col.type === 'text') return md.inline(String(v));
      const text = esc(row.text[i]);
      if (!col.bar || typeof v !== 'number') return text;
      const g = barGeometry(v, col);
      return `<span class="dt-bar" aria-hidden="true"><i${g.negative ? ' class="neg"' : ''} style="left:${g.left.toFixed(2)}%;width:${Math.max(g.width, 0.8).toFixed(2)}%"></i></span><span class="dt-n" style="min-width:${numW[i]}ch">${text}</span>`;
    }),
  );
  const body = tableHtml(
    model.columns.map((c) => esc(c.label)),
    cells,
    model.columns.map((c) => c.numeric),
  );
  return frame('datatable', md, { title: spec.title, subtitle: spec.caption, source: spec.source, body });
}

function stats(spec: BlockSpecs['stats'], md: StaticMarkdown): string {
  const arrow = { up: '▲', down: '▼', flat: '→' } as const;
  const tiles = spec.items
    .map((s) => {
      const change = s.change
        ? `<div class="stat-change ${s.sentiment ?? 'neutral'}">${s.trend ? `<span aria-hidden="true">${arrow[s.trend]}</span> ` : ''}${md.inline(s.change)}</div>`
        : '';
      const note = s.note ? `<div class="stat-note">${md.inline(s.note)}</div>` : '';
      return `<div class="stat"><div class="stat-value">${esc(s.value)}</div><div class="stat-label">${md.inline(s.label)}</div>${change}${note}</div>`;
    })
    .join('');
  return frame('stats', md, { title: spec.title, body: `<div class="stats">${tiles}</div>` });
}

function timeline(spec: BlockSpecs['timeline'], md: StaticMarkdown): string {
  const items = spec.items
    .map(
      (it) =>
        `<li${it.highlight ? ' class="hl"' : ''}><time>${esc(it.date)}</time><div class="tl-title">${md.inline(it.title)}${it.tag ? `<span class="tag">${esc(it.tag)}</span>` : ''}</div>${it.description ? `<div class="tl-text">${md.inline(it.description)}</div>` : ''}</li>`,
    )
    .join('');
  return frame('timeline', md, { title: spec.title, body: `<ol class="timeline">${items}</ol>` });
}

const score = (n: number) => String(Math.round(n * 100) / 100);

function scorecard(spec: BlockSpecs['scorecard'], md: StaticMarkdown): string {
  const max = spec.max && spec.max > 0 ? spec.max : 10;
  const higher = spec.higherIsBetter !== false;
  const weights = spec.criteria.map((_, i) => {
    const w = spec.weights?.[i];
    return w !== undefined && Number.isFinite(w) && w > 0 ? w : spec.weights ? 0 : 1;
  });
  const weighted = !!spec.weights && new Set(weights).size > 1;
  const totals = spec.options.map((o) => {
    let sum = 0;
    let wsum = 0;
    o.scores.forEach((s, i) => {
      if (s === null) return;
      sum += (weights[i] ?? 0) * s;
      wsum += weights[i] ?? 0;
    });
    return wsum > 0 ? sum / wsum : null;
  });
  const scored = totals.filter((t): t is number => t !== null);
  const best = scored.length > 1 ? (higher ? Math.max(...scored) : Math.min(...scored)) : null;
  const isBest = (i: number) => best !== null && totals[i] !== null && Math.abs((totals[i] as number) - best) < 1e-9;
  const head = `<tr><th scope="col">Criterion</th>${spec.options.map((o, i) => `<th scope="col" class="num${isBest(i) ? ' best' : ''}">${md.inline(o.name)}</th>`).join('')}</tr>`;
  const rows = spec.criteria
    .map(
      (c, ci) =>
        `<tr><th scope="row">${esc(c)}${weighted ? ` <span class="weight">×${score(weights[ci])}</span>` : ''}</th>${spec.options
          .map((o, i) => `<td class="num${isBest(i) ? ' best' : ''}">${o.scores[ci] === null || o.scores[ci] === undefined ? '–' : score(o.scores[ci] as number)}</td>`)
          .join('')}</tr>`,
    )
    .join('');
  const foot = `<tr><th scope="row">${weighted ? 'Weighted score' : 'Overall'}</th>${totals.map((t, i) => `<td class="num${isBest(i) ? ' best' : ''}">${t === null ? '–' : (Math.round(t * 10) / 10).toFixed(1)}</td>`).join('')}</tr>`;
  const notes = spec.options
    .filter((o) => o.verdict || o.note)
    .map((o) => `<li><b>${md.inline(o.name)}:</b> ${md.inline([o.verdict, o.note].filter(Boolean).join('. '))}</li>`)
    .join('');
  const body = `<p class="block-sub">Scores out of ${score(max)}; ${higher ? 'higher' : 'lower'} is better.</p><div class="table-wrap"><table class="score"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>${notes ? `<ul class="score-notes">${notes}</ul>` : ''}`;
  return frame('scorecard', md, { title: spec.title, source: spec.source, body });
}

function proscons(spec: BlockSpecs['proscons'], md: StaticMarkdown): string {
  const list = (items: string[]) => (items.length ? `<ul>${items.map((t) => `<li>${md.inline(t)}</li>`).join('')}</ul>` : '<p>None listed.</p>');
  const body = spec.items
    .map(
      (it) =>
        `<div class="pc">${it.name ? `<p class="pc-name">${md.inline(it.name)}</p>` : ''}<div class="pros"><p class="pc-h">Pros</p>${list(it.pros)}</div><div class="cons"><p class="pc-h">Cons</p>${list(it.cons)}</div>${it.verdict ? `<p class="pc-verdict"><b>Verdict:</b> ${md.inline(it.verdict)}</p>` : ''}</div>`,
    )
    .join('');
  return frame('proscons', md, { title: spec.title, body });
}

function faq(spec: BlockSpecs['faq'], md: StaticMarkdown): string {
  const body = spec.items.map((it) => `<details><summary>${md.inline(it.q)}</summary><div class="answer">${md.block(it.a)}</div></details>`).join('');
  return frame('faq', md, { title: spec.title, body: `<div class="faq">${body}</div>` });
}

function calculator(spec: BlockSpecs['calculator'], md: StaticMarkdown): string {
  const vars: Record<string, number> = {};
  for (const input of spec.inputs) vars[input.id] = input.value;
  const fractions = (v: number) => (Number.isInteger(v) ? 0 : Math.min(4, String(v).split('.')[1]?.length ?? 0));
  const inputRows = spec.inputs.map((input) => {
    const decimals = Math.max(fractions(input.value), fractions(input.step ?? 1));
    const fmt = { valuePrefix: input.prefix, unit: input.unit, decimals };
    const range = input.min !== undefined && input.max !== undefined ? `${esc(formatFull(input.min, fmt))} to ${esc(formatFull(input.max, fmt))}` : '';
    return [md.inline(input.label), esc(formatFull(input.value, fmt)), range];
  });
  const outputs = spec.outputs
    .map((o) => {
      let text = '–';
      try {
        const value = evaluateFormula(o.formula, vars);
        if (o.id) vars[o.id] = value;
        text = formatFull(value, { valuePrefix: o.prefix, unit: o.unit, decimals: o.decimals });
      } catch {
        // A broken formula shows a dash; the rest of the calculator still renders.
      }
      return `<div${o.highlight ? ' class="hl"' : ''}><span>${md.inline(o.label)}</span><strong>${esc(text)}</strong></div>`;
    })
    .join('');
  const hasRange = inputRows.some((r) => r[2]);
  const table = tableHtml(
    ['Input', 'Value', ...(hasRange ? ['Range'] : [])],
    inputRows.map((r) => (hasRange ? r : r.slice(0, 2))),
    [false, true, false],
  );
  const description = spec.description ? `<p>${md.inline(spec.description)}</p>` : '';
  const body = `${description}${table}<div class="calc-out">${outputs}</div><p class="block-sub">Results for the values above. Open the document in Ultimate R&amp;D to try your own numbers.</p>`;
  return frame('calculator', md, { title: spec.title, body });
}

function flashcards(spec: BlockSpecs['flashcards'], md: StaticMarkdown): string {
  const cards = spec.cards.map((c) => `<div><dt>${md.inline(c.front)}</dt><dd>${md.inline(c.back)}</dd></div>`).join('');
  return frame('flashcards', md, { title: spec.title, body: `<dl class="cards">${cards}</dl>` });
}

function quiz(spec: BlockSpecs['quiz'], md: StaticMarkdown): string {
  const letter = (i: number) => String.fromCharCode(65 + i);
  const questions = spec.questions
    .map((q) => {
      const options = q.options.map((o) => `<li>${md.inline(o)}</li>`).join('');
      const answer = `<p><b>${letter(q.answer)}. ${md.inline(q.options[q.answer] ?? '')}</b></p>${q.explanation ? md.block(q.explanation) : ''}`;
      return `<li><div class="q-text">${md.inline(q.q)}</div><ol class="opts">${options}</ol><details class="answer"><summary>Show answer</summary>${answer}</details></li>`;
    })
    .join('');
  return frame('quiz', md, { title: spec.title, body: `<div class="quiz"><ol class="q">${questions}</ol></div>` });
}

/** Width of an SVG from its viewBox (Mermaid output), or null. */
export function svgWidth(svg: string): number | null {
  const m = /<svg\b[^>]*\bviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)/.exec(svg);
  return m ? Number(m[1]) : null;
}

/**
 * A diagram much wider than a phone also gets a phone layout, shown in its place on small
 * screens (the same switch the charts use), so its labels stay readable.
 */
async function diagramPic(code: string, theme: ExportTheme, ctx: StaticBlockContext): Promise<string | null> {
  const wide = await ctx.diagram(code, theme);
  if (!wide) return null;
  const w = svgWidth(wide);
  if (!w || w <= NARROW * 1.3) return sanitizeSvg(wide);
  const narrow = await ctx.diagram(code, theme, NARROW);
  const nw = narrow ? svgWidth(narrow) : null;
  if (!narrow || !nw || nw >= w * 0.8) return sanitizeSvg(wide);
  return `<div class="pic-wide">${sanitizeSvg(wide)}</div><div class="pic-narrow">${sanitizeSvg(narrow)}</div>`;
}

async function mermaid(code: string, ctx: StaticBlockContext): Promise<string> {
  const pics = await Promise.all(ctx.themes.map((t) => diagramPic(code, t, ctx)));
  const body = pics.every((p): p is string => !!p)
    ? `<div class="diagram">${themed(ctx, pics)}</div>`
    : `<p class="block-sub">The diagram could not be drawn for this file; here is its Mermaid source.</p><pre><code>${esc(code)}</code></pre>`;
  return frame('mermaid', ctx.md, { body });
}

function errorCard(lang: BlockLang, raw: string): string {
  return `<figure class="block block-error"><p class="block-eyebrow">${NAMES[lang]}</p><p>This ${NOUNS[lang]} couldn’t be displayed because its data has a problem.</p><details><summary>Show source</summary><pre><code>${esc(raw.trim())}</code></pre></details></figure>`;
}

/** One rich block → static HTML (never throws: problems become a calm error card). */
export async function staticBlock(lang: BlockLang, raw: string, ctx: StaticBlockContext): Promise<string> {
  const parsed = parseBlock(lang, raw);
  if (!parsed.ok) return errorCard(lang, raw);
  try {
    switch (lang) {
      case 'chart':
        return await chart(parsed.spec as BlockSpecs['chart'], ctx);
      case 'mermaid':
        return await mermaid(parsed.spec as BlockSpecs['mermaid'], ctx);
      case 'datatable':
        return datatable(parsed.spec as BlockSpecs['datatable'], ctx.md);
      case 'stats':
        return stats(parsed.spec as BlockSpecs['stats'], ctx.md);
      case 'timeline':
        return timeline(parsed.spec as BlockSpecs['timeline'], ctx.md);
      case 'scorecard':
        return scorecard(parsed.spec as BlockSpecs['scorecard'], ctx.md);
      case 'proscons':
        return proscons(parsed.spec as BlockSpecs['proscons'], ctx.md);
      case 'faq':
        return faq(parsed.spec as BlockSpecs['faq'], ctx.md);
      case 'calculator':
        return calculator(parsed.spec as BlockSpecs['calculator'], ctx.md);
      case 'flashcards':
        return flashcards(parsed.spec as BlockSpecs['flashcards'], ctx.md);
      case 'quiz':
        return quiz(parsed.spec as BlockSpecs['quiz'], ctx.md);
    }
  } catch (err) {
    console.warn(`[export] ${lang} block fell back to an error card`, err);
  }
  return errorCard(lang, raw);
}
