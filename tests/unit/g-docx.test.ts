import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { DocxError, docxToMarkdown } from '@/features/data/convert/docx';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const run = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (body: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${body}</w:p>`;
const styled = (style: string, text: string) => para(run(text), `<w:pStyle w:val="${style}"/>`);
const listItem = (text: string, numId: number, level = 0) => para(run(text), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`);
const cell = (text: string, pr = '') => `<w:tc>${pr ? `<w:tcPr>${pr}</w:tcPr>` : ''}${para(run(text))}</w:tc>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
  <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="Kop3"><w:name w:val="Kop 3"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
    <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/report" TargetMode="External"/>
  <Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>
</Relationships>`;

function makeDocx(body: string, extra: Record<string, string> = {}): Uint8Array {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
    'word/numbering.xml': strToU8(NUMBERING),
    'word/_rels/document.xml.rels': strToU8(RELS),
  };
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v);
  return zipSync(files);
}

describe('docxToMarkdown', () => {
  it('converts title, headings, formatting, lists, quotes, links and tables', () => {
    const body = [
      styled('Title', 'Battery Report'),
      styled('Subtitle', 'What changed in 2026'),
      styled('Heading1', 'Overview'),
      para(run('Costs are ') + run('falling', '<w:b/>') + run(' and ') + run('fast', '<w:i/>') + run(', see ') + `<w:hyperlink r:id="rId9">${run('the report')}</w:hyperlink>` + run('.')),
      para(run('Not bold', '<w:b w:val="0"/>') + run(' / ') + run('gone', '<w:strike/>')),
      styled('Heading2', 'Details'),
      listItem('First point', 1),
      listItem('Nested point', 1, 1),
      listItem('Second point', 1),
      listItem('Step one', 2),
      listItem('Step two', 2),
      styled('Quote', 'A quoted line'),
      styled('Kop3', 'Localised heading'),
      `<w:tbl><w:tr>${cell('Name')}${cell('Cost')}</w:tr><w:tr>${cell('A|B')}${cell('$5')}</w:tr><w:tr>${cell('Merged', '<w:gridSpan w:val="2"/>')}</w:tr></w:tbl>`,
      para(`<w:hyperlink r:id="rId10">${run('bad link')}</w:hyperlink>`),
      para(run('Line one') + '<w:r><w:br/></w:r>' + run('Line two')),
      para(''),
    ].join('');
    const out = docxToMarkdown(makeDocx(body));
    expect(out.title).toBe('Battery Report');
    expect(out.subtitle).toBe('What changed in 2026');
    expect(out.content).toBe(
      [
        '# Overview',
        'Costs are **falling** and *fast*, see [the report](https://example.com/report).',
        'Not bold / ~~gone~~',
        '## Details',
        '- First point\n  - Nested point\n- Second point',
        '1. Step one\n1. Step two',
        '> A quoted line',
        '### Localised heading',
        '| Name | Cost |\n| --- | --- |\n| A\\|B | \\$5 |\n| Merged |  |',
        'bad link',
        'Line one\\\nLine two',
      ].join('\n\n'),
    );
  });

  it('uses the first Heading 1 as the title when there is no Title style, and removes it', () => {
    const out = docxToMarkdown(makeDocx(styled('Heading1', 'Plan') + para(run('Body text'))));
    expect(out.title).toBe('Plan');
    expect(out.content).toBe('Body text');
  });

  it('uses the document properties title, ignoring generic ones', () => {
    const core = (t: string) =>
      `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${t}</dc:title></cp:coreProperties>`;
    expect(docxToMarkdown(makeDocx(para(run('Body')), { 'docProps/core.xml': core('Field Notes') })).title).toBe('Field Notes');
    expect(docxToMarkdown(makeDocx(para(run('Body')), { 'docProps/core.xml': core('Document1') })).title).toBeUndefined();
  });

  it('escapes Markdown in Word text', () => {
    const out = docxToMarkdown(makeDocx(para(run('# not a heading *really*'))));
    expect(out.content).toBe('\\# not a heading \\*really\\*');
  });

  it('throws a friendly error for files that are not Word documents', () => {
    expect(() => docxToMarkdown(new Uint8Array([1, 2, 3, 4]))).toThrow(DocxError);
    expect(() => docxToMarkdown(zipSync({ 'hello.txt': strToU8('hi') }))).toThrow(/doesn’t look like a Word document/);
  });
});
