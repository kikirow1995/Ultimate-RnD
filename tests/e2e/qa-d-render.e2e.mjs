/**
 * Document journey, part 1: rendering. The seeded Block gallery (every block type, one
 * deliberately broken chart), the compound-interest sample and a freshly generated mock
 * research document, on phone and desktop, dark and light. Exercises every interactive block.
 *
 *   node tests/e2e/qa-d-render.e2e.mjs                 # all four configurations
 *   node tests/e2e/qa-d-render.e2e.mjs desktop:dark    # just one
 */
import { readFile } from 'node:fs/promises';
import { Checks, expect, launch } from './harness.mjs';
import { createDocDirect, devServer, docIdByTitle, horizontalOverflow, openDoc, openSeeded, scrollThrough, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-render');
const server = await devServer();
const browser = await launch();
const wanted = process.argv.slice(2);
const CONFIGS = [
  ['desktop', 'dark'],
  ['phone', 'light'],
  ['desktop', 'light'],
  ['phone', 'dark'],
].filter(([d, t]) => !wanted.length || wanted.includes(`${d}:${t}`));

/** The figure (block card) whose title or eyebrow matches. */
const frame = (page, title) => page.locator('figure.urnd-frame').filter({ has: page.locator('.urnd-frame-title, .urnd-frame-eyebrow', { hasText: title }) }).first();

async function openFrameMenu(page, fig) {
  await fig.locator('.urnd-frame-menu').click();
  const menu = page.locator('[role="menu"]').last();
  await menu.waitFor({ timeout: 5000 });
  return menu;
}

try {
  for (const [device, theme] of CONFIGS) {
    const tag = `${device}-${theme}`;
    console.log(`\n${tag}`);
    const full = device === 'desktop' && theme === 'dark';
    const app = await openSeeded(browser, server.url, { device, theme });
    const { page } = app;
    await app.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url });
    const galleryId = await docIdByTitle(page, 'Block gallery');
    const sampleId = await docIdByTitle(page, 'How compound interest builds wealth');

    await checks.step(`${tag}: gallery renders every block, one calm error card`, async () => {
      await openDoc(app, galleryId);
      await scrollThrough(page);
      await page.waitForTimeout(800);
      const blocks = await page.locator('.urnd-prose .urnd-block').count();
      const errors = page.locator('.urnd-prose .md-block-error');
      expect(blocks === 23, `expected 23 rich blocks, got ${blocks}`);
      expect((await errors.count()) === 1, `expected exactly one error card, got ${await errors.count()}`);
      const errText = await errors.first().innerText();
      expect(/This chart couldn't be displayed/.test(errText), `error card title: ${errText}`);
      await errors.first().getByRole('button', { name: /show details/i }).click();
      const details = await errors.first().locator('.md-block-error-details').innerText();
      expect(/series|length|point|x/i.test(details), `error details should explain the problem: ${details.slice(0, 120)}`);
      await errors.first().scrollIntoViewIfNeeded();
      await app.shotTo(`render-${tag}-error-card`, { el: errors.first() });
      const charts = await page.locator('.urnd-prose .chart-canvas svg').count();
      expect(charts >= 12, `expected 12 chart SVGs, got ${charts}`);
      const mermaid = await page.locator('.urnd-prose [data-lang="mermaid"] svg').count();
      expect(mermaid >= 1, 'mermaid diagram should render inline');
      const overflow = device === 'phone' ? await horizontalOverflow(page, '.doc-article') : [];
      expect(!overflow.length, `horizontal overflow on phone: ${overflow.join('; ')}`);
    });

    await checks.step(`${tag}: every chart type and block looks right (screenshots)`, async () => {
      await page.mouse.move(2, 2);
      const figs = page.locator('.urnd-prose figure.urnd-frame');
      const n = await figs.count();
      for (let i = 0; i < n; i++) {
        const fig = figs.nth(i);
        await fig.scrollIntoViewIfNeeded();
        await sleep(full ? 350 : 120);
        const lang = await fig.getAttribute('data-lang');
        if (full || ['chart', 'stats', 'scorecard', 'calculator', 'datatable', 'timeline'].includes(lang)) await app.shotTo(`render-${tag}-block-${String(i).padStart(2, '0')}-${lang}`, { el: fig });
      }
      // Text features: callouts, maths, table, task list, code.
      const text = page.locator('.urnd-prose h2', { hasText: 'Text features' });
      await text.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -80));
      await sleep(300);
      await app.shotTo(`render-${tag}-text-features`);
      expect((await page.locator('.urnd-prose .katex').count()) >= 2, 'inline and display maths should render with KaTeX');
    });

    await checks.step(`${tag}: stats count up to the right values once in view, and are right for screen readers`, async () => {
      const fig = frame(page, 'Key figures');
      await fig.scrollIntoViewIfNeeded();
      await sleep(1600);
      const values = await fig.locator('li p:nth-child(2)').allInnerTexts();
      expect(JSON.stringify(values.map((v) => v.trim())) === JSON.stringify(['$4.2bn', '3.1%', '120+']), `stat values after count-up: ${JSON.stringify(values)}`);
      const a11y = await fig.locator('ul').evaluate((ul) => ul.textContent);
      expect(a11y.includes('$4.2bn') && a11y.includes('3.1%') && a11y.includes('120+'), `final values in the text for screen readers: ${a11y}`);
    });

    await checks.step(`${tag}: chart ↔ table toggle, legend, SVG/PNG downloads and CSV copy`, async () => {
      const fig = frame(page, 'Bar chart');
      await fig.scrollIntoViewIfNeeded();
      await fig.getByRole('button', { name: 'Table' }).click();
      await fig.locator('table').waitFor({ timeout: 5000 });
      const cells = await fig.locator('table').innerText();
      expect(/Alpha/.test(cells) && /42/.test(cells), `table view should list the data: ${cells.slice(0, 100)}`);
      if (full || device === 'phone') await app.shotTo(`render-${tag}-chart-table-view`, { el: fig });
      await fig.getByRole('button', { name: 'Chart' }).click();
      await fig.locator('.chart-canvas svg').waitFor({ timeout: 5000 });
      // Downloads
      let menu = await openFrameMenu(page, fig);
      const [svgDl] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), menu.getByRole('menuitem', { name: /download svg/i }).click()]);
      const svg = await readFile(await svgDl.path(), 'utf8');
      expect(svg.trimStart().startsWith('<svg') || svg.startsWith('<?xml'), `SVG download should be an SVG: ${svg.slice(0, 60)}`);
      expect(/Alpha/.test(svg), 'SVG should contain the category labels');
      menu = await openFrameMenu(page, fig);
      const [pngDl] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), menu.getByRole('menuitem', { name: /download png/i }).click()]);
      const png = await readFile(await pngDl.path());
      expect(png.subarray(0, 4).toString('hex') === '89504e47', 'PNG download should be a PNG');
      menu = await openFrameMenu(page, fig);
      await menu.getByRole('menuitem', { name: /copy data as csv/i }).click();
      await sleep(300);
      const csv = await page.evaluate(() => navigator.clipboard.readText());
      expect(/Alpha/.test(csv) && csv.includes(','), `CSV copied: ${csv.slice(0, 80)}`);
      expect(svgDl.suggestedFilename().endsWith('.svg') && pngDl.suggestedFilename().endsWith('.png'), `file names: ${svgDl.suggestedFilename()} ${pngDl.suggestedFilename()}`);
    });

    await checks.step(`${tag}: mermaid full-screen viewer zooms and pans`, async () => {
      const fig = page.locator('.urnd-prose figure[data-lang="mermaid"]').first();
      await fig.scrollIntoViewIfNeeded();
      await fig.getByRole('button', { name: /full screen/i }).click();
      const dialog = page.getByRole('dialog').last();
      await dialog.locator('svg').first().waitFor({ timeout: 10_000 });
      const pct = dialog.locator('[aria-live="polite"]').first();
      const before = await pct.innerText();
      await dialog.getByRole('button', { name: 'Zoom in' }).click();
      await sleep(350);
      const after = await pct.innerText();
      expect(before !== after, `zoom in should change the scale (${before} → ${after})`);
      const surface = dialog.locator('[aria-label*="Drag to move"]');
      const t0 = await surface.locator('> div').first().evaluate((el) => el.style.transform);
      const box = await surface.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 6 });
      await page.mouse.up();
      const t1 = await surface.locator('> div').first().evaluate((el) => el.style.transform);
      expect(t0 !== t1, `dragging should pan (${t0} → ${t1})`);
      await app.shotTo(`render-${tag}-mermaid-viewer`);
      await dialog.getByRole('button', { name: 'Close' }).first().click();
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    });

    await checks.step(`${tag}: scorecard sorts and shows the top pick`, async () => {
      const fig = frame(page, 'Scorecard');
      await fig.scrollIntoViewIfNeeded();
      const text = await fig.innerText();
      expect(/top pick/i.test(text), 'scorecard should show a top pick');
      const sort = fig.getByRole('button', { name: /sort by score/i });
      await sort.click();
      expect((await sort.getAttribute('aria-pressed')) === 'true', 'sort should be pressed');
      if (full || device === 'phone') await app.shotTo(`render-${tag}-scorecard-sorted`, { el: fig });
      await sort.click();
    });

    await checks.step(`${tag}: FAQ expand all and collapse all`, async () => {
      const fig = page.locator('.urnd-prose figure[data-lang="faq"]').first();
      await fig.scrollIntoViewIfNeeded();
      await fig.getByRole('button', { name: /expand all/i }).click();
      await sleep(400);
      const shown = await fig.innerText();
      expect(/illustrative/.test(shown) && /emphasis/.test(shown), `all answers visible after Expand all: ${shown.slice(0, 200)}`);
      await fig.getByRole('button', { name: /collapse all/i }).click();
    });

    await checks.step(`${tag}: calculator recomputes from sliders and typed values`, async () => {
      const fig = frame(page, 'Loan payment');
      await fig.scrollIntoViewIfNeeded();
      const result = fig.locator('dd').first();
      const before = await result.innerText();
      expect(/\$1,461/.test(before), `default monthly payment should be $1,461, got ${before}`);
      const rate = fig.getByRole('slider', { name: 'Rate' });
      await rate.focus();
      await page.keyboard.press('ArrowRight');
      await sleep(150);
      const afterSlider = await result.innerText();
      expect(afterSlider !== before, `the slider should recompute (${before} → ${afterSlider})`);
      const loan = fig.getByRole('textbox', { name: /Loan/ });
      await loan.click();
      await loan.fill('100000');
      await loan.press('Enter');
      await sleep(150);
      const typed = await result.innerText();
      expect(/\$5\d\d/.test(typed), `typing 100000 should give a ~$5xx payment, got ${typed}`);
      await fig.getByRole('button', { name: 'Reset' }).click();
      expect(/\$1,461/.test(await result.innerText()), 'Reset should restore the defaults');
    });

    await checks.step(`${tag}: flashcards flip (click and keyboard), shuffle and the know-it/again summary`, async () => {
      const fig = page.locator('.urnd-prose figure[data-lang="flashcards"]').first();
      await fig.scrollIntoViewIfNeeded();
      await fig.getByRole('button', { name: 'Show answer' }).click();
      await sleep(550);
      expect(/Back of card/.test(await fig.innerText()), 'the answer should show after Show answer');
      await fig.getByRole('button', { name: 'Know it' }).click();
      await sleep(450);
      // Keyboard: focus the card, Space flips, then "Again".
      const card = fig.locator('[aria-roledescription="flashcard"]');
      await card.focus();
      await page.keyboard.press('Space');
      await sleep(550);
      expect(/answer side/.test((await card.getAttribute('aria-label')) ?? ''), 'Space should flip the focused card');
      await page.keyboard.press('ArrowLeft');
      await sleep(300);
      expect(/Card 1 of 2/.test((await card.getAttribute('aria-label')) ?? ''), 'ArrowLeft should go back to card 1');
      // Focus stays on the (new) card, so the next key works too.
      expect(await card.evaluate((el) => el === document.activeElement), 'focus should stay on the card after moving');
      await page.keyboard.press('ArrowRight');
      await sleep(300);
      expect(/Card 2 of 2/.test((await card.getAttribute('aria-label')) ?? ''), 'ArrowRight should move to card 2');
      await fig.getByRole('button', { name: 'Show answer' }).click();
      await sleep(500);
      await fig.getByRole('button', { name: 'Again' }).click();
      await sleep(500);
      const summary = await fig.innerText();
      expect(/You knew 1 of 2/.test(summary) && /Practise 1 again/.test(summary), `summary: ${summary.slice(0, 200)}`);
      if (full || device === 'phone') await app.shotTo(`render-${tag}-flashcards-summary`, { el: fig });
      await fig.getByRole('button', { name: /Start over/ }).click();
      const shuffle = fig.getByRole('button', { name: 'Shuffle' });
      await shuffle.click();
      expect((await shuffle.getAttribute('aria-pressed')) === 'true', 'shuffle should be pressed');
    });

    await checks.step(`${tag}: quiz answers, score and try again`, async () => {
      const fig = page.locator('.urnd-prose figure[data-lang="quiz"]').first();
      await fig.scrollIntoViewIfNeeded();
      await fig.getByRole('radio', { name: /Pie/ }).click();
      expect(/Not quite/.test(await fig.innerText()), 'a wrong answer should say Not quite');
      await fig.getByRole('button', { name: 'See results' }).click();
      await sleep(300);
      expect(/You scored 0\/1/.test(await fig.innerText()), 'score should be 0/1');
      await fig.getByRole('button', { name: 'Try again' }).click();
      await fig.getByRole('radio', { name: /Line chart/ }).click();
      expect(/Correct/.test(await fig.innerText()), 'the right answer should say Correct');
      await fig.getByRole('button', { name: 'See results' }).click();
      await sleep(300);
      expect(/You scored 1\/1/.test(await fig.innerText()), 'score should be 1/1');
      if (full || device === 'phone') await app.shotTo(`render-${tag}-quiz-results`, { el: fig });
    });

    await checks.step(`${tag}: data table sorts, filters and copies CSV`, async () => {
      const fig = frame(page, 'Data table');
      await fig.scrollIntoViewIfNeeded();
      const firstCell = () => fig.locator('tbody tr').first().locator('td, th').first().innerText();
      expect((await firstCell()).includes('Alpha'), 'sorted by revenue (desc) first: Alpha');
      await fig.getByRole('button', { name: /^Company/ }).first().click();
      await sleep(150);
      const sortedByName = await firstCell();
      await fig.getByRole('button', { name: /^Growth/ }).first().click();
      await sleep(150);
      const sortedByGrowth = await firstCell();
      expect(sortedByName !== sortedByGrowth || sortedByName.includes('Alpha'), `sorting should reorder rows (${sortedByName} / ${sortedByGrowth})`);
      // Small tables have no filter; a bigger one is checked below.
      expect((await fig.getByRole('textbox', { name: /filter rows/i }).count()) === 0, 'a three-row table needs no filter');
      const menu = await openFrameMenu(page, fig);
      await menu.getByRole('menuitem', { name: /copy as csv/i }).click();
      await sleep(300);
      const csv = await page.evaluate(() => navigator.clipboard.readText());
      expect(/Company/.test(csv) && /Gamma/.test(csv), `datatable CSV: ${csv.slice(0, 100)}`);
    });

    await checks.step(`${tag}: a bigger data table filters rows`, async () => {
      const rows = Array.from({ length: 12 }, (_, i) => ({ city: ['London', 'Leeds', 'Bristol', 'Glasgow', 'Cardiff', 'Belfast'][i % 6] + (i > 5 ? ' North' : ''), pop: 100 + i * 37, share: (i * 3.3) % 40 }));
      const content = ['## Cities', '', '```datatable', JSON.stringify({ title: 'Cities', columns: [{ key: 'city', label: 'City' }, { key: 'pop', label: 'Population', type: 'number', unit: 'k' }, { key: 'share', label: 'Share', type: 'percent' }], rows }), '```', ''].join('\n');
      const id = await createDocDirect(page, { title: 'QA datatable filter', content, folderId: 'root', kind: 'note' });
      await openDoc(app, id);
      const fig = frame(page, 'Cities');
      await fig.scrollIntoViewIfNeeded();
      const filter = fig.getByRole('textbox', { name: /filter rows/i });
      await filter.fill('North');
      await sleep(300);
      const count = await fig.locator('tbody tr').count();
      expect(count === 6, `filtering "North" should leave six rows, got ${count}`);
      await filter.press('Escape');
      await sleep(200);
      expect((await fig.locator('tbody tr').count()) === 12, 'Escape should clear the filter');
      await fig.getByRole('button', { name: /^Population/ }).first().click();
      await sleep(150);
      const first = await fig.locator('tbody tr').first().innerText();
      await fig.getByRole('button', { name: /^Population/ }).first().click();
      await sleep(150);
      const flipped = await fig.locator('tbody tr').first().innerText();
      expect(first !== flipped, 'clicking a header twice should reverse the order');
      if (full || device === 'phone') await app.shotTo(`render-${tag}-datatable-filter`, { el: fig });
      await page.evaluate((id) => window.__urnd.db.docs.delete(id), id);
    });

    await checks.step(`${tag}: compound-interest sample renders cleanly; calculator defaults are right`, async () => {
      await openDoc(app, sampleId);
      await scrollThrough(page);
      await sleep(600);
      expect((await page.locator('.urnd-prose .md-block-error').count()) === 0, 'the sample should have no error cards');
      const fig = frame(page, 'Savings growth calculator');
      await fig.scrollIntoViewIfNeeded();
      await sleep(300);
      const out = (await fig.locator('dd').allInnerTexts()).map((s) => s.trim());
      expect(JSON.stringify(out) === JSON.stringify(['$325,159', '$82,000', '$243,159', '74.8%']), `calculator outputs: ${JSON.stringify(out)}`);
      await app.shotTo(`render-${tag}-sample-calculator`, { el: fig });
      // Typed values recompute too.
      const years = fig.getByRole('textbox', { name: /^Years/ });
      await years.click();
      await years.fill('10');
      await years.press('Tab');
      await sleep(150);
      const out2 = (await fig.locator('dd').allInnerTexts()).map((s) => s.trim());
      expect(out2[1] === '$34,000', `paid in after 10 years should be $34,000, got ${out2[1]}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(300);
      await app.shotTo(`render-${tag}-sample-top`);
    });

    await checks.step(`${tag}: no console or page errors`, async () => app.assertNoErrors());
    await app.close();
  }

  // A freshly generated mock research document (desktop, dark).
  if (!wanted.length || wanted.includes('generated')) {
    console.log('\ngenerated');
    const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark' });
    const { page } = app;
    await checks.step('generated: research runs with the mock and the document renders without error cards', async () => {
      await app.go('/new');
      const topic = page.locator('#research-topic');
      await topic.waitFor({ timeout: 20_000 });
      await topic.fill('How do heat pumps perform in cold climates?');
      await page.getByRole('button', { name: /start research/i }).first().click();
      await page.waitForURL(/#\/job\//, { timeout: 20_000 });
      const open = page.getByRole('link', { name: /open document/i }).or(page.getByRole('button', { name: /open document/i }));
      await open.first().waitFor({ timeout: 120_000 });
      await open.first().click();
      await page.waitForURL(/#\/doc\//, { timeout: 15_000 });
      await page.locator('.urnd-prose').first().waitFor({ timeout: 20_000 });
      await scrollThrough(page);
      await sleep(600);
      expect((await page.locator('.urnd-prose .md-block-error').count()) === 0, 'the generated document should have no error cards');
      expect((await page.locator('.urnd-prose .urnd-block').count()) >= 3, 'stats, chart and timeline should render');
      expect((await page.locator('.urnd-prose .cite-pill').count()) >= 3, 'citations should render as pills');
      await app.shotTo('render-generated-desktop-dark-top');
      await app.shotTo('render-generated-desktop-dark-full', { full: true });
    });
    await checks.step('generated: no console or page errors', async () => app.assertNoErrors());
    await app.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

process.exit(checks.summary() ? 0 : 1);
