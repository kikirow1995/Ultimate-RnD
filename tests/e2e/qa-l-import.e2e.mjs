/**
 * Library QA: importing files. Markdown, text, HTML, a minimal .docx built here, a PDF converted
 * by (mocked) Claude, several at once into a chosen folder; files dropped onto the library;
 * too-large and unsupported files explained up front; a duplicate name; imported documents open.
 *
 *   node tests/e2e/qa-l-import.e2e.mjs
 */
import { strToU8, zipSync } from 'fflate';
import { Checks, expect, launch } from './harness.mjs';
import { clearDb, devServer, horizontalOverflow, openLab, putDocs, putFolders, sleep } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-import');
const server = await devServer();
const browser = await launch();

function docx(paragraphs) {
  const body = paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('');
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      'word/document.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
      ),
    }),
  );
}
/** A workbook with one sheet: 15 dated invoices, their amounts as pounds, and a formula's saved result. */
function xlsx() {
  const xml = (s) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>${s}`);
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const text = (ref, t) => `<c r="${ref}" t="inlineStr"><is><t>${t}</t></is></c>`;
  const rows = Array.from({ length: 15 }, (_, i) => {
    const r = i + 2;
    const net = 100 * (15 - i);
    return `<row r="${r}">${text(`A${r}`, `Customer ${String.fromCharCode(65 + i)}`)}<c r="B${r}" s="1"><v>${46030 + i}</v></c><c r="C${r}" s="2"><v>${net}</v></c><c r="D${r}" s="2"><f>C${r}*1.2</f><v>${net * 1.2}</v></c></row>`;
  });
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'xl/workbook.xml': xml(`<workbook ${main}><sheets><sheet name="Invoices" sheetId="1" r:id="rId1"/></sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/styles.xml': xml(`<styleSheet ${main}><numFmts count="1"><numFmt numFmtId="164" formatCode="[$£-809]#,##0.00"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`),
      'xl/worksheets/sheet1.xml': xml(`<worksheet ${main}><sheetData><row r="1">${text('A1', 'Customer')}${text('B1', 'Sent')}${text('C1', 'Net')}${text('D1', 'Gross')}</row>${rows.join('')}</sheetData></worksheet>`),
    }),
  );
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

const FILES = [
  { name: 'Garden plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Garden plan\n\nRaised beds and a **pond**.\n\n- Tomatoes\n- Beans\n') },
  { name: 'shopping.txt', mimeType: 'text/plain', buffer: Buffer.from('Milk\nEggs\nBread for the week ahead\n') },
  { name: 'Article.html', mimeType: 'text/html', buffer: Buffer.from('<html><head><title>Saved article</title></head><body><h1>Saved article</h1><p>An interesting <em>web page</em> about tides.</p></body></html>') },
  { name: 'Board minutes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx(['Board minutes', 'We agreed the budget for next year.']) },
  { name: 'Scan.pdf', mimeType: 'application/pdf', buffer: PDF },
  { name: 'Holiday photo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  { name: 'Huge notes.txt', mimeType: 'text/plain', buffer: Buffer.alloc(16 * 1024 * 1024, 97) },
  { name: 'Notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes\n\nA second document called Notes.\n') },
];

for (const [device, theme] of [
  ['desktop', 'dark'],
  ['phone', 'light'],
]) {
  const tag = `${device}-${theme}`;
  const app = await openLab(browser, server.url, { device, theme, seed: false });
  const { page } = app;
  await clearDb(app);
  await putFolders(app, [{ id: 'imp', name: 'Imports', parentId: 'root', color: 'violet' }]);
  await putDocs(app, [{ id: 'n0', title: 'Notes', folderId: 'imp' }]);
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();

  await checks.step(`${tag}: pick eight files: problems are explained before importing`, async () => {
    await page.getByRole('button', { name: 'New', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Import files' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import files' });
    await dialog.waitFor();
    await dialog.locator('input[type="file"]').setInputFiles(FILES);
    await dialog.getByText('Images can’t be imported yet.').waitFor();
    await dialog.getByText(/too big to import \(over 15/).waitFor();
    await dialog.getByLabel('Save to').selectOption('imp');
    const enrich = dialog.getByRole('switch', { name: /title, tag and summarise/ });
    if ((await enrich.getAttribute('aria-checked')) === 'true') await enrich.click();
    const organise = dialog.getByRole('switch', { name: /Organise afterwards/ });
    if ((await organise.getAttribute('aria-checked')) === 'true') await organise.click();
    expect(await dialog.getByRole('button', { name: 'Import 6 files' }).isEnabled(), 'expected 6 importable files');
    const over = await horizontalOverflow(page, '[role="dialog"]');
    expect(over.length === 0, `importer overflows: ${over}`);
    await app.shotTo(`import-pick-${tag}`);
  });

  await checks.step(`${tag}: six documents land in the chosen folder and open`, async () => {
    const dialog = page.getByRole('dialog', { name: /Import/ });
    await dialog.getByRole('button', { name: 'Import 6 files' }).click();
    await page.getByRole('dialog', { name: 'Import finished' }).waitFor({ timeout: 60_000 });
    await sleep(300);
    await app.shotTo(`import-result-${tag}`);
    const docs = await app.db((db) => db.docs.toArray().then((a) => a.filter((d) => d.id !== 'n0').map((d) => ({ title: d.title, folderId: d.folderId, kind: d.kind, len: d.content.length }))));
    expect(docs.length === 6, `imported ${docs.length}: ${JSON.stringify(docs.map((d) => d.title))}`);
    expect(docs.every((d) => d.folderId === 'imp'), 'not all in Imports');
    expect(docs.every((d) => d.len > 0), 'an import has no content');
    const titles = docs.map((d) => d.title);
    for (const t of ['Garden plan', 'Saved article', 'Board minutes']) expect(titles.some((x) => x.includes(t)), `missing ${t} in ${titles}`);
    const notes = await app.db((db) => db.docs.toArray().then((a) => a.filter((d) => /^Notes/.test(d.title)).length));
    expect(notes === 2, 'duplicate name lost a document');
    await page.getByRole('dialog', { name: 'Import finished' }).getByRole('button', { name: /Garden plan/ }).first().click();
    await page.getByRole('heading', { name: /Garden plan/ }).first().waitFor({ timeout: 10_000 });
    await sleep(600);
    await app.shotTo(`import-opened-${tag}`);
    expect(await page.getByText('Raised beds and a').first().isVisible(), 'imported body not rendered');
  });

  await checks.step(`${tag}: a spreadsheet becomes a table that sorts and filters`, async () => {
    await app.go('/library/imp');
    await page.getByRole('heading', { name: /Imports/, level: 1 }).waitFor();
    await page.getByRole('button', { name: 'New', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Import files' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import files' });
    await dialog.locator('input[type="file"]').setInputFiles([{ name: 'Invoices 2026.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx() }]);
    await dialog.getByRole('button', { name: 'Import 1 file' }).click();
    await page.getByRole('dialog', { name: 'Import finished' }).getByRole('button', { name: /Invoices 2026/ }).first().click();
    const table = page.locator('article table');
    await table.waitFor({ timeout: 10_000 });
    const cells = (row) => table.locator('tbody tr').nth(row).locator('td, th').allInnerTexts();
    const first = (await cells(0)).join(' | ');
    expect(first === 'Customer A | 8 Jan 2026 | £1,500.00 | £1,800.00' || first === 'Customer A | 8 Jan 2026 | £1,500 | £1,800', `first row: ${first}`);
    // Amounts sort from the largest first; a second press turns them round.
    const top = [];
    for (const dir of ['descending', 'ascending']) {
      await table.getByRole('button', { name: /Net/ }).click();
      await table.locator(`th[aria-sort="${dir}"]`).waitFor({ timeout: 3000 });
      top.push((await cells(0))[0]);
    }
    expect(top.join() === 'Customer A,Customer O', `sorted by Net: ${top}`);
    await page.getByPlaceholder('Filter rows').fill('customer c');
    await sleep(300);
    expect((await table.locator('tbody tr').count()) === 1, 'the filter did not narrow the table');
    expect(!(await page.locator('header, article').getByText(/\b\d+ words\b/).count()), 'a word count is shown for a spreadsheet');
    await page.getByPlaceholder('Filter rows').fill('');
    await sleep(200);
    await app.shotTo(`import-spreadsheet-${tag}`);
    await app.db((db) => db.docs.filter((d) => d.title === 'Invoices 2026').delete());
  });

  if (device === 'desktop')
    await checks.step(`${tag}: dropping files on the library opens the importer with them`, async () => {
      await app.go('/library/imp');
      await page.getByRole('heading', { name: /Imports/, level: 1 }).waitFor();
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(['# Dropped\n\nFrom a drag and drop.\n'], 'Dropped.md', { type: 'text/markdown' }));
        dt.items.add(new File(['plain words'], 'Dropped too.txt', { type: 'text/plain' }));
        const target = document.querySelector('main') ?? document.body;
        for (const type of ['dragenter', 'dragover']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      });
      const dialog = page.getByRole('dialog', { name: 'Import files' });
      await dialog.waitFor({ timeout: 5000 });
      await dialog.getByText('Dropped.md').waitFor();
      expect((await dialog.getByLabel('Save to').inputValue()) === 'imp', 'drop target folder not preselected');
      await dialog.getByRole('button', { name: 'Import 2 files' }).click();
      await page.getByRole('dialog', { name: 'Import finished' }).waitFor({ timeout: 30_000 });
      const n = await app.db((db) => db.docs.where('folderId').equals('imp').count());
      expect(n === 9, `Imports holds ${n}`);
      await page.keyboard.press('Escape');
    });

  await checks.step(`${tag}: no console errors`, async () => app.assertNoErrors());
  await app.close();
}

/* ───────────── Claude titles, tags and summarises the imports when asked ───────────── */
{
  const promptOf = (req) => {
    const c = req.body?.messages?.[0]?.content;
    return typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n');
  };
  const structured = (req, schema) => {
    if (!Object.keys(schema?.properties ?? {}).includes('docs')) return {};
    const refs = [...new Set(promptOf(req).match(/\bD\d+\b/g) ?? [])];
    return { docs: refs.map((ref) => ({ ref, title: 'Allotment rota for spring', emoji: '🥕', subtitle: 'Who waters what, and when', summary: 'A rota for the allotment.', tags: ['allotment', 'gardening'], takeaways: [] })) };
  };
  const app = await openLab(browser, server.url, { device: 'desktop', theme: 'light', seed: false, scenario: { structured } });
  const { page } = app;
  await clearDb(app);
  await putFolders(app, [{ id: 'gdn', name: 'Garden', parentId: 'root', color: 'green' }]);
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();

  await checks.step('desktop-light: with the switch on, Claude titles, tags and summarises imports (a real title is kept)', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Import files' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import files' });
    await dialog.waitFor();
    await dialog.locator('input[type="file"]').setInputFiles([
      { name: 'IMG_20260412_101500.txt', mimeType: 'text/plain', buffer: Buffer.from('Monday: Sam waters the beans. Tuesday: Alex weeds the onion bed. Wednesday: everyone harvests.\n') },
      { name: 'Garden plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Garden plan\n\nRaised beds and a pond, with tomatoes, beans and a small herb spiral by the shed.\n') },
    ]);
    const enrich = dialog.getByRole('switch', { name: /title, tag and summarise/ });
    if ((await enrich.getAttribute('aria-checked')) !== 'true') await enrich.click();
    const organise = dialog.getByRole('switch', { name: /Organise afterwards/ });
    if ((await organise.getAttribute('aria-checked')) === 'true') await organise.click();
    await dialog.getByRole('button', { name: 'Import 2 files' }).click();
    const done = page.getByRole('dialog', { name: 'Import finished' });
    await done.waitFor({ timeout: 30_000 });
    await done.getByText('Claude added titles, tags and summaries.').waitFor();
    await done.getByText('Allotment rota for spring').waitFor();
    await sleep(300);
    await app.shotTo('import-enriched-desktop-light');
    const docs = await app.db((db) => db.docs.toArray().then((a) => a.map((d) => ({ title: d.title, tags: d.tags, summary: d.summary })).sort((x, y) => x.title.localeCompare(y.title))));
    expect(docs.length === 2, `imported ${docs.length}`);
    const [rota, garden] = docs;
    expect(rota.title === 'Allotment rota for spring', `the camera-style name was not replaced: ${rota.title}`);
    expect(garden.title === 'Garden plan', `a real title was overwritten: ${garden.title}`);
    expect(docs.every((d) => d.tags.includes('allotment') && d.summary === 'A rota for the allotment.'), `tags/summaries missing: ${JSON.stringify(docs)}`);
  });
  await checks.step('desktop-light: no console errors', async () => app.assertNoErrors());
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
