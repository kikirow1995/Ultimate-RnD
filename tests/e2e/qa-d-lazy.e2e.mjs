/**
 * Long documents: charts, diagrams and tables are drawn as the reader comes near, the rest while the
 * page is left alone; nothing moves under the reader and the phone toolbar stays (also where the browser
 * has no scroll anchoring, like Safari); printing includes everything; and a 3,000-row spreadsheet imports,
 * opens, sorts and filters without freezing a slow device.
 *
 *   node tests/e2e/qa-d-lazy.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { createDocDirect, devServer, docIdByTitle, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-lazy');
const server = await devServer();
const browser = await launch();

const waiting = (page) => page.locator('.urnd-prose [data-still]').count();
const allDrawn = (page) => page.waitForFunction(() => !document.querySelector('.urnd-prose [data-still], .urnd-prose [aria-busy="true"]'), null, { timeout: 30_000 });
const heading = (page, text) => page.locator('.urnd-prose h2', { hasText: new RegExp(`^${text}`) }).first();
/** Where a heading is on the screen. */
const topOf = (page, text) => heading(page, text).evaluate((h) => h.getBoundingClientRect().top);
/** As if someone kept scrolling: the page has no quiet moment until the returned function is called. */
async function keepBusy(page) {
  await page.evaluate(() => (window.__busy = setInterval(() => window.dispatchEvent(new Event('scroll')), 100)));
  return () => page.evaluate(() => clearInterval(window.__busy));
}

const chart = (n) => JSON.stringify({ type: 'bar', title: `Chart ${n}`, x: ['2023', '2024', '2025'], series: [{ name: 'A', data: [n, 2, 3] }, { name: 'B', data: [3, n, 1] }] });
const diagram = 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE : contains\n  LINE }|--|| PRODUCT : names\n  CUSTOMER {\n    string name\n    string email\n  }';
const LONG = Array.from({ length: 12 }, (_, i) => `## Part ${i + 1}\n\n${'Some text to read. '.repeat(60)}\n\n\`\`\`${i % 4 === 1 ? `mermaid\n${diagram}` : `chart\n${chart(i + 1)}`}\n\`\`\``).join('\n\n');

for (const device of ['desktop', 'phone']) {
  const app = await openSeeded(browser, server.url, { device, theme: 'light' });
  const { page } = app;
  const id = await createDocDirect(page, { title: 'A long read', content: LONG, folderId: 'root' });

  await checks.step(`${device}: only what is near is drawn at first, the rest once the page is left alone`, async () => {
    const rest = await keepBusy(page);
    await openDoc(app, id, { waitFor: '.chart-canvas svg' });
    await sleep(1000);
    const early = await waiting(page);
    expect(early >= 6, `most blocks should still wait, ${early} do`);
    await rest();
    await allDrawn(page);
    const drawn = await page.locator('.urnd-prose .chart-canvas svg').count();
    expect(drawn === 9, `9 charts expected, got ${drawn}`);
    expect((await page.locator('.urnd-prose .urnd-diagram svg').count()) === 3, 'three diagrams expected');
  });

  await app.context.close();

  // Safari has no scroll anchoring: there the app moves the page along by itself.
  for (const anchoring of [true, false]) {
    await checks.step(`${device}: the text being read stays put (${anchoring ? 'the browser helps' : 'like in Safari'})`, async () => {
      const own = await openSeeded(browser, server.url, { device, theme: 'light' });
      const p = own.page;
      if (!anchoring) {
        await own.context.addInitScript(() => {
          const supports = CSS.supports.bind(CSS);
          CSS.supports = (...a) => (String(a[0]).includes('overflow-anchor') ? false : supports(...a));
          document.addEventListener('DOMContentLoaded', () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '* { overflow-anchor: none !important }' })));
        });
      }
      const longId = await createDocDirect(p, { title: 'A long read', content: LONG, folderId: 'root' });
      await p.reload();
      const rest = await keepBusy(p);
      await openDoc(own, longId, { waitFor: '.chart-canvas svg' });
      // Jump near the end while most of the document above is still waiting (the end of the diagram just before
      // is under the top bar).
      await heading(p, 'Part 11').evaluate((h) => window.scrollBy(0, h.getBoundingClientRect().top - 90));
      if (anchoring) {
        // Down and back up a little: that brings the phone toolbar back. (The app itself leaves a page that is being scrolled alone.)
        await p.evaluate(() => window.scrollBy(0, 30));
        await sleep(120);
        await p.evaluate(() => window.scrollBy(0, -30));
      }
      expect((await waiting(p)) > 0, 'blocks above should still be waiting');
      await rest();
      await allDrawn(p);
      await sleep(400);
      const now = await topOf(p, 'Part 11');
      expect(Math.abs(now - 90) <= 3, `the heading moved from 90 to ${Math.round(now)}`);
      if (device === 'phone' && anchoring) {
        const bar = await p.locator('[aria-label="Document actions"]').evaluate((el) => el.getBoundingClientRect().bottom - window.innerHeight);
        expect(bar <= 0, `the toolbar is still there (${Math.round(bar)} px below the screen)`);
      }
      expect(!own.errors.length, own.errors.join('\n'));
      await own.context.close();
    });
  }
}

const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark' });
const { page } = app;

await checks.step('printing includes every chart, diagram and row, in light colours', async () => {
  const rows = Array.from({ length: 260 }, (_, i) => ({ name: `Row ${i + 1}`, size: i }));
  const table = JSON.stringify({ title: 'Many rows', columns: [{ key: 'name', label: 'Name' }, { key: 'size', label: 'Size', type: 'number' }], rows });
  const id = await createDocDirect(page, { title: 'To print', content: `${LONG}\n\n\`\`\`datatable\n${table}\n\`\`\``, folderId: 'root' });
  await openDoc(app, id, { waitFor: '.chart-canvas svg' });
  // The app's own Print, with the dialog swapped for a look at the page.
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
      window.__printed = {
        waiting: document.querySelectorAll('.urnd-prose [data-still], .urnd-prose [aria-busy="true"]').length,
        charts: document.querySelectorAll('.urnd-prose .chart-canvas svg').length,
        diagrams: document.querySelectorAll('.urnd-prose .urnd-diagram svg').length,
        rows: document.querySelectorAll('.urnd-prose .dt-table tbody tr').length,
        theme: document.documentElement.dataset.theme,
      };
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await page.keyboard.press('Control+p').catch(() => {});
  if (!(await page.evaluate(() => window.__printed))) {
    await page.getByRole('button', { name: /more/i }).first().click();
    await page.getByRole('menuitem', { name: /print/i }).click();
  }
  await page.waitForFunction(() => window.__printed, null, { timeout: 15_000 });
  const got = await page.evaluate(() => window.__printed);
  expect(got.waiting === 0 && got.charts === 9 && got.diagrams === 3 && got.rows === 260 && got.theme === 'light', JSON.stringify(got));
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.waitForFunction(() => document.querySelectorAll('.urnd-prose .dt-table tbody tr').length < 260);
});

await checks.step('a 3,000-row spreadsheet imports and stays quick on a slow device', async () => {
  const csv = `Order ID,Customer,Total,Date\n${Array.from({ length: 3000 }, (_, i) => `${10000 + i},Customer ${i % 97},£${(i * 3.17).toFixed(2)},2026-0${(i % 9) + 1}-1${i % 9}`).join('\n')}`;
  await app.go('/library');
  await page.getByRole('button', { name: 'New', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Import files' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import files' });
  await dialog.locator('input[type="file"]').setInputFiles([{ name: 'Orders.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }]);
  for (const name of [/title, tag and summarise/, /Organise afterwards/]) {
    const sw = dialog.getByRole('switch', { name });
    if ((await sw.count()) && (await sw.getAttribute('aria-checked')) === 'true') await sw.click();
  }
  await dialog.getByRole('button', { name: /^Import 1 file/ }).click();
  await page.getByRole('dialog', { name: 'Import finished' }).waitFor({ timeout: 30_000 });
  const id = await docIdByTitle(page, 'Orders');
  expect(id, 'the spreadsheet was not imported');

  await page.addInitScript(() => {
    window.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
  });
  const cdp = await app.context.newCDPSession(page);
  await page.reload();
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  await sleep(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const worst = async (what, limit) => {
    await sleep(600);
    const ms = await page.evaluate(() => Math.max(0, ...window.__long.splice(0)));
    console.log(`      ${what}: longest task ${ms} ms`);
    expect(ms < limit, `${what} blocked the page for ${ms} ms`);
  };
  await page.evaluate(() => (window.__long.length = 0));
  await openDoc(app, id, { waitFor: '.dt-table tbody tr' });
  await worst('opening', 1200);
  const size = await page.evaluate(() => document.querySelectorAll('*').length);
  expect(size < 5000, `${size} elements on the page`);
  await page.locator('.dt-sort', { hasText: 'Total' }).click();
  expect(/9,506\.83/.test(await page.locator('.dt-table tbody tr').first().innerText()), 'sorted by total, largest first');
  await worst('sorting', 600);
  await page.locator('.dt-filter input').fill('Customer 42');
  await page.getByText(/31 of 3,000/).waitFor();
  await worst('filtering', 600);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});

await checks.step('no errors in the console', async () => app.assertNoErrors());
await app.context.close();

const ok = checks.summary();
await browser.close();
await server.stop();
process.exit(ok ? 0 : 1);
