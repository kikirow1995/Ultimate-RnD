/**
 * Word (.docx) → Markdown, locally: unzip with fflate, then read word/document.xml.
 *
 * Supports paragraphs, Title/Heading 1-6 styles (by name, id or outline level), bulleted and
 * numbered lists (nesting from numbering.xml), quotes, bold/italic/strikethrough runs, line
 * breaks, external hyperlinks and tables (→ GFM). Images, comments and footnotes are skipped.
 */
import { unzipSync } from 'fflate';
import { escapeLineStarts, escapeText, joinBlocks, markdownLink, plainTitle, safeLink, smallText, wrapInline } from './gfm';
import { tableMarkdown } from './table';

export interface DocxConversion {
  title?: string;
  subtitle?: string;
  content: string;
}

const PARTS = ['word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml'];
/** Guard against zip bombs: what one part, and all of them together, may unpack to. */
const MAX_PART_BYTES = 80 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;

export class DocxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocxError';
  }
}

/* ───────────── XML helpers (namespace-prefix agnostic) ───────────── */

const local = (name: string) => name.slice(name.indexOf(':') + 1);
const kids = (el: Element, name?: string) => [...el.children].filter((c) => !name || local(c.localName) === name);
const child = (el: Element | undefined, name: string) => (el ? kids(el, name)[0] : undefined);

function attr(el: Element | undefined, name: string): string | undefined {
  if (!el) return undefined;
  for (const a of [...el.attributes]) if (local(a.name) === name) return a.value;
  return undefined;
}

/** `<w:b/>` and `<w:b w:val="true"/>` are on; `w:val="0|false|none"` is off. */
function flag(el: Element | undefined): boolean {
  if (!el) return false;
  const v = attr(el, 'val');
  return v === undefined || !/^(0|false|off|none)$/i.test(v);
}

function parseXml(text: string | undefined): Document | undefined {
  if (!text) return undefined;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return undefined;
  return doc;
}

/* ───────────── Styles, numbering, relationships ───────────── */

interface StyleInfo {
  heading?: number;
  title?: boolean;
  subtitle?: boolean;
  quote?: boolean;
  list?: boolean;
}

function readStyles(doc: Document | undefined): Map<string, StyleInfo> {
  const raw = new Map<string, { name: string; basedOn?: string; outline?: number }>();
  if (doc) {
    for (const s of kids(doc.documentElement, 'style')) {
      const id = attr(s, 'styleId');
      if (!id) continue;
      const outline = attr(child(child(s, 'pPr'), 'outlineLvl'), 'val');
      raw.set(id, { name: (attr(child(s, 'name'), 'val') ?? id).toLowerCase(), basedOn: attr(child(s, 'basedOn'), 'val'), outline: outline ? Number(outline) : undefined });
    }
  }
  const resolve = (id: string, depth = 0): StyleInfo => {
    const s = raw.get(id);
    const name = (s?.name ?? id).toLowerCase().replace(/\s+/g, ' ');
    const own: StyleInfo = {};
    const h = /^heading ?([1-9])$/.exec(name) ?? /^heading([1-9])$/i.exec(id);
    if (h) own.heading = Number(h[1]);
    else if (name === 'title' || /^title$/i.test(id)) own.title = true;
    else if (name === 'subtitle' || /^subtitle$/i.test(id)) own.subtitle = true;
    else if (/quote/.test(name)) own.quote = true;
    else if (/^list( paragraph| bullet| number)/.test(name)) own.list = true;
    else if (s?.outline !== undefined && s.outline < 6) own.heading = s.outline + 1;
    if (own.heading || own.title || own.subtitle || own.quote || own.list || !s?.basedOn || depth > 8) return own;
    return resolve(s.basedOn, depth + 1);
  };
  const out = new Map<string, StyleInfo>();
  for (const id of raw.keys()) out.set(id, resolve(id));
  return out;
}

/** numId → (level → ordered?) */
function readNumbering(doc: Document | undefined): Map<string, Map<number, boolean>> {
  const out = new Map<string, Map<number, boolean>>();
  if (!doc) return out;
  const abstract = new Map<string, Map<number, boolean>>();
  for (const a of kids(doc.documentElement, 'abstractNum')) {
    const levels = new Map<number, boolean>();
    for (const lvl of kids(a, 'lvl')) {
      const fmt = attr(child(lvl, 'numFmt'), 'val') ?? 'bullet';
      levels.set(Number(attr(lvl, 'ilvl') ?? 0), fmt !== 'bullet' && fmt !== 'none');
    }
    abstract.set(attr(a, 'abstractNumId') ?? '', levels);
  }
  for (const n of kids(doc.documentElement, 'num')) {
    const levels = abstract.get(attr(child(n, 'abstractNumId'), 'val') ?? '');
    if (levels) out.set(attr(n, 'numId') ?? '', levels);
  }
  return out;
}

function readRels(doc: Document | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!doc) return out;
  for (const r of kids(doc.documentElement, 'Relationship')) {
    const id = attr(r, 'Id');
    const target = attr(r, 'Target');
    if (id && target && /hyperlink$/i.test(attr(r, 'Type') ?? '')) out.set(id, target);
  }
  return out;
}

function readCoreTitle(doc: Document | undefined): string | undefined {
  if (!doc) return undefined;
  const t = kids(doc.documentElement, 'title')[0]?.textContent?.trim();
  return t && !/^(untitled|document\s*\d*|microsoft word - .*)$/i.test(t) ? t : undefined;
}

/* ───────────── Runs → inline Markdown ───────────── */

interface Seg {
  text: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  small?: 'sup' | 'sub';
  href?: string;
}

interface Env {
  styles: Map<string, StyleInfo>;
  numbering: Map<string, Map<number, boolean>>;
  rels: Map<string, string>;
}

const SMALL: Record<string, 'sup' | 'sub' | undefined> = { superscript: 'sup', subscript: 'sub' };

function runSegments(r: Element, href: string | undefined, out: Seg[]): void {
  const rPr = child(r, 'rPr');
  const fmt = { bold: flag(child(rPr, 'b')), italic: flag(child(rPr, 'i')), strike: flag(child(rPr, 'strike')) || flag(child(rPr, 'dstrike')), small: SMALL[attr(child(rPr, 'vertAlign'), 'val') ?? ''] };
  let text = '';
  for (const c of [...r.children]) {
    switch (local(c.localName)) {
      case 't':
        text += c.textContent ?? '';
        break;
      case 'tab':
        text += ' ';
        break;
      case 'br':
      case 'cr':
        if (attr(c, 'type') !== 'page') text += '\n';
        break;
      case 'noBreakHyphen':
        text += '-';
        break;
    }
  }
  if (text) out.push({ text, ...fmt, href });
}

function collect(el: Element, env: Env, href: string | undefined, out: Seg[]): void {
  for (const c of [...el.children]) {
    const name = local(c.localName);
    if (name === 'r') runSegments(c, href, out);
    else if (name === 'hyperlink') {
      const id = attr(c, 'id');
      const target = id ? env.rels.get(id) : undefined;
      collect(c, env, safeLink(target) ?? href, out);
    } else if (name === 'ins' || name === 'smartTag' || name === 'customXml' || name === 'fldSimple' || name === 'sdtContent' || name === 'sdt') {
      collect(c, env, href, out);
    }
  }
}

function renderSegments(segs: Seg[]): string {
  // Merge neighbours with identical formatting so markers don't stutter (**a****b**).
  const merged: Seg[] = [];
  for (const s of segs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.bold === s.bold && prev.italic === s.italic && prev.strike === s.strike && prev.small === s.small && prev.href === s.href) prev.text += s.text;
    else merged.push({ ...s });
  }
  const lines: string[] = [''];
  for (const s of merged) {
    s.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push('');
      let md = escapeText(part);
      if (s.small) md = smallText(md, s.small);
      if (s.strike) md = wrapInline(md, '~~');
      if (s.italic) md = wrapInline(md, '*');
      if (s.bold) md = wrapInline(md, '**');
      if (s.href && md.trim()) {
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(md)!;
        md = `${m[1]}${markdownLink(m[2], s.href)}${m[3]}`;
      }
      lines[lines.length - 1] += md;
    });
  }
  return lines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .join('\\\n')
    .replace(/^(\\\n)+|(\\\n)+$/g, '');
}

/* ───────────── Paragraphs, lists, tables ───────────── */

interface Para {
  text: string;
  heading?: number;
  title?: boolean;
  subtitle?: boolean;
  quote?: boolean;
  list?: { level: number; ordered: boolean };
}

function paragraph(p: Element, env: Env): Para {
  const pPr = child(p, 'pPr');
  const styleId = attr(child(pPr, 'pStyle'), 'val');
  const style = (styleId && env.styles.get(styleId)) || {};
  const segs: Seg[] = [];
  collect(p, env, undefined, segs);
  const para: Para = { text: renderSegments(segs) };
  const outline = attr(child(pPr, 'outlineLvl'), 'val');
  if (style.heading) para.heading = style.heading;
  else if (outline !== undefined && Number(outline) < 6) para.heading = Number(outline) + 1;
  para.title = style.title;
  para.subtitle = style.subtitle;
  para.quote = style.quote;
  const numPr = child(pPr, 'numPr');
  const numId = attr(child(numPr, 'numId'), 'val');
  if (numPr && numId && numId !== '0') {
    const level = Number(attr(child(numPr, 'ilvl'), 'val') ?? 0);
    para.list = { level, ordered: env.numbering.get(numId)?.get(level) ?? false };
  } else if (style.list && !para.heading) {
    para.list = { level: 0, ordered: false };
  }
  return para;
}

function cellText(tc: Element, env: Env): string {
  return kids(tc)
    .flatMap((c) => (local(c.localName) === 'p' ? [paragraph(c, env).text] : local(c.localName) === 'tbl' ? [tableText(c, env)] : []))
    .filter(Boolean)
    .join(' ')
    .replace(/\\\n/g, ' ');
}

function tableText(tbl: Element, env: Env): string {
  return kids(tbl, 'tr')
    .map((tr) => kids(tr, 'tc').map((tc) => cellText(tc, env)).join(' · '))
    .join(' · ');
}

function table(tbl: Element, env: Env): string {
  const rows = kids(tbl, 'tr').map((tr) => {
    const row: string[] = [];
    for (const tc of kids(tr, 'tc')) {
      row.push(cellText(tc, env));
      const span = Math.min(20, Number(attr(child(child(tc, 'tcPr'), 'gridSpan'), 'val') ?? 1) || 1);
      for (let i = 1; i < span; i++) row.push('');
    }
    return row;
  });
  return tableMarkdown(rows.filter((r) => r.some((c) => c.trim())));
}

/** Body children in reading order (content controls unwrapped). */
function bodyItems(el: Element): Element[] {
  return kids(el).flatMap((c) => {
    const name = local(c.localName);
    if (name === 'sdt') return bodyItems(child(c, 'sdtContent') ?? c);
    if (name === 'customXml') return bodyItems(c);
    return name === 'p' || name === 'tbl' ? [c] : [];
  });
}

/** Convert a .docx file (bytes) to Markdown. Throws DocxError when the file can't be read. */
export function docxToMarkdown(data: Uint8Array): DocxConversion {
  let files: Record<string, Uint8Array>;
  let total = 0;
  let tooBig = false;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        if (!PARTS.includes(f.name)) return false;
        total += f.originalSize;
        tooBig ||= f.originalSize > MAX_PART_BYTES || total > MAX_TOTAL_BYTES;
        return !tooBig;
      },
    });
  } catch {
    throw new DocxError('This Word file couldn’t be opened. It may be damaged or password-protected.');
  }
  if (tooBig) throw new DocxError('This Word file is too large once unpacked. Save it as smaller documents and import those.');
  const text = (name: string) => (files[name] ? new TextDecoder().decode(files[name]) : undefined);
  const doc = parseXml(text('word/document.xml'));
  const body = doc ? child(doc.documentElement, 'body') : undefined;
  if (!body) throw new DocxError('This doesn’t look like a Word document (.docx).');

  const env: Env = {
    styles: readStyles(parseXml(text('word/styles.xml'))),
    numbering: readNumbering(parseXml(text('word/numbering.xml'))),
    rels: readRels(parseXml(text('word/_rels/document.xml.rels'))),
  };

  const coreTitle = readCoreTitle(parseXml(text('docProps/core.xml')));
  let styledTitle: string | undefined;
  let subtitle: string | undefined;
  const out: string[] = [];
  let listLines: string[] = [];
  let listStack: number[] = [];
  let listOrdered = false;
  const flushList = () => {
    if (listLines.length) out.push(listLines.join('\n'));
    listLines = [];
    listStack = [];
  };

  for (const item of bodyItems(body)) {
    if (local(item.localName) === 'tbl') {
      flushList();
      const t = table(item, env);
      if (t) out.push(t);
      continue;
    }
    const p = paragraph(item, env);
    if (!p.text) continue;
    if (p.title && !styledTitle) {
      styledTitle = plainTitle(p.text);
      continue;
    }
    if (p.subtitle && !subtitle) {
      subtitle = plainTitle(p.text);
      continue;
    }
    if (p.list) {
      // A bulleted list followed by a numbered one (or the reverse) is a new list.
      if (listLines.length && Math.min(p.list.level, listStack.length) === 0 && p.list.ordered !== listOrdered) flushList();
      // Clamp nesting so a list never jumps more than one level (which would read as code).
      const level = Math.min(p.list.level, listStack.length);
      if (level === 0) listOrdered = p.list.ordered;
      listStack = listStack.slice(0, level);
      const marker = p.list.ordered ? '1.' : '-';
      const pad = listStack.reduce((n, w) => n + w, 0);
      listLines.push(`${' '.repeat(pad)}${marker} ${escapeLineStarts(p.text)}`);
      listStack.push(marker.length + 1);
      continue;
    }
    flushList();
    if (p.heading || p.title) out.push(`${'#'.repeat(Math.min(6, p.heading ?? 1))} ${p.text.replace(/\\\n/g, ' ')}`);
    else if (p.quote) out.push(p.text.split('\\\n').map((l) => `> ${escapeLineStarts(l)}`).join('\\\n'));
    else out.push(escapeLineStarts(p.text));
  }
  flushList();

  // Title: the Title-styled paragraph, else the document properties, else the first Heading 1.
  let title = styledTitle ?? coreTitle;
  const h1 = out.findIndex((b) => /^# \S/.test(b));
  if (h1 !== -1) {
    const text = plainTitle(out[h1].slice(2));
    if (!title) title = text;
    if (title === text || (h1 === 0 && title.toLowerCase() === text.toLowerCase())) out.splice(h1, 1);
  }
  return { title, subtitle, content: joinBlocks(out) };
}
