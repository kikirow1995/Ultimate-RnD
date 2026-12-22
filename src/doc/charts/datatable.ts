/**
 * Data table logic shared by the interactive table and the HTML export: column typing,
 * per-type formatting, sorting, filtering, CSV and inline-bar geometry. Pure functions.
 */
import type { DatatableSpec } from '../spec';
import { csvNumber, csvText, formatFull, isMagnitudeUnit } from './format';

export type Cell = string | number | null;
export type ColumnType = 'text' | 'number' | 'percent' | 'currency' | 'date';
export type SortDir = 'asc' | 'desc';

export interface TableColumn {
  key: string;
  label: string;
  type: ColumnType;
  /** number, percent or currency: right-aligned, tabular figures. */
  numeric: boolean;
  /** Decimal places used for every value in the column (consistent alignment). */
  decimals: number;
  prefix?: string;
  unit?: string;
  /** Years such as 2009 print without a thousands separator. */
  yearLike: boolean;
  bar: boolean;
  /** Bar scale bounds (min ≤ 0 ≤ max). */
  min: number;
  max: number;
}

export interface TableRow {
  /** Position in the spec (stable tie-breaker and React key). */
  index: number;
  /** Values in column order; numeric columns hold numbers where the input parsed. */
  cells: Cell[];
  /** Display text per column. */
  text: string[];
  /** Lower-cased, accent-free text used by the filter. */
  search: string;
}

export interface TableModel {
  columns: TableColumn[];
  rows: TableRow[];
}

export interface SortState {
  col: number;
  dir: SortDir;
}

const NUMERIC_TYPES = new Set<ColumnType>(['number', 'percent', 'currency']);
const YEAR_LABEL = /\b(year|founded|since|established|launched|opened|built|introduced)\b/i;
const NUMERIC_STRING = /^[-−+]?\s*[$€£¥]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?\s*%?$/;

/** Numbers pass through; strings such as "1,250", "$3.5" or "12%" parse; anything else is null. */
export function toNumber(v: Cell | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || !/\d/.test(s) || !NUMERIC_STRING.test(s)) return null;
  const n = Number(s.replace(/[−]/g, '-').replace(/[\s,$€£¥%+]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Fraction digits a value needs (ignores floating-point noise). */
function fractionDigits(v: number): number {
  if (Number.isInteger(v)) return 0;
  const t = String(Number(Math.abs(v).toPrecision(12)));
  if (t.includes('e')) return 3;
  const dot = t.indexOf('.');
  return dot === -1 ? 0 : t.length - dot - 1;
}

const isYear = (v: number) => Number.isInteger(v) && v >= 1000 && v <= 2999;

/* ───────── Dates ───────── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "15 Mar 2024" */
const dayLabel = (time: number) => {
  const d = new Date(time);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export interface ParsedDate {
  /** Sort key (ms since epoch, UTC). */
  time: number;
  label: string;
}

/**
 * Read a date cell: years ("2009"), months ("2024-03" → "Mar 2024"), days ("2024-03-15" →
 * "15 Mar 2024"), quarters ("Q3 2024") and anything Date.parse understands (kept as
 * written). Returns null for text that is not a date.
 */
export function parseDate(v: Cell | undefined): ParsedDate | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') {
    if (isYear(v)) return { time: Date.UTC(v, 0, 1), label: String(v) };
    if (Math.abs(v) > 1e11) return { time: v, label: dayLabel(v) };
    return null;
  }
  const s = v.trim();
  let m = /^(\d{4})$/.exec(s);
  if (m) return { time: Date.UTC(+m[1], 0, 1), label: s };
  m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { time: Date.UTC(+m[1], +m[2] - 1, 1), label: `${MONTHS[+m[2] - 1]} ${m[1]}` };
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const time = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return Number.isFinite(time) ? { time, label: dayLabel(time) } : null;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const time = Date.parse(s);
    return Number.isFinite(time) ? { time, label: dayLabel(time) } : null;
  }
  m = /^Q([1-4])\s*(\d{4})$/i.exec(s) ?? /^(\d{4})\s*Q([1-4])$/i.exec(s);
  if (m) {
    const [q, y] = /^Q/i.test(s) ? [+m[1], +m[2]] : [+m[2], +m[1]];
    return { time: Date.UTC(y, (q - 1) * 3, 1), label: `Q${q} ${y}` };
  }
  const time = Date.parse(s);
  return Number.isFinite(time) && /\d/.test(s) ? { time, label: s } : null;
}

/* ───────── Model ───────── */

function inferType(col: DatatableSpec['columns'][number], values: (Cell | undefined)[]): ColumnType {
  if (col.type) return col.type;
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (!present.length) return 'text';
  if (present.every((v) => toNumber(v as Cell) !== null)) {
    const nums = present.map((v) => toNumber(v as Cell) as number);
    if (nums.every(isYear) && YEAR_LABEL.test(`${col.label} ${col.key}`)) return 'date';
    return col.prefix ? 'currency' : 'number';
  }
  return 'text';
}

/** Normalise text for the filter: lower case, no accents, no Markdown punctuation. */
export function searchText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_`~\\]/g, '')
    .toLowerCase();
}

/** Display text of a cell (text cells keep their Markdown; the renderer formats it). */
export function formatValue(value: Cell, col: TableColumn): string {
  if (value === null || value === '') return '–';
  if (col.type === 'date') return parseDate(value)?.label ?? String(value);
  if (!col.numeric || typeof value !== 'number') return String(value);
  if (col.yearLike) return String(value);
  const unit = col.type === 'percent' ? (col.unit ?? '%') : col.unit;
  return formatFull(value, { valuePrefix: col.prefix, unit, decimals: col.decimals });
}

export function buildTable(spec: DatatableSpec): TableModel {
  const columns: TableColumn[] = spec.columns.map((c) => {
    const raw = spec.rows.map((r) => r[c.key]);
    const type = inferType(c, raw);
    const numeric = NUMERIC_TYPES.has(type);
    const nums = numeric ? raw.map((v) => toNumber(v ?? null)).filter((v): v is number => v !== null) : [];
    const small = nums.length > 0 && nums.every((v) => Math.abs(v) < 1);
    let decimals = c.decimals ?? Math.min(small ? 3 : 2, Math.max(0, ...nums.map(fractionDigits)));
    // Money with cents shows both digits ("€9.50", not "€9.5").
    if (type === 'currency' && c.decimals === undefined && decimals === 1 && !isMagnitudeUnit(c.unit)) decimals = 2;
    return {
      key: c.key,
      label: c.label,
      type,
      numeric,
      decimals,
      prefix: c.prefix,
      unit: c.unit,
      yearLike: type === 'number' && nums.length > 0 && nums.every(isYear) && YEAR_LABEL.test(`${c.label} ${c.key}`),
      bar: !!c.bar && numeric && nums.length > 0,
      min: Math.min(0, ...nums),
      max: Math.max(0, ...nums),
    };
  });
  const rows: TableRow[] = spec.rows.map((r, index) => {
    const cells = columns.map((col): Cell => {
      const v = r[col.key];
      if (v === undefined || v === null || v === '') return null;
      if (col.numeric) return toNumber(v) ?? String(v);
      return v;
    });
    const text = cells.map((v, i) => formatValue(v, columns[i]));
    const search = searchText(text.join(' \u0001 '));
    return { index, cells, text, search };
  });
  return { columns, rows };
}

/* ───────── Sorting & filtering ───────── */

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** First click sorts numbers high-to-low and text A-to-Z. */
export const defaultDir = (col: TableColumn): SortDir => (col.numeric ? 'desc' : 'asc');

export function initialSort(spec: DatatableSpec, columns: TableColumn[]): SortState | null {
  if (!spec.sortBy) return null;
  const col = columns.findIndex((c) => c.key === spec.sortBy);
  if (col === -1) return null;
  return { col, dir: spec.sortDir ?? defaultDir(columns[col]) };
}

/** Plain text for sorting text cells (drops Markdown links, emphasis and citations). */
const plain = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '')
    .replace(/[*_`~\\]/g, '')
    .trim();

type Key = { kind: 0; n: number } | { kind: 1; s: string } | null;

function sortKey(v: Cell, col: TableColumn): Key {
  if (v === null) return null;
  if (col.numeric) return typeof v === 'number' ? { kind: 0, n: v } : { kind: 1, s: plain(v) };
  if (col.type === 'date') {
    const d = parseDate(v);
    return d ? { kind: 0, n: d.time } : { kind: 1, s: plain(String(v)) };
  }
  return { kind: 1, s: plain(String(v)) };
}

/** Stable sort; empty cells always last, numbers before stray text in numeric columns. */
export function sortRows(rows: TableRow[], sort: SortState, columns: TableColumn[]): TableRow[] {
  const col = columns[sort.col];
  if (!col) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const keyed = rows.map((row) => ({ row, key: sortKey(row.cells[sort.col], col) }));
  keyed.sort((a, b) => {
    if (!a.key || !b.key) return a.key === b.key ? a.row.index - b.row.index : a.key ? -1 : 1;
    if (a.key.kind !== b.key.kind) return a.key.kind - b.key.kind;
    const d = a.key.kind === 0 ? a.key.n - (b.key as { n: number }).n : collator.compare(a.key.s, (b.key as { s: string }).s);
    return d === 0 ? a.row.index - b.row.index : d * sign;
  });
  return keyed.map((k) => k.row);
}

/**
 * Rows with a cell containing the query (accent- and case-insensitive). When no row has
 * the whole phrase, rows containing every word of it, in any cells, match instead.
 */
export function filterRows(rows: TableRow[], query: string): TableRow[] {
  const q = searchText(query).trim().replace(/\s+/g, ' ');
  if (!q) return rows;
  const phrase = rows.filter((r) => r.search.includes(q));
  if (phrase.length || !q.includes(' ')) return phrase;
  const words = q.split(' ');
  return rows.filter((r) => words.every((w) => r.search.includes(w)));
}

/** How the current order reads, e.g. "Revenue, high to low". */
export function describeSort(sort: SortState, columns: TableColumn[]): string {
  const col = columns[sort.col];
  if (!col) return '';
  const asc = sort.dir === 'asc';
  const how = col.numeric ? (asc ? 'low to high' : 'high to low') : col.type === 'date' ? (asc ? 'oldest first' : 'newest first') : asc ? 'A to Z' : 'Z to A';
  return `${col.label}, ${how}`;
}

/* ───────── CSV & bars ───────── */

/** The words of a cell: its links, emphasis and escapes mean nothing to a spreadsheet. */
const words = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/\\([\\`*_[\]$~&<>#|])/g, '$1');

const csvCell = (v: Cell) => (typeof v === 'number' ? csvNumber(v) : csvText(v && words(v)));

/** CSV with raw numbers (no prefixes or units) in the given row order. */
export function tableToCsv(model: TableModel, rows: TableRow[] = model.rows): string {
  const head = model.columns.map((c) => csvCell(c.label));
  return [head, ...rows.map((r) => r.cells.map(csvCell))].map((r) => r.join(',')).join('\n');
}

/** Inline bar position as percentages of the track (negatives grow left from zero). */
export function barGeometry(v: number, col: TableColumn): { left: number; width: number; zero: number; negative: boolean } {
  const range = col.max - col.min || 1;
  const zero = ((0 - col.min) / range) * 100;
  const width = (Math.abs(v) / range) * 100;
  return v < 0 ? { left: zero - width, width, zero, negative: true } : { left: zero, width, zero, negative: false };
}

/**
 * Rough width of a formatted value in `ch` (the width of a digit), so a column's bars can
 * share one right edge whatever the length of each row's number.
 */
export function numWidthCh(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (/[0-9$€£¥+−±]/.test(ch)) w += 1;
    else if (/[.,:;'’\s]/.test(ch)) w += 0.5;
    else if (ch === '-') w += 0.7;
    else if (/[%MWmw@]/.test(ch)) w += 1.5;
    else if (/[A-Z]/.test(ch)) w += 1.15;
    else w += 0.92;
  }
  return Math.ceil(w * 10) / 10;
}
