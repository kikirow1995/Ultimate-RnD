import { describe, expect, it } from 'vitest';
import type { DatatableSpec } from '@/doc/spec';
import { parseBlock } from '@/doc/spec';
import {
  barGeometry,
  buildTable,
  describeSort,
  filterRows,
  formatValue,
  initialSort,
  numWidthCh,
  parseDate,
  sortRows,
  tableToCsv,
  toNumber,
} from '@/doc/charts/datatable';
import { csvText } from '@/doc/charts/format';

const spec = (s: unknown): DatatableSpec => {
  const res = parseBlock('datatable', JSON.stringify(s));
  if (!res.ok) throw new Error(res.error);
  return res.spec;
};

const STEEL = spec({
  title: 'Producers',
  columns: [
    { key: 'country', label: 'Country' },
    { key: 'output', label: 'Output', type: 'number', unit: 'Mt', bar: true },
    { key: 'share', label: 'Share', type: 'percent' },
    { key: 'change', label: 'Change', type: 'percent', bar: true },
    { key: 'capex', label: 'Investment', type: 'currency', prefix: '$', unit: 'bn' },
    { key: 'since', label: 'First plant', type: 'date' },
  ],
  rows: [
    { country: 'China [1]', output: 1005, share: 53.3, change: -1.7, capex: 41.2, since: '1958-05' },
    { country: 'India', output: 149.6, share: 7.9, change: 6.3, capex: '12.5', since: '1907-08-26' },
    { country: 'Japan', output: 84, share: 4.5, change: -3.4, capex: null, since: 'Q3 1901' },
    { country: 'Émirates', output: 3.2, share: 0.2, change: 0, capex: 0.4, since: 'sometime' },
  ],
  sortBy: 'output',
});

describe('datatable model', () => {
  it('formats each column type consistently', () => {
    const m = buildTable(STEEL);
    const byLabel = (label: string) => m.rows.map((r) => r.text[m.columns.findIndex((c) => c.label === label)]);
    // One decimal for the whole column (149.6 needs it), unit after a no-break space.
    expect(byLabel('Output')).toEqual(['1,005.0\u00a0Mt', '149.6\u00a0Mt', '84.0\u00a0Mt', '3.2\u00a0Mt']);
    // Percent values are already percentages.
    expect(byLabel('Share')).toEqual(['53.3%', '7.9%', '4.5%', '0.2%']);
    expect(byLabel('Change')).toEqual(['\u22121.7%', '6.3%', '\u22123.4%', '0.0%']);
    // Currency prefix + tight unit; numeric strings parse; null shows a dash.
    expect(byLabel('Investment')).toEqual(['$41.2bn', '$12.5bn', '–', '$0.4bn']);
    expect(byLabel('First plant')).toEqual(['May 1958', 'Aug 26, 1907', 'Q3 1901', 'sometime']);
    expect(m.columns.map((c) => c.numeric)).toEqual([false, true, true, true, true, false]);
  });

  it('infers types and keeps years ungrouped', () => {
    const m = buildTable(
      spec({
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'founded', label: 'Founded' },
          { key: 'staff', label: 'Staff' },
          { key: 'price', label: 'Price', prefix: '€' },
        ],
        rows: [
          { name: 'A', founded: 1998, staff: 12000, price: 9.5 },
          { name: 'B', founded: 2014, staff: '850', price: 12 },
        ],
      }),
    );
    expect(m.columns.map((c) => c.type)).toEqual(['text', 'date', 'number', 'currency']);
    expect(m.rows[0].text).toEqual(['A', '1998', '12,000', '€9.50']);
    expect(m.rows[1].text).toEqual(['B', '2014', '850', '€12.00']);
  });

  it('sorts with empty cells last and a stable order', () => {
    const m = buildTable(STEEL);
    const sort = initialSort(STEEL, m.columns);
    expect(sort).toEqual({ col: 1, dir: 'desc' });
    const names = (rows: typeof m.rows) => rows.map((r) => r.cells[0]);
    expect(names(sortRows(m.rows, sort!, m.columns))).toEqual(['China [1]', 'India', 'Japan', 'Émirates']);
    expect(names(sortRows(m.rows, { col: 1, dir: 'asc' }, m.columns))).toEqual(['Émirates', 'Japan', 'India', 'China [1]']);
    // Investment: Japan has no value and stays last in both directions.
    expect(names(sortRows(m.rows, { col: 4, dir: 'asc' }, m.columns)).at(-1)).toBe('Japan');
    expect(names(sortRows(m.rows, { col: 4, dir: 'desc' }, m.columns)).at(-1)).toBe('Japan');
    // Dates: real dates by time, text after them.
    expect(names(sortRows(m.rows, { col: 5, dir: 'asc' }, m.columns))).toEqual(['Japan', 'India', 'China [1]', 'Émirates']);
    // Text ignores citations and accents.
    expect(names(sortRows(m.rows, { col: 0, dir: 'asc' }, m.columns))).toEqual(['China [1]', 'Émirates', 'India', 'Japan']);
    expect(describeSort({ col: 1, dir: 'desc' }, m.columns)).toBe('Output, high to low');
    expect(describeSort({ col: 0, dir: 'asc' }, m.columns)).toBe('Country, A to Z');
  });

  it('filters on every word, ignoring case and accents', () => {
    const m = buildTable(STEEL);
    expect(filterRows(m.rows, 'emir').map((r) => r.index)).toEqual([3]);
    expect(filterRows(m.rows, 'INDIA 149').map((r) => r.index)).toEqual([1]);
    expect(filterRows(m.rows, '  ').length).toBe(4);
    expect(filterRows(m.rows, 'nothing here').length).toBe(0);
  });

  it('draws diverging bars from zero', () => {
    const m = buildTable(STEEL);
    const change = m.columns[3];
    expect(change.min).toBe(-3.4);
    expect(change.max).toBe(6.3);
    const neg = barGeometry(-3.4, change);
    expect(neg.negative).toBe(true);
    expect(neg.left).toBeCloseTo(0);
    expect(neg.left + neg.width).toBeCloseTo(neg.zero);
    const pos = barGeometry(6.3, change);
    expect(pos.left).toBeCloseTo(pos.zero);
    expect(pos.left + pos.width).toBeCloseTo(100);
    const output = m.columns[1];
    expect(barGeometry(1005, output)).toMatchObject({ left: 0, width: 100, zero: 0 });
  });

  it('exports CSV with raw numbers and defused formulas', () => {
    const m = buildTable(STEEL);
    const csv = tableToCsv(m).split('\n');
    expect(csv[0]).toBe('Country,Output,Share,Change,Investment,First plant');
    expect(csv[1]).toBe('China [1],1005,53.3,-1.7,41.2,1958-05');
    expect(csv[3]).toBe('Japan,84,4.5,-3.4,,Q3 1901');
    expect(csvText('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvText('-5')).toBe('-5');
    expect(csvText('a, b')).toBe('"a, b"');
  });

  it('parses numbers and dates leniently', () => {
    expect(toNumber('1,250')).toBe(1250);
    expect(toNumber('$3.5')).toBe(3.5);
    expect(toNumber('12%')).toBe(12);
    expect(toNumber('−4')).toBe(-4);
    expect(toNumber('n/a')).toBeNull();
    expect(toNumber('1.2.3')).toBeNull();
    expect(parseDate('2024')?.label).toBe('2024');
    expect(parseDate('2024-03')?.label).toBe('Mar 2024');
    expect(parseDate('2024-03-15')?.label).toBe('Mar 15, 2024');
    expect(parseDate('2024 Q2')?.label).toBe('Q2 2024');
    expect(parseDate(2009)?.label).toBe('2009');
    expect(parseDate('soon')).toBeNull();
    const m = buildTable(STEEL);
    expect(formatValue(null, m.columns[1])).toBe('–');
  });

  it('estimates number widths in digit widths for bar alignment', () => {
    expect(numWidthCh('1234')).toBe(4);
    expect(numWidthCh('69.7\u00a0years')).toBeLessThan('69.7 years'.length);
    expect(numWidthCh('$12.4bn')).toBeGreaterThan(numWidthCh('$8.1bn'));
    expect(numWidthCh('−4%')).toBeGreaterThan(numWidthCh('4%'));
  });
});
