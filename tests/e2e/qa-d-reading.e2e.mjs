/**
 * Document journey, part 3: reading chrome. Hero (rename the title in place, add and remove
 * tags), "At a glance" collapse remembered, contents rail scroll-spy and the phone Contents
 * sheet, the reading progress bar, the saved reading position with "Continue where you left
 * off", reading settings applied live, and the keyboard shortcuts (ignored while typing).
 *
 *   node tests/e2e/qa-d-reading.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { devServer, docIdByTitle, openDoc, openSeeded, settledTop, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-reading');
const server = await devServer();
const browser = await launch();
const SAMPLE = 'How compound interest builds wealth';

const dbDoc = (page, id) => page.evaluate((id) => window.__urnd.db.docs.get(id), id);
const focusInfo = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"` : 'none';
  });
const isBody = (page) => page.evaluate(() => !document.activeElement || document.activeElement === document.body);

try {
  // ---------------------------------------------------------------- desktop
  {
    const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark' });
    const { page } = app;
    const sampleId = await docIdByTitle(page, SAMPLE);
    // A private copy, so renaming and tagging do not disturb other checks.
    const id = await page.evaluate(async (sid) => {
      const repo = await import('/src/db/repo.ts');
      const src = await window.__urnd.db.docs.get(sid);
      const d = await repo.createDoc({ ...src, id: undefined, title: 'QA reading copy', tags: ['finance'], readProgress: undefined, favorite: false });
      return d.id;
    }, sampleId);

    await checks.step('desktop: the title renames in place (Enter saves, Escape cancels) and focus comes back', async () => {
      await openDoc(app, id);
      await page.evaluate(() => localStorage.removeItem('urnd-doc-glance-collapsed'));
      const title = page.locator('#doc-title button');
      await title.focus();
      await page.keyboard.press('Enter');
      const area = page.getByRole('textbox', { name: 'Document title' });
      await area.waitFor({ timeout: 3000 });
      expect(await area.evaluate((el) => document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length), 'the field is focused with the title selected');
      await app.shotTo('reading-desktop-title-editing', { el: page.locator('article header, article').first() });
      await page.keyboard.type('Compound interest, the long game');
      await page.keyboard.press('Enter');
      await page.locator('#doc-title', { hasText: 'Compound interest, the long game' }).waitFor({ timeout: 3000 });
      await sleep(200);
      expect((await dbDoc(page, id)).title === 'Compound interest, the long game', 'the new title is saved');
      expect(!(await isBody(page)), `after renaming, keyboard focus should return to the title (got ${await focusInfo(page)})`);
      // Escape cancels.
      await page.locator('#doc-title button').click();
      await area.waitFor({ timeout: 3000 });
      await page.keyboard.type('Something else');
      await page.keyboard.press('Escape');
      await sleep(200);
      expect((await page.locator('#doc-title').innerText()).includes('Compound interest, the long game'), 'Escape keeps the old title');
      expect((await dbDoc(page, id)).title === 'Compound interest, the long game', 'Escape saves nothing');
      expect(!(await isBody(page)), `after Escape, focus should return to the title (got ${await focusInfo(page)})`);
      // An empty title is not saved.
      await page.locator('#doc-title button').click();
      await area.fill('   ');
      await page.keyboard.press('Enter');
      await sleep(200);
      expect((await dbDoc(page, id)).title === 'Compound interest, the long game', 'a blank title is ignored');
    });

    await checks.step('desktop: tags add (normalised, comma-separated) and remove, keeping keyboard focus', async () => {
      const group = page.getByRole('group', { name: 'Tags' });
      await group.getByRole('button', { name: /edit tags|add tags/i }).click();
      const field = group.getByRole('textbox', { name: 'Add a tag' });
      await field.waitFor({ timeout: 3000 });
      expect(await field.evaluate((el) => document.activeElement === el), 'the tag field is focused');
      await field.type('#Personal  Finance, Savings');
      await page.keyboard.press('Enter');
      await sleep(250);
      let tags = (await dbDoc(page, id)).tags;
      expect(JSON.stringify(tags) === JSON.stringify(['finance', 'personal finance', 'savings']), `tags: ${JSON.stringify(tags)}`);
      await app.shotTo('reading-desktop-tags-editing', { el: group });
      // The 20px remove button takes taps a few pixels around it too.
      const hit = await group.getByRole('button', { name: 'Remove tag savings' }).evaluate((b) => {
        const r = b.getBoundingClientRect();
        const at = (x, y) => b.contains(document.elementFromPoint(x, y));
        return [at(r.left - 4, r.top + r.height / 2), at(r.right + 4, r.top + r.height / 2), at(r.left + r.width / 2, r.top - 4), at(r.left + r.width / 2, r.bottom + 4)];
      });
      expect(hit.every(Boolean), `remove button hit area reaches 4px around it: ${JSON.stringify(hit)}`);
      await group.getByRole('button', { name: 'Remove tag savings' }).click();
      await sleep(250);
      tags = (await dbDoc(page, id)).tags;
      expect(JSON.stringify(tags) === JSON.stringify(['finance', 'personal finance']), `after removing: ${JSON.stringify(tags)}`);
      expect(!(await isBody(page)), `after removing a tag, focus should stay in the tags (got ${await focusInfo(page)})`);
      await group.getByRole('button', { name: 'Done' }).click();
      await sleep(150);
      expect(!(await isBody(page)), `after Done, focus should return to "Edit tags" (got ${await focusInfo(page)})`);
      const links = await group.getByRole('link').allInnerTexts();
      expect(links.join('|') === '#finance|#personal finance', `tag links: ${links.join('|')}`);
      expect((await group.getByRole('link').first().getAttribute('href'))?.includes('tag'), 'tags link to their tag page');
    });

    await checks.step('desktop: "At a glance" collapses and the choice is remembered', async () => {
      const toggle = page.getByRole('button', { name: /at a glance/i });
      expect((await toggle.getAttribute('aria-expanded')) === 'true', 'starts expanded');
      await toggle.click();
      await sleep(400);
      expect((await toggle.getAttribute('aria-expanded')) === 'false', 'collapses');
      expect(/key takeaways/.test(await toggle.innerText()), 'shows the takeaway count when collapsed');
      await app.shotTo('reading-desktop-glance-collapsed', { el: page.locator('.doc-glance') });
      await page.reload();
      await page.locator('#doc-title').waitFor();
      expect((await page.getByRole('button', { name: /at a glance/i }).getAttribute('aria-expanded')) === 'false', 'still collapsed after a reload');
      await page.getByRole('button', { name: /at a glance/i }).click();
      await sleep(400);
      expect((await page.getByRole('button', { name: /at a glance/i }).getAttribute('aria-expanded')) === 'true', 'expands again');
    });

    await checks.step('desktop: contents rail follows the section being read; clicking jumps there', async () => {
      const rail = page.getByRole('complementary', { name: 'Contents' });
      await rail.waitFor({ timeout: 5000 });
      const entries = rail.getByRole('navigation', { name: 'Sections' }).getByRole('button');
      expect((await entries.count()) >= 8, 'the rail lists the sections');
      await entries.filter({ hasText: 'The rule of 72' }).click();
      const heading = page.locator('.urnd-prose h2', { hasText: 'The rule of 72' });
      const top = await settledTop(heading);
      const bar = await page.evaluate(() => document.querySelector('.doc-chrome.fixed')?.getBoundingClientRect().bottom ?? 0);
      expect(top >= bar + 8 && top < bar + 80, `the heading lands just below the top bar (top=${top}, bar ends at ${Math.round(bar)})`);
      const marked = await rail.locator('[aria-current="location"]').waitFor({ timeout: 5000 }).then(() => true, () => false);
      if (!marked) {
        // Say why: which headings the rail knows, whether each is on the page (and only once), and where.
        const why = await page.evaluate(() =>
          [...document.querySelectorAll('[aria-label="Contents"] [data-toc-id]')].map((b) => {
            const id = b.getAttribute('data-toc-id');
            const all = document.querySelectorAll(`[id="${CSS.escape(id)}"]`);
            const el = document.getElementById(id);
            return `${id}: ${all.length}x top=${el ? Math.round(el.getBoundingClientRect().top) : 'none'}`;
          }),
        );
        console.log(`      scroll-spy marked nothing at y=${await page.evaluate(() => Math.round(scrollY))}:\n        ${why.join('\n        ')}`);
      }
      const current = marked ? await rail.locator('[aria-current="location"]').innerText() : '(nothing)';
      expect(current === 'The rule of 72', `scroll-spy marks the section (got "${current}")`);
      // Scroll by hand to another section.
      await page.locator('.urnd-prose h2', { hasText: 'A short history' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100));
      await sleep(600);
      const now = await rail.locator('[aria-current="location"]').innerText();
      expect(now === 'A short history', `scroll-spy follows manual scrolling (got "${now}")`);
      const pct = await rail.getByRole('progressbar', { name: 'Reading progress' }).getAttribute('aria-valuenow');
      expect(Number(pct) > 30, `reading progress moves (${pct}%)`);
      await app.shotTo('reading-desktop-rail');
    });

    await checks.step('desktop: the reading progress line runs along the top bar', async () => {
      const scale = await page.evaluate(() => {
        const bar = [...document.querySelectorAll('.doc-chrome [aria-hidden] > div.bg-accent')].map((el) => el.style.transform);
        return bar[0] ?? '';
      });
      const m = /scaleX\(([\d.]+)\)/.exec(scale);
      expect(m && Number(m[1]) > 0.3 && Number(m[1]) < 1, `progress line scale: ${scale}`);
    });

    await checks.step('desktop: the reading position is saved and offered back ("Continue where you left off")', async () => {
      await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.5));
      await sleep(400);
      await page.mouse.wheel(0, 120);
      await sleep(2600);
      const saved = (await dbDoc(page, id)).readProgress;
      expect(typeof saved === 'number' && saved > 0.4 && saved < 0.65, `saved progress: ${saved}`);
      await page.reload();
      await page.locator('#doc-title').waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      const resume = page.getByRole('button', { name: /continue where you left off/i });
      await resume.waitFor({ timeout: 5000 });
      expect(/\d+%/.test(await resume.innerText()), 'shows the percentage');
      await app.shotTo('reading-desktop-continue');
      await resume.click();
      await sleep(1200);
      const frac = await page.evaluate(() => window.scrollY / (document.documentElement.scrollHeight - innerHeight));
      expect(Math.abs(frac - saved) < 0.06, `jumps back to ${saved} (now ${frac.toFixed(3)})`);
      await resume.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: reading settings (size, typeface, theme) apply live', async () => {
      const prose = page.locator('.urnd-prose').first();
      const before = await prose.evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), font: getComputedStyle(el).fontFamily }));
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: /reading settings/i }).click();
      const sheet = page.getByRole('dialog', { name: 'Reading' });
      await sheet.waitFor({ timeout: 3000 });
      await app.shotTo('reading-desktop-settings');
      const size = sheet.getByRole('radiogroup', { name: 'Text size' }).or(sheet.getByRole('group', { name: 'Text size' }));
      // Four growing "A"s on screen, but a screen reader needs the sizes' names (as in Settings).
      const names = await size.getByRole('radio').evaluateAll((els) => els.map((el) => el.textContent?.replace(/^A/, '').trim()));
      expect(JSON.stringify(names) === JSON.stringify(['Small', 'Default', 'Large', 'Larger']), `text sizes have names: ${JSON.stringify(names)}`);
      expect((await size.getByRole('radio', { name: 'Larger', exact: true }).count()) === 1, 'the largest size is called "Larger"');
      await size.locator('button, [role="radio"]').last().click();
      await sleep(250);
      const bigger = await prose.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(bigger > before.size, `text size grows (${before.size} → ${bigger})`);
      const face = sheet.getByRole('radiogroup', { name: 'Typeface' }).or(sheet.getByRole('group', { name: 'Typeface' }));
      await face.getByText('Sans').click();
      await sleep(250);
      const font = await prose.evaluate((el) => getComputedStyle(el).fontFamily);
      expect(font !== before.font, `typeface changes (${before.font} → ${font})`);
      const themeGroup = sheet.getByRole('radiogroup', { name: 'Theme' }).or(sheet.getByRole('group', { name: 'Theme' }));
      const bgBefore = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      await themeGroup.getByText('Light').click();
      await sleep(400);
      const bgAfter = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bgAfter !== bgBefore, `the theme switches live (${bgBefore} → ${bgAfter})`);
      await app.shotTo('reading-desktop-settings-applied');
      // Back to the defaults for the rest of the run.
      await size.locator('button, [role="radio"]').nth(1).click();
      await face.getByText('Serif').click();
      await themeGroup.getByText('Dark').click();
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: keyboard shortcuts A, T, F, E, M, D and Esc', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      // Shortcuts are quiet while a dialog or menu is open: make sure the last one has gone.
      const open = await page
        .waitForFunction(() => !document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]'), null, { timeout: 5000 })
        .then(() => '')
        .catch(() => page.evaluate(() => [...document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="menu"]')].map((el) => el.getAttribute('aria-label') || el.textContent.slice(0, 40)).join(' | ')));
      expect(!open, `nothing is left open: ${open}`);
      await page.evaluate(() => document.activeElement?.blur());
      // A: Ask panel; Esc closes it.
      await page.keyboard.press('a');
      await page.getByRole('button', { name: 'Ask', exact: true }).and(page.locator('[aria-pressed="true"]')).waitFor({ timeout: 3000 });
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ask', exact: true }).and(page.locator('[aria-pressed="false"]')).waitFor({ timeout: 3000 });
      // T: Contents sheet.
      await page.keyboard.press('t');
      await page.getByRole('dialog', { name: 'Contents' }).waitFor({ timeout: 3000 });
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Contents' }).waitFor({ state: 'detached', timeout: 3000 });
      // F: favourite on and off.
      await page.keyboard.press('f');
      await sleep(300);
      expect((await dbDoc(page, id)).favorite === true, 'F adds to Favourites');
      await page.keyboard.press('f');
      await sleep(300);
      expect(!(await dbDoc(page, id)).favorite, 'F again removes it');
      // E: Edit with AI sheet.
      await page.keyboard.press('e');
      const edit = page.getByRole('dialog').filter({ hasText: /edit with ai|what should change|edit/i }).last();
      await edit.waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');
      await edit.waitFor({ state: 'detached', timeout: 3000 });
      // M: Markdown editor.
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('m');
      const editor = page.getByRole('dialog', { name: /edit markdown|markdown/i }).last();
      await editor.waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');
      await editor.waitFor({ state: 'detached', timeout: 3000 });
      // D: Go deeper.
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('d');
      const deeper = page.getByRole('dialog').last();
      await deeper.waitFor({ timeout: 5000 });
      expect(/deeper|follow-up/i.test(await deeper.innerText()), 'D opens Go deeper');
      await page.keyboard.press('Escape');
      await deeper.waitFor({ state: 'detached', timeout: 3000 });
    });

    await checks.step('desktop: shortcuts stay quiet while typing', async () => {
      const group = page.getByRole('group', { name: 'Tags' });
      await group.getByRole('button', { name: /edit tags|add tags/i }).click();
      const field = group.getByRole('textbox', { name: 'Add a tag' });
      await field.waitFor();
      await field.type('atfemd');
      await sleep(300);
      expect((await field.inputValue()) === 'atfemd', 'the letters go into the field');
      expect((await page.getByRole('dialog').count()) === 0, 'no sheet opened');
      expect((await page.getByRole('button', { name: 'Ask', exact: true }).getAttribute('aria-pressed')) === 'false', 'the Ask panel stayed shut');
      expect(!(await dbDoc(page, id)).favorite, 'favourite unchanged');
      await page.keyboard.press('Escape');
    });

    await checks.step('desktop: no console or page errors', async () => app.assertNoErrors());
    await page.evaluate((id) => window.__urnd.db.docs.delete(id), id);
    await app.close();
  }

  // ---------------------------------------------------------------- phone
  {
    const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light' });
    const { page } = app;
    const sampleId = await docIdByTitle(page, SAMPLE);

    await checks.step('phone: the hero, At a glance and toolbar look right', async () => {
      await openDoc(app, sampleId);
      await sleep(600);
      await app.shotTo('reading-phone-top');
      const toolbar = page.getByRole('toolbar', { name: 'Document actions' }).or(page.locator('[aria-label="Document actions"]'));
      expect(await toolbar.first().isVisible(), 'the phone toolbar is visible');
    });

    await checks.step('phone: Contents sheet lists sections, marks the current one and jumps', async () => {
      await page.locator('.urnd-prose h2', { hasText: 'The formula' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
      await sleep(600);
      // Scrolling down tucks the toolbar away; a small scroll up brings it back.
      await page.evaluate(() => window.scrollBy(0, -30));
      await sleep(500);
      await page.locator('[aria-label="Document actions"]').getByRole('button', { name: 'Contents' }).tap();
      const sheet = page.getByRole('dialog', { name: 'Contents' });
      await sheet.waitFor({ timeout: 3000 });
      await sleep(300);
      const current = await sheet.locator('[aria-current="location"]').innerText();
      expect(current === 'The formula', `current section: "${current}"`);
      await app.shotTo('reading-phone-contents');
      await sheet.getByRole('button', { name: 'A short history' }).tap();
      await sheet.waitFor({ state: 'detached', timeout: 3000 });
      const top = await settledTop(page.locator('.urnd-prose h2', { hasText: 'A short history' }));
      const bar = await page.evaluate(() => document.querySelector('.doc-chrome.fixed')?.getBoundingClientRect().bottom ?? 0);
      expect(top >= bar + 8 && top < bar + 80, `the heading lands just below the top bar (top=${top}, bar ends at ${Math.round(bar)})`);
      const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
      expect(focused === 'A short history', `focus moves to the heading (got "${focused}")`);
    });

    await checks.step('phone: the top bar shows the title and the progress line once scrolled', async () => {
      await app.shotTo('reading-phone-scrolled');
      const back = page.getByRole('button', { name: 'Back to top' });
      expect(await back.isVisible(), 'the title appears in the bar');
    });

    await checks.step('phone: no console or page errors', async () => app.assertNoErrors());
    await app.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

process.exit(checks.summary() ? 0 : 1);
