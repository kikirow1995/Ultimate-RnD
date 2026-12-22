/**
 * Long data tables in prompts. An imported spreadsheet can hold thousands of rows, which would cost more
 * to send than they are worth and could never be written back in one answer.
 */
import { buildTable, tableToCsv } from '@/doc/charts/datatable';
import { parseBlock, scanFencedBlocks, type DatatableSpec, type FencedBlock } from '@/doc/spec';
import { LOCALE } from '@/lib/utils';

/** Tables with fewer rows go along as they are. */
const LONG = 80;
/** About 50,000 tokens of CSV: enough to look things up in, for a few pence. */
const MAX_CHARS = 150_000;

const num = (n: number) => n.toLocaleString(LOCALE);

interface LongTable {
  block: FencedBlock;
  spec: DatatableSpec;
}

function longTables(markdown: string): LongTable[] {
  return scanFencedBlocks(markdown).flatMap((block) => {
    if (block.lang !== 'datatable' || block.unterminated || block.body.length < LONG * 10) return [];
    const parsed = parseBlock('datatable', block.body);
    return parsed.ok && parsed.spec.rows.length > LONG ? [{ block, spec: parsed.spec }] : [];
  });
}

/** Replace the tables from the last to the first, so the offsets of the others still hold. */
function swap(markdown: string, tables: LongTable[], write: (t: LongTable, i: number) => string): string {
  let out = markdown;
  for (let i = tables.length - 1; i >= 0; i--) {
    const { start, end } = tables[i].block;
    out = `${out.slice(0, start)}${write(tables[i], i)}\n${out.slice(end)}`;
  }
  return out;
}

/** For reading: long tables as CSV (about half the size of the block), cut where it gets too long. */
export function tablesAsCsv(markdown: string): string {
  const tables = longTables(markdown);
  if (!tables.length) return markdown;
  const room = Math.floor(MAX_CHARS / tables.length);
  return swap(markdown, tables, ({ spec }) => {
    const lines = tableToCsv(buildTable(spec)).split('\n');
    let used = 0;
    let shown = 0;
    while (shown < lines.length && used + lines[shown].length < room) used += lines[shown++].length + 1;
    const all = shown === lines.length;
    const about = `${spec.title ? `${spec.title}: ` : ''}a table of ${num(spec.rows.length)} rows${all ? '' : `, of which only the first ${num(Math.max(0, shown - 1))} are given here (say so if the answer may be in the others)`}`;
    return `[${about}]\n\`\`\`csv\n${lines.slice(0, shown).join('\n')}\n\`\`\``;
  });
}

const STAND_IN = /^[ \t]*<long-table n="(\d+)"[^>]*\/>[ \t]*$/gm;

export const LONG_TABLE_RULE =
  'A line such as <long-table n="1" … /> stands for a long data table that the app keeps. Send the line back unchanged where the table belongs, and leave it out only if the request asks for the table to go. You can’t change what is in it.';

/** For rewriting: a one-line stand-in for each long table, and the way to put the tables back. */
export function setTablesAside(markdown: string): { text: string; count: number; restore: (edited: string) => string } {
  const tables = longTables(markdown);
  const originals = tables.map(({ block }) => markdown.slice(block.start, block.end).trimEnd());
  const text = swap(markdown, tables, ({ spec }, i) => {
    const attrs = [spec.title && `title=${JSON.stringify(spec.title)}`, `rows="${spec.rows.length}"`, `columns=${JSON.stringify(spec.columns.map((c) => c.label).join(', '))}`];
    return `<long-table n="${i + 1}" ${attrs.filter(Boolean).join(' ').replace(/[<>]/g, '')} />`;
  });
  return { text, count: tables.length, restore: (edited) => (tables.length ? edited.replace(STAND_IN, (_, n: string) => originals[Number(n) - 1] ?? '') : edited) };
}

/** What a data table is about, in a line or two: its title, its columns and its first rows. */
export function tableGist(body: string, max = 400): string {
  const parsed = parseBlock('datatable', body);
  if (!parsed.ok) return '';
  const { title, columns, rows } = parsed.spec;
  const cells = (row: DatatableSpec['rows'][number]) => columns.map((c) => row[c.key] ?? '').join(', ');
  const parts = [title, columns.map((c) => c.label).join(', '), ...rows.slice(0, 5).map(cells)].filter(Boolean);
  return `${parts.join('; ').slice(0, max)}. `;
}
