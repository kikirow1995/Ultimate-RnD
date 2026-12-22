/**
 * Search and the command palette: Ctrl/Cmd+K and "/", documents by title, content and tag,
 * folders, commands (new research, settings, theme), typos, highlighting, keyboard use,
 * no results, research from the palette, recent searches and the phone search page.
 *
 *   node tests/e2e/qa-s-search.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { createDocDirect, createFolderDirect, devServer, horizontalOverflow, nav, openDev, sleep } from './qa-s-lib.mjs';

const checks = new Checks('qa-s search and palette');
/** QA_ONLY=<words> runs only the steps whose name contains them. */
const step = (name, fn) => (!process.env.QA_ONLY || name.includes(process.env.QA_ONLY) ? checks.step(name, fn) : undefined);
const server = await devServer();
const browser = await launch();

/** A small, known library on top of the demo data. */
async function addFixtures(page) {
  const folderId = await createFolderDirect(page, { name: 'Alloys Lab' });
  await createDocDirect(page, {
    title: 'Rare metals primer',
    content: '# Rare metals primer\n\nThe fictional element zephyrium appears in several aerospace alloys.\n\n## Supply\n\nMost zephyrium comes from two mines.',
    tags: ['metallurgy'],
    folderId,
  });
  return folderId;
}

const palette = (page) => page.getByRole('dialog', { name: 'Search and commands' });
const field = (page) => page.getByRole('combobox', { name: 'Search your library or type a command' });

async function typeQuery(page, q) {
  await field(page).fill(q);
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]')?.textContent?.includes('Getting your library ready'), null, { timeout: 10_000 });
  await sleep(350);
}

const selectedOption = (page) =>
  page.evaluate(() => {
    const input = document.querySelector('[role="combobox"]');
    const id = input?.getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)?.textContent?.trim() ?? '' : '';
  });

try {
  await step('palette (desktop dark): open, find by title, content, tag, folder; typos; highlight; keyboard', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await addFixtures(page);

    // Opens with Ctrl+K, focus in the field; Escape closes and gives focus back.
    const opener = page.getByRole('button', { name: /^Search/ }).first();
    await opener.focus();
    await page.keyboard.press('Control+k');
    await palette(page).waitFor();
    expect(await field(page).evaluate((el) => el === document.activeElement), 'focus starts in the field');
    await page.getByRole('group', { name: 'Recent documents' }).waitFor({ timeout: 10_000 });
    expect(await page.getByRole('group', { name: 'Recent documents' }).getByRole('option').count(), 'idle palette lists recent documents');
    await app.shotTo('palette-desktop-dark-idle');
    await page.keyboard.press('Escape');
    await palette(page).waitFor({ state: 'detached' });
    expect(await opener.evaluate((el) => el === document.activeElement), 'focus returns to what opened the palette');
    // "/" opens it too.
    await page.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press('/');
    await palette(page).waitFor();

    // Title
    await typeQuery(page, 'compound');
    const titleHit = page.getByRole('option', { name: /How compound interest builds wealth/ });
    expect(await titleHit.count(), 'title match');
    const marks = await palette(page).locator('mark').allInnerTexts();
    expect(marks.some((m) => /compound/i.test(m)), `matched words are highlighted: ${marks.join(', ')}`);
    await app.shotTo('palette-desktop-dark-title');
    // Content (word only in the body) with a snippet
    await typeQuery(page, 'zephyrium');
    expect(await page.getByRole('option', { name: /Rare metals primer/ }).count(), 'content match');
    expect((await palette(page).locator('mark').allInnerTexts()).some((m) => /zephyrium/i.test(m)), 'snippet highlights the body match');
    await app.shotTo('palette-desktop-dark-content');
    // Tag and folder
    await typeQuery(page, 'metallurgy');
    expect(await page.getByRole('option', { name: /metallurgy/ }).count(), 'tag match');
    await typeQuery(page, 'Alloys');
    expect(await page.getByRole('option', { name: /Alloys Lab/ }).count(), 'folder match');
    // Typos are fine
    await typeQuery(page, 'compund intrest');
    expect(await page.getByRole('option', { name: /How compound interest builds wealth/ }).count(), 'finds through typos');

    // Arrow keys move the selection; Enter opens it; the query is remembered.
    await typeQuery(page, 'zephyrium');
    const first = await selectedOption(page);
    await page.keyboard.press('ArrowDown');
    const second = await selectedOption(page);
    expect(first && second && first !== second, `arrow moves selection (${first.slice(0, 30)} → ${second.slice(0, 30)})`);
    await page.keyboard.press('ArrowUp');
    expect((await selectedOption(page)) === first, 'arrow up moves back');
    expect(/Rare metals primer/.test(first), `best match selected first: ${first.slice(0, 60)}`);
    // Tab stays inside the palette (jumps between sections).
    await page.keyboard.press('Tab');
    expect(await field(page).evaluate((el) => el === document.activeElement), 'Tab keeps focus in the palette');
    await page.keyboard.press('Shift+Tab');
    await typeQuery(page, 'zephyrium');
    await page.keyboard.press('Enter');
    await palette(page).waitFor({ state: 'detached' });
    await page.waitForFunction(() => location.hash.startsWith('#/doc/'));
    await page.getByRole('heading', { name: 'Rare metals primer' }).first().waitFor({ timeout: 10_000 });
    await sleep(400);
    const focusAfter = await page.evaluate(() => (document.activeElement?.closest('main') ? 'main' : document.activeElement?.tagName));
    expect(focusAfter === 'main', `after opening a result, focus is on the new page (${focusAfter})`);
    expect(await page.evaluate(() => JSON.stringify(localStorage)).then((s) => s.includes('zephyrium')), 'recent search saved');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('palette commands (desktop light): theme, settings, new research, no results, research now', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'light', key: true, seed: true });
    const { page } = app;
    await page.getByRole('heading', { level: 1 }).first().waitFor();

    await page.keyboard.press('Control+k');
    await typeQuery(page, 'dark theme');
    await page.getByRole('option', { name: /Switch to dark theme/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('urnd-settings'))).state.theme === 'dark', 'theme command saves the choice');

    await page.keyboard.press('Control+k');
    await typeQuery(page, 'usage');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/settings/usage');

    // Reopened straight after navigating, the palette keeps focus (the new page must not take it).
    await page.keyboard.press('Control+k');
    await sleep(600);
    expect(await field(page).evaluate((el) => el === document.activeElement), 'field focused when reopened right after navigating');
    await typeQuery(page, 'new research');
    expect(/New research/.test(await selectedOption(page)), 'command is the top result');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/new');

    // Nothing matches: say so, and offer to research it.
    await page.keyboard.press('Control+k');
    await typeQuery(page, 'qqqxxyyzz plorb');
    await palette(page).getByText('Nothing in your library matches').waitFor();
    expect(await page.getByRole('group', { name: 'Ask Claude' }).count(), 'research suggestion offered');
    await app.shotTo('palette-desktop-light-empty');
    // Ctrl+Enter researches straight away (mocked Claude).
    await typeQuery(page, 'Tidal energy in the Bristol Channel');
    await page.keyboard.press('Control+Enter');
    await page.waitForFunction(() => location.hash.startsWith('#/job/'), null, { timeout: 15_000 });
    for (let i = 0; i < 50 && !app.api.requests.some((r) => r.path === '/v1/messages'); i++) await sleep(200);
    expect(app.api.requests.some((r) => r.path === '/v1/messages'), 'research started');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('search page (phone light): field, results, filters, recent searches, empty state', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'light', key: true, seed: true });
    const { page } = app;
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await addFixtures(page);
    await nav(page, '/library');
    await page.locator('main').getByRole('link', { name: 'Search' }).first().click();
    await page.waitForFunction(() => location.hash === '#/search');
    const input = page.getByRole('searchbox', { name: 'Search your library' });
    await input.waitFor();
    await app.shotTo('search-phone-light-idle');

    await input.fill('zephyrium');
    await page.getByRole('link', { name: /Rare metals primer/ }).first().waitFor({ timeout: 10_000 });
    expect((await page.locator('main mark').allInnerTexts()).some((m) => /zephyrium/i.test(m)), 'results highlight the match');
    const filters = page.getByRole('group', { name: 'Show' });
    expect(await filters.count(), 'filter chips');
    await app.shotTo('search-phone-light-results');
    expect((await horizontalOverflow(page)).length === 0, `no overflow: ${await horizontalOverflow(page)}`);
    await page.getByRole('link', { name: /Rare metals primer/ }).first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/doc/'));
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/search');
    await input.waitFor();

    // Recent searches appear once the field is cleared.
    await input.fill('');
    await page.getByRole('region', { name: 'Recent searches' }).or(page.locator('section[aria-label="Recent searches"]')).first().waitFor({ timeout: 10_000 });
    expect(await page.locator('section[aria-label="Recent searches"]').getByText('zephyrium').count(), 'the search is in Recent searches');

    // Nothing matches.
    await input.fill('qqqxxyyzz plorb');
    await page.getByText(/Nothing matches/).first().waitFor({ timeout: 10_000 });
    await app.shotTo('search-phone-light-empty');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('palette on a phone (dark): full screen, Cancel closes', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('Control+k');
    await palette(page).waitFor();
    const box = await palette(page).boundingBox();
    expect(box.width >= 390 && box.height >= 600, `full screen on a phone (${box.width}x${box.height})`);
    await typeQuery(page, 'heat');
    await app.shotTo('palette-phone-dark-results');
    await palette(page).getByRole('button', { name: 'Cancel' }).click();
    await palette(page).waitFor({ state: 'detached' });
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
checks.summary();
