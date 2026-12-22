/**
 * Excel workbooks (.xlsx) → Markdown: one data table per sheet. Values come out the way Excel last worked
 * them out; dates, percentages and money keep their meaning. Charts, pictures and formulas are left out.
 *
 * The XML is read with small patterns rather than a DOM: a sheet with a hundred thousand cells would
 * make a phone build a million nodes for the few thousand rows a document can hold.
 */
import { strFromU8, unzipSync } from 'fflate';
import type { DatatableSpec } from '@/doc/spec';
import { escapeText } from './gfm';
import { dataTable, type Cell } from './table';

export class XlsxError extends Error {}

const MAX_PART_BYTES = 80 * 1024 * 1024;
const MAX_TOTAL_BYTES = 160 * 1024 * 1024;
/** One more than a table keeps, so it can say that there were more. */
const MAX_READ_ROWS = 200_000;

type Column = Omit<DatatableSpec['columns'][number], 'key' | 'label'>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex: string, dec: string, name: string) => {
      if (name) return ENTITIES[name] ?? all;
      const code = hex ? parseInt(hex, 16) : Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    // Excel writes control characters as _x000D_.
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => (parseInt(hex, 16) < 32 ? ' ' : String.fromCharCode(parseInt(hex, 16))));

/** `<x:row …>…</x:row>` or `<row …/>`: attributes in group 1, content in group 2. */
const element = (name: string) => new RegExp(`<(?:\\w+:)?${name}((?:\\s[^>]*?)?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g');
const attr = (attrs: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(attrs);
  return m ? decode(m[1]) : undefined;
};

const T = element('t');
/** The text of a string item: its runs joined, without the reading aids in East Asian files. */
const textOf = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(T)].map((m) => decode(m[2] ?? '')).join('');

/* ───────────── Number formats ───────────── */

type Look = 'date' | 'time' | 'elapsed' | 'percent' | { money: string } | null;

/** What a number format makes of a number. Built-in formats have no code in the file. */
function lookOf(id: number, code: string | undefined): Look {
  if (code === undefined) {
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'date';
    if (id === 46) return 'elapsed';
    if ((id >= 18 && id <= 21) || id === 45 || id === 47) return 'time';
    return id === 9 || id === 10 ? 'percent' : null;
  }
  // [$£-809] is pounds the British way; [$-809] alone is only the British way.
  const money = /\[\$([^\]-]+)/.exec(code)?.[1] ?? /[$€£¥]/.exec(code.replace(/\[[^\]]*\]/g, ''))?.[0];
  if (money) return { money };
  if (/\[[hms]+\]/i.test(code)) return 'elapsed';
  const bare = code.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, '');
  if (/[dy]/i.test(bare)) return 'date';
  if (/[hs]/i.test(bare)) return 'time';
  return bare.includes('%') ? 'percent' : null;
}

function looksOf(styles: string): Look[] {
  const codes = new Map<number, string>();
  for (const m of styles.matchAll(/<(?:\w+:)?numFmt\s([^>]*)>/g)) codes.set(Number(attr(m[1], 'numFmtId')), attr(m[1], 'formatCode') ?? '');
  const cells = /<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? '';
  return [...cells.matchAll(/<(?:\w+:)?xf\s([^>]*)>/g)].map((m) => {
    const id = Number(attr(m[1], 'numFmtId') ?? 0);
    return lookOf(id, codes.get(id));
  });
}

const two = (n: number) => String(n).padStart(2, '0');

/** Days since 1900 (or 1904) → "2026-03-15", with the time when there is one. */
function dateText(serial: number, look: 'date' | 'time', from1904: boolean): string {
  const days = serial + (from1904 ? 1462 : 0);
  const d = new Date(Math.round((days - 25_569) * 86_400) * 1000);
  if (Number.isNaN(d.getTime())) return String(serial);
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  if (look === 'time' && serial < 1) return time;
  const date = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  return Number.isInteger(serial) ? date : `${date} ${time}`;
}

/** 1.5625 days → "37:30" */
function elapsedText(days: number): string {
  const minutes = Math.round(Math.abs(days) * 1440);
  return `${days < 0 ? '−' : ''}${Math.floor(minutes / 60)}:${two(minutes % 60)}`;
}

function valueText(n: number, look: Look, from1904: boolean): Cell {
  if (look === 'date' || look === 'time') return dateText(n, look, from1904);
  if (look === 'elapsed') return elapsedText(n);
  // 0.1 + 0.2 is written as 0.30000000000000004 in the file, too.
  return Number((look === 'percent' ? n * 100 : n).toPrecision(12));
}

/* ───────────── Sheets ───────────── */

/** "BC12" → 54 */
const columnOf = (ref: string) => [...ref.replace(/\d.*$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

interface Book {
  strings: string[];
  looks: Look[];
  from1904: boolean;
}

interface Sheet {
  rows: Cell[][];
  types: (Column | undefined)[];
  /** Formulas nobody has worked out yet: some programs save them without a result. */
  pending: number;
}

function readSheet(xml: string, book: Book): Sheet {
  const rows: Cell[][] = [];
  /** What the numbers of each column look like: one answer, or none if they differ. */
  const seen: (string | undefined)[] = [];
  const mixed = new Set<number>();
  let pending = 0;
  for (const [, , inner] of xml.matchAll(element('row'))) {
    if (rows.length > MAX_READ_ROWS) break;
    const row: Cell[] = [];
    for (const [, attrs, body = ''] of (inner ?? '').matchAll(element('c'))) {
      const ref = attr(attrs, 'r');
      const col = ref ? columnOf(ref) : row.length;
      if (col < 0 || col > 16_383) continue;
      const type = attr(attrs, 't') ?? 'n';
      const raw = element('v').exec(body)?.[2];
      let value: Cell = null;
      if (type === 's') value = escapeText(book.strings[Number(raw)] ?? '');
      else if (type === 'inlineStr') value = escapeText(textOf(body));
      else if (!raw?.trim()) {
        if (/<(?:\w+:)?f[\s>]/.test(body)) pending++;
        continue;
      }
      else if (type === 'b') value = raw === '1' ? 'Yes' : 'No';
      else if (type === 'str' || type === 'd' || type === 'e') value = escapeText(decode(raw));
      else {
        const n = Number(raw);
        if (!Number.isFinite(n)) continue;
        const look = book.looks[Number(attr(attrs, 's') ?? 0)] ?? null;
        value = valueText(n, look, book.from1904);
        const key = typeof look === 'object' && look ? look.money : (look ?? 'number');
        if (seen[col] !== undefined && seen[col] !== key) mixed.add(col);
        seen[col] = key;
      }
      while (row.length < col) row.push(null);
      row[col] = typeof value === 'string' ? value.trim() || null : value;
    }
    rows.push(row);
  }
  const types = seen.map((key, i): Column | undefined => {
    if (key === undefined || /^(?:number|date|time|elapsed)$/.test(key) || mixed.has(i)) return undefined;
    return key === 'percent' ? { type: 'percent' } : { type: 'currency', prefix: key };
  });
  return { rows, types, pending };
}

/** Lines above the header (a title, a date) as text, and the table itself. */
function splitTitle(rows: Cell[][]): { above: string[]; table: Cell[][] } {
  const filled = (r: Cell[]) => r.filter((c) => c !== null).length;
  const start = rows.findIndex((r) => filled(r) > 0);
  if (start < 0) return { above: [], table: [] };
  const width = Math.max(...rows.slice(start, start + 30).map(filled));
  const head = rows.slice(start, start + 12).findIndex((r) => filled(r) >= Math.max(2, width * 0.6));
  if (head <= 0) return { above: [], table: rows.slice(start) };
  const above = rows.slice(start, start + head).map((r) => r.filter((c) => c !== null).join(' ')).filter(Boolean);
  return { above, table: rows.slice(start + head) };
}

export function xlsxToMarkdown(data: Uint8Array): { content: string } {
  let files: Record<string, Uint8Array>;
  let total = 0;
  let tooBig = false;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        if (!/^xl\/(?:workbook|sharedStrings|styles|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/i.test(f.name)) return false;
        total += f.originalSize;
        tooBig ||= f.originalSize > MAX_PART_BYTES || total > MAX_TOTAL_BYTES;
        return !tooBig;
      },
    });
  } catch {
    throw new XlsxError('This Excel file can’t be opened. It may be damaged or protected with a password.');
  }
  if (tooBig) throw new XlsxError('This workbook is too big to open on this device. Save the sheet you need as CSV and import that.');
  const part = (name: string) => {
    const key = Object.keys(files).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? strFromU8(files[key]) : '';
  };
  const workbook = part('xl/workbook.xml');
  if (!workbook) throw new XlsxError('This Excel file can’t be opened. It may be damaged or protected with a password.');

  const book: Book = {
    strings: [...part('xl/sharedStrings.xml').matchAll(element('si'))].map((m) => textOf(m[2] ?? '')),
    looks: looksOf(part('xl/styles.xml')),
    from1904: /<(?:\w+:)?workbookPr[^>]*\sdate1904="(?:1|true)"/.test(workbook),
  };
  const targets = new Map([...part('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target') ?? '']));
  const all = [...workbook.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map((m, i) => {
    const target = targets.get(attr(m[1], 'id')) || `worksheets/sheet${i + 1}.xml`;
    return { name: attr(m[1], 'name') ?? `Sheet ${i + 1}`, hidden: /^(?:hidden|veryHidden)$/.test(attr(m[1], 'state') ?? ''), path: target.startsWith('/') ? target.slice(1) : `xl/${target}` };
  });
  const sheets = all.filter((s) => !s.hidden);

  const parts: string[] = [];
  const notes: string[] = [];
  let pending = 0;
  for (const sheet of sheets) {
    const { rows, types, pending: here } = readSheet(part(sheet.path), book);
    pending += here;
    const { above, table } = splitTitle(rows);
    const block = dataTable(table, { types });
    if (!block && !above.length) continue;
    if (sheets.length > 1) parts.push(`## ${escapeText(sheet.name)}`);
    parts.push(...above, ...(block ? [block] : []));
  }
  const hidden = all.length - sheets.length;
  if (hidden) notes.push(`${hidden === 1 ? 'One hidden sheet was' : `${hidden} hidden sheets were`} left out.`);
  if (pending) notes.push(`${pending === 1 ? 'One formula had' : `${pending} formulas had`} no saved result, so ${pending === 1 ? 'its cell is' : 'their cells are'} empty. To include ${pending === 1 ? 'it' : 'them'}, open the file in Excel, save it and import it again.`);
  if (notes.length && parts.length) parts.push(`> [!NOTE]\n> ${notes.join(' ')}`);
  return { content: parts.join('\n\n') };
}
