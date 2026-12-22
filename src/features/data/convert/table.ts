/**
 * Tables from other files. A short one in a text becomes a Markdown table. A long one, or a sheet of
 * data, becomes a data table block, which the reader can sort, filter and save as CSV. Pure functions.
 */
import type { DatatableSpec } from '@/doc/spec';
import { LOCALE } from '@/lib/utils';
import { escapeText, gfmTable, plainTitle, type Align } from './gfm';

/** Cell text is inline Markdown. */
export type Cell = string | number | null;
type Column = DatatableSpec['columns'][number];

/** With more rows than this, sorting and filtering are worth more than plain Markdown. */
const LONG_TABLE = 50;
/** What one document can hold and still open at once on a phone. */
const MAX_ROWS = 5000;
const MAX_CELLS = 100_000;
const MAX_COLUMNS = 60;

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const PLAIN = new RegExp(`^[-−+]?${NUMBER}$`);
const PERCENT = new RegExp(`^[-−+]?${NUMBER}\\s?%$`);
const MONEY = new RegExp(`^[-−+]?([$€£¥])\\s?${NUMBER}$`);
const ISO_DATE = /^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/;
/** Labels of columns whose digits are names, not amounts: they keep the way they are written. */
const NAMING = /(?:^|[\s_-])(?:id|no\.?|nr|code|ref|reference|sku|phone|tel|telephone|mobile|zip|postcode|account|isbn|ean|upc|barcode)$|\bnumber$/i;

/** What people write where there is nothing. */
const BLANK = /^(?:[-–—]|n\/?a|null)$/i;

/** A cell as it was written, without the escapes Markdown needs. */
const written = (v: Cell) => String(v ?? '').trim().replace(/\\(?=[$~*_])/g, '');

const decimalsOf = (v: string) => /\.(\d+)/.exec(v)?.[1].length ?? 0;

/** How a column of cells should be shown. Anything that could lose something (leading zeros, IDs, years) stays text. */
export function columnType(label: string, values: Cell[]): Omit<Column, 'key' | 'label'> {
  const texts = values.map(written).filter((t) => t && !BLANK.test(t));
  if (!texts.length) return { type: 'text' };
  const all = (re: RegExp) => texts.every((t) => re.test(t));
  const decimals = Math.min(6, Math.max(...texts.map(decimalsOf)));
  // (Up to two decimals the table works out by itself.)
  const exact = decimals > 2 ? { decimals } : {};
  if (all(ISO_DATE)) return { type: 'date' };
  if (all(PERCENT)) return { type: 'percent', ...exact };
  const symbols = new Set(texts.map((t) => MONEY.exec(t)?.[1]));
  if (symbols.size === 1 && !symbols.has(undefined)) return { type: 'currency', prefix: [...symbols][0], ...exact };
  if (!all(PLAIN)) return { type: 'text' };
  const digits = texts.map((t) => t.replace(/^[-−+]/, ''));
  const names =
    NAMING.test(label.trim()) ||
    digits.some((t) => /^0\d/.test(t) || t.replace(/[,.]/g, '').length > 15) ||
    // Years, and numbers of one length such as 10234, 10235 …, which are nearly always references.
    digits.every((t) => /^(?:1[5-9]|20)\d\d$/.test(t)) ||
    (digits.length > 4 && digits.every((t) => /^\d{5,}$/.test(t) && t.length === digits[0].length) && new Set(digits).size === digits.length);
  return names ? { type: 'text' } : { type: 'number', ...exact };
}

const isEmpty = (v: Cell | undefined) => v === undefined || v === null || (typeof v === 'string' && !v.trim());

/** A data table block. The first row holds the column names, unless it is all numbers. */
export function dataTable(rows: Cell[][], opts: { title?: string; types?: (Omit<Column, 'key' | 'label'> | undefined)[] } = {}): string {
  const filled = rows.filter((r) => r.some((c) => !isEmpty(c)));
  if (!filled.length) return '';
  const hasHead = filled.length > 1 && filled[0].some((c) => !isEmpty(c) && !PLAIN.test(written(c)));
  const body = hasHead ? filled.slice(1) : filled;
  const width = Math.max(...filled.map((r) => r.length));
  const used = Array.from({ length: width }, (_, i) => i).filter((i) => filled.some((r) => !isEmpty(r[i])));
  const kept = used.slice(0, MAX_COLUMNS);
  const shown = body.slice(0, Math.min(MAX_ROWS, Math.floor(MAX_CELLS / kept.length)));

  const columns = kept.map((i, n): Column => {
    const label = (hasHead && plainTitle(String(filled[0][i] ?? ''))) || `Column ${n + 1}`;
    return { key: `c${n + 1}`, label, ...(opts.types?.[i] ?? columnType(label, body.map((r) => r[i] ?? null))) };
  });
  const lines = shown.map((r) => {
    const row: Record<string, Cell> = {};
    kept.forEach((i, n) => {
      const v = r[i];
      if (isEmpty(v)) return;
      if (typeof v !== 'string') row[columns[n].key] = v;
      else row[columns[n].key] = columns[n].type === 'text' ? v.replace(/\s*\\?\n\s*/g, ' ').trim() : written(v);
    });
    return `    ${JSON.stringify(row)}`;
  });
  const parts = [
    ...(opts.title ? [['title', JSON.stringify(opts.title)]] : []),
    ['columns', `[\n${columns.map((c) => `    ${JSON.stringify(c)}`).join(',\n')}\n  ]`],
    ['rows', `[\n${lines.join(',\n')}\n  ]`],
  ];
  const block = `\`\`\`datatable\n{\n${parts.map(([key, value]) => `  ${JSON.stringify(key)}: ${value}`).join(',\n')}\n}\n\`\`\``;

  const num = (n: number) => n.toLocaleString(LOCALE);
  const left = [
    shown.length < body.length && `the first ${num(shown.length)} of ${num(body.length)} rows`,
    kept.length < used.length && `the first ${num(kept.length)} of ${num(used.length)} columns`,
  ].filter(Boolean);
  return left.length ? `${block}\n\n> [!NOTE]\n> The file was too big to bring in whole. This table has ${left.join(' and ')}.` : block;
}

/** A table inside a text file. Cells are inline Markdown; the first row is the header. */
export function tableMarkdown(rows: string[][], align?: Align[]): string {
  return rows.length > LONG_TABLE ? dataTable(rows) : gfmTable(rows, align);
}

/* ───────────── CSV ───────────── */

const SEPARATORS = [',', ';', '\t', '|'];

/** The separator that splits the first lines most often into the same number of cells. */
function separatorOf(text: string): string {
  const sample = text.slice(0, 20_000);
  let best = ',';
  let score = 0;
  for (const sep of SEPARATORS) {
    const widths = parseDelimited(sample, sep).slice(0, 20).map((r) => r.length);
    if (widths.length > 2) widths.pop(); // the sample may end in the middle of a row
    const wide = widths.filter((w) => w > 1);
    const same = wide.filter((w) => w === wide[0]).length;
    const s = wide.length ? (same / widths.length) * Math.min(wide[0], 10) : 0;
    if (s > score) {
      best = sep;
      score = s;
    }
  }
  return best;
}

/** Rows of a CSV or TSV file: quoted cells may hold separators, line breaks and doubled quotes. */
export function parseDelimited(text: string, separator?: string): string[][] {
  let src = text.replace(/\r\n?/g, '\n');
  // Excel writes the separator in a first line of its own in some countries.
  const told = /^sep=(.)\n/i.exec(src);
  if (told) src = src.slice(told[0].length);
  const sep = separator ?? told?.[1] ?? separatorOf(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at <= src.length) {
    let cell: string;
    if (src[at] === '"') {
      let end = at + 1;
      for (;;) {
        end = src.indexOf('"', end);
        if (end === -1) end = src.length;
        else if (src[end + 1] === '"') {
          end += 2;
          continue;
        }
        break;
      }
      cell = src.slice(at + 1, end).replace(/""/g, '"');
      at = end + 1;
      // Anything between the closing quote and the separator belongs to the cell, too.
      const rest = at;
      while (at < src.length && src[at] !== sep && src[at] !== '\n') at++;
      cell += src.slice(rest, at);
    } else {
      const from = at;
      while (at < src.length && src[at] !== sep && src[at] !== '\n') at++;
      cell = src.slice(from, at);
    }
    row.push(cell.trim());
    if (at >= src.length || src[at] === '\n') {
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    }
    at++;
  }
  return rows;
}

/** A CSV or TSV file as one data table. */
export function csvToMarkdown(text: string): { content: string } {
  return { content: dataTable(parseDelimited(text.replace(/^\uFEFF/, '')).map((r) => r.map(escapeText))) };
}
