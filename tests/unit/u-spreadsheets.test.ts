/** Spreadsheets and long tables from other files become data tables, without losing anything on the way. */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { buildTable, tableToCsv } from '@/doc/charts/datatable';
import { parseBlock, scanFencedBlocks, type DatatableSpec } from '@/doc/spec';
import { columnType, csvToMarkdown, dataTable, parseDelimited, tableMarkdown } from '@/features/data/convert/table';
import { XlsxError, xlsxToMarkdown } from '@/features/data/convert/xlsx';
import { htmlToMarkdown } from '@/features/data/convert/html';
import { detectKind } from '@/features/data/fileKinds';
import { importFiles } from '@/features/data/importFiles';
import { setTablesAside, tablesAsCsv } from '@/ai/features/shared/tables';
import { plainText } from '@/ai/features/shared/text';
import { ROOT_ID } from '@/types';

const specs = (markdown: string): DatatableSpec[] =>
  scanFencedBlocks(markdown)
    .filter((b) => b.lang === 'datatable')
    .map((b) => {
      const r = parseBlock('datatable', b.body);
      if (!r.ok) throw new Error(r.error);
      return r.spec;
    });
const shown = (spec: DatatableSpec) => buildTable(spec).rows.map((r) => r.text);

describe('CSV', () => {
  it('reads quotes, line breaks in cells, doubled quotes and the usual separators', () => {
    expect(parseDelimited('a,b\r\n"x, y","say ""hi""\nthere"\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
    expect(parseDelimited('name;price\nTea;1,20\nCoffee;2,40')).toEqual([
      ['name', 'price'],
      ['Tea', '1,20'],
      ['Coffee', '2,40'],
    ]);
    expect(parseDelimited('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseDelimited('sep=;\na;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseDelimited('"unclosed, cell')).toEqual([['unclosed, cell']]);
    expect(parseDelimited('')).toEqual([]);
  });

  it('becomes a sortable table whose values read the way they were written', () => {
    const [spec] = specs(csvToMarkdown('Order ID,Postcode,Founded,Price,Share,Rate,When,Note\n10234,01234,1998,£1200.50,12.5%,1.23456,2026-03-15,*new* $5\n10235,98765,2009,£80,3%,0.5,2026-04-01,n/a').content);
    expect(spec.columns.map((c) => c.type)).toEqual(['text', 'text', 'text', 'currency', 'percent', 'number', 'date', 'text']);
    expect(shown(spec)[0]).toEqual(['10234', '01234', '1998', '£1,200.50', '12.5%', '1.23456', '15 Mar 2026', '\\*new\\* \\$5']);
    // Saved again as CSV, the text is the text of the file.
    expect(tableToCsv(buildTable(spec)).split('\n')[1]).toBe('10234,01234,1998,1200.5,12.5,1.23456,2026-03-15,*new* $5');
  });

  it('knows amounts from references', () => {
    expect(columnType('Population', ['1234567', '98765', '-', '45,000']).type).toBe('number');
    expect(columnType('Invoice number', ['12', '13']).type).toBe('text');
    expect(columnType('Number of staff', ['12', '13']).type).toBe('number');
    expect(columnType('Phone', ['07700900123']).type).toBe('text');
    expect(columnType('Ref', ['10231', '10232']).type).toBe('text');
    expect(columnType('Customer', ['10231', '10232', '10233', '10234', '10235']).type).toBe('text');
    expect(columnType('Card', ['4111111111111111111']).type).toBe('text');
    expect(columnType('Cost', ['$5', '£6']).type).toBe('text');
    expect(columnType('Cost', ['\\$5', '\\$6.25'])).toEqual({ type: 'currency', prefix: '$' });
    expect(columnType('Empty', [null, ''])).toEqual({ type: 'text' });
  });

  it('names unnamed columns, drops empty ones and says when rows were left out', () => {
    const [spec] = specs(dataTable([['Name', '', ''], ['A', '', '1'], ['B', '', '2']]));
    expect(spec.columns.map((c) => c.label)).toEqual(['Name', 'Column 2']);
    const [numbers] = specs(dataTable([['1', '2'], ['3', '4']]));
    expect(numbers.columns.map((c) => c.label)).toEqual(['Column 1', 'Column 2']);
    expect(numbers.rows).toHaveLength(2);

    const big = dataTable([['n'], ...Array.from({ length: 7000 }, (_, i) => [`row ${i}`])]);
    expect(specs(big)[0].rows).toHaveLength(5000);
    expect(big).toContain('This table has the first 5,000 of 7,000 rows.');
  });
});

describe('long tables in other files', () => {
  const row = (i: number) => [`Item ${i}`, String(i * 3)];
  it('stay Markdown when short and become data tables when long', () => {
    expect(tableMarkdown([['A', 'B'], row(1)])).toBe('| A | B |\n| --- | --- |\n| Item 1 | 3 |');
    const long = tableMarkdown([['A', 'B'], ...Array.from({ length: 60 }, (_, i) => row(i))]);
    expect(specs(long)[0].rows[2]).toEqual({ c1: 'Item 2', c2: '6' });
    const html = `<h1>Stock</h1><p>All of it.</p><table><tr><th>Item</th><th>Count</th></tr>${Array.from({ length: 3000 }, (_, i) => `<tr><td>Item ${i}</td><td>${i}</td></tr>`).join('')}</table>`;
    const doc = htmlToMarkdown(html);
    expect(doc.title).toBe('Stock');
    expect(specs(doc.content)[0].rows).toHaveLength(3000);
  });
});

/* ───────── Excel ───────── */

const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function workbook(parts: { sheets: { name: string; xml: string; state?: string }[]; strings?: string; styles?: string; pr?: string }): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': xml('<Types/>'),
    'xl/workbook.xml': xml(
      `<workbook ${NS}>${parts.pr ?? ''}<sheets>${parts.sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 7}"/>`).join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': xml(`<Relationships>${parts.sheets.map((_, i) => `<Relationship Id="rId${i + 7}" Type="x" Target="worksheets/data${i + 1}.xml"/>`).join('')}</Relationships>`),
    'xl/sharedStrings.xml': xml(`<sst ${NS}>${parts.strings ?? ''}</sst>`),
    'xl/styles.xml': xml(`<styleSheet ${NS}>${parts.styles ?? ''}</styleSheet>`),
  };
  parts.sheets.forEach((s, i) => (files[`xl/worksheets/data${i + 1}.xml`] = xml(`<worksheet ${NS}><sheetData>${s.xml}</sheetData></worksheet>`)));
  return zipSync(files);
}

const STYLES = `<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="[$£-809]#,##0.00"/></numFmts>
<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"><alignment horizontal="left"/></xf><xf numFmtId="165"/><xf numFmtId="10"/><xf numFmtId="14"/></cellXfs>`;

describe('Excel', () => {
  it('reads text, numbers, dates, money, percentages and gaps', () => {
    const bytes = workbook({
      strings: '<si><t>Product</t></si><si><t>Sold on</t></si><si><t>Price</t></si><si><t>Margin</t></si><si><r><t>Tea </t></r><r><rPr><b/></rPr><t>&amp; milk</t></r></si><si><t xml:space="preserve">Coffee_x000D_</t></si>',
      styles: STYLES,
      sheets: [
        {
          name: 'Sales',
          xml: `<row r="1"><c r="A1" t="inlineStr"><is><t>Sales report</t></is></c></row>
<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="C3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c><c r="F3" t="str"><f>"In"&amp;" stock"</f><v>In stock</v></c></row>
<row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4" s="1"><v>46096</v></c><c r="C4" s="2"><v>1250.5</v></c><c r="D4" s="3"><v>0.125</v></c><c r="F4" t="b"><v>1</v></c></row>
<row r="5"><c r="A5" t="s"><v>5</v></c><c r="B5" s="4"><v>46097</v></c><c r="C5" s="2"><v>0.30000000000000004</v></c><c r="D5" s="3"/><c r="F5" t="b"><v>0</v></c></row>`,
        },
      ],
    });
    const { content } = xlsxToMarkdown(bytes);
    expect(content.startsWith('Sales report\n\n```datatable')).toBe(true);
    const [spec] = specs(content);
    expect(spec.columns.map((c) => c.label)).toEqual(['Product', 'Sold on', 'Price', 'Margin', 'In stock']);
    expect(shown(spec)).toEqual([
      ['Tea & milk', '15 Mar 2026', '£1,250.50', '12.5%', 'Yes'],
      ['Coffee', '16 Mar 2026', '£0.30', '–', 'No'],
    ]);
  });

  it('gives each sheet a heading, leaves hidden ones out and says so', () => {
    const table = (a: string) => `<row><c t="inlineStr"><is><t>Name</t></is></c><c t="inlineStr"><is><t>Size</t></is></c></row><row><c t="inlineStr"><is><t>${a}</t></is></c><c><v>4</v></c></row>`;
    const { content } = xlsxToMarkdown(workbook({ sheets: [{ name: 'North &amp; east', xml: table('A') }, { name: 'South', xml: table('B') }, { name: 'Lists', xml: table('C'), state: 'hidden' }] }));
    expect(content.match(/^## .*$/gm)).toEqual(['## North & east', '## South']);
    expect(specs(content)).toHaveLength(2);
    expect(content).toContain('One hidden sheet was left out.');
  });

  it('shows long times as hours, and says so when a formula has no result', () => {
    const { content } = xlsxToMarkdown(
      workbook({
        styles: '<numFmts><numFmt numFmtId="170" formatCode="[h]:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/></cellXfs>',
        sheets: [{ name: 'S', xml: '<row><c t="inlineStr"><is><t>Hours</t></is></c><c t="inlineStr"><is><t>Total</t></is></c></row><row><c s="1"><v>1.5625</v></c><c><f>SUM(A2)</f><v></v></c></row><row><c s="1"><v>0.34375</v></c><c><v>0</v></c></row>' }],
      }),
    );
    expect(shown(specs(content)[0])).toEqual([
      ['37:30', '–'],
      ['8:15', '0'],
    ]);
    expect(content).toContain('One formula had no saved result, so its cell is empty.');
  });

  it('counts days from 1904 where the workbook does', () => {
    const { content } = xlsxToMarkdown(
      workbook({ pr: '<workbookPr date1904="1"/>', styles: STYLES, sheets: [{ name: 'S', xml: '<row><c t="inlineStr"><is><t>Day</t></is></c></row><row><c s="1"><v>44634</v></c></row>' }] }),
    );
    expect(shown(specs(content)[0])).toEqual([['15 Mar 2026']]);
  });

  it('explains files it can’t open', () => {
    expect(() => xlsxToMarkdown(strToU8('not a zip'))).toThrow(XlsxError);
    expect(() => xlsxToMarkdown(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/can’t be opened/);
  });

  it('imports through the same door as every other file', async () => {
    expect(detectKind({ name: 'Budget.XLSX' })).toEqual({ kind: 'xlsx' });
    expect(detectKind({ name: 'old.xls' })).toMatchObject({ kind: 'unsupported', reason: expect.stringContaining('.xlsx') });
    const { created, skipped } = await importFiles([new File(['City,People\nLeeds,800000\nYork,200000'], 'city-sizes.csv'), new File([new Uint8Array([1, 2, 3])], 'broken.xlsx')], ROOT_ID);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ title: 'city sizes', emoji: '📊', kind: 'imported' });
    expect(skipped).toEqual([{ name: 'broken.xlsx', reason: expect.stringContaining('can’t be opened') }]);
  });
});

/* ───────── What Claude is sent ───────── */

describe('long tables in prompts', () => {
  const big = (n: number) => dataTable([['Name', 'Amount'], ...Array.from({ length: n }, (_, i) => [`Item ${i}`, String(i)])], { title: 'Stock' });
  const doc = (n: number) => `Intro.\n\n${big(n)}\n\n## After\n\nMore text.\n`;

  it('are read as CSV, with a limit Claude is told about', () => {
    expect(tablesAsCsv(doc(20))).toBe(doc(20));
    const csv = tablesAsCsv(doc(200));
    expect(csv).toContain('[Stock: a table of 200 rows]\n```csv\nName,Amount\nItem 0,0');
    expect(csv).toContain('Item 199,199\n```\n\n## After');
    expect(csv.length).toBeLessThan(doc(200).length * 0.6);
    const cut = tablesAsCsv(`${doc(5000)}\n${big(5000)}\n${big(5000)}`);
    expect(cut.length).toBeLessThan(160_000);
    expect(cut).toMatch(/a table of 5,000 rows, of which only the first [\d,]+ are given here/);
  });

  it('are set aside in edits and put back exactly', () => {
    const { text, count, restore } = setTablesAside(doc(300));
    expect(count).toBe(1);
    expect(text).toContain('<long-table n="1" title="Stock" rows="300" columns="Name, Amount" />');
    expect(text.length).toBeLessThan(300);
    expect(restore(text)).toBe(doc(300));
    expect(restore('Shorter.\n\n<long-table n="1" rows="300" />\n')).toBe(`Shorter.\n\n${big(300)}\n`);
    expect(setTablesAside(doc(20)).count).toBe(0);
  });

  it('still tell Claude what a document is about', () => {
    expect(plainText(doc(3))).toBe('Intro. Stock; Name, Amount; Item 0, 0; Item 1, 1; Item 2, 2. After More text.');
  });
});
