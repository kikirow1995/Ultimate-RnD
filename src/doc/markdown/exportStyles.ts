/**
 * The stylesheet of an exported HTML document: self-contained (system fonts, no URLs),
 * light and dark via prefers-color-scheme unless one theme is forced.
 */

export type ExportTheme = 'light' | 'dark';

export interface ExportAccent {
  accent: string;
  accentInk: string;
}

const LIGHT: Record<string, string> = {
  bg: '#fbfaf7',
  surface: '#ffffff',
  'surface-2': '#f2f1ec',
  line: 'rgba(24, 20, 12, 0.09)',
  'line-strong': 'rgba(24, 20, 12, 0.16)',
  fg: '#15171c',
  'fg-muted': '#535864',
  'fg-subtle': '#686d78',
  accent: '#ff7a45',
  'accent-ink': '#c2410c',
  info: '#1f6fd1',
  success: '#12893a',
  warning: '#b26b00',
  danger: '#d33232',
  violet: '#6a4ce2',
  'chart-1': '#257de0',
  'chart-2': '#f47230',
  'hl-comment': '#6e7781',
  'hl-keyword': '#cf222e',
  'hl-string': '#0a3069',
  'hl-number': '#0550ae',
  'hl-title': '#8250df',
  'hl-type': '#953800',
  'hl-tag': '#116329',
  shadow: '0 1px 2px rgba(24, 20, 12, 0.05), 0 0 0 1px rgba(24, 20, 12, 0.07)',
};

const DARK: Record<string, string> = {
  bg: '#0a0b0e',
  surface: '#14161b',
  'surface-2': '#1a1d24',
  line: 'rgba(255, 255, 255, 0.08)',
  'line-strong': 'rgba(255, 255, 255, 0.15)',
  fg: '#eef0f3',
  'fg-muted': '#a7adb9',
  'fg-subtle': '#7f8694',
  accent: '#ff7a45',
  'accent-ink': '#ff9b70',
  info: '#5aa9ff',
  success: '#3ccf6a',
  warning: '#fbb315',
  danger: '#ff5d5d',
  violet: '#9887ef',
  'chart-1': '#338ced',
  'chart-2': '#e76624',
  'hl-comment': '#8b949e',
  'hl-keyword': '#ff7b72',
  'hl-string': '#a5d6ff',
  'hl-number': '#79c0ff',
  'hl-title': '#d2a8ff',
  'hl-type': '#ffa657',
  'hl-tag': '#7ee787',
  shadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.03), 0 0 0 1px rgba(255, 255, 255, 0.07)',
};

function vars(theme: ExportTheme, accent?: Partial<ExportAccent>): string {
  const t = { ...(theme === 'dark' ? DARK : LIGHT) };
  if (accent?.accent) t.accent = accent.accent;
  if (accent?.accentInk) t['accent-ink'] = accent.accentInk;
  return `color-scheme:${theme};${Object.entries(t)
    .map(([k, v]) => `--${k}:${v}`)
    .join(';')}`;
}

/**
 * CSS for an exported document. With `theme` it is fixed to that theme; without, it
 * follows the reader's system setting (pictures come in a light and a dark version).
 */
export function exportCss(opts: { theme?: ExportTheme; accents?: Partial<Record<ExportTheme, Partial<ExportAccent>>> } = {}): string {
  const { theme, accents = {} } = opts;
  const tokens = theme
    ? `:root{${vars(theme, accents[theme])}}`
    : `:root{${vars('light', accents.light)}}@media (prefers-color-scheme:dark){:root{${vars('dark', accents.dark)}}}`;
  const pictures = theme
    ? ''
    : `.only-dark{display:none}@media (prefers-color-scheme:dark){.only-light{display:none}.only-dark{display:block}}`;
  return tokens + pictures + BASE;
}

const BASE = `
:root{--serif:"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Charter,"Bitstream Charter",Georgia,ui-serif,serif;--sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.72 var(--serif);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;font-kerning:normal}
.page{max-width:46rem;margin:0 auto;padding:64px 28px 80px}
.doc-head{margin-bottom:2.4em}
.doc-head h1{margin:0 0 .3em;font-size:2.35em;line-height:1.1;font-weight:600;letter-spacing:-.018em;text-wrap:balance}
.doc-sub{margin:0 0 .9em;font-size:1.2em;line-height:1.45;color:var(--fg-muted);text-wrap:pretty}
.doc-meta{display:flex;flex-wrap:wrap;gap:.3em 1.1em;margin:0;font:13.5px/1.5 var(--sans);color:var(--fg-subtle)}
.doc-summary{margin:1.8em 0 0;padding:18px 22px;border-radius:16px;background:var(--surface);box-shadow:var(--shadow)}
.doc-summary h2,.doc-toc h2{margin:0 0 .5em;font:650 12px/1.4 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--fg-subtle)}
.doc-summary p{margin:0 0 .8em}
.doc-summary ul{margin:0;padding-left:1.2em}
.doc-summary li{margin:.25em 0}
.doc-toc{margin:1.6em 0 0;font:15px/1.5 var(--sans)}
.doc-toc ol{margin:0;padding-left:1.3em;color:var(--fg-subtle)}
.doc-toc li{margin:.25em 0}
.doc-toc a{color:var(--fg-muted);text-decoration:none}
.doc-toc a:hover{color:var(--accent-ink);text-decoration:underline}
.doc-body > :first-child{margin-top:0}
h1,h2,h3,h4,h5,h6{color:var(--fg);text-wrap:balance;scroll-margin-top:24px}
.doc-body h1{font-size:1.9em;line-height:1.15;margin:2em 0 .55em;font-weight:600;letter-spacing:-.015em}
.doc-body h2{font-size:1.55em;line-height:1.22;margin:2.1em 0 .55em;font-weight:600;letter-spacing:-.012em}
.doc-body h3{font-size:1.22em;line-height:1.3;margin:1.7em 0 .45em;font-weight:650}
.doc-body h4{margin:1.7em 0 .5em;font:650 .76em/1.4 var(--sans);letter-spacing:.07em;text-transform:uppercase;color:var(--fg-muted)}
.doc-body h5,.doc-body h6{margin:1.5em 0 .4em;font-size:1em;font-weight:650}
p{margin:0 0 1.05em}
strong{font-weight:650}
a{color:var(--accent-ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.17em;text-decoration-color:color-mix(in srgb,var(--accent-ink) 40%,transparent)}
a:hover{text-decoration-color:currentColor}
ul,ol{margin:0 0 1.1em;padding-left:1.45em}
li{margin:.32em 0}
li::marker{color:var(--fg-subtle)}
li > p{margin:0 0 .5em}
ul.contains-task-list{list-style:none;padding-left:.2em}
.task-list-item input{margin:0 .55em 0 0;vertical-align:-.1em;accent-color:var(--success)}
blockquote{margin:1.5em 0;padding:.15em 0 .15em 1.15em;border-left:3px solid var(--line-strong);color:var(--fg-muted);font-style:italic}
hr{height:auto;margin:2.6em 0;border:0;text-align:center;color:var(--fg-subtle)}
hr::after{content:"\\2022\\2003\\2022\\2003\\2022";font-size:.8em}
code{padding:.12em .38em;border-radius:6px;background:var(--surface-2);font:.84em/1.5 var(--mono);box-shadow:inset 0 0 0 1px var(--line)}
pre{margin:1.6em 0;padding:16px 18px;overflow:auto;border-radius:14px;background:var(--surface);box-shadow:var(--shadow);font:13px/1.65 var(--mono);tab-size:2}
pre code{padding:0;background:none;box-shadow:none;font:inherit}
.hljs-comment,.hljs-quote,.hljs-meta{color:var(--hl-comment);font-style:italic}
.hljs-keyword,.hljs-selector-tag,.hljs-doctag,.hljs-built_in{color:var(--hl-keyword)}
.hljs-string,.hljs-regexp,.hljs-template-variable{color:var(--hl-string)}
.hljs-number,.hljs-literal,.hljs-symbol,.hljs-bullet,.hljs-attr,.hljs-attribute{color:var(--hl-number)}
.hljs-title,.hljs-section{color:var(--hl-title)}
.hljs-type,.hljs-params,.hljs-class .hljs-title{color:var(--hl-type)}
.hljs-name,.hljs-tag,.hljs-selector-id,.hljs-selector-class{color:var(--hl-tag)}
.table-wrap{margin:1.6em 0;overflow-x:auto;border-radius:14px;background:var(--surface);box-shadow:var(--shadow)}
table{width:100%;border-collapse:collapse;font:14.5px/1.45 var(--sans)}
th,td{padding:9px 14px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}
thead th{font-size:12.5px;font-weight:650;color:var(--fg-muted);border-bottom:1px solid var(--line-strong);white-space:nowrap}
tbody tr:last-child > *{border-bottom:0}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.katex-display{display:block;margin:1.4em 0;overflow-x:auto;text-align:center}
math{clip-path:inset(-3em)}
math[display="block"]{font-size:1.1em}
sup.cite{margin-left:.12em;font:650 .6em/1 var(--sans);vertical-align:.55em;white-space:nowrap}
sup.cite a{display:inline-block;min-width:1.55em;padding:.2em .42em;border-radius:999px;background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--line);color:var(--fg-muted);text-align:center;text-decoration:none}
sup.cite a + a{margin-left:.15em}
sup.cite a:hover{color:var(--accent-ink)}
.img-chip{display:inline-flex;align-items:center;gap:.4em;padding:.1em .55em;border-radius:8px;background:var(--surface-2);font:13.5px/1.6 var(--sans);text-decoration:none}
.callout{--c:var(--info);margin:1.6em 0;padding:14px 18px 6px;border-radius:14px;background:color-mix(in srgb,var(--c) 8%,var(--surface));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 22%,transparent)}
.callout-head{display:flex;align-items:center;gap:.5em;margin:0 0 .35em;font:650 13px/1.4 var(--sans);color:var(--c)}
.callout-head svg{flex:none;width:16px;height:16px}
.callout-title{margin:0 0 .3em;font-weight:650}
.callout[data-callout=tip]{--c:var(--success)}
.callout[data-callout=insight]{--c:var(--accent-ink)}
.callout[data-callout=important]{--c:var(--violet)}
.callout[data-callout=warning]{--c:var(--warning)}
.callout[data-callout=caution]{--c:var(--danger)}
.callout > :last-child{margin-bottom:.6em}
.block{margin:2.2em 0;padding:18px 20px 20px;border-radius:18px;background:var(--surface);box-shadow:var(--shadow);font:15px/1.55 var(--sans);font-style:normal}
.block-head{margin:0 0 14px}
.block-title{margin:0;font:600 19px/1.3 var(--serif);color:var(--fg);text-wrap:balance}
.block-sub{margin:3px 0 0;font-size:13.5px;color:var(--fg-muted)}
.block-eyebrow{margin:0;font:650 11.5px/1.4 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--fg-subtle)}
.block-foot{margin:16px 0 0;padding-top:10px;border-top:1px solid var(--line);font-size:12.5px;color:var(--fg-subtle)}
.block-foot p{margin:0}
.block-foot b{margin-right:.45em;font-weight:650;color:var(--fg-muted)}
.block .table-wrap{margin:0;box-shadow:inset 0 0 0 1px var(--line);background:none}
.block table{font-size:13.5px}
.block p{margin:0 0 .6em}
.chart-pic svg{display:block;width:100%;height:auto}
.pic-narrow{display:none}
@media (max-width:600px){.pic-wide{display:none}.pic-narrow{display:block}}
.block details{margin-top:12px}
.block summary{cursor:pointer;font-weight:600;color:var(--fg-muted)}
.block details[open] summary{margin-bottom:10px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.stat{padding:14px 16px;border-radius:14px;background:var(--surface-2)}
.stat-value{font:600 26px/1.15 var(--serif);letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.stat-label{margin-top:4px;font-size:13.5px;color:var(--fg-muted)}
.stat-change{margin-top:6px;font-size:13px;font-weight:600}
.stat-change.positive{color:var(--success)}
.stat-change.negative{color:var(--danger)}
.stat-note{margin-top:6px;font-size:12.5px;color:var(--fg-subtle)}
.timeline{list-style:none;margin:0;padding:0}
.timeline li{position:relative;margin:0;padding:0 0 16px 22px;border-left:2px solid var(--line-strong);margin-left:6px}
.timeline li:last-child{border-color:transparent;padding-bottom:0}
.timeline li::before{content:"";position:absolute;left:-7px;top:5px;width:12px;height:12px;border-radius:50%;background:var(--surface);box-shadow:inset 0 0 0 2px var(--fg-subtle)}
.timeline li.hl::before{box-shadow:inset 0 0 0 6px var(--accent)}
.timeline time{display:block;font-size:12.5px;font-weight:650;color:var(--fg-subtle);font-variant-numeric:tabular-nums}
.timeline .tl-title{font-weight:650}
.timeline .tag{margin-left:.5em;padding:.05em .5em;border-radius:999px;background:var(--surface-2);font-size:11.5px;font-weight:600;color:var(--fg-muted)}
.timeline .tl-text{margin-top:2px;color:var(--fg-muted)}
.score td.best,.score th.best{background:color-mix(in srgb,var(--success) 10%,transparent)}
.score tfoot td,.score tfoot th{border-top:1px solid var(--line-strong);font-weight:650}
.score .weight{margin-left:.3em;font-size:12px;font-weight:500;color:var(--fg-subtle)}
.score-notes{margin:12px 0 0;padding-left:1.2em;font-size:14px;color:var(--fg-muted)}
.block > .block-sub{margin:0 0 10px}
.pc{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pc + .pc{margin-top:16px}
.pc-name{grid-column:1/-1;margin:0;font-weight:650}
.pc ul{margin:0;padding-left:1.2em}
.pc .pc-h{margin:0 0 6px;font:650 12px/1.4 var(--sans);letter-spacing:.06em;text-transform:uppercase}
.pc .pros .pc-h{color:var(--success)}
.pc .cons .pc-h{color:var(--danger)}
.pc-verdict{grid-column:1/-1;margin:0;padding:10px 12px;border-radius:10px;background:var(--surface-2)}
.faq details{margin:0;padding:12px 0;border-top:1px solid var(--line)}
.faq details:first-of-type{border-top:0;padding-top:0}
.faq summary{color:var(--fg);font-weight:600}
.faq .answer{margin-top:8px;color:var(--fg-muted)}
.calc-out{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.calc-out div{flex:1 1 160px;padding:12px 14px;border-radius:12px;background:var(--surface-2)}
.calc-out .hl{background:color-mix(in srgb,var(--accent) 13%,var(--surface))}
.calc-out span{display:block;font-size:12.5px;color:var(--fg-muted)}
.calc-out strong{font:600 22px/1.2 var(--serif);font-variant-numeric:tabular-nums}
.cards{margin:0}
.cards div{padding:10px 0;border-top:1px solid var(--line)}
.cards div:first-child{border-top:0;padding-top:0}
.cards dt{font-weight:650}
.cards dd{margin:4px 0 0;color:var(--fg-muted)}
.quiz ol.q{margin:0;padding-left:1.3em}
.quiz ol.q > li + li{margin-top:16px}
.quiz .q-text{font-weight:650}
.quiz ol.opts{list-style:upper-alpha;margin:6px 0 0;padding-left:1.6em}
.quiz .answer{margin-top:6px;font-size:14px}
.diagram svg{display:block;max-width:100%;height:auto;margin:0 auto}
.block-error{border:1px dashed var(--line-strong);box-shadow:none;background:none}
.block-error pre{margin:10px 0 0;font-size:12px;box-shadow:inset 0 0 0 1px var(--line)}
.dt-bar{display:inline-block;position:relative;width:72px;height:7px;margin-right:10px;border-radius:4px;background:color-mix(in srgb,var(--fg) 8%,transparent);vertical-align:middle;overflow:hidden}
.dt-bar i{position:absolute;top:0;bottom:0;border-radius:0 4px 4px 0;background:var(--chart-1)}
.dt-bar i.neg{border-radius:4px 0 0 4px;background:var(--chart-2)}
.dt-n{display:inline-block;text-align:right}
.footnotes{margin-top:3em;padding-top:1em;border-top:1px solid var(--line);font-size:.88em;color:var(--fg-muted)}
.footnotes h2{font:650 12px/1.4 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--fg-subtle)}
.sources{margin-top:3.2em;padding-top:1.2em;border-top:1px solid var(--line)}
.sources h2{margin:0 0 .8em;font-size:1.3em;font-weight:600}
.sources ol{margin:0;padding-left:1.6em;font:14.5px/1.5 var(--sans)}
.sources li{margin:0 0 .75em;scroll-margin-top:24px}
.sources li:target{border-radius:6px;background:color-mix(in srgb,var(--accent) 12%,transparent)}
.sources .src-meta{display:block;margin-top:2px;font-size:12.5px;color:var(--fg-subtle);overflow-wrap:anywhere}
.doc-foot{margin-top:3.4em;font:12.5px/1.5 var(--sans);color:var(--fg-subtle);text-align:center}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:640px){body{font-size:16.5px}.page{padding:36px 18px 56px}.doc-head h1{font-size:2em}.block{padding:14px 14px 16px;border-radius:16px}.pc{grid-template-columns:1fr}table{font-size:14px}th,td{padding:8px 10px}.dt-bar{width:40px;margin-right:8px}}
@media print{body{background:#fff;color:#000;font-size:11pt}.page{max-width:none;padding:0}.block,.doc-summary,pre,.table-wrap{box-shadow:0 0 0 1px #ddd;break-inside:avoid}a{color:inherit}details{display:block}details>summary{list-style:none}}
`;
