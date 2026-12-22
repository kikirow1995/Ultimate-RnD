/**
 * First run, end to end: every onboarding step without a key, the skip paths, connecting a
 * key (valid, rejected 401, network failure, offline), remember-on-device vs this session
 * only, landing on Home, and "no key" elsewhere leading back to the key step.
 *
 *   node tests/e2e/qa-s-onboarding.e2e.mjs
 */
import { Checks, TEST_KEY, expect, launch } from './harness.mjs';
import { researchScenario } from '../mocks/anthropic.ts';
import { GREETING, devServer, openDev, sleep } from './qa-s-lib.mjs';

const checks = new Checks('qa-s onboarding');
/** QA_ONLY=<words> runs only the steps whose name contains them. */
const step = (name, fn) => (!process.env.QA_ONLY || name.includes(process.env.QA_ONLY) ? checks.step(name, fn) : undefined);
const server = await devServer();
const browser = await launch();

const BAD_KEY = 'sk-ant-api03-invalid-key-000000000000000000000000';

/** A mock that can be told to drop the connection (as a network failure would). */
function flakyScenario() {
  const base = researchScenario();
  const state = { fail: false };
  const handler = async (req) => {
    if (state.fail) throw new Error('network down');
    return base(req);
  };
  return { handler, state };
}

async function heading(page, name) {
  const h = page.getByRole('heading', { level: 1, name });
  await h.waitFor({ state: 'visible', timeout: 10_000 });
  return h;
}

async function storedKey(page) {
  return page.evaluate(() => ({ local: localStorage.getItem('urnd-api-key'), session: sessionStorage.getItem('urnd-api-key') }));
}

/** The key must never be written to IndexedDB or the settings blob. */
async function keyLeaks(page, key) {
  return page.evaluate(async (key) => {
    const hits = [];
    if ((localStorage.getItem('urnd-settings') ?? '').includes(key)) hits.push('urnd-settings');
    const db = window.__urnd?.db;
    if (db) {
      for (const t of db.tables) {
        const rows = await t.toArray();
        if (JSON.stringify(rows).includes(key)) hits.push(`idb:${t.name}`);
      }
    }
    return hits;
  }, key);
}

try {
  await step('fresh start (phone): every step without a key, then Home', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'dark' });
    const { page } = app;
    await page.waitForFunction(() => location.hash === '#/welcome', null, { timeout: 10_000 });
    await heading(page, /research|lab|Ultimate/i).catch(() => {});
    expect((await page.title()).startsWith('Welcome'), `title on /welcome: ${await page.title()}`);
    await app.shotTo('onboarding-phone-dark-1-hero');
    expect(!(await page.locator('nav[aria-label="Main navigation"]').isVisible()), 'no tab bar on onboarding');

    await page.getByRole('button', { name: 'Get started' }).click();
    const h = await heading(page, 'Connect Claude');
    await sleep(400);
    expect(await h.evaluate((el) => el === document.activeElement), 'step heading takes focus for screen readers');
    const intro = await page.locator('[data-step-heading] + p').innerText();
    for (const words of ['Claude Console', 'platform.claude.com', 'credits', 'separately from any claude.ai subscription']) {
      expect(intro.includes(words), `connect step explains "${words}": ${intro}`);
    }
    expect(await page.locator('details[open] summary', { hasText: 'How to get an API key' }).count(), 'key how-to is open when there is no key');
    expect(await page.getByText('It’s separate from a claude.ai chat subscription.').count(), 'how-to says the Console is separate');
    expect(await page.getByRole('switch', { name: /Remember on this device/ }).count(), 'remember switch shown');
    await app.shotTo('onboarding-phone-dark-2-connect');

    await page.getByRole('button', { name: 'Continue without a key' }).click();
    await heading(page, 'Your research team');
    await app.shotTo('onboarding-phone-dark-3-team');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, /Home Screen|all set up/);
    await app.shotTo('onboarding-phone-dark-4-homescreen');
    expect(await page.getByText('Add to Home Screen').count(), 'iPhone install steps shown on the Home Screen step');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, 'What should we research first?');
    await app.shotTo('onboarding-phone-dark-5-first');

    // "Add it now" (no key) goes back to the key step; Back and the dots work.
    await page.getByRole('button', { name: 'Add it now' }).click();
    await heading(page, 'Connect Claude');
    await page.getByRole('button', { name: 'Step 5 of 5: First research' }).click();
    await heading(page, 'What should we research first?');
    await page.getByRole('button', { name: 'Back' }).click();
    await heading(page, /Home Screen|all set up/);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, 'What should we research first?');

    await page.getByRole('button', { name: 'Go to the app' }).click();
    await page.waitForFunction(() => location.hash === '#/' || location.hash === '', null, { timeout: 10_000 });
    await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 10_000 });
    expect(await page.getByText('Connect Claude', { exact: false }).first().isVisible(), 'Home asks to connect Claude when there is no key');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('urnd-settings')).state.onboarded);
    expect(saved === true, 'onboarded is saved');
    // Reload: no onboarding again.
    await page.reload();
    await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 15_000 });
    expect(!page.url().includes('welcome'), 'stays on Home after reload');
    expect(app.api.requests.length === 0, `no Claude requests without a key (got ${app.api.requests.length})`);
    await app.shotTo('onboarding-phone-dark-6-home-nokey');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('skip paths: Skip goes Home; "explore the sample" opens the sample document', async () => {
    let app = await openDev(browser, server.url, { device: 'desktop', theme: 'light' });
    let { page } = app;
    await page.waitForFunction(() => location.hash === '#/welcome', null, { timeout: 10_000 });
    await app.shotTo('onboarding-desktop-light-1-hero');
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 10_000 });
    expect(!(await page.evaluate(() => location.hash.includes('welcome'))), 'Skip leaves onboarding');
    // Back button must not return to onboarding (replace).
    await page.goBack().catch(() => {});
    await sleep(500);
    expect(!(await page.evaluate(() => location.hash.includes('welcome'))), 'Back does not reopen onboarding');
    await app.close();

    app = await openDev(browser, server.url, { device: 'desktop', theme: 'light' });
    page = app.page;
    await page.waitForFunction(() => location.hash === '#/welcome', null, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await heading(page, 'Connect Claude');
    await app.shotTo('onboarding-desktop-light-2-connect');
    await page.getByRole('button', { name: 'Explore the sample first' }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/doc/'), null, { timeout: 15_000 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('urnd-settings')).state.onboarded === true), 'sample path completes onboarding');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('connect: 401 is explained and not saved; network failure offers retry or save; valid key connects', async () => {
    const { handler, state } = flakyScenario();
    // The browser itself logs the mocked 401 and the dropped connection.
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'light', handler, allowErrors: [/status of 401/] });
    const { page } = app;
    await page.waitForFunction(() => location.hash === '#/welcome', null, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await heading(page, 'Connect Claude');
    const input = page.getByLabel('API key');

    // 1. Rejected key (401)
    await input.fill(BAD_KEY);
    await page.getByRole('button', { name: 'Test & save' }).click();
    const alert = page.getByRole('alert');
    await alert.waitFor({ timeout: 10_000 });
    const alertText = await alert.innerText();
    expect(/key|accept|valid|recognis/i.test(alertText), `401 explained: ${alertText}`);
    expect(!(await page.getByRole('button', { name: 'Save without checking' }).count()), 'a rejected key cannot be saved anyway');
    expect((await storedKey(page)).local === null, 'rejected key is not saved');
    expect((await input.getAttribute('aria-invalid')) === 'true', 'field marked invalid');
    await app.shotTo('onboarding-phone-light-connect-401');

    // 2. Network failure (connection dropped)
    state.fail = true;
    await input.fill(TEST_KEY);
    await page.getByRole('button', { name: 'Test & save' }).click();
    await page.getByRole('button', { name: 'Save without checking' }).waitFor({ timeout: 15_000 });
    const netText = await page.getByRole('alert').innerText();
    expect(/connect|network|internet|reach/i.test(netText), `network failure explained: ${netText}`);
    await app.shotTo('onboarding-phone-light-connect-network');
    expect((await storedKey(page)).local === null, 'not saved yet after a network failure');

    // 3. Try again once the network is back: connects.
    state.fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByText('Connected to Claude').first().waitFor({ timeout: 10_000 });
    const models = app.api.requests.filter((r) => r.path === '/v1/models');
    expect(models.length >= 1 && models.at(-1).apiKey === TEST_KEY, 'key checked with GET /v1/models');
    expect((await storedKey(page)).local === TEST_KEY, 'remembered on this device by default');
    expect((await keyLeaks(page, TEST_KEY)).length === 0, `key leaked to: ${(await keyLeaks(page, TEST_KEY)).join(', ')}`);
    expect(await page.getByText(/sk-ant-…0000/).count(), 'connected panel shows the masked key');
    expect(await page.locator('[role="status"]', { hasText: 'Connected to Claude' }).count(), 'success toast');
    await app.shotTo('onboarding-phone-light-connect-ok');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('connect offline: saves without checking and says so; session-only key is not remembered', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', allowErrors: [/ERR_INTERNET_DISCONNECTED/] });
    const { page, context } = app;
    await page.waitForFunction(() => location.hash === '#/welcome', null, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await heading(page, 'Connect Claude');
    // Session only
    const remember = page.getByRole('switch', { name: /Remember on this device/ });
    expect((await remember.getAttribute('aria-checked')) === 'true', 'remember is on by default');
    await remember.click();
    expect((await remember.getAttribute('aria-checked')) === 'false', 'remember switched off');

    await context.setOffline(true);
    await page.getByText('You’re offline').waitFor({ timeout: 10_000 });
    await page.getByLabel('API key').fill(TEST_KEY);
    await app.shotTo('onboarding-desktop-dark-connect-offline');
    await page.getByRole('button', { name: 'Save key' }).click();
    await page.locator('[role="status"]', { hasText: 'Key saved' }).waitFor({ timeout: 10_000 });
    const stored = await storedKey(page);
    expect(stored.local === null && stored.session === TEST_KEY, `session-only key: ${JSON.stringify(stored)}`);
    expect(app.api.requests.length === 0, 'nothing sent while offline');
    await context.setOffline(false);

    // Continue to the end and start a first research from the topic box.
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, 'Your research team');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, /Home Screen|all set up/);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await heading(page, 'What should we research first?');
    await page.getByLabel('Research topic').fill('How do heat pumps work in cold climates?');
    await page.getByRole('button', { name: 'Start research' }).click();
    await page.waitForFunction(() => location.hash === '#/new', null, { timeout: 10_000 });
    await sleep(800);
    const prefilled = await page.evaluate(() => [...document.querySelectorAll('textarea')].some((t) => t.value.includes('heat pumps')));
    expect(prefilled, 'composer opens with the topic');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('no key elsewhere: Home research box and the palette lead to the key step', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', onboarded: true });
    const { page } = app;
    await page.getByRole('heading', { level: 1, name: GREETING }).waitFor({ timeout: 15_000 });
    const box = page.getByRole('textbox').first();
    await box.fill('The economics of vertical farming');
    await page.getByRole('button', { name: 'Research', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await sheet.waitFor({ timeout: 10_000 });
    expect(/Connect Claude/.test(await sheet.innerText()), 'no-key sheet explains connecting Claude');
    await sleep(400);
    await app.shotTo('nokey-desktop-dark-sheet');
    await sheet.getByRole('button', { name: 'Connect Claude' }).click();
    await page.waitForFunction(() => location.hash === '#/settings/account', null, { timeout: 10_000 });
    await page.getByLabel('API key').waitFor({ timeout: 10_000 });

    // Palette: "Research … with Claude" without a key → composer + a toast with Connect.
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('tidal energy in the UK');
    await page.keyboard.press('Control+Enter');
    const t = page.locator('[role="status"]', { hasText: 'Connect Claude to start research' });
    await t.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => location.hash === '#/new', null, { timeout: 10_000 });
    await t.getByRole('button', { name: 'Connect' }).click();
    await page.waitForFunction(() => location.hash === '#/settings/account', null, { timeout: 10_000 });
    expect(app.api.requests.length === 0, 'no requests without a key');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
process.exit(checks.summary() ? 0 : 1);
