/**
 * Accessibility of the app shell, measured in a real browser in both themes:
 * - structure: one main landmark, one h1 and no skipped heading levels, landmarks with
 *   distinct names, a name for every control, field and image;
 * - text contrast (WCAG AA, from computed colours) on every shell route, phone and desktop;
 * - keyboard: the skip link, a visible focus indicator at 3:1 or more on every stop (each
 *   accent on light, where the bright accents are weakest), the palette, a confirm sheet and a
 *   card menu that keep focus inside and give it back;
 * - toasts: announced politely, and they wait while the pointer or focus is on them;
 * - reduced motion, from the system or the in-app switch;
 * - hover styles only for pointers that hover;
 * - touch targets (24px, WCAG 2.5.8) and reflow at 320px (1.4.10) on a phone.
 * Other people's pages (library, activity, research, documents) are checked too, but what
 * fails there is printed as a NOTE rather than failing the run.
 *
 *   node tests/e2e/qa-s-a11y.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import {
  devServer,
  evaluateSettled,
  focusIndicator,
  horizontalOverflow,
  nav,
  openDev,
  sleep,
  textContrastFailures,
  unnamedControls,
} from './qa-s-lib.mjs';

const checks = new Checks('qa-s a11y');
/** QA_ONLY=<words> runs only the steps whose name contains them. */
const only = process.env.QA_ONLY?.split('|');
const step = (name, fn) => (!only || only.some((o) => name.includes(o)) ? checks.step(name, fn) : undefined);
const server = await devServer();
const browser = await launch();
const notes = [];
const note = (msg) => {
  notes.push(msg);
  console.log(`    NOTE ${msg}`);
};

const SHELL = ['/', '/search', '/settings/account', '/settings/research', '/settings/appearance', '/settings/usage', '/settings/data', '/settings/install', '/settings/about', '/nope'];
const OTHERS = ['/library', '/activity', '/new', '/favorites', '/trash'];
const ACCENTS = ['solar', 'ion', 'volt', 'rose', 'iris', 'gold', 'mint'];

/** Wait for the route's heading (shell routes all have one) and for entrance animations to finish. */
async function settle(page, { heading = true } = {}) {
  await page
    .locator('main h1')
    .first()
    .waitFor({ timeout: heading ? 15_000 : 4000 })
    .catch((err) => {
      if (heading) throw err;
    });
  await sleep(1300);
}

/** Landmarks, headings, and names for fields and images. */
async function structure(page) {
  return page.evaluate(() => {
    const visible = (el) => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"], [inert]');
    const problems = [];
    const mains = [...document.querySelectorAll('main, [role="main"]')].filter(visible);
    if (mains.length !== 1) problems.push(`${mains.length} main landmarks`);
    const level = (h) => Number(h.getAttribute('aria-level') ?? h.tagName.slice(1));
    const headings = [...(mains[0]?.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]') ?? [])].filter(
      (h) => visible(h) && !h.closest('[aria-modal="true"]'),
    );
    const h1s = headings.filter((h) => level(h) === 1);
    if (h1s.length !== 1) problems.push(`${h1s.length} h1 headings: ${h1s.map((h) => h.textContent.trim().slice(0, 30)).join(' | ')}`);
    if (headings[0] && level(headings[0]) !== 1) problems.push(`first heading is h${level(headings[0])} "${headings[0].textContent.trim().slice(0, 30)}"`);
    for (let i = 1; i < headings.length; i++) {
      if (level(headings[i]) > level(headings[i - 1]) + 1) {
        problems.push(`heading skips from h${level(headings[i - 1])} to h${level(headings[i])}: "${headings[i].textContent.trim().slice(0, 30)}"`);
      }
    }
    // Landmarks of one kind need names that tell them apart.
    const nameOf = (el) => {
      if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
      const ids = el.getAttribute('aria-labelledby');
      return ids ? ids.split(' ').map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ') : '';
    };
    const roleOf = (el) => el.getAttribute('role') ?? { NAV: 'navigation', ASIDE: 'complementary', SECTION: 'region', FORM: 'form' }[el.tagName];
    const landmarks = [
      ...document.querySelectorAll('nav, [role="navigation"], [role="search"], [role="region"], section[aria-label], section[aria-labelledby], aside'),
    ].filter((el) => visible(el) && (el.tagName !== 'ASIDE' || nameOf(el) || !el.parentElement.closest('main, article, section, nav, aside')));
    const counts = new Map();
    for (const el of landmarks) {
      const key = `${roleOf(el)} "${nameOf(el)}"`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, n] of counts) if (n > 1) problems.push(`${n} landmarks are ${key}`);
    for (const f of document.querySelectorAll('input:not([type="hidden"]), textarea, select')) {
      if (!visible(f)) continue;
      if (!(f.labels?.length || f.getAttribute('aria-label') || f.getAttribute('aria-labelledby') || f.getAttribute('title'))) {
        problems.push(`field without a label: ${f.outerHTML.slice(0, 110)}`);
      }
    }
    for (const img of document.querySelectorAll('img')) {
      if (visible(img) && !img.hasAttribute('alt')) problems.push(`image without alt: ${img.outerHTML.slice(0, 110)}`);
    }
    return problems;
  });
}

/** Settings › Data is filled by the data feature (src/features/data), whose headings are its own. */
const HEADINGS_FROM_OTHERS = { '/settings/data': 'src/features/data' };

/** Parts of the shell that other people's components fill (the sidebar's folders and running jobs). */
const EMBEDDED = ['aside[aria-label="Sidebar"] .overflow-y-auto', 'section[aria-labelledby="sidebar-running"]'];

/** Everything wrong with the route in front of us; `theirs` is what's wrong inside EMBEDDED. */
async function audit(page) {
  const out = [...(await structure(page))];
  for (const c of await unnamedControls(page)) out.push(`control without a name: ${c}`);
  for (const c of await textContrastFailures(page, 'body', { exclude: EMBEDDED })) out.push(`contrast ${c}`);
  const theirs = (await textContrastFailures(page, 'body', { exclude: EMBEDDED, only: true })).map((c) => `contrast ${c}`);
  return { out, theirs };
}

/** Other people's components inside shell pages: doc cards, the quick research box, the sidebar's folders and jobs. */
const OTHERS_FOCUS = ['[data-grid-item]', 'div:has(> div > div > #quick-research)', ...EMBEDDED];

/**
 * Tab through `stops` stops and report any without a visible focus indicator at 3:1
 * (`bad` for the shell's own controls, `theirs` for OTHERS_FOCUS).
 */
async function walkFocus(page, stops) {
  const bad = [];
  const theirs = [];
  const seen = [];
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const f = await focusIndicator(page);
    if (!f) continue;
    seen.push(`${f.tag} "${f.name}" ${f.kind} ${f.ratio}`);
    if (f.tag === 'main') continue;
    if (f.visible && f.ratio >= 3) continue;
    const other = await page.evaluate((sel) => !!document.activeElement?.closest(sel), OTHERS_FOCUS.join(', '));
    (other ? theirs : bad).push(`${f.tag} "${f.name}": ${f.kind} ${f.ratio}${f.visible ? '' : ' (not visible)'}`);
  }
  return { bad, theirs, seen };
}

/** A toast, scoped to the toast region (other status text on the page doesn't count). */
const toast = (page, text) => page.locator('[aria-live="polite"] > [role="status"]', { hasText: text }).first();

/** Push a toast from inside the page (functions can't cross into it). */
async function pushToast(page, { title, action = false, duration }) {
  await page.evaluate(
    async ({ title, action, duration }) => {
      // The app's own copy of the store (after a hot update its URL carries a ?t= stamp).
      const url = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => /\/src\/stores\/ui\.ts(\?|$)/.test(n));
      const { toast } = await import(url ?? '/src/stores/ui.ts');
      toast({
        title,
        description: 'Checking how toasts behave',
        ...(duration ? { duration } : {}),
        ...(action
          ? {
              action: {
                label: 'Undo',
                onClick: () => {
                  window.__qaUndo = (window.__qaUndo ?? 0) + 1;
                },
              },
            }
          : {}),
      });
    },
    { title, action, duration },
  );
}

const activeIsInside = (page, selector) => page.evaluate((s) => !!document.activeElement?.closest(s), selector);
const activeName = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}` : 'none';
  });

try {
  for (const [device, theme] of [
    ['desktop', 'dark'],
    ['desktop', 'light'],
    ['phone', 'dark'],
    ['phone', 'light'],
  ]) {
    await step(`structure, names and text contrast on every route (${device} ${theme})`, async () => {
      const app = await openDev(browser, server.url, { device, theme, key: true, seed: true });
      const { page } = app;
      const failures = [];
      let sidebarNoted = false;
      const docId = await evaluateSettled(page, async () => (await window.__urnd.db.docs.toArray()).find((d) => !d.deletedAt)?.id);
      const routes = [...SHELL, ...(device === 'phone' ? ['/settings'] : [])];
      for (const r of [...routes, ...OTHERS, `/doc/${docId}`]) {
        await nav(page, r);
        await settle(page, { heading: routes.includes(r) });
        const { out: problems, theirs } = await audit(page);
        if (theirs.length && !sidebarNoted) {
          sidebarNoted = true;
          note(`${device} ${theme} sidebar folders / running jobs: ${theirs.join('; ')}`);
        }
        const owner = HEADINGS_FROM_OTHERS[r];
        if (owner) {
          const skips = problems.filter((p) => p.startsWith('heading skips'));
          if (skips.length) note(`${device} ${theme} ${r}: ${skips.join('; ')} (headings from ${owner})`);
          problems.splice(0, problems.length, ...problems.filter((p) => !p.startsWith('heading skips')));
        }
        if (!problems.length) continue;
        if (routes.includes(r)) failures.push(`${r}\n      ${problems.join('\n      ')}`);
        else note(`${device} ${theme} ${r.startsWith('/doc/') ? '/doc/…' : r}: ${problems.join('; ')}`);
      }
      if (theme === 'light' && device === 'desktop') {
        await nav(page, '/search');
        await settle(page);
        await app.shotTo('a11y-search-desktop-light');
      }
      expect(!failures.length, `shell routes:\n    ${failures.join('\n    ')}`);
      expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
      await app.close();
    });
  }

  for (const theme of ['dark', 'light']) {
    await step(`keyboard: skip link and a focus indicator at 3:1 on every stop (desktop ${theme})`, async () => {
      const app = await openDev(browser, server.url, { device: 'desktop', theme, key: true, seed: true });
      const { page } = app;
      await settle(page);
      // Start from the top of the page, as after loading it.
      await page.evaluate(() => {
        const start = document.createElement('div');
        start.tabIndex = -1;
        document.body.prepend(start);
        start.focus();
        start.remove();
      });
      await page.keyboard.press('Tab');
      const skip = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        return { text: el.textContent.trim(), top: r.top, bottom: r.bottom };
      });
      expect(skip.text === 'Skip to content', `first stop is the skip link: ${skip.text}`);
      await sleep(300);
      const shown = await page.evaluate(() => document.activeElement.getBoundingClientRect().top);
      expect(shown >= 0, `skip link comes into view when focused (top ${shown})`);
      const ring = await focusIndicator(page);
      expect(ring.ratio >= 3, `skip link focus: ${ring.kind} ${ring.ratio}`);
      await page.keyboard.press('Enter');
      expect((await page.evaluate(() => document.activeElement?.id)) === 'main', 'Enter on the skip link moves focus to the content');

      const failures = [];
      const theirFocus = new Set();
      for (const r of ['/', '/search', '/settings/appearance', '/settings/data', '/settings/about']) {
        await nav(page, r);
        await settle(page);
        await page.locator('#main').focus();
        const { bad, theirs, seen } = await walkFocus(page, r === '/' ? 40 : 28);
        if (bad.length) failures.push(`${r}: ${bad.join('; ')}`);
        for (const t of theirs) theirFocus.add(t);
        if (r === '/' && process.env.QA_VERBOSE) console.log(seen.join('\n'));
      }
      if (theme === 'light') {
        // The bright accents are the weakest on a light page: every accent's ring must still stand out.
        await nav(page, '/settings/appearance');
        await settle(page);
        for (const accent of ACCENTS) {
          await page.evaluate((a) => document.documentElement.setAttribute('data-accent', a), accent);
          await page.locator('#main').focus();
          const { bad, theirs } = await walkFocus(page, 10);
          if (bad.length) failures.push(`accent ${accent}: ${bad.join('; ')}`);
          for (const t of theirs) theirFocus.add(`${t} (${accent})`);
        }
        await page.evaluate(() => document.documentElement.setAttribute('data-accent', 'volt'));
        await page.locator('#main').focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await sleep(400);
        await app.shotTo('a11y-focus-ring-volt-light');
        await page.evaluate(() => document.documentElement.setAttribute('data-accent', 'solar'));
      }
      if (theirFocus.size) note(`desktop ${theme} focus indicators under 3:1 in other people's components: ${[...theirFocus].join('; ')}`);
      expect(!failures.length, `focus indicators:\n    ${failures.join('\n    ')}`);
      expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
      await app.close();
    });
  }

  await step('dialogs and menus keep focus inside and give it back (desktop dark)', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await settle(page);

    // The palette from the sidebar's search button.
    const searchButton = page.locator('aside[aria-label="Sidebar"]').getByRole('button', { name: /^Search/ });
    await searchButton.focus();
    await page.keyboard.press('Enter');
    const palette = page.getByRole('dialog', { name: 'Search and commands' });
    await palette.waitFor({ timeout: 5000 });
    await sleep(250);
    expect(await activeIsInside(page, '[role="dialog"][aria-modal="true"]'), `palette takes focus: ${await activeName(page)}`);
    expect((await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'combobox', 'focus starts in the search field');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab');
      expect(await activeIsInside(page, '[role="dialog"][aria-modal="true"]'), `Tab ${i + 1} stays in the palette: ${await activeName(page)}`);
    }
    await page.keyboard.press('Escape');
    await palette.waitFor({ state: 'detached', timeout: 5000 });
    await sleep(100);
    expect(await searchButton.evaluate((el) => el === document.activeElement), `Escape gives focus back to the search button: ${await activeName(page)}`);

    // The shortcut from the page itself.
    await page.locator('#main').focus();
    await page.keyboard.press('Control+k');
    await palette.waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await palette.waitFor({ state: 'detached', timeout: 5000 });
    await sleep(100);
    expect((await page.evaluate(() => document.activeElement?.id)) === 'main', `shortcut palette gives focus back to the page: ${await activeName(page)}`);

    // A confirm sheet: Settings › Data › Reset.
    await nav(page, '/settings/data');
    await settle(page);
    const reset = page.getByRole('button', { name: 'Reset', exact: true });
    await reset.scrollIntoViewIfNeeded();
    await reset.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 5000 });
    await sleep(350);
    const dialogName = await dialog.evaluate((el) => {
      const id = el.getAttribute('aria-labelledby');
      return el.getAttribute('aria-label') ?? (id ? document.getElementById(id)?.textContent?.trim() : '');
    });
    expect(!!dialogName, 'the confirm sheet has a name');
    expect((await dialog.getAttribute('aria-modal')) === 'true', 'the confirm sheet is modal');
    expect(await activeIsInside(page, '[role="dialog"]'), `the confirm sheet takes focus: ${await activeName(page)}`);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
      expect(await activeIsInside(page, '[role="dialog"]'), `Tab ${i + 1} stays in the sheet: ${await activeName(page)}`);
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
    await sleep(100);
    expect(await reset.evaluate((el) => el === document.activeElement), `Escape gives focus back to Reset: ${await activeName(page)}`);

    // A card's menu in the library (a controlled menu, opened from a button).
    await nav(page, '/library');
    await page.locator('main button[aria-label^="More actions for"]').first().waitFor({ timeout: 15_000 });
    await sleep(600);
    const more = page.locator('main button[aria-label^="More actions for"]').first();
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menu').waitFor({ timeout: 5000 });
    await page.keyboard.press('ArrowDown');
    expect((await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'menuitem', `ArrowDown focuses an item: ${await activeName(page)}`);
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached', timeout: 5000 });
    expect(await more.evaluate((el) => el === document.activeElement), `Escape gives focus back to the card's button: ${await activeName(page)}`);
    await page.keyboard.press('Enter');
    await page.getByRole('menu').waitFor({ timeout: 5000 });
    await page.keyboard.press('ArrowDown');
    // Tab closes the menu and carries on from its button, to the next stop after it.
    await page.keyboard.press('Tab');
    await page.getByRole('menu').waitFor({ state: 'detached', timeout: 5000 });
    expect(await activeIsInside(page, 'main'), `Tab carries on in the page: ${await activeName(page)}`);
    await page.keyboard.press('Shift+Tab');
    expect(await more.evaluate((el) => el === document.activeElement), `the stop before it is the card's button: ${await activeName(page)}`);
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('toasts: announced politely, readable, and they wait while in use (desktop light)', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'light', key: true });
    const { page } = app;
    await page.locator('main h1').first().waitFor({ timeout: 15_000 });
    // The live region is there before anything is announced (a region added with its message is often missed).
    expect((await page.locator('[aria-live="polite"]').count()) >= 1, 'a polite live region waits on the page');

    await pushToast(page, { title: 'Moved to Trash', action: true });
    const t = toast(page, 'Moved to Trash');
    await t.waitFor({ timeout: 5000 });
    await sleep(500);
    const unreadable = await textContrastFailures(page, '[aria-live="polite"]');
    expect(!unreadable.length, `toast text contrast: ${unreadable.join('; ')}`);
    await app.shotTo('a11y-toast-desktop-light');

    // Focus on its Undo: it waits (well past its 6 seconds), then goes soon after focus leaves.
    await t.getByRole('button', { name: 'Undo' }).focus();
    await sleep(7500);
    expect(await t.isVisible(), 'a toast with focus on it stays up');
    await page.locator('#main').focus();
    await t.waitFor({ state: 'detached', timeout: 4000 });

    // The pointer resting on it holds it too.
    await pushToast(page, { title: 'Copied the link' });
    const hovered = toast(page, 'Copied the link');
    await hovered.waitFor({ timeout: 5000 });
    await hovered.hover();
    await sleep(5000);
    expect(await hovered.isVisible(), 'a toast under the pointer stays up');
    await page.mouse.move(10, 10);
    await hovered.waitFor({ state: 'detached', timeout: 4000 });

    // Dismissed from the keyboard: focus goes to the page, not nowhere.
    await pushToast(page, { title: 'Saved to your notes', action: true });
    const kb = toast(page, 'Saved to your notes');
    await kb.waitFor({ timeout: 5000 });
    await kb.getByRole('button', { name: 'Dismiss' }).focus();
    await page.keyboard.press('Enter');
    await kb.waitFor({ state: 'detached', timeout: 4000 });
    expect((await page.evaluate(() => document.activeElement?.id)) === 'main', `focus after dismissing: ${await activeName(page)}`);

    // Its action from the keyboard runs once, and focus lands on the page too.
    await pushToast(page, { title: 'Removed the tag', action: true });
    const act = toast(page, 'Removed the tag');
    await act.waitFor({ timeout: 5000 });
    await act.getByRole('button', { name: 'Undo' }).focus();
    await page.keyboard.press('Enter');
    await act.waitFor({ state: 'detached', timeout: 4000 });
    expect((await page.evaluate(() => window.__qaUndo)) === 1, 'Undo ran once');
    expect((await page.evaluate(() => document.activeElement?.id)) === 'main', `focus after the action: ${await activeName(page)}`);
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('reduced motion: the system setting and the in-app switch stop movement (desktop dark)', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await settle(page);
    const panel = page.getByRole('dialog', { name: 'Search and commands' });

    /** Open the palette and read its panel's transform over its first frames. */
    const openTransforms = async () => {
      await page.locator('#main').focus();
      await page.keyboard.press('Control+k');
      const frames = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const out = [];
            const tick = () => {
              const el = document.querySelector('[role="dialog"][aria-label="Search and commands"]');
              if (el) out.push(getComputedStyle(el).transform);
              if (out.length >= 6) resolve(out);
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'detached', timeout: 5000 });
      return frames;
    };
    const still = (frames) => frames.every((t) => t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)');
    const routeAnimation = () =>
      page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main .animate-fade-in')).animationDuration));

    // With motion allowed the panel moves in (so the measurement can see movement at all).
    const moving = await openTransforms();
    if (still(moving)) note(`the palette didn't move in with motion allowed (${moving.join(' | ')}); the reduced-motion check below can't tell`);
    expect((await routeAnimation()) > 0.1, 'route fade plays with motion allowed');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await nav(page, '/search');
    await settle(page);
    expect((await routeAnimation()) < 0.01, 'route fade is cut short with the system setting');
    const reduced = await openTransforms();
    expect(still(reduced), `palette doesn't move with the system setting: ${reduced.join(' | ')}`);

    // The in-app switch, with the system allowing motion.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await nav(page, '/settings/appearance');
    await settle(page);
    const sw = page.getByRole('switch', { name: /Reduce motion/ });
    await sw.scrollIntoViewIfNeeded();
    await sw.click();
    await page.waitForFunction(() => document.documentElement.dataset.reduceMotion === 'true', null, { timeout: 5000 });
    await nav(page, '/search');
    await settle(page);
    expect((await routeAnimation()) < 0.01, 'route fade is cut short with the in-app switch');
    const inApp = await openTransforms();
    expect(still(inApp), `palette doesn't move with the in-app switch: ${inApp.join(' | ')}`);
    await nav(page, '/settings/appearance');
    await settle(page);
    await page.getByRole('switch', { name: /Reduce motion/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.reduceMotion !== 'true', null, { timeout: 5000 });
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('hover styles only apply to pointers that hover (stylesheets)', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await settle(page);
    // Load the stylesheets that come with other screens too.
    const docId = await evaluateSettled(page, async () => (await window.__urnd.db.docs.toArray()).find((d) => !d.deletedAt)?.id);
    for (const r of ['/library', '/activity', '/new', `/doc/${docId}`, '/search', '/settings/appearance']) {
      await nav(page, r);
      await settle(page, { heading: false });
    }
    const ungated = await page.evaluate(() => {
      const out = [];
      const walk = (rules, file, gated) => {
        for (const rule of rules) {
          const media = rule instanceof CSSMediaRule || rule.type === CSSRule.MEDIA_RULE;
          const hoverGate = media && /hover\s*:\s*hover|any-hover\s*:\s*hover/.test(rule.conditionText ?? rule.media?.mediaText ?? '');
          if (rule.selectorText && rule.selectorText.includes(':hover') && rule.style?.length && !gated) {
            out.push({ file, selector: rule.selectorText.slice(0, 80) });
          }
          if (rule.cssRules) walk(rule.cssRules, file, gated || hoverGate);
        }
      };
      for (const sheet of document.styleSheets) {
        const node = sheet.ownerNode;
        const file = node?.dataset?.viteDevId?.replace(/^.*?\/src\//, 'src/') ?? node?.href ?? 'inline';
        try {
          walk(sheet.cssRules, file, false);
        } catch {
          /* cross-origin */
        }
      }
      return out;
    });
    const mine = /^src\/(styles|app|components|lib|pwa|features\/(home|search|settings|onboarding))\//;
    const own = ungated.filter((u) => mine.test(u.file));
    const others = ungated.filter((u) => !mine.test(u.file));
    const byFile = {};
    for (const u of others) (byFile[u.file] ??= []).push(u.selector);
    for (const [file, sels] of Object.entries(byFile)) note(`${sels.length} hover rule(s) not gated to hover-capable pointers in ${file}: ${sels.slice(0, 3).join(' , ')}`);
    expect(!own.length, `ungated hover rules in shell stylesheets: ${own.map((u) => `${u.file} ${u.selector}`).join('; ')}`);
    await app.close();
  });

  await step('phone: touch targets of 24px or more, and no sideways scrolling at 320px (light)', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'light', key: true, seed: true });
    const { page } = app;
    const small = [];
    const routes = [...SHELL, '/settings'];
    const targets = () =>
      page.evaluate(() => {
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"], [inert]');
        };
        const sel = 'button, a[href], [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="checkbox"], [role="menuitem"], input[type="checkbox"], input[type="radio"], select';
        const all = [...document.querySelectorAll(sel)].filter(visible).filter((el) => {
          // A link inside a sentence is exempt.
          if (el.tagName === 'A') {
            const p = el.closest('p, li');
            if (p && p.textContent.trim().length > el.textContent.trim().length + 10) return false;
          }
          return true;
        });
        // A "stretched" link (an absolute ::after over its card) is as big as the card.
        const box = (el) => {
          const after = getComputedStyle(el, '::after');
          if (after.position === 'absolute' && after.content !== 'none' && el.offsetParent) return el.offsetParent.getBoundingClientRect();
          return el.getBoundingClientRect();
        };
        const boxes = all.map((el) => ({ el, r: box(el) }));
        const centre = (r) => [r.left + r.width / 2, r.top + r.height / 2];
        const distToRect = ([x, y], r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
        const out = [];
        for (const a of boxes) {
          if (a.r.width >= 24 && a.r.height >= 24) continue;
          // WCAG 2.5.8's spacing exception: a 24px circle on it touches no other target (or its circle).
          const ca = centre(a.r);
          const crowded = boxes.some((b) => {
            if (b === a || b.el.contains(a.el) || a.el.contains(b.el)) return false;
            const bSmall = b.r.width < 24 || b.r.height < 24;
            return bSmall ? Math.hypot(ca[0] - centre(b.r)[0], ca[1] - centre(b.r)[1]) < 24 : distToRect(ca, b.r) < 12;
          });
          if (crowded) {
            const name = (a.el.getAttribute('aria-label') || a.el.textContent || '').trim().slice(0, 30);
            out.push(`${a.el.tagName.toLowerCase()} "${name}" ${Math.round(a.r.width)}×${Math.round(a.r.height)}`);
          }
        }
        return out;
      });
    for (const r of routes) {
      await nav(page, r);
      await settle(page);
      const bad = await targets();
      if (bad.length) small.push(`${r}: ${bad.join('; ')}`);
    }
    for (const r of OTHERS) {
      await nav(page, r);
      await settle(page, { heading: false });
      const bad = await targets();
      if (bad.length) note(`phone ${r} small targets: ${bad.join('; ')}`);
    }
    // The tab bar's targets are comfortable for thumbs (44pt, Apple's minimum).
    await nav(page, '/');
    await settle(page);
    const tabs = await page.locator('nav[aria-label="Main navigation"] a').evaluateAll((els) => els.map((a) => Math.round(a.getBoundingClientRect().height)));
    expect(tabs.length >= 4 && tabs.every((h) => h >= 44), `tab bar targets: ${tabs.join(', ')}`);

    // Reflow at 320px (an iPhone SE with larger text, or a narrow split view).
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow = [];
    for (const r of routes) {
      await nav(page, r);
      await settle(page);
      const o = await horizontalOverflow(page);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      if (o.length || wide > 320) overflow.push(`${r} (scroll width ${wide}): ${o.join(', ')}`);
      if (r === '/') await app.shotTo('a11y-home-320-light');
      if (r === '/settings/appearance') await app.shotTo('a11y-appearance-320-light');
    }
    expect(!small.length, `small targets:\n    ${small.join('\n    ')}`);
    expect(!overflow.length, `sideways scrolling at 320px:\n    ${overflow.join('\n    ')}`);
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('keyboard focus is never hidden behind a fixed bar (200% zoom and phone width)', async () => {
    // A 1440×900 window at 200% zoom is 720×450, where the tab bar takes a good part of the screen.
    const hidden = [];
    await Promise.all(
      [
        [{ width: 720, height: 450 }, ['/', '/library']],
        [{ width: 720, height: 450 }, ['/activity', '/new']],
        [{ width: 1280, height: 620 }, ['/new', '/settings/research']],
      ].map(async ([viewport, paths]) => {
        const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true, viewport });
        const { page } = app;
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize(viewport);
        for (const path of paths) {
          await nav(page, path);
          await settle(page, { heading: false });
          await page.evaluate(() => (scrollTo(0, 0), document.activeElement?.blur()));
          for (let i = 0; i < 60; i++) {
            await page.keyboard.press('Tab');
            const covered = await page.evaluate(async () => {
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const el = document.activeElement;
              if (!el || el === document.body) return null;
              const r = el.getBoundingClientRect();
              if (!r.width || !r.height || r.height > innerHeight * 0.7) return null;
              // Points across it, and what is drawn on top there: is it all under something fixed?
              const pts = [0.1, 0.5, 0.9].flatMap((x) => [0.15, 0.5, 0.85].map((y) => [r.left + r.width * x, r.top + r.height * y]));
              const inView = pts.filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
              const fixed = (n) => {
                for (let e = n; e && e !== document.body; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return e;
                return null;
              };
              const under = inView.filter(([x, y]) => {
                const top = document.elementFromPoint(x, y);
                const bar = top && !el.contains(top) && !top.contains(el) ? fixed(top) : null;
                return bar && !bar.contains(el);
              });
              if (inView.length && under.length < inView.length) return null;
              return `${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40)} (top ${Math.round(r.top)})`;
            });
            if (covered) hidden.push(`${viewport.width}px ${path}: ${covered}`);
          }
        }
        await app.close();
      }),
    );
    expect(!hidden.length, `focus hidden behind a bar:\n    ${hidden.join('\n    ')}`);
  });

  await step('contrast themes keep choices, switches and button edges visible (forced colours)', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true });
    const { page } = app;
    await page.emulateMedia({ forcedColors: 'active' });
    const look = () =>
      page.evaluate(() => {
        const of = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility()).map((e) => getComputedStyle(e));
        return {
          chosen: of('[role="radio"][aria-checked="true"]').map((c) => c.outlineStyle),
          others: of('[role="radio"][aria-checked="false"]').map((c) => c.outlineStyle),
          on: of('[role="switch"][aria-checked="true"]').map((c) => c.backgroundColor),
          off: of('[role="switch"][aria-checked="false"]').map((c) => c.backgroundColor),
          primary: of('button.bg-accent-gradient').map((c) => parseFloat(c.borderTopWidth)),
          field: of('.bg-surface:has(> textarea), .bg-surface:has(#research-topic)').map((c) => parseFloat(c.borderTopWidth)),
        };
      });
    for (const path of ['/new', '/settings/appearance', '/settings/research']) {
      await nav(page, path);
      await settle(page, { heading: false });
      const l = await look();
      expect(l.chosen.length && l.chosen.every((o) => o === 'solid') && l.others.every((o) => o === 'none'), `${path}: choices ${JSON.stringify(l.chosen)} / ${JSON.stringify(l.others)}`);
      expect(!l.on.length || !l.off.length || !l.on.some((c) => l.off.includes(c)), `${path}: a switch looks the same on and off`);
      expect(l.primary.every((w) => w >= 1), `${path}: main button has no edge`);
      if (path === '/new') expect(l.field.length && l.field.every((w) => w >= 1), 'the topic field has no edge');
    }
    await app.shotTo('a11y-forced-colours');
    await app.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
if (notes.length) console.log(`\n${notes.length} note(s) about other screens (not failures of the shell).`);
if (!checks.summary()) process.exitCode = 1;
