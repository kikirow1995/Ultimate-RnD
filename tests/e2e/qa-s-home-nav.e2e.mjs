/**
 * Daily use of the shell: Home at 0, 1 and many documents (phone and desktop, dark and light),
 * navigation (sidebar, tab bar, every route, 404, back/forward, skip link, focus, titles,
 * scroll), very long names, and resilience (damaged saved settings, a screen that fails).
 *
 *   node tests/e2e/qa-s-home-nav.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { GREETING, createDocDirect, createFolderDirect, devReady, devServer, evaluateSettled, horizontalOverflow, nav, openDev, sleep } from './qa-s-lib.mjs';

const checks = new Checks('qa-s home and navigation');
/** QA_ONLY=<words> runs only the steps whose name contains them. */
const step = (name, fn) => (!process.env.QA_ONLY || name.includes(process.env.QA_ONLY) ? checks.step(name, fn) : undefined);
const server = await devServer();
const browser = await launch();


async function homeReady(page) {
  await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 15_000 });
}

/** Wait until the page stops growing (lazy screens and live queries fill in after navigation). */
async function settled(page) {
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    if (h === last) return;
    last = h;
    await sleep(250);
  }
}

const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName.toLowerCase());

/** Viewport screenshots down the page (fixed bars stay in place, unlike a full-page shot). */
async function shotsDown(app, name, max = 3) {
  const { page } = app;
  const h = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  let i = 0;
  for (let y = 0; y < h[0] && i < max; y += Math.round(h[1] * 0.85), i++) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), y);
    await sleep(350);
    await app.shotTo(i ? `${name}-${i}` : name);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

try {
  await step('home with no documents (phone dark, desktop light)', async () => {
    for (const [device, theme] of [['phone', 'dark'], ['desktop', 'light']]) {
      const app = await openDev(browser, server.url, { device, theme, key: true });
      const { page } = app;
      await homeReady(page);
      expect((await page.title()) === 'Ultimate R&D', `Home title: ${await page.title()}`);
      expect(await page.getByLabel('What do you want to research?').isVisible(), 'quick research box');
      expect(await page.getByRole('button', { name: 'Research', exact: true }).isVisible(), 'Research button');
      expect(await page.getByRole('button', { name: 'Customise' }).first().isVisible(), 'Customise button');
      await page.getByRole('heading', { name: 'Try one of these' }).waitFor({ timeout: 10_000 });
      expect(await page.getByRole('heading', { name: 'How it works' }).count(), 'how it works for a new library');
      expect(!(await page.getByText('Connect Claude').count()), 'no connect card with a key');
      expect((await horizontalOverflow(page)).length === 0, `no overflow: ${await horizontalOverflow(page)}`);
      await sleep(600);
      await shotsDown(app, `home-${device}-${theme}-0docs`, 2);
      expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
      await app.close();
    }
  });

  await step('home with one document, and customise / research from the box', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true });
    const { page } = app;
    await homeReady(page);
    const id = await createDocDirect(page, {
      title: 'Heat pumps vs gas boilers',
      content: '# Heat pumps vs gas boilers\n\nRunning costs compared for a typical UK home.',
      tags: ['energy'],
      lastOpenedAt: Date.now() - 3_600_000,
    });
    await page.getByText('Heat pumps vs gas boilers').first().waitFor({ timeout: 10_000 });
    expect(!(await page.getByRole('heading', { name: 'Try one of these' }).count()), 'welcome content gives way to the library');
    expect(await page.getByRole('heading', { name: /At a glance/ }).count(), 'stats shown');
    expect(!(await page.getByRole('heading', { name: 'Tidy up your library' }).count()), 'no tidy-up for one document');
    await sleep(600);
    await app.shotTo('home-desktop-dark-1doc');

    // Customise carries the typed topic to the composer.
    const box = page.getByLabel('What do you want to research?');
    await box.fill('Solar panel payback in Scotland');
    await page.getByRole('button', { name: 'Customise' }).first().click();
    await page.waitForFunction(() => location.hash === '#/new');
    await page.getByText('Solar panel payback in Scotland').first().waitFor({ timeout: 10_000 }).catch(async () => {
      const v = await page.locator('textarea').first().inputValue();
      expect(v.includes('Solar panel payback'), `composer prefilled: ${v}`);
    });
    // Research from the box starts a run (mocked) and opens mission control.
    await nav(page, '/');
    await homeReady(page);
    await page.getByLabel('What do you want to research?').fill('Solar panel payback in Scotland');
    await page.getByRole('button', { name: 'Research', exact: true }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/job/'), null, { timeout: 15_000 });
    for (let i = 0; i < 50 && !app.api.requests.some((r) => r.path === '/v1/messages'); i++) await sleep(200);
    expect(app.api.requests.some((r) => r.path === '/v1/messages'), 'the run called Claude (mocked)');
    expect(id, 'doc created');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('home with many documents: sections, jobs, tidy-up (4 combos)', async () => {
    for (const [device, theme] of [['phone', 'dark'], ['phone', 'light'], ['desktop', 'dark'], ['desktop', 'light']]) {
      const app = await openDev(browser, server.url, { device, theme, key: true, seed: true });
      const { page } = app;
      await homeReady(page);
      // Enough loose documents for the tidy-up suggestion.
      const loose = await evaluateSettled(page, async () => (await window.__urnd.db.docs.toArray()).filter((d) => d.folderId === 'root' && !d.deletedAt).length);
      for (let i = loose; i < 6; i++) await createDocDirect(page, { title: `Loose note ${i + 1}`, content: 'Something to file.' });
      // One document half read, for "Continue reading".
      await evaluateSettled(page, async () => {
        const d = await window.__urnd.db.docs.filter((x) => !x.deletedAt && x.folderId !== 'root').first();
        await window.__urnd.db.docs.update(d.id, { readProgress: 0.4, lastOpenedAt: Date.now() - 600_000 });
      });
      await page.getByRole('heading', { name: 'Tidy up your library' }).waitFor({ timeout: 10_000 });
      for (const name of [/Continue reading/, /Recent documents|Your documents/, /Your library/, /At a glance/, /In progress/]) {
        expect(await page.getByRole('heading', { name }).count(), `${device} ${theme}: section ${name}`);
      }
      if (device === 'desktop') expect(await page.getByRole('heading', { name: 'Recent runs' }).count(), 'recent runs in the side column');
      expect((await horizontalOverflow(page)).length === 0, `${device}: no overflow: ${await horizontalOverflow(page)}`);
      await sleep(700);
      await shotsDown(app, `home-${device}-${theme}-many`, device === 'phone' ? 4 : 2);
      if (device === 'phone' && theme === 'dark') {
        // "Not now" hides the suggestion and remembers it.
        await page.getByRole('region', { name: 'Tidy up your library' }).getByRole('button', { name: 'Not now' }).click();
        await page.getByRole('heading', { name: 'Tidy up your library' }).waitFor({ state: 'detached' });
        await page.reload();
        await homeReady(page);
        await page.getByRole('heading', { name: /Recent documents|Your documents/ }).waitFor({ timeout: 10_000 });
        expect(!(await page.getByRole('heading', { name: 'Tidy up your library' }).count()), 'dismissal remembered');
      }
      expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
      await app.close();
    }
  });

  await step('desktop navigation: skip link, sidebar collapse, every route, 404, titles, focus, back/forward, scroll', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await homeReady(page);

    // Skip link is the first stop and moves focus to the main content.
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    expect(await skip.evaluate((el) => el === document.activeElement), 'skip link first in tab order');
    await sleep(350);
    const box = await skip.boundingBox();
    expect(box && box.y >= 0, `skip link visible when focused (y=${box?.y})`);
    await page.keyboard.press('Enter');
    expect((await activeId(page)) === 'main', 'skip link focuses main');

    // Sidebar collapse persists, with no flash of the wide sidebar on reload.
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    expect((await page.evaluate(() => document.documentElement.dataset.sidebar)) === 'collapsed', 'collapsed');
    await sleep(400);
    const w = await page.locator('aside[aria-label="Sidebar"]').evaluate((el) => el.getBoundingClientRect().width);
    expect(w <= 80, `collapsed width ${w}`);
    await app.shotTo('nav-desktop-dark-collapsed');
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    expect((await page.evaluate(() => document.documentElement.dataset.sidebar)) === 'collapsed', 'collapsed from the first paint after reload');
    await homeReady(page);
    for (const label of ['Home', 'Library', 'Activity', 'Favourites', 'Bin', 'Settings']) {
      expect(await page.getByRole('link', { name: label, exact: true }).first().isVisible(), `collapsed rail keeps ${label}`);
    }
    await page.getByRole('button', { name: 'Expand sidebar' }).first().click();
    expect((await page.evaluate(() => [document.documentElement.dataset.sidebar, localStorage.getItem('urnd-sidebar-collapsed')])).join() === 'open,', 'expanded and forgotten');

    // The Folders header stays put while the tree scrolls.
    for (let i = 0; i < 30; i++) await createFolderDirect(page, { name: `Project ${String(i + 1).padStart(2, '0')}` });
    await page.getByText('Project 30').first().waitFor({ timeout: 10_000 });
    const tree = page.locator('aside[aria-label="Sidebar"] .overflow-y-auto').first();
    const header = page.locator('aside[aria-label="Sidebar"]').getByText('Folders', { exact: true });
    const before = (await header.boundingBox()).y;
    const scrolled = await tree.evaluate((el) => {
      el.scrollTop = 400;
      return el.scrollTop;
    });
    await sleep(150);
    expect(scrolled > 100, `folder tree scrolls (${scrolled})`);
    expect(Math.abs((await header.boundingBox()).y - before) < 1, 'Folders header fixed while the tree scrolls');
    expect(await page.getByRole('link', { name: 'Settings', exact: true }).first().isVisible(), 'Settings stays visible at the bottom');
    await app.shotTo('nav-desktop-dark-folders-scrolled');

    // Every route: a heading, a title, focus on main after navigating from the sidebar.
    const doc = await page.evaluate(async () => (await window.__urnd.db.docs.filter((d) => !d.deletedAt).first()).id);
    const job = await page.evaluate(async () => (await window.__urnd.db.jobs.toCollection().first()).id);
    const folder = await page.evaluate(async () => (await window.__urnd.db.folders.toCollection().first()).id);
    const routes = [
      ['/library', /^Library · /],
      [`/library/${folder}`, / · Ultimate R&D$/],
      [`/doc/${doc}`, / · Ultimate R&D$/],
      ['/new', /^New research · /],
      [`/job/${job}`, / · Ultimate R&D$/],
      ['/activity', /^Activity · /],
      ['/search', /^Search · /],
      ['/settings', /^Claude account · Settings|^Settings · /],
      ['/settings/research', /^Research defaults · Settings · /],
      ['/trash', /^Bin · /],
      ['/favorites', /^Favourites · /],
      ['/tags/energy', /^#energy · /],
      ['/', /^Ultimate R&D$/],
    ];
    for (const [path, title] of routes) {
      await nav(page, path);
      await page.locator('main h1, main h2').first().waitFor({ timeout: 15_000 });
      await sleep(250);
      const t = await page.title();
      expect(title.test(t), `${path}: title "${t}"`);
      expect(!/Something went wrong|Page not found/.test(await page.locator('main').innerText()), `${path} renders`);
    }

    // Clicking in the sidebar moves focus to the page.
    await page.getByRole('link', { name: 'Library', exact: true }).first().click();
    await page.waitForFunction(() => location.hash === '#/library');
    await sleep(200);
    expect((await activeId(page)) === 'main', `focus moved to main after navigation (${await activeId(page)})`);

    // 404
    await nav(page, '/no/such/page');
    await page.getByRole('heading', { level: 1, name: 'Page not found' }).waitFor({ timeout: 10_000 });
    expect((await page.title()) === 'Page not found · Ultimate R&D', `404 title: ${await page.title()}`);
    expect(page.url().includes('#/no/such/page'), 'the address stays, so it can be corrected');
    await app.shotTo('nav-desktop-dark-404');
    await page.getByRole('link', { name: 'Back to Home' }).click();
    await homeReady(page);

    // Back and forward.
    await page.getByRole('link', { name: 'Library', exact: true }).first().click();
    await page.waitForFunction(() => location.hash === '#/library');
    await page.getByRole('link', { name: 'Activity', exact: true }).first().click();
    await page.waitForFunction(() => location.hash === '#/activity');
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/library');
    await page.goForward();
    await page.waitForFunction(() => location.hash === '#/activity');
    await sleep(200);
    expect((await page.title()).startsWith('Activity'), 'title follows back/forward');

    // Scroll: new pages start at the top; Back restores where you were.
    await nav(page, '/library');
    await page.locator('main h1').first().waitFor();
    for (let i = 0; i < 24; i++) await createDocDirect(page, { title: `Scroll filler ${i + 1}`, content: 'Filler.' });
    await page.getByText('Scroll filler 24').first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
    await sleep(300);
    expect((await page.evaluate(() => window.scrollY)) > 500, 'library scrolls');
    // Clicking may scroll the card into view first, so what counts is the position at the click.
    await page.evaluate(() => addEventListener('click', () => (window.__clickY = scrollY), { capture: true, once: true }));
    await page.getByText('Scroll filler 3', { exact: true }).first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/doc/'));
    const y = await page.evaluate(() => window.__clickY);
    expect(y > 500, `position at the click (${y})`);
    await sleep(400);
    expect((await page.evaluate(() => window.scrollY)) < 5, 'a new page opens at the top');
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/library');
    await sleep(900);
    const back = await page.evaluate(() => window.scrollY);
    expect(Math.abs(back - y) < 60, `Back restores the scroll position (${back} vs ${y})`);
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('phone navigation: tab bar, safe area, search button, long names', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'light', key: true, seed: true });
    const { page } = app;
    await homeReady(page);
    const tabbar = page.locator('nav[aria-label="Main navigation"]');
    expect(await tabbar.isVisible(), 'tab bar visible');
    expect((await tabbar.getByRole('link', { name: /^Home/ }).getAttribute('aria-current')) === 'page', 'Home tab marked current');
    await tabbar.getByRole('link', { name: /^Library/ }).click();
    await page.waitForFunction(() => location.hash === '#/library');
    expect((await tabbar.getByRole('link', { name: /^Library/ }).getAttribute('aria-current')) === 'page', 'Library tab marked current');
    expect((await tabbar.getByRole('link', { name: /^Home/ }).getAttribute('aria-current')) === null, 'Home no longer current');
    expect(await tabbar.getByRole('link', { name: /^Activity\s*,\s*\d+ running$/ }).count(), 'the running badge is read out with the tab');

    // Safe area: simulate an iPhone home indicator (34px) and check nothing hides behind the bar.
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '34px'));
    const pad = await tabbar.evaluate((el) => getComputedStyle(el).paddingBottom);
    expect(pad === '34px', `tab bar pads for the home indicator (${pad})`);
    await page.locator('main a[href^="#/doc/"]').first().waitFor({ timeout: 15_000 });
    await settled(page);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await sleep(600);
    const gap = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Main navigation"]').getBoundingClientRect();
      let worst = null;
      for (const e of document.querySelectorAll('main a, main button')) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height || r.top >= innerHeight || r.bottom <= 0) continue;
        if (getComputedStyle(e).visibility === 'hidden' || e.closest('[inert],[aria-hidden="true"]')) continue;
        if (!worst || r.bottom > worst.bottom) worst = { bottom: r.bottom, what: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40) };
      }
      return { gap: nav.top - worst.bottom, what: worst.what, atBottom: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1, y: scrollY, sh: document.documentElement.scrollHeight };
    });
    expect(gap.atBottom, `scrolled to the end of the page (${gap.y} + viewport vs ${gap.sh})`);
    expect(gap.gap >= 0, `last control clears the tab bar (gap ${gap.gap}px at "${gap.what}")`);
    await app.shotTo('nav-phone-light-safe-area');
    await page.evaluate(() => document.documentElement.style.removeProperty('--safe-bottom'));

    // Search from any page header (not only Home).
    for (const path of ['/library', '/activity', '/settings']) {
      await nav(page, path);
      const btn = page.locator('main').getByRole('link', { name: 'Search' }).first();
      await btn.waitFor({ timeout: 10_000 });
      const b = await btn.boundingBox();
      expect(b.width >= 36 && b.height >= 36, `${path}: search button is a decent target (${b.width}x${b.height})`);
    }
    await page.locator('main').getByRole('link', { name: 'Search' }).first().click();
    await page.waitForFunction(() => location.hash === '#/search');
    await page.getByRole('searchbox').or(page.getByRole('combobox')).or(page.locator('main input')).first().waitFor({ timeout: 10_000 });

    // The tab bar steps aside on a document.
    const doc = await page.evaluate(async () => (await window.__urnd.db.docs.filter((d) => !d.deletedAt).first()).id);
    await nav(page, `/doc/${doc}`);
    await page.locator('main h1').first().waitFor({ timeout: 15_000 });
    await sleep(300);
    expect(!(await tabbar.isVisible()), 'tab bar hidden while reading');

    // Very long names never break the layout.
    const long = 'An extraordinarily long folder name about the comparative economics of residential heat pumps versus condensing gas boilers in cold climates';
    const folderId = await createFolderDirect(page, { name: long });
    const docId = await createDocDirect(page, {
      title: `${long}: a deliberately verbose document title that keeps going well past any sensible length`,
      content: '# Long\n\nSupercalifragilisticexpialidociousandthensomemorewithoutanybreakingopportunitiesatallhere.',
      folderId,
      tags: ['averyveryveryverylongtagnamewithoutspaces'],
    });
    for (const path of ['/', '/library', `/library/${folderId}`, `/doc/${docId}`, '/search']) {
      await nav(page, path);
      await page.locator('main h1, main h2').first().waitFor({ timeout: 15_000 });
      await sleep(500);
      const over = await horizontalOverflow(page);
      expect(over.length === 0, `${path}: no overflow with long names: ${over.join(' | ')}`);
      expect((await page.evaluate(() => document.documentElement.scrollWidth)) <= 393, `${path}: page width stays at the viewport`);
    }
    await nav(page, `/library/${folderId}`);
    await sleep(500);
    await app.shotTo('nav-phone-light-long-folder');
    await nav(page, `/doc/${docId}`);
    await sleep(500);
    await app.shotTo('nav-phone-light-long-doc');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('resilience: damaged saved settings and a failing screen', async () => {
    // Settings saved by an older or broken build: wrong types everywhere.
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true });
    const { page } = app;
    await homeReady(page);
    await page.evaluate(() => {
      localStorage.setItem(
        'urnd-settings',
        JSON.stringify({
          state: { onboarded: true, theme: 42, accent: 'neon', liveModels: null, defaults: { agents: 'many', models: null, effort: 'turbo' }, maxParallel: -5, readingSize: { big: true } },
          version: 1,
        }),
      );
    });
    await page.reload();
    await homeReady(page);
    for (const path of ['/settings/account', '/settings/research', '/settings/appearance', '/new']) {
      await nav(page, path);
      await page.locator('main h1, main h2').first().waitFor({ timeout: 15_000 });
      await sleep(300);
      expect(!/Something went wrong/.test(await page.locator('main').innerText()), `${path} survives damaged settings`);
    }
    const html = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, accent: document.documentElement.dataset.accent }));
    expect(html.theme === 'dark' && html.accent === 'solar', `falls back to defaults: ${JSON.stringify(html)}`);

    // Not even JSON: the app still starts (onboarding again rather than a blank screen).
    await page.evaluate(() => localStorage.setItem('urnd-settings', '{not json'));
    await page.reload();
    await page.locator('main h1').first().waitFor({ timeout: 15_000 });
    expect(!/Something went wrong/.test(await page.locator('main').innerText()), 'unreadable settings do not brick the app');
    expect(!app.errors.filter((e) => !/urnd-settings|JSON/.test(e)).length, `errors: ${app.errors.join('\n')}`);
    await app.close();

    // A screen whose code fails to load shows the friendly card with Reload.
    const app2 = await openDev(browser, server.url, { device: 'phone', theme: 'light', key: true, allowErrors: [/dynamically imported module|ActivityPage|Failed to load resource|render error|The above error/] });
    await homeReady(app2.page);
    await app2.page.route(/\/src\/features\/research\/ActivityPage\.tsx/, (r) => r.abort('failed'));
    await nav(app2.page, '/activity');
    const card = app2.page.getByRole('heading', { level: 1, name: /An update is ready|Something went wrong/ });
    await card.waitFor({ timeout: 15_000 });
    expect(await app2.page.getByRole('button', { name: 'Reload' }).isVisible(), 'Reload offered');
    await app2.shotTo('resilience-phone-light-error-card');
    // The rest of the shell keeps working.
    await app2.page.locator('nav[aria-label="Main navigation"]').getByRole('link', { name: /^Library/ }).click();
    await app2.page.getByRole('heading', { level: 1, name: /Library/ }).waitFor({ timeout: 15_000 });
    await app2.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
checks.summary();
