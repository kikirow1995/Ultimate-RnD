/**
 * HTML → Markdown (GFM) for imported web pages and HTML exports.
 *
 * Keeps headings, paragraphs, emphasis, safe links (http, https, mailto), lists (nested,
 * ordered, task lists), blockquotes, code, tables and rules. Drops scripts, styles,
 * navigation, forms, media and page chrome. Uses the browser's DOMParser.
 */
import { codeBlock, codeSpan, escapeLineStarts, escapeText, joinBlocks, markdownLink, plainTitle, safeLink, smallText, wrapInline, type Align } from './gfm';
import { tableMarkdown } from './table';

export interface HtmlConversion {
  title?: string;
  content: string;
}

const DROP = 'script, style, noscript, template, nav, iframe, object, embed, form, button, select, textarea, canvas, svg, video, audio, dialog, link, meta, [hidden], [aria-hidden="true"]';
const PAGE_CHROME = 'header, footer, aside';

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary', 'table',
  'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'ul', 'center',
]);

interface Ctx {
  base?: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  link: boolean;
}

const tag = (n: Node): string => (n.nodeType === 1 ? (n as Element).localName.toLowerCase() : '');
const isBlock = (n: Node) => BLOCK_TAGS.has(tag(n));

/* ───────────── Inline ───────────── */

function inline(node: Node, ctx: Ctx): string {
  if (node.nodeType === 3) return escapeText((node.textContent ?? '').replace(/\s+/g, ' '));
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const kids = () => [...el.childNodes].map((c) => inline(c, ctx)).join('');
  switch (tag(el)) {
    case 'br':
      return '\\\n';
    case 'strong':
    case 'b':
      return ctx.bold ? kids() : wrapInline([...el.childNodes].map((c) => inline(c, { ...ctx, bold: true })).join(''), '**');
    case 'em':
    case 'i':
    case 'cite':
    case 'dfn':
      return ctx.italic ? kids() : wrapInline([...el.childNodes].map((c) => inline(c, { ...ctx, italic: true })).join(''), '*');
    case 'del':
    case 's':
    case 'strike':
      return ctx.strike ? kids() : wrapInline([...el.childNodes].map((c) => inline(c, { ...ctx, strike: true })).join(''), '~~');
    case 'sup':
    case 'sub':
      return smallText(kids(), tag(el) as 'sup' | 'sub');
    case 'code':
    case 'kbd':
    case 'samp':
    case 'tt':
      return codeSpan(el.textContent ?? '');
    case 'q':
      return `“${kids()}”`;
    case 'a': {
      const text = ctx.link ? kids() : [...el.childNodes].map((c) => inline(c, { ...ctx, link: true })).join('');
      const href = ctx.link ? undefined : safeLink(el.getAttribute('href'), ctx.base);
      if (!href) return text;
      if (!text.trim()) return '';
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
      return `${m[1]}${markdownLink(m[2], href)}${m[3]}`;
    }
    case 'img': {
      const alt = (el.getAttribute('alt') ?? '').trim();
      return alt.length >= 3 ? `*${escapeText(alt)}*` : '';
    }
    case 'input':
      return '';
    default:
      return kids();
  }
}

function paragraph(nodes: Node[], ctx: Ctx): string {
  const text = nodes
    .map((n) => inline(n, ctx))
    .join('')
    .replace(/[ \t]*\\\n[ \t]*/g, '\\\n')
    .replace(/(\\\n)+$/, '')
    .replace(/^(\\\n)+/, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return escapeLineStarts(text);
}

/* ───────────── Blocks ───────────── */

function indent(text: string, pad: string, firstPad = pad): string {
  return text
    .split('\n')
    .map((l, i) => (i === 0 ? firstPad : l ? pad : '') + l)
    .join('\n');
}

function listBlock(el: Element, ctx: Ctx): string {
  const ordered = tag(el) === 'ol';
  let n = ordered ? Math.max(0, parseInt(el.getAttribute('start') ?? '1', 10) || 1) : 0;
  const items: string[] = [];
  let loose = false;
  for (const li of [...el.children].filter((c) => tag(c) === 'li')) {
    const marker = ordered ? `${n++}.` : '-';
    const box = li.querySelector('input[type="checkbox"]');
    const ownBox = box && box.closest('ul, ol') === el ? box : null;
    const task = ownBox ? (ownBox.hasAttribute('checked') ? '[x] ' : '[ ] ') : '';
    const hasParas = [...li.children].some((c) => tag(c) === 'p');
    loose ||= hasParas && [...li.children].filter((c) => tag(c) === 'p').length > 1;
    const body = blocks([...li.childNodes], ctx);
    const text = body.join(hasParas ? '\n\n' : '\n') || '';
    items.push(indent(`${task}${text}`, ' '.repeat(marker.length + 1), `${marker} `));
  }
  return items.join(loose ? '\n\n' : '\n');
}

function tableBlock(el: Element, ctx: Ctx): string {
  const rows: string[][] = [];
  const align: Align[] = [];
  const trs = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el);
  for (const tr of trs) {
    const row: string[] = [];
    for (const cell of [...tr.children].filter((c) => tag(c) === 'td' || tag(c) === 'th')) {
      const col = row.length;
      const a = (cell.getAttribute('align') ?? /text-align:\s*(left|center|right)/i.exec(cell.getAttribute('style') ?? '')?.[1] ?? '').toLowerCase();
      if (rows.length === 0 && (a === 'left' || a === 'center' || a === 'right')) align[col] = a;
      row.push(paragraph([...cell.childNodes], ctx).replace(/\\\n/g, ' '));
      const span = Math.min(20, parseInt(cell.getAttribute('colspan') ?? '1', 10) || 1);
      for (let i = 1; i < span; i++) row.push('');
    }
    if (row.some((c) => c.trim())) rows.push(row);
  }
  return tableMarkdown(rows, align);
}

function block(el: Element, ctx: Ctx): string[] {
  const t = tag(el);
  switch (t) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const text = paragraph([...el.childNodes], ctx).replace(/\\\n/g, ' ').replace(/^\\(?=#)/, '');
      return text ? [`${'#'.repeat(Number(t[1]))} ${text}`] : [];
    }
    case 'p':
    case 'dd':
    case 'summary': {
      const text = paragraph([...el.childNodes], ctx);
      return text ? [t === 'summary' ? wrapInline(text, '**') : text] : [];
    }
    case 'dt': {
      const text = paragraph([...el.childNodes], { ...ctx, bold: true });
      return text ? [wrapInline(text, '**')] : [];
    }
    case 'figcaption': {
      const text = paragraph([...el.childNodes], { ...ctx, italic: true });
      return text ? [wrapInline(text, '*')] : [];
    }
    case 'ul':
    case 'ol': {
      const list = listBlock(el, ctx);
      return list.trim() ? [list] : [];
    }
    case 'blockquote': {
      const inner = joinBlocks(blocks([...el.childNodes], ctx));
      return inner ? [inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')] : [];
    }
    case 'pre': {
      const codeEl = el.querySelector('code');
      const cls = `${el.getAttribute('class') ?? ''} ${codeEl?.getAttribute('class') ?? ''}`;
      const lang = /(?:^|\s)(?:lang(?:uage)?-)([\w+#-]+)/.exec(cls)?.[1] ?? '';
      const code = (el.textContent ?? '').replace(/^\n/, '');
      return code.trim() ? [codeBlock(code, lang)] : [];
    }
    case 'table': {
      const table = tableBlock(el, ctx);
      return table ? [table] : [];
    }
    case 'hr':
      return ['---'];
    default:
      return blocks([...el.childNodes], ctx);
  }
}

/** Mixed content → blocks: runs of inline nodes become paragraphs between block elements. */
function blocks(nodes: Node[], ctx: Ctx): string[] {
  const out: string[] = [];
  let run: Node[] = [];
  const flush = () => {
    const text = paragraph(run, ctx);
    if (text) out.push(text);
    run = [];
  };
  for (const n of nodes) {
    if (n.nodeType === 1 && isBlock(n)) {
      flush();
      out.push(...block(n as Element, ctx));
    } else if (n.nodeType === 1 || n.nodeType === 3) {
      run.push(n);
    }
  }
  flush();
  return out;
}

/* ───────────── Entry point ───────────── */

function pickRoot(doc: Document): Element {
  const articles = [...doc.querySelectorAll('article')];
  if (articles.length) {
    return articles.reduce((best, a) => ((a.textContent ?? '').length > (best.textContent ?? '').length ? a : best));
  }
  return doc.querySelector('main') ?? doc.querySelector('[role="main"]') ?? doc.body ?? doc.documentElement;
}

/** Convert an HTML document (or fragment) to Markdown, with the title taken from the first H1 or <title>. */
export function htmlToMarkdown(html: string, opts: { baseUrl?: string } = {}): HtmlConversion {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = pickRoot(doc);
  for (const el of [...root.querySelectorAll(DROP)]) el.remove();
  if (root === doc.body) for (const el of [...root.querySelectorAll(PAGE_CHROME)]) el.remove();

  const ctx: Ctx = { base: opts.baseUrl, bold: false, italic: false, strike: false, link: false };
  const out = blocks([...root.childNodes], ctx);

  let title: string | undefined;
  const h1 = out.findIndex((b) => /^# \S/.test(b));
  if (h1 !== -1) {
    title = plainTitle(out[h1].slice(2));
    out.splice(h1, 1);
  } else {
    title = (doc.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim() || undefined;
  }
  return { title, content: joinBlocks(out) };
}
