/**
 * Document journey, part 2: citations. Hover and keyboard-focus cards on desktop, the sheet
 * on touch screens (grouped citations such as [2, 3] and ranges such as [4-6] list every
 * source), jumping to the Sources list with a highlight and "Back to the text", and unknown
 * numbers staying plain text.
 *
 *   node tests/e2e/qa-d-citations.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { createDocDirect, devServer, docIdByTitle, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-citations');
const server = await devServer();
const browser = await launch();

/** The "Text features" paragraph of the Block gallery: "Inline citations [1], groups [2, 3] and ranges [4-6]". */
const citedPara = (page) => page.locator('.urnd-prose p', { hasText: 'Inline citations' }).first();
const pill = (page, label) => citedPara(page).locator('.cite-pill').filter({ hasText: new RegExp(`^\\[?\\s*${label}\\s*\\]?$`) }).first();
const flashed = (page) =>
  page.evaluate(() => [...document.querySelectorAll('.doc-flash')].map((el) => el.id).filter(Boolean).sort());

try {
  // ---------------------------------------------------------------- desktop
  {
    const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark' });
    const { page } = app;
    const galleryId = await docIdByTitle(page, 'Block gallery');

    await checks.step('desktop: hovering a citation peeks its source; leaving closes it', async () => {
      await openDoc(app, galleryId);
      // Let the lazily loaded maths and highlighting re-render the paragraph first.
      await page.locator('.urnd-prose .katex').first().waitFor({ timeout: 15_000 });
      await citedPara(page).scrollIntoViewIfNeeded();
      // A chart drawn just now could move a pill away from under the mouse.
      await page.waitForFunction(() => !document.querySelector('.urnd-prose [data-still]'), null, { timeout: 15_000 });
      await sleep(600);
      const labels = (await citedPara(page).locator('.cite-pill').allInnerTexts()).map((t) => t.replace(/[\s[\]]/g, ''));
      expect(JSON.stringify(labels) === JSON.stringify(['1', '2', '3', '4–6']), `pills: ${JSON.stringify(labels)}`);
      await pill(page, '1').hover();
      const card = page.locator('.cite-card');
      await card.waitFor({ timeout: 3000 });
      expect((await card.getAttribute('role')) === 'tooltip', 'a hover card is a tooltip');
      expect((await card.innerText()).includes('Example source 1'), 'the card names source 1');
      await app.shotTo('cite-desktop-hover-1');
      await page.mouse.move(5, 5);
      await card.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: a range pill (4–6) lists all three sources', async () => {
      await pill(page, '4–6').hover();
      const card = page.locator('.cite-card');
      await card.waitFor({ timeout: 3000 });
      const text = await card.innerText();
      for (const n of [4, 5, 6]) expect(text.includes(`Example source ${n}`), `range card should list source ${n}: ${text.slice(0, 200)}`);
      await app.shotTo('cite-desktop-hover-range');
      await page.mouse.move(5, 5);
      await card.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: keyboard focus on a pill shows the card; Escape closes it', async () => {
      // Tab from the link just before the paragraph's pills, so focus is keyboard-visible.
      await pill(page, '1').evaluate((el) => {
        const prev = document.createElement('button');
        prev.id = 'qa-focus-start';
        prev.textContent = 'start';
        el.closest('p').prepend(prev);
        prev.focus();
      });
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      expect(/^Source 1/.test(focused ?? ''), `focus should be on the first pill, got ${focused}`);
      const card = page.locator('.cite-card');
      await card.waitFor({ timeout: 3000 });
      const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).boxShadow);
      expect(!/^none none$/.test(outline), `the focused pill needs a visible focus style (${outline})`);
      await app.shotTo('cite-desktop-focus', { el: citedPara(page) });
      await page.keyboard.press('Escape');
      await card.waitFor({ state: 'detached', timeout: 3000 });
      await page.evaluate(() => document.getElementById('qa-focus-start')?.remove());
    });

    await checks.step('desktop: clicking a citation jumps to Sources, highlights it, and "Back to the text" returns', async () => {
      await citedPara(page).scrollIntoViewIfNeeded();
      await sleep(300);
      const before = await page.evaluate(() => window.scrollY);
      await pill(page, '4–6').click();
      await page.locator('#doc-source-4').waitFor({ timeout: 3000 });
      await sleep(250);
      const lit = await flashed(page);
      expect(['doc-source-4', 'doc-source-5', 'doc-source-6'].every((id) => lit.includes(id)), `rows 4–6 should all flash, got ${lit}`);
      await sleep(900);
      const inView = await page.locator('#doc-source-4').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      });
      expect(inView, 'source 4 should be scrolled into view');
      const focusId = await page.evaluate(() => document.activeElement?.id);
      expect(focusId === 'doc-source-4', `focus should move to the source row, got ${focusId}`);
      const back = page.getByRole('button', { name: 'Back to the text' });
      await back.waitFor({ timeout: 3000 });
      await app.shotTo('cite-desktop-sources-jump');
      await back.click();
      await sleep(1200);
      const after = await page.evaluate(() => window.scrollY);
      expect(Math.abs(after - before) < 40, `"Back to the text" should return to ${before}, got ${after}`);
      await back.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: a single pill highlights only its own source', async () => {
      await citedPara(page).scrollIntoViewIfNeeded();
      await sleep(200);
      await pill(page, '2').click();
      await sleep(400);
      const lit = await flashed(page);
      expect(JSON.stringify(lit) === JSON.stringify(['doc-source-2']), `only row 2 should flash, got ${lit}`);
      await page.getByRole('button', { name: 'Back to the text' }).click();
      await sleep(600);
    });

    await checks.step('desktop: unknown citation numbers stay plain text', async () => {
      const id = await createDocDirect(page, {
        title: 'QA citations unknown',
        content: '# QA citations\n\nKnown [1] and unknown [9] and a mixed group [1, 7].\n',
        sources: [{ n: 1, url: 'https://example.org/one', title: 'Only source', site: 'Example' }],
      });
      await openDoc(app, id);
      const para = page.locator('.urnd-prose p', { hasText: 'Known' }).first();
      const text = await para.innerText();
      expect(text.includes('unknown [9]'), `[9] should stay plain text: ${text}`);
      const pills = await para.locator('.cite-pill').allInnerTexts();
      expect(pills.length === 2 && pills.every((p) => p.replace(/[\s[\]]/g, '') === '1'), `expected two "1" pills (the unknown 7 dropped), got ${JSON.stringify(pills)}`);
      expect((await para.locator('.cite-missing').count()) === 0, 'no broken pills');
      await app.shotTo('cite-desktop-unknown', { el: para });
      await page.evaluate((id) => window.__urnd.db.docs.delete(id), id);
    });

    await checks.step('desktop: no console or page errors', async () => app.assertNoErrors());
    await app.close();
  }

  // ---------------------------------------------------------------- phone
  {
    const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light' });
    const { page } = app;
    const galleryId = await docIdByTitle(page, 'Block gallery');
    const sheet = () => page.getByRole('dialog').last();

    await checks.step('phone: a single citation opens a sheet with its source (domain shown once)', async () => {
      await openDoc(app, galleryId);
      await citedPara(page).scrollIntoViewIfNeeded();
      await pill(page, '1').tap();
      await sheet().waitFor({ timeout: 3000 });
      const text = await sheet().innerText();
      expect(/Source 1/.test(text), `title: ${text.slice(0, 80)}`);
      expect(text.includes('Example source 1'), 'names the source');
      const domains = text.match(/example\.com/g) ?? [];
      expect(domains.length === 1, `"example.com" should appear once, got ${domains.length}`);
      expect(await sheet().getByRole('link', { name: /open source/i }).isVisible(), 'has an Open source link');
      await app.shotTo('cite-phone-single');
      await page.keyboard.press('Escape');
      await sheet().waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('phone: a grouped citation [2, 3] lists both sources, whichever pill is tapped', async () => {
      for (const label of ['2', '3']) {
        await pill(page, label).tap();
        await sheet().waitFor({ timeout: 3000 });
        const text = await sheet().innerText();
        expect(/Sources 2, 3/.test(text), `title for ${label}: ${text.slice(0, 80)}`);
        expect(text.includes('Example source 2') && text.includes('Example source 3'), `both sources listed for ${label}`);
        const links = await sheet().getByRole('link', { name: /open source/i }).count();
        expect(links === 2, `each source has its own link (got ${links})`);
        if (label === '2') await app.shotTo('cite-phone-group');
        await sheet().getByRole('button', { name: /close/i }).first().tap();
        await sheet().waitFor({ state: 'detached', timeout: 3000 });
      }
    });

    await checks.step('phone: a range citation [4-6] lists all three sources', async () => {
      await pill(page, '4–6').tap();
      await sheet().waitFor({ timeout: 3000 });
      const text = await sheet().innerText();
      expect(/Sources 4–6/.test(text), `title: ${text.slice(0, 80)}`);
      for (const n of [4, 5, 6]) expect(text.includes(`Example source ${n}`), `lists source ${n}`);
      await app.shotTo('cite-phone-range');
    });

    await checks.step('phone: "Show in sources" closes the sheet, jumps and highlights every source; "Back to the text" returns', async () => {
      const before = await page.evaluate(() => window.scrollY);
      await sheet().getByRole('button', { name: /show in sources/i }).tap();
      await sheet().waitFor({ state: 'detached', timeout: 3000 });
      await page.locator('#doc-source-4.doc-flash').waitFor({ timeout: 3000 });
      const lit = await flashed(page);
      expect(['doc-source-4', 'doc-source-5', 'doc-source-6'].every((id) => lit.includes(id)), `rows 4–6 should flash, got ${lit}`);
      await sleep(900);
      await app.shotTo('cite-phone-sources');
      const back = page.getByRole('button', { name: 'Back to the text' });
      await back.waitFor({ timeout: 3000 });
      await back.tap();
      await sleep(1200);
      const after = await page.evaluate(() => window.scrollY);
      expect(Math.abs(after - before) < 60, `"Back to the text" should return to ${before}, got ${after}`);
    });

    await checks.step('phone: closing the sheet hands focus back to the pill', async () => {
      await citedPara(page).scrollIntoViewIfNeeded();
      await pill(page, '1').tap();
      await sheet().waitFor({ timeout: 3000 });
      await page.keyboard.press('Escape');
      await sheet().waitFor({ state: 'detached', timeout: 3000 });
      await sleep(200);
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
      expect(/^Source 1/.test(focused ?? ''), `focus should return to the pill, got ${focused}`);
    });

    await checks.step('phone: no console or page errors', async () => app.assertNoErrors());
    await app.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

process.exit(checks.summary() ? 0 : 1);
