/**
 * Document journey, part 9: export and share. Markdown (body plus a numbered source list),
 * the standalone web page (no scripts, a strict CSP, SVG charts and diagrams, MathML, static
 * versions of every block, working anchors to the sources, light and dark from the system
 * setting; opened with JavaScript off), JSON, Copy as Markdown, Share (the system sheet with a
 * file, and copying when Web Share is missing or fails), and Print (no app chrome, sources with
 * their addresses, charts drawn in light colours, the reader's theme restored afterwards).
 *
 *   node tests/e2e/qa-d-export.e2e.mjs
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Checks, expect, launch } from './harness.mjs';
import { researchScenario } from '../mocks/anthropic.ts';
import { SHOTS, devServer, docIdByTitle, downloadText, openDoc, openSeeded, scrollThrough, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-export');
const server = await devServer();
const browser = await launch();
const handler = researchScenario();
const SAMPLE = 'How compound interest builds wealth';
const GALLERY = 'Block gallery';

const dbDoc = (page, id) => page.evaluate((id) => window.__urnd.db.docs.get(id), id);
/** Download through the desktop More menu (item names carry the extension: "Markdown .md"). */
async function menuDownload(page, item) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: new RegExp(`^${item}`) }).click()]);
  return { name: download.suggestedFilename(), text: await downloadText(download) };
}

/* ───────────────────────────── Desktop ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark', handler });
  const { page } = app;
  await app.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url });
  const sampleId = await docIdByTitle(page, SAMPLE);
  const galleryId = await docIdByTitle(page, GALLERY);
  let galleryHtml = '';
  let galleryMd = '';

  await checks.step('desktop: Markdown has the title, the body and a numbered source list', async () => {
    await openDoc(app, galleryId);
    const { name, text } = await menuDownload(page, 'Markdown');
    galleryMd = text;
    const doc = await dbDoc(page, galleryId);
    expect(name === 'Block-gallery.md', `file name ${name}`);
    expect(text.startsWith('# Block gallery\n'), 'starts with the title');
    expect(text.includes('## Summary') && text.includes('## Key takeaways'), 'summary and takeaways');
    expect(text.includes('```calculator') && text.includes('```quiz'), 'the blocks are kept as Research Markdown');
    const sources = text.slice(text.lastIndexOf('## Sources'));
    for (const s of doc.sources) expect(sources.includes(`[${s.n}] [`) && sources.includes(s.url), `source ${s.n} listed with its address`);
    await page.getByText('Saved as Markdown').waitFor();
  });

  await checks.step('desktop: Copy as Markdown copies the same text', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Copy as Markdown' }).click();
    await page.getByText('Copied as Markdown').waitFor();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip === galleryMd, 'clipboard matches the Markdown file');
  });

  await checks.step('desktop: the web page is standalone (no scripts, strict CSP) with every block in static form', async () => {
    const { name, text } = await menuDownload(page, 'Web page');
    galleryHtml = text;
    expect(name === 'Block-gallery.html', `file name ${name}`);
    expect(!/<script/i.test(text), 'no <script>');
    expect(!/\son[a-z]+\s*=\s*["']/i.test(text.replace(/<svg[\s\S]*?<\/svg>/g, '')), 'no inline event handlers outside SVG');
    const csp = text.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1] ?? '';
    expect(csp.includes("default-src 'none'") && !/script-src/.test(csp), `strict CSP: ${csp}`);
    expect(/prefers-color-scheme:\s*dark/.test(text) && text.includes('name="color-scheme" content="light dark"'), 'light and dark from the system setting');
    const svgs = (text.match(/<svg/g) ?? []).length;
    expect(svgs >= 13, `charts and the diagram are inline SVG (${svgs})`);
    expect(/<math[\s>]/.test(text), 'maths as MathML');
    for (const s of ['Fast to set up', 'Founded', 'Company', 'Is this real data?', 'Loan payment', 'Monthly payment', 'Front of card', 'Back of card', 'Which block shows trends over time?', 'Lines show change over time.'])
      expect(text.includes(s), `static block text: ${s}`);
    expect(!text.includes('```'), 'no raw block code left');
    const cites = [...text.matchAll(/href="#src-(\d+)"/g)].map((m) => Number(m[1]));
    expect(cites.length >= 6, `citations link to the sources (${cites.length})`);
    for (const n of new Set(cites)) expect(text.includes(`id="src-${n}"`), `source ${n} has an anchor`);
    writeFileSync(join(SHOTS, 'export-gallery.html'), text);
  });

  await checks.step('desktop: the web page opens with JavaScript off, in light and dark, and its anchors work', async () => {
    const file = pathToFileURL(join(SHOTS, 'export-gallery.html')).href;
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ javaScriptEnabled: false, colorScheme: scheme, viewport: { width: 1100, height: 900 } });
      const p = await ctx.newPage();
      const errors = [];
      p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await p.goto(file);
      const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const dark = await p.evaluate(() => {
        const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
        return r + g + b < 200;
      });
      expect(dark === (scheme === 'dark'), `${scheme}: page background ${bg}`);
      expect(!errors.length, `${scheme}: no console errors (CSP): ${errors.join(' | ').slice(0, 200)}`);
      await p.screenshot({ path: join(SHOTS, `export-html-${scheme}-top.png`) });
      const chart = p.locator('svg').first();
      await chart.scrollIntoViewIfNeeded();
      await p.screenshot({ path: join(SHOTS, `export-html-${scheme}-chart.png`) });
      if (scheme === 'light') {
        const cite = p.locator('a[href^="#src-"]').filter({ visible: true }).first();
        const target = (await cite.getAttribute('href')).slice(1);
        await cite.click();
        await sleep(300);
        expect(p.url().endsWith(`#${target}`), `citation link goes to the source (${p.url()})`);
        const box = await p.locator(`#${target}`).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
        });
        expect(box.top >= -2 && box.bottom <= box.vh, `the source is in view (${JSON.stringify(box)})`);
        const blocks = await p.evaluate(() => document.querySelectorAll('.doc-body figure, .doc-body section, .doc-body details').length);
        console.log(`      static blocks in the page: ${blocks}`);
        await p.locator('text=Which block shows trends over time?').scrollIntoViewIfNeeded();
        await p.screenshot({ path: join(SHOTS, 'export-html-light-blocks.png') });
      }
      await ctx.close();
    }
  });

  await checks.step('desktop: JSON has the whole document', async () => {
    const { name, text } = await menuDownload(page, 'JSON');
    const json = JSON.parse(text);
    const doc = await dbDoc(page, galleryId);
    expect(name === 'Block-gallery.json', `file name ${name}`);
    expect(json.format === 'ultimate-rnd/doc' && json.version === 1, 'format and version');
    expect(json.doc.id === galleryId && json.doc.content === doc.content && json.doc.sources.length === doc.sources.length, 'the document as saved');
  });

  await checks.step('desktop: the sample exports cleanly too (maths, calculator defaults, sources)', async () => {
    await openDoc(app, sampleId);
    const md = await menuDownload(page, 'Markdown');
    expect(md.text.startsWith(`# ${SAMPLE}`) && md.text.includes('## Sources'), 'Markdown with sources');
    const html = await menuDownload(page, 'Web page');
    expect(!/<script/i.test(html.text) && /<math[\s>]/.test(html.text), 'web page without scripts, with MathML');
    expect(html.text.includes('325,159') || html.text.includes('325159'), 'the calculator shows its default result');
    writeFileSync(join(SHOTS, 'export-sample.html'), html.text);
  });

  await checks.step('desktop: Share copies the document when Web Share is unavailable', async () => {
    await page.evaluate(() => {
      // Desktop Chromium on Linux has no Web Share: make sure of it.
      delete Navigator.prototype.share;
      delete Navigator.prototype.canShare;
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Share…' }).click();
    await page.getByText("Sharing isn’t available in this browser, so the document was copied instead.").waitFor();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip.startsWith(`# ${SAMPLE}`), 'the Markdown is on the clipboard');
  });

  await checks.step('desktop: Print uses light colours for the charts and restores the theme afterwards', async () => {
    await page.evaluate(() => {
      window.__printed = [];
      window.print = () => window.__printed.push(document.documentElement.dataset.theme);
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Print or save as PDF' }).click();
    await page.waitForFunction(() => window.__printed.length === 1, null, { timeout: 5000 });
    expect((await page.evaluate(() => window.__printed[0])) === 'light', 'printed in the light theme');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'the dark theme is back');
    // Ctrl+P takes the same path, so the charts are redrawn in light colours (the browser's own
    // print would keep their dark-theme strokes on paper).
    await page.locator('.urnd-block[data-lang="chart"]').first().scrollIntoViewIfNeeded();
    await page.locator('.chart-canvas svg').first().waitFor();
    await sleep(800);
    const chart = () => page.locator('.chart-canvas svg').first().evaluate((svg) => svg.innerHTML);
    const dark = await chart();
    await page.evaluate(() => {
      window.__charts = [];
      window.print = () => {
        window.__printed.push(document.documentElement.dataset.theme);
        window.__charts.push(document.querySelector('.chart-canvas svg')?.innerHTML ?? '');
      };
      document.activeElement?.blur();
    });
    await page.keyboard.press('Control+p');
    await page.waitForFunction(() => window.__printed.length === 2, null, { timeout: 5000 });
    expect((await page.evaluate(() => window.__printed[1])) === 'light', 'Ctrl+P printed in the light theme');
    expect((await page.evaluate(() => window.__charts[0])) !== dark, 'the charts were redrawn for paper');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'the dark theme is back after Ctrl+P');
  });

  await checks.step('desktop: print layout: the document only, sources with addresses, charts readable', async () => {
    await openDoc(app, galleryId);
    // Figures that never scrolled into view (so never counted up) still print their real values.
    await page.emulateMedia({ media: 'print' });
    await sleep(300);
    const stats = page.locator('figure.urnd-frame').filter({ has: page.locator('.urnd-frame-title, .urnd-frame-eyebrow', { hasText: 'Key figures' }) }).first();
    // What reaches the paper: text in boxes that are shown and bigger than a screen-reader-only pixel.
    const printed = await stats.locator('li p:nth-child(2)').evaluateAll((ps) =>
      ps.map((p) => {
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        let out = '';
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          const r = el.getBoundingClientRect();
          if (getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length && r.width > 1 && r.height > 1) out += n.textContent;
        }
        return out.trim();
      }),
    );
    expect(JSON.stringify(printed) === JSON.stringify(['$4.2bn', '3.1%', '120+']), `unseen key figures print their values: ${JSON.stringify(printed)}`);
    await page.emulateMedia({ media: 'screen' });
    await scrollThrough(page, { step: 900, pause: 40 });
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    await sleep(800);
    await page.emulateMedia({ media: 'print' });
    await sleep(500);
    const visible = await page.evaluate(() => {
      const shown = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      return {
        sidebar: shown('#root > aside'),
        chrome: shown('.doc-chrome'),
        toolbar: shown('[aria-label="Document actions"]'),
        rail: shown('nav[aria-label="Contents"]'),
        urls: [...document.querySelectorAll('.doc-source-url')].filter((el) => el.getClientRects().length).length,
        sources: document.querySelectorAll('.doc-source-row').length,
      };
    });
    console.log(`      print: ${JSON.stringify(visible)}`);
    expect(!visible.chrome && !visible.toolbar, 'no page chrome');
    expect(!visible.sidebar, 'no app sidebar');
    expect(visible.urls === visible.sources && visible.sources > 0, `every source shows its address (${visible.urls}/${visible.sources})`);
    await page.screenshot({ path: join(SHOTS, 'print-desktop-top.png') });
    await page.locator('.urnd-prose figure.urnd-frame').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SHOTS, 'print-desktop-chart.png') });
    await page.locator('#doc-sources').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SHOTS, 'print-desktop-sources.png') });
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  });

  await app.assertNoErrors();
  await app.close();
}

/* ───────────────────────────── Phone ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const sampleId = await docIdByTitle(page, SAMPLE);
  await openDoc(app, sampleId);

  await checks.step('phone: More → Export… lists every format, and Markdown downloads', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /Export/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Export' });
    await sheet.waitFor();
    await sleep(400);
    const labels = await sheet.locator('li button').evaluateAll((bs) => bs.map((b) => b.querySelector('span span')?.textContent));
    expect(['Markdown', 'Web page', 'Print or save as PDF', 'Copy as Markdown', 'JSON'].every((l) => labels.includes(l)), `formats: ${labels.join(', ')}`);
    await app.shotTo('export-phone-sheet');
    const [download] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: /^Markdown/ }).click()]);
    expect(download.suggestedFilename() === 'How-compound-interest-builds-wealth.md', download.suggestedFilename());
    await page.getByText('Saved as Markdown').waitFor();
  });

  await checks.step('phone: Share opens the system sheet with the document as a web page, charts drawn', async () => {
    await page.evaluate(() => {
      window.__shared = [];
      navigator.canShare = (data) => !!data?.files?.length;
      navigator.share = async (data) => {
        window.__shared.push({ title: data.title, text: data.text, files: await Promise.all((data.files ?? []).map(async (f) => [f.name, f.type, f.size, (await f.text()).includes('<svg')])) });
      };
    });
    await page.evaluate(() => window.scrollBy(0, -40));
    await page.getByRole('toolbar', { name: 'Document actions' }).or(page.locator('[aria-label="Document actions"]')).first().getByRole('button', { name: 'Share' }).click();
    await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 5000 });
    const shared = await page.evaluate(() => window.__shared[0]);
    expect(shared.title === SAMPLE, `title ${shared.title}`);
    const [name, type, size, drawn] = shared.files[0] ?? [];
    expect(shared.files.length === 1 && name === 'How-compound-interest-builds-wealth.html' && type === 'text/html' && size > 5000 && drawn, `file ${JSON.stringify(shared.files)}`);
    expect(!!shared.text && !/\[\d/.test(shared.text), `summary text without citation numbers: ${shared.text?.slice(0, 80)}`);
  });

  await checks.step('phone: a cancelled share says nothing; a failed one copies instead', async () => {
    await app.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url });
    await page.evaluate(() => {
      navigator.share = async () => {
        throw new DOMException('Share canceled', 'AbortError');
      };
    });
    const toolbar = page.locator('[aria-label="Document actions"]').first();
    await toolbar.getByRole('button', { name: 'Share' }).click();
    await sleep(600);
    expect((await page.getByText('Copied as Markdown').count()) === 0, 'no toast after cancelling');
    await page.evaluate(() => {
      navigator.share = async () => {
        throw new DOMException('Not allowed', 'NotAllowedError');
      };
    });
    await toolbar.getByRole('button', { name: 'Share' }).click();
    // The tap may only have run out while the page was made: one more is offered first.
    await page.getByText('Ready to share').waitFor();
    await page.getByRole('button', { name: 'Share', exact: true }).last().click();
    await page.getByText('The share sheet didn’t open, so the document was copied instead.').waitFor();
  });

  await app.assertNoErrors();
  await app.close();
}

await browser.close();
await server.stop();
checks.summary();
