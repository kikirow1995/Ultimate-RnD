/**
 * QA (app shell): the installable app, checked against a production build.
 *
 * Builds into /tmp/urnd-qa-s-dist (never the shared dist/) and serves it with `vite preview` on
 * port 5214. Checks the manifest, icons, iOS meta and launch images; that the service worker
 * precaches the app and the shell, library and documents open offline (and AI actions say they
 * need a connection); that a new version is announced and applied; the install sheet on an
 * iPhone and with Chrome's own install prompt; that the install suggestion is shown only once;
 * and sharing a page to the app.
 *
 * Run: node tests/e2e/qa-s-pwa.e2e.mjs (QA_ONLY=<part of a step name> runs matching steps,
 * QA_NOBUILD=1 reuses an existing build).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { researchScenario } from '../mocks/anthropic.ts';
import { Checks, expect, launch, openApp } from './harness.mjs';
import { GREETING, PROD_DIR, prodServer, sleep, withShots } from './qa-s-lib.mjs';

const checks = new Checks('qa-s PWA (production build)');
const step = (name, fn) => (!process.env.QA_ONLY || name.includes(process.env.QA_ONLY) ? checks.step(name, fn) : undefined);

const SAMPLE = 'How compound interest builds wealth';
const notes = [];
const note = (text) => {
  notes.push(text);
  console.log(`    NOTE: ${text}`);
};

const server = await prodServer();
const base = server.url;
const browser = await launch();

const png = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colourType: buf[25] });
const fetchBuf = async (url) => {
  const res = await fetch(url);
  expect(res.ok, `${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
/** A toast (not another live region, such as the status line in Settings → About). */
const toast = (page, text) => page.locator('[aria-live="polite"] > [role="status"]', { hasText: text }).first();

/** Wait until the service worker is active and has said "Ready to work offline" (PwaHost notes it once shown). */
async function swReady(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => localStorage.getItem('urnd-offline-ready-shown') === '1', null, { timeout: 40_000 });
}

try {
  await step('manifest, icons, launch images and iOS meta', async () => {
    const html = await (await fetch(base)).text();
    const meta = (name) => new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(html)?.[1];
    expect(/viewport-fit=cover/.test(meta('viewport') ?? ''), `viewport: ${meta('viewport')}`);
    expect(meta('apple-mobile-web-app-capable') === 'yes' && meta('mobile-web-app-capable') === 'yes', 'web-app-capable metas');
    expect(meta('apple-mobile-web-app-status-bar-style') === 'black-translucent', 'status bar style');
    expect(meta('apple-mobile-web-app-title') === 'Ultimate R&amp;D', `home screen title: ${meta('apple-mobile-web-app-title')}`);
    expect(/^#[0-9a-f]{6}$/i.test(meta('theme-color') ?? ''), 'theme-color');

    // Apple touch icon: 180 × 180 and opaque (iOS shows transparency as black).
    const touch = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1];
    expect(touch, 'apple-touch-icon link');
    const t = png(await fetchBuf(new URL(touch, base)));
    expect(t.w === 180 && t.h === 180 && t.colourType === 2, `apple-touch-icon ${t.w}×${t.h}, colour type ${t.colourType}`);

    // Launch images: every one exists at the exact pixel size its media query asks for.
    const splashes = [...html.matchAll(/<link rel="apple-touch-startup-image" media="([^"]+)" href="([^"]+)"/g)];
    expect(splashes.length >= 30, `${splashes.length} launch images`);
    for (const [, media, href] of splashes) {
      const m = /device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: (portrait|landscape)\)/.exec(media);
      expect(m, `media query: ${media}`);
      const [dw, dh, dpr] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const [w, h] = m[4] === 'portrait' ? [dw * dpr, dh * dpr] : [dh * dpr, dw * dpr];
      const size = png(await fetchBuf(new URL(href, base)));
      expect(size.w === w && size.h === h, `${href} is ${size.w}×${size.h}, expected ${w}×${h}`);
    }
    // The current iPhones are covered (15/16 Pro, 16 Pro Max, 17 Air-sized).
    for (const [w, h] of [[393, 852], [402, 874], [430, 932], [440, 956]]) {
      expect(splashes.some(([, media]) => media.includes(`device-width: ${w}px) and (device-height: ${h}px)`)), `launch image for ${w}×${h}`);
    }

    // Web app manifest.
    const manifestHref = /<link rel="manifest" href="([^"]+)"/.exec(html)?.[1];
    expect(manifestHref, 'manifest link');
    const manifestUrl = new URL(manifestHref, base);
    const res = await fetch(manifestUrl);
    expect(/manifest\+json|application\/json/.test(res.headers.get('content-type') ?? ''), `manifest content type ${res.headers.get('content-type')}`);
    const m = await res.json();
    expect(m.name === 'Ultimate R&D' && m.short_name && m.short_name.length <= 12, `name ${m.name} / ${m.short_name}`);
    expect(m.display === 'standalone', `display ${m.display}`);
    expect(new URL(m.start_url, manifestUrl).href === base && new URL(m.scope, manifestUrl).href === base, 'start_url and scope are the app');
    expect(m.id, 'manifest id');
    expect(/^#[0-9a-f]{6}$/i.test(m.theme_color) && /^#[0-9a-f]{6}$/i.test(m.background_color), 'colours');
    expect(m.theme_color.toLowerCase() === meta('theme-color').toLowerCase(), 'manifest theme colour matches the page');
    expect(m.description && m.lang, 'description and lang');

    const icons = m.icons ?? [];
    const has = (size, purpose) => icons.some((i) => i.sizes === size && (i.purpose ?? 'any').split(' ').includes(purpose));
    expect(has('192x192', 'any') && has('512x512', 'any') && has('512x512', 'maskable'), `icons: ${JSON.stringify(icons)}`);
    for (const icon of icons) {
      const size = png(await fetchBuf(new URL(icon.src, manifestUrl)));
      expect(`${size.w}x${size.h}` === icon.sizes, `${icon.src} is ${size.w}×${size.h}, says ${icon.sizes}`);
      if ((icon.purpose ?? '').includes('maskable')) expect(size.colourType === 2, 'maskable icon is full-bleed (opaque)');
    }

    const shortcuts = m.shortcuts ?? [];
    expect(shortcuts.length >= 3, `${shortcuts.length} shortcuts`);
    for (const s of shortcuts) {
      const url = new URL(s.url, manifestUrl);
      expect(url.origin + url.pathname === base && /^#\/(new|library|search)$/.test(url.hash), `shortcut ${s.name}: ${url.href}`);
      expect(s.icons?.some((i) => i.sizes === '96x96'), `shortcut ${s.name} has a 96px icon`);
      for (const icon of s.icons ?? []) {
        const size = png(await fetchBuf(new URL(icon.src, manifestUrl)));
        expect(`${size.w}x${size.h}` === icon.sizes, `${icon.src} is ${size.w}×${size.h}`);
      }
    }

    const share = m.share_target;
    expect(share && share.method === 'GET' && new URL(share.action, manifestUrl).href === base, `share_target ${JSON.stringify(share)}`);
    expect(share.params.title === 'title' && share.params.text === 'text' && share.params.url === 'url', 'share params');

    // Content Security Policy: Claude is the only outside host; no eval.
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(/connect-src 'self' https:\/\/api\.anthropic\.com;/.test(csp), `connect-src: ${csp}`);
    expect(!/'unsafe-eval'/.test(csp), 'no unsafe-eval');

    // The service worker precaches the shell and falls back to it for navigations.
    const sw = readFileSync(join(PROD_DIR, 'sw.js'), 'utf8');
    expect(/precacheAndRoute/.test(sw) && /createHandlerBoundToURL\("index\.html"\)/.test(sw), 'precache and navigation fallback');
    expect(/SKIP_WAITING/.test(sw), 'waits for the person to reload into a new version');
    expect(!/splash\//.test(sw), 'launch images are not precached');
  });

  await step('service worker precaches the app; offline the shell, library and documents open (desktop dark)', async () => {
    // Playwright answers routed requests even when the context is offline, so the mocked Claude
    // API fails them itself while offline (as the real network would).
    const scenario = researchScenario();
    let offline = false;
    const handler = (req) => {
      if (offline) throw new Error('offline');
      return scenario(req);
    };
    const app = withShots(await openApp(browser, base, { device: 'desktop', theme: 'dark', key: true, serviceWorkers: true, handler }));
    const { page, context } = app;
    const setOffline = async (value) => {
      offline = value;
      await context.setOffline(value);
    };
    try {
      await app.go('/');
      const readyToast = toast(page, 'Ready to work offline').waitFor({ timeout: 40_000 });
      await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 20_000 });
      await readyToast;
      await swReady(page);
      const cache = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        const keys = await caches.keys();
        const name = keys.find((k) => k.includes('precache'));
        const paths = name ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname) : [];
        return { script: reg.active?.scriptURL ?? '', scope: reg.scope, name, paths };
      });
      expect(cache.script.endsWith('/sw.js') && cache.scope === base, `registration ${cache.script} ${cache.scope}`);
      expect(cache.paths.length > 100, `${cache.paths.length} precached files`);
      for (const want of ['/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/favicon.svg']) {
        expect(cache.paths.includes(want), `precached ${want}`);
      }
      expect(cache.paths.some((p) => p.endsWith('.woff2')), 'fonts precached');
      expect(!cache.paths.some((p) => p.includes('/splash/')), 'launch images not precached');

      // A document with charts, added while online.
      await app.go('/settings/data');
      await page.getByRole('button', { name: 'Add sample' }).click();
      await toast(page, 'Sample added').getByRole('button', { name: 'Open' }).click();
      await page.getByRole('heading', { level: 1, name: SAMPLE }).waitFor({ timeout: 20_000 });
      const docHash = await page.evaluate(() => location.hash);

      // Offline from here on: reload and everything comes from the service worker.
      // (The page from before the reload may still be fetching ahead when the connection goes. That
      // page was opened before the service worker took over, so only what fails afterwards counts.)
      const failed = [];
      const early = [];
      let reloaded = false;
      page.on('framenavigated', (f) => {
        if (f === page.mainFrame()) reloaded = true;
      });
      page.on('requestfailed', (r) => {
        if (r.url().startsWith(base)) (reloaded ? failed : early).push(`${new URL(r.url()).pathname} ${r.failure()?.errorText}`);
      });
      await setOffline(true);
      await page.reload();
      if (early.length) note(`cut off before the reload: ${early.join(', ')}`);
      await page.getByRole('heading', { level: 1, name: SAMPLE }).waitFor({ timeout: 20_000 });
      await page.locator('.chart-canvas svg').first().waitFor({ timeout: 20_000 });
      expect(!(await page.locator('.chart-failed').count()), 'charts render offline');
      // The offline pill explains what works.
      await page.getByText('Reading works. Research needs a connection.').waitFor({ timeout: 8000 });
      await sleep(800);
      await app.shotTo('pwa-offline-doc-desktop-dark');
      const fontErrors = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter((f) => f.status === 'error').map((f) => `${f.family} ${f.unicodeRange.slice(0, 20)}`);
      });
      if (fontErrors.length) note(`fonts that failed to load offline: ${fontErrors.join(', ')}`);

      // Every other screen opens offline too (their code is precached).
      for (const [path, want] of [
        ['/library', 'Library'],
        ['/activity', 'Activity'],
        ['/search', 'Search'],
        ['/new', 'New research'],
        ['/settings/usage', 'Usage'],
        ['/settings/about', 'About'],
      ]) {
        await page.evaluate((p) => (location.hash = `#${p}`), path);
        await page.waitForFunction((w) => document.title.startsWith(w), want, { timeout: 15_000 });
        await sleep(400);
        const broken = await page.getByRole('heading', { name: /Something went wrong|An update is ready|You’re offline/ }).count();
        expect(!broken, `${path} opens offline`);
      }
      await page.evaluate(() => (location.hash = '#/library'));
      await page.getByRole('link', { name: /Samples/ }).first().waitFor({ timeout: 10_000 });
      await app.shotTo('pwa-offline-library-desktop-dark');

      // AI actions offline: checking models says so and stops spinning.
      await page.evaluate(() => (location.hash = '#/settings/account'));
      await page.getByRole('button', { name: /Check models|Refresh models/ }).click();
      await toast(page, /You.re offline/).waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: /Check models|Refresh models/ }).and(page.locator(':not([disabled])')).waitFor({ timeout: 5000 });

      // Starting research offline: it must say it needs a connection.
      await page.evaluate(() => (location.hash = '#/'));
      await page.getByLabel('What do you want to research?').fill('Solid-state batteries');
      const before = app.api.requests.length;
      await page.getByRole('button', { name: 'Research', exact: true }).click();
      await sleep(2500);
      const said = await page.getByText(/offline|connection|internet/i).filter({ visible: true }).allTextContents();
      const where = await page.evaluate(() => location.hash);
      await app.shotTo('pwa-offline-research-desktop-dark');
      const explained = said.some((s) => !/Reading works\. Research needs a connection\./.test(s) && s.length < 400);
      if (!explained) note(`starting research offline (${where}) shows nothing about the connection beyond the offline pill: ${JSON.stringify(said)}`);

      // Back online: the pill says so and goes away; a waiting run carries on.
      await setOffline(false);
      await page.getByText('Back online').waitFor({ timeout: 8000 });
      await page.getByText('Back online').waitFor({ state: 'hidden', timeout: 8000 });
      if (where.startsWith('#/job/')) {
        for (let i = 0; i < 50 && app.api.requests.length === before; i++) await sleep(200);
        expect(app.api.requests.length > before, 'the run starts once back online');
      }
      expect(!failed.filter((f) => !/\/sw\.js|ERR_ABORTED/.test(f)).length, `requests failed offline:\n${failed.join('\n')}`);
      expect(docHash.startsWith('#/doc/'), 'opened the document');
      expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await step('a new version is announced; About offers it and Reload switches to it (desktop light)', async () => {
    const swFile = join(PROD_DIR, 'sw.js');
    const original = readFileSync(swFile, 'utf8');
    const app = withShots(await openApp(browser, base, { device: 'desktop', theme: 'light', key: true, serviceWorkers: true }));
    const { page } = app;
    try {
      await app.go('/settings/about');
      await swReady(page);
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
      const updates = page.getByRole('heading', { name: 'Updates' });
      await updates.waitFor({ timeout: 10_000 });
      await page.getByText(/New versions download in the background/).waitFor();

      // Nothing new yet.
      await page.getByRole('button', { name: 'Check for updates' }).click();
      await page.getByText(/You have the latest version\. Checked just now\./).waitFor({ timeout: 15_000 });

      // Publish a "new version" (any byte change to the service worker) and check again.
      writeFileSync(swFile, `${original}\n// qa-s update ${Date.now()}\n`);
      await page.getByRole('button', { name: 'Check for updates' }).click();
      await toast(page, 'A new version is ready').waitFor({ timeout: 20_000 });
      await page.getByText('A new version is ready. Reload to start using it.').waitFor({ timeout: 5000 });
      const reloadToUpdate = page.getByRole('button', { name: 'Reload to update' });
      await reloadToUpdate.waitFor();
      await sleep(500);
      await app.shotTo('pwa-update-ready-desktop-light');

      // The toast's Reload activates it and reloads the page.
      const navigations = [];
      page.on('framenavigated', (f) => f === page.mainFrame() && navigations.push(f.url()));
      await toast(page, 'A new version is ready').getByRole('button', { name: 'Reload' }).click();
      await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 20_000 });
      for (let i = 0; i < 100 && !navigations.length; i++) await sleep(200);
      expect(navigations.length, 'the page reloaded into the new version');
      await page.getByRole('heading', { name: 'Updates' }).waitFor({ timeout: 15_000 });
      const after = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return { waiting: !!reg?.waiting, active: reg?.active?.state, controlled: !!navigator.serviceWorker.controller };
      });
      expect(!after.waiting && after.active === 'activated' && after.controlled, `after reload: ${JSON.stringify(after)}`);
      await sleep(1500);
      expect(!(await toast(page, 'A new version is ready').count()), 'no update toast once updated');
      expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
    } finally {
      writeFileSync(swFile, original);
      await app.close();
    }
  });

  await step('install sheet on an iPhone (Safari): steps, focus, Not now (phone light)', async () => {
    const app = withShots(await openApp(browser, base, { device: 'phone', theme: 'light', key: true }));
    const { page } = app;
    try {
      await app.go('/settings/install');
      await page.getByRole('heading', { name: 'Ultimate R&D app' }).waitFor({ timeout: 15_000 });
      expect(await page.getByText('Not installed').count(), 'shows not installed');
      // Safari 26 (this user agent) moved Share into the ⋯ menu: the page says so, like the sheet.
      const pageGuide = await page.locator('[data-guide]').first().getAttribute('data-guide');
      expect(pageGuide === 'ios-safari-26', `steps on the page: ${pageGuide}`);
      expect(await page.getByText(/next to the address bar, then/).count(), 'iPhone steps on the page');
      const opener = page.getByRole('button', { name: 'Show me how' });
      await opener.click();
      const sheet = page.getByRole('dialog', { name: 'Put Ultimate R&D on your Home Screen' });
      await sheet.waitFor({ timeout: 5000 });
      const guide = await sheet.locator('[data-guide]').getAttribute('data-guide');
      expect(guide === pageGuide, `the sheet gives the same steps as the page: ${guide}`);
      const text = await sheet.innerText();
      expect(/Share/.test(text) && /Add to Home Screen/.test(text), 'Share then Add to Home Screen');
      expect(!(await sheet.getByRole('button', { name: 'Install app' }).count()), 'no install button on iPhone');
      await sleep(700);
      await app.shotTo('pwa-install-sheet-iphone-light');
      // Focus stays in the sheet and comes back to the button that opened it.
      const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
      expect(inside, 'focus moves into the sheet');
      for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), 'Tab stays in the sheet');
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      await sleep(300);
      expect(await opener.evaluate((el) => el === document.activeElement), 'focus returns to Show me how');
      await opener.click();
      await sheet.getByRole('button', { name: 'Not now' }).click();
      await sheet.waitFor({ state: 'hidden' });
      expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await step("Chrome's install prompt: Install app accepts; dismissing falls back to the steps (desktop light)", async () => {
    for (const outcome of ['accepted', 'dismissed']) {
      const app = withShots(await openApp(browser, base, { device: 'desktop', theme: 'light', key: true }));
      const { page } = app;
      try {
        await app.go('/settings/install');
        await page.getByRole('heading', { name: 'Ultimate R&D app' }).waitFor({ timeout: 15_000 });
        expect(await page.getByRole('button', { name: 'Show me how' }).count(), 'steps before the browser offers a prompt');
        // Chrome decides the app is installable.
        await page.evaluate((outcome) => {
          const e = new Event('beforeinstallprompt', { cancelable: true });
          e.prompt = async () => {
            window.__prompted = (window.__prompted ?? 0) + 1;
          };
          e.userChoice = new Promise((r) => setTimeout(() => r({ outcome, platform: 'web' }), 100));
          window.dispatchEvent(e);
          window.__defaultPrevented = e.defaultPrevented;
        }, outcome);
        expect(await page.evaluate(() => window.__defaultPrevented), "the browser's own mini-infobar is held back");
        const install = page.getByRole('button', { name: 'Install app' });
        await install.waitFor({ timeout: 5000 });
        await page.getByRole('button', { name: 'Other ways to install' }).waitFor();
        if (outcome === 'accepted') await app.shotTo('pwa-install-prompt-desktop-light');
        await install.click();
        await page.waitForFunction(() => window.__prompted === 1);
        if (outcome === 'accepted') {
          await toast(page, 'Installing Ultimate R&D').waitFor({ timeout: 5000 });
          await page.getByText('Installed', { exact: true }).waitFor({ timeout: 5000 });
        } else {
          await page.getByRole('button', { name: 'Show me how' }).waitFor({ timeout: 5000 });
          expect(!(await install.count()), 'a prompt can only be used once');
          expect(!(await toast(page, 'Installing').count()), 'no installing toast after dismissing');
        }
        expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
      } finally {
        await app.close();
      }
    }
  });

  await step('the install suggestion appears once, on the third launch, and never again (phone dark)', async () => {
    const app = withShots(await openApp(browser, base, { device: 'phone', theme: 'dark', key: true }));
    const { page, context } = app;
    try {
      await context.addInitScript(() => {
        if (sessionStorage.getItem('__qa_launches')) return;
        sessionStorage.setItem('__qa_launches', '1');
        localStorage.setItem('urnd-launches', '2');
      });
      // Real time (25 s after start-up): Playwright's fake clock also stalls the animations.
      await app.go('/');
      await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 20_000 });
      const nudge = toast(page, 'Add Ultimate R&D to your Home Screen');
      await nudge.waitFor({ timeout: 40_000 });
      await sleep(600);
      await app.shotTo('pwa-install-nudge-phone-dark');
      await nudge.getByRole('button', { name: 'Show me' }).click();
      const sheet = page.getByRole('dialog', { name: 'Put Ultimate R&D on your Home Screen' });
      await sheet.waitFor({ timeout: 5000 });
      await sheet.getByRole('button', { name: 'Not now' }).click();
      await sheet.waitFor({ state: 'hidden' });
      // The toast that opened it has gone: focus goes back to the page, not nowhere.
      await sleep(300);
      const focus = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
      expect(focus === 'main', `focus after closing the sheet: ${focus}`);
      expect((await page.evaluate(() => localStorage.getItem('urnd-install-nudged'))) === '1', 'remembered');

      // Fourth launch: no suggestion.
      await page.reload();
      await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 20_000 });
      await sleep(28_000);
      expect(!(await toast(page, 'Add Ultimate R&D to your Home Screen').count()), 'not suggested again');
      expect((await page.evaluate(() => localStorage.getItem('urnd-launches'))) === '4', 'fourth launch counted');
      expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
    } finally {
      await app.close();
    }
  });

  await step('sharing a page to the app starts research about it (phone light)', async () => {
    const app = withShots(await openApp(browser, base, { device: 'phone', theme: 'light', key: true }));
    const { page } = app;
    try {
      const share = new URLSearchParams({ title: 'Fusion record', text: 'Tokamak holds plasma for 22 minutes', url: 'https://example.com/fusion' });
      await page.goto(`${base}?${share}`);
      await page.waitForFunction(() => location.hash === '#/new', null, { timeout: 15_000 });
      expect((await page.evaluate(() => location.search)) === '', 'share parameters removed from the address');
      const field = page.locator('textarea').first();
      await field.waitFor({ timeout: 10_000 });
      const value = await field.inputValue();
      expect(
        value.includes('Fusion record') && value.includes('Tokamak holds plasma') && value.includes('https://example.com/fusion'),
        `topic: ${value}`,
      );
      await sleep(600);
      await app.shotTo('pwa-share-target-phone-light');
      expect(!app.errors.length, `errors:\n${app.errors.join('\n')}`);
    } finally {
      await app.close();
    }
  });
} finally {
  await browser.close();
  await server.stop();
}

if (notes.length) console.log(`Notes:\n- ${notes.join('\n- ')}`);
process.exit(checks.summary() ? 0 : 1);
