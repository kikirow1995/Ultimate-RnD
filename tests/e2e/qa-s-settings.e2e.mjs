/**
 * Settings, every section: the key (masked, check models, remember, replace, remove), research
 * defaults (models, effort, depth, agents, sources, documents, performance, run behaviour,
 * notifications), appearance (theme, accent, reading, motion), usage (ranges, totals per model,
 * budget, CSV), data (backup, restore, erase, reset, sample) and about (version, shortcuts).
 * Each value must survive a reload and visibly take effect.
 *
 *   node tests/e2e/qa-s-settings.e2e.mjs
 */
import { Checks, TEST_KEY, expect, launch } from './harness.mjs';
import { createDocDirect, devReady, devServer, evaluateSettled, horizontalOverflow, nav, openDev, sleep } from './qa-s-lib.mjs';

const checks = new Checks('qa-s settings');
/** QA_ONLY=<words> runs only the steps whose name contains them. */
const step = (name, fn) => (!process.env.QA_ONLY || name.includes(process.env.QA_ONLY) ? checks.step(name, fn) : undefined);
const server = await devServer();
const browser = await launch();

const NEW_KEY = 'sk-ant-api03-e2e-replacement-key-0000000000000001111';

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('urnd-settings') ?? '{}').state ?? {});
const storedKey = (page) =>
  page.evaluate(() => ({ local: localStorage.getItem('urnd-api-key'), session: sessionStorage.getItem('urnd-api-key') }));

async function setSwitch(page, name, on) {
  const sw = page.getByRole('switch', { name });
  await sw.scrollIntoViewIfNeeded();
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await page.waitForFunction(
    ({ src, flags, on }) => {
      const re = new RegExp(src, flags);
      const el = [...document.querySelectorAll('[role="switch"]')].find((s) => re.test(s.closest('label')?.textContent ?? ''));
      return el?.getAttribute('aria-checked') === String(on);
    },
    { src: name.source, flags: name.flags, on },
    { timeout: 5000 },
  );
}

const switchOn = async (page, name) => (await page.getByRole('switch', { name }).getAttribute('aria-checked')) === 'true';
const stepperValue = async (page, label) => Number((await page.getByRole('group', { name: label, exact: true }).locator('span').innerText()).trim());

async function sectionHeading(page, name) {
  await page.getByRole('heading', { name, exact: true }).first().waitFor({ timeout: 15_000 });
}

/** Reload without the seeded "running" jobs being resumed: wait for the shell again. */
async function reload(page) {
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('#main').waitFor({ timeout: 15_000 });
}

try {
  await step('account (desktop dark): masked key, check models, remember, replace, remove', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, path: '/settings/account' });
    const { page } = app;
    await sectionHeading(page, 'Claude account');
    expect((await page.title()) === 'Claude account · Settings · Ultimate R&D', `title: ${await page.title()}`);
    const masked = (await page.getByLabel('Saved key, masked').innerText()).trim();
    expect(masked === 'sk-ant-…0000', `key is masked: ${masked}`);
    expect(!(await page.locator('body').innerText()).includes(TEST_KEY), 'the full key is never shown');

    // Check models: GET /v1/models with the key, toast, count badge and the list title.
    await page.getByRole('button', { name: 'Check models' }).click();
    await page.locator('[role="status"]', { hasText: 'Models updated' }).waitFor({ timeout: 10_000 });
    const req = app.api.requests.filter((r) => r.path === '/v1/models');
    expect(req.length === 1 && req[0].apiKey === TEST_KEY, 'models fetched with the saved key');
    await page.getByText(/\d+ models available/).waitFor();
    await page.getByRole('heading', { name: /Models on your key \(\d+\)/ }).waitFor();
    expect(await page.getByRole('button', { name: 'Refresh models' }).count(), 'the button now says Refresh models');
    const live = await state(page);
    expect(Array.isArray(live.liveModels) && live.liveModels.length > 0 && live.liveModelsAt > 0, 'live models saved');
    await app.shotTo('settings-desktop-dark-account');

    // Remember on this device → off: the key moves to session storage only.
    const remember = /^Remember on this device/;
    await setSwitch(page, remember, false);
    let keys = await storedKey(page);
    expect(keys.local === null && keys.session === TEST_KEY, `session only: ${JSON.stringify(keys)}`);
    await page.getByText('Until you close the app').waitFor();
    await reload(page);
    await sectionHeading(page, 'Claude account');
    expect(!(await switchOn(page, remember)), 'remember stays off after reload');
    expect((await storedKey(page)).session === TEST_KEY, 'the key survives a reload in the same session');
    await setSwitch(page, remember, true);
    keys = await storedKey(page);
    expect(keys.local === TEST_KEY && keys.session === null, `remembered again: ${JSON.stringify(keys)}`);

    // Replace the key.
    await page.getByRole('button', { name: 'Replace' }).click();
    const input = page.getByLabel('API key');
    await input.waitFor();
    expect(await input.evaluate((el) => el === document.activeElement), 'the new key field takes focus');
    expect((await page.getByRole('button', { name: 'Cancel' }).getAttribute('aria-expanded')) === 'true', 'Replace is a disclosure (aria-expanded)');
    await input.fill(NEW_KEY);
    await page.getByRole('button', { name: 'Test & save' }).click();
    await page.waitForFunction((k) => localStorage.getItem('urnd-api-key') === k, NEW_KEY, { timeout: 10_000 });
    await page.getByLabel('Saved key, masked').filter({ hasText: '…1111' }).waitFor({ timeout: 10_000 });
    expect(app.api.requests.at(-1).apiKey === NEW_KEY, 'the new key was checked before saving');
    expect(!(await page.getByLabel('API key').count()), 'the form closes once connected');

    // Remove: cancel first (nothing changes, focus returns), then confirm.
    const removeBtn = page.getByRole('button', { name: 'Remove', exact: true });
    await removeBtn.click();
    const dialog = page.getByRole('dialog', { name: 'Remove your API key?' });
    await dialog.waitFor();
    await app.shotTo('settings-desktop-dark-remove-confirm');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    expect((await storedKey(page)).local === NEW_KEY, 'cancel keeps the key');
    await sleep(200);
    expect(await removeBtn.evaluate((el) => el === document.activeElement), 'focus returns to Remove after cancelling');
    await removeBtn.click();
    await dialog.getByRole('button', { name: 'Remove key' }).click();
    await page.getByRole('heading', { name: 'Not connected' }).waitFor({ timeout: 10_000 });
    keys = await storedKey(page);
    expect(keys.local === null && keys.session === null, 'key removed from both storages');
    const after = await state(page);
    expect(after.liveModels.length === 0 && after.liveModelsAt === 0, 'model list forgotten with the key');
    expect(await page.locator('[role="status"]', { hasText: 'API key removed' }).count(), 'removal toast');
    expect(await page.getByLabel('API key').count(), 'the add-key form is back');
    await app.shotTo('settings-desktop-dark-account-removed');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('research defaults (desktop light): every control persists and reaches Home and the composer', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'light', key: true, path: '/settings/research' });
    const { page, context } = app;
    await sectionHeading(page, 'Research defaults');

    // Headless Chromium reports notifications as blocked: the switch is off, disabled and says why.
    const notifySwitch = page.getByRole('switch', { name: /^Notify when research finishes/ });
    expect(await notifySwitch.isDisabled(), 'notify switch disabled while notifications are blocked');
    expect(/blocked for this site/.test(await notifySwitch.evaluate((el) => el.closest('label').textContent)), 'blocked state is explained');
    // A browser that has not been asked yet: turning the switch on asks, then offers a test.
    await context.addInitScript(() => {
      // The permission lasts for the session, like a real browser's.
      window.__notified = [];
      window.Notification = class {
        constructor(title, opts) {
          window.__notified.push({ title, body: opts?.body });
        }
        static get permission() {
          return sessionStorage.getItem('__fake_notify') ?? 'default';
        }
        static async requestPermission() {
          sessionStorage.setItem('__fake_notify', 'granted');
          return 'granted';
        }
      };
    });
    await reload(page);
    await sectionHeading(page, 'Research defaults');

    // Models: per role, then a different research model.
    await page.getByRole('radiogroup', { name: 'Model choice' }).getByRole('radio', { name: 'Per role' }).click();
    for (const role of ['Lead planner', 'Research agents', 'Writer', 'Utility']) {
      expect(await page.getByText(role, { exact: true }).count(), `per-role picker for ${role}`);
    }
    const researchPicker = page.getByRole('button', { name: /^Research agents/ });
    await researchPicker.click();
    const list = page.getByRole('listbox', { name: /Research agents: choose a model/ });
    await list.waitFor();
    await list.getByRole('option', { name: /Claude Sonnet 5\.6/ }).click();
    await list.waitFor({ state: 'hidden' });
    let s = await state(page);
    expect(s.defaults.models.research === 'claude-sonnet-5-6', `research model saved: ${s.defaults.models.research}`);
    expect(s.defaults.models.lead !== 'claude-sonnet-5-6', 'other roles unchanged');

    // Effort
    const effort = page.getByRole('radiogroup', { name: /^Effort for/ });
    await effort.getByRole('radio', { name: 'Max' }).click();
    s = await state(page);
    expect(s.defaults.effort === 'max', `effort saved: ${s.defaults.effort}`);

    // Depth sets agents, searches and fact-check; agents can then be fine-tuned.
    await page.getByRole('radiogroup', { name: 'Depth' }).getByRole('radio', { name: 'Deep dive' }).click();
    expect((await stepperValue(page, 'Research agents')) === 6, 'deep dive → 6 agents');
    expect((await stepperValue(page, 'Searches per agent')) === 10, 'deep dive → 10 searches');
    expect(await switchOn(page, /^Fact-check/), 'deep dive turns fact-checking on');
    await page.getByRole('group', { name: 'Research agents', exact: true }).getByRole('button', { name: 'Increase' }).click();
    expect((await stepperValue(page, 'Research agents')) === 7, 'agents fine-tuned to 7');

    // Sources
    await setSwitch(page, /^Read full pages/, false);
    await setSwitch(page, /^Search the web/, false);
    expect(await page.getByRole('switch', { name: /^Read full pages/ }).isDisabled(), 'reading pages needs web search');
    expect(await page.getByRole('group', { name: 'Searches per agent', exact: true }).getByRole('button', { name: 'Increase' }).isDisabled(), 'searches per agent disabled without web search');
    await setSwitch(page, /^Fact-check/, false);
    // Documents
    await page.locator('#settings-template').selectOption('compare');
    await setSwitch(page, /^File new documents with AI/, false);
    // Performance
    await page.getByRole('group', { name: 'Requests at once', exact: true }).getByRole('button', { name: 'Increase' }).click();
    await setSwitch(page, /^Safety fallbacks/, false);
    // While research runs
    await setSwitch(page, /^Show agents’ thinking/, false);
    await setSwitch(page, /^Keep the screen awake/, false);
    await setSwitch(page, /^Resume interrupted research/, false);
    await setSwitch(page, /^Notify when research finishes/, true);
    // Nothing may pop up over the button that turning it on makes appear.
    await page.getByRole('button', { name: 'Send test' }).click({ timeout: 5000 });
    await page.waitForFunction(() => window.__notified.length === 1);
    expect((await page.evaluate(() => window.__notified[0].title)) === 'Notifications are working', 'test notification sent');
    await app.shotTo('settings-desktop-light-research');

    const expectSaved = (st, where) => {
      const d = st.defaults;
      const want = {
        'models.research': [d.models.research, 'claude-sonnet-5-6'],
        effort: [d.effort, 'max'],
        depth: [d.depth, 'deep'],
        agents: [d.agents, 7],
        searchesPerAgent: [d.searchesPerAgent, 10],
        webSearch: [d.webSearch, false],
        webFetch: [d.webFetch, false],
        factCheck: [d.factCheck, false],
        templateId: [d.templateId, 'compare'],
        autoFile: [d.autoFile, false],
        maxParallel: [st.maxParallel, 5],
        serverFallbacks: [st.serverFallbacks, false],
        showThinking: [st.showThinking, false],
        keepAwake: [st.keepAwake, false],
        autoResume: [st.autoResume, false],
        notifyOnComplete: [st.notifyOnComplete, true],
      };
      for (const [k, [got, exp]] of Object.entries(want)) expect(got === exp, `${where}: ${k} = ${got}, expected ${exp}`);
    };
    expectSaved(await state(page), 'saved');

    await reload(page);
    await sectionHeading(page, 'Research defaults');
    expectSaved(await state(page), 'after reload');
    // The controls show the saved values after the reload.
    expect((await page.getByRole('radiogroup', { name: 'Model choice' }).getByRole('radio', { name: 'Per role' }).getAttribute('aria-checked')) === 'true', 'per-role mode restored');
    expect((await page.getByRole('radiogroup', { name: /^Effort for/ }).getByRole('radio', { name: 'Max' }).getAttribute('aria-checked')) === 'true', 'effort restored');
    expect((await page.getByRole('radiogroup', { name: 'Depth' }).getByRole('radio', { name: 'Deep dive' }).getAttribute('aria-checked')) === 'true', 'depth restored');
    expect((await stepperValue(page, 'Research agents')) === 7, 'agents restored');
    expect((await stepperValue(page, 'Requests at once')) === 5, 'requests at once restored');
    expect((await page.locator('#settings-template').inputValue()) === 'compare', 'template restored');
    for (const name of [/^Search the web/, /^Read full pages/, /^Fact-check/, /^File new documents with AI/, /^Safety fallbacks/, /^Show agents’ thinking/, /^Keep the screen awake/, /^Resume interrupted research/]) {
      expect(!(await switchOn(page, name)), `${name} restored off`);
    }
    expect(await switchOn(page, /^Notify when research finishes/), 'notifications restored on');
    const summary = await page.locator('.glass', { hasText: 'agents ·' }).first().innerText();
    expect(/7 agents/.test(summary) && /Max effort/.test(summary) && /deep dive/i.test(summary), `team summary reflects the settings: ${summary}`);

    // Visible effect: Home's quick research box and the full composer start from these defaults.
    await nav(page, '/');
    const box = page.locator('main');
    await box.getByText('7 agents').first().waitFor({ timeout: 10_000 });
    expect(await box.getByText('Sonnet 5.6').count(), 'Home shows the research model');
    expect(await box.getByText('Max effort').count(), 'Home shows the effort');
    await app.shotTo('settings-desktop-light-home-team');
    await nav(page, '/new');
    const agents = page.getByRole('group', { name: 'Number of research agents' });
    await agents.waitFor({ timeout: 10_000 });
    expect(Number((await agents.locator('span').innerText()).trim()) === 7, 'composer starts with 7 agents');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('appearance (phone dark): theme, accent, reading and motion apply at once and persist', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'dark', key: true, path: '/settings/appearance' });
    const { page } = app;
    await sectionHeading(page, 'Appearance');
    const html = () =>
      page.evaluate(() => {
        const h = document.documentElement;
        return {
          theme: h.dataset.theme,
          accent: h.dataset.accent,
          size: h.dataset.readingSize,
          font: h.dataset.readingFont,
          motion: h.dataset.reduceMotion,
          meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
          accentVar: getComputedStyle(h).getPropertyValue('--accent').trim(),
          bg: getComputedStyle(document.body).backgroundColor,
        };
      });
    const before = await html();
    expect(before.theme === 'dark' && before.meta === '#0a0b0e', `dark to start: ${JSON.stringify(before)}`);

    const themes = page.getByRole('radiogroup', { name: 'Theme' });
    await themes.getByRole('radio', { name: /Light/ }).click();
    let now = await html();
    expect(now.theme === 'light' && now.meta === '#f6f5f1' && now.bg !== before.bg, `light applies at once: ${JSON.stringify(now)}`);
    await app.shotTo('settings-phone-light-appearance');

    // System follows the device, live.
    await themes.getByRole('radio', { name: /System/ }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    expect((await state(page)).theme === 'system', 'system saved');

    await page.getByRole('radiogroup', { name: 'Accent colour' }).getByRole('radio', { name: /Ion/ }).click();
    now = await html();
    expect(now.accent === 'ion' && now.accentVar !== before.accentVar, `accent applies: ${now.accentVar} (was ${before.accentVar})`);
    await page.getByRole('radiogroup', { name: 'Text size' }).getByRole('radio', { name: 'Larger' }).click();
    await page.getByRole('radiogroup', { name: 'Reading font' }).getByRole('radio', { name: /Sans/ }).click();
    await setSwitch(page, /^Reduce motion/, true);
    now = await html();
    expect(now.size === 'xl' && now.font === 'sans' && now.motion === 'true', `reading and motion apply: ${JSON.stringify(now)}`);

    // Reduced motion reaches the animation library too: a sheet appears without sliding up.
    await nav(page, '/settings/account');
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    const transform = await page.evaluate(() => getComputedStyle(document.querySelector('[role="dialog"]')).transform);
    expect(transform === 'none', `sheet does not slide with Reduce motion on (transform ${transform})`);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await nav(page, '/settings/appearance');
    await sectionHeading(page, 'Appearance');

    await reload(page);
    await sectionHeading(page, 'Appearance');
    now = await html();
    expect(now.theme === 'light' && now.accent === 'ion' && now.size === 'xl' && now.font === 'sans' && now.motion === 'true', `persisted after reload: ${JSON.stringify(now)}`);
    expect((await themes.getByRole('radio', { name: /System/ }).getAttribute('aria-checked')) === 'true', 'System still selected');
    expect(await switchOn(page, /^Reduce motion/), 'reduce motion still on');

    // Visible effect in a document: the reading size and font.
    const docId = await createDocDirect(page, {
      title: 'Reading comfort check',
      content: '# Reading comfort check\n\nThis paragraph should use the reading size and font chosen in Settings → Appearance.\n\nA second paragraph.',
    });
    await nav(page, `/doc/${docId}`);
    const p = page.locator('main p', { hasText: 'This paragraph should use the reading size' });
    await p.waitFor({ timeout: 15_000 });
    const font = await p.evaluate((el) => ({ size: getComputedStyle(el).fontSize, family: getComputedStyle(el).fontFamily }));
    const sans = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim());
    expect(parseFloat(font.size) >= 20, `document uses the larger reading size: ${font.size}`);
    const first = (f) => f.split(',')[0].trim().replace(/["']/g, '');
    expect(first(font.family) === first(sans), `document uses the sans reading font: ${font.family} (sans is ${sans})`);
    await app.shotTo('settings-phone-light-doc-reading-xl-sans');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('usage (desktop dark, seeded): totals per range match the records; budget; CSV', async () => {
    const app = await openDev(browser, server.url, { device: 'desktop', theme: 'dark', key: true, seed: true, path: '/settings/usage' });
    const { page } = app;
    await sectionHeading(page, 'Usage & spending');
    const ranges = page.getByRole('radiogroup', { name: 'Time range' });
    await ranges.waitFor({ timeout: 15_000 });
    for (const [label, days] of [['7 days', 7], ['30 days', 30], ['90 days', 90], ['All time', null]]) {
      await ranges.getByRole('radio', { name: label }).click();
      await sleep(400);
      await devReady(page);
      const expected = await evaluateSettled(page, async (days) => {
        let since = 0;
        if (days) {
          const d = new Date();
          d.setHours(0, 0, 0, 0);
          d.setDate(d.getDate() - (days - 1));
          since = d.getTime();
        }
        const rows = (await window.__urnd.db.usage.toArray()).filter((r) => r.at >= since && r.at <= Date.now());
        const byModel = {};
        for (const r of rows) byModel[r.model] = (byModel[r.model] ?? 0) + r.costUsd;
        return { cost: rows.reduce((a, r) => a + r.costUsd, 0), requests: rows.length, models: Object.keys(byModel).length };
      }, days);
      const kpi = await page.getByText('Spend', { exact: true }).locator('xpath=..').innerText();
      const shown = Number((kpi.match(/\$([\d,]+(?:\.\d+)?)/)?.[1] ?? 'NaN').replace(/,/g, ''));
      const want = expected.cost >= 1000 ? Math.round(expected.cost) : Math.round(expected.cost * 100) / 100;
      expect(Math.abs(shown - want) < 0.011, `${label}: spend ${shown} vs records ${want}`);
      const table = page.locator('table', { has: page.locator('caption', { hasText: 'Usage totals by model' }) });
      if (expected.requests) {
        const rows = await table.locator('tbody tr').count();
        expect(rows >= 1 && rows <= expected.models, `${label}: ${rows} model rows for ${expected.models} models`);
        const total = await table.locator('tfoot tr').innerText();
        expect(total.includes(expected.requests.toLocaleString('en-US')) || total.includes(expected.requests.toLocaleString()), `${label}: total requests ${expected.requests} in "${total}"`);
      }
    }
    await app.shotTo('settings-desktop-dark-usage');

    // Budget: invalid input is explained; a valid one saves and shows the ring; Turn off clears it.
    const budget = page.getByLabel('Monthly budget');
    await budget.fill('abc');
    await budget.press('Enter');
    await page.getByText('Enter an amount in dollars, like 25.').waitFor();
    expect((await budget.getAttribute('aria-invalid')) === 'true', 'invalid budget marked');
    await budget.fill('25');
    await budget.press('Enter');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('urnd-settings')).state.monthlyBudgetUsd === 25);
    await page.getByText('of $25.00').waitFor();
    await reload(page);
    await sectionHeading(page, 'Usage & spending');
    expect((await page.getByLabel('Monthly budget').inputValue()) === '25', 'budget persists');
    await page.getByRole('button', { name: 'Turn off' }).click();
    expect((await state(page)).monthlyBudgetUsd === 0, 'budget turned off');

    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), page.getByRole('button', { name: 'Export CSV' }).click()]);
    const name = download.suggestedFilename();
    expect(/^ultimate-rnd-usage-.*\.csv$/.test(name), `CSV file name: ${name}`);
    const csv = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
    expect(csv.split('\n').length > 2 && !csv.includes(TEST_KEY), 'CSV has rows and no key');
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });

  await step('data, install and about (phone light): entry points, confirmations, shortcuts', async () => {
    const app = await openDev(browser, server.url, { device: 'phone', theme: 'light', key: true, seed: true, path: '/settings' });
    const { page } = app;
    await sectionHeading(page, 'Settings');
    // Phone: the list of sections, each opens its page with a back button.
    for (const label of ['Claude account', 'Research defaults', 'Appearance', 'Usage & spending', 'Data', 'Install app', 'About']) {
      expect(await page.getByRole('link', { name: new RegExp(`^${label.replace(/[&]/g, '\\$&')}`) }).count(), `settings list has ${label}`);
    }
    await app.shotTo('settings-phone-light-list');
    expect((await horizontalOverflow(page)).length === 0, `no overflow: ${await horizontalOverflow(page)}`);

    await page.getByRole('link', { name: /^Data/ }).click();
    await sectionHeading(page, 'Data');
    await page.getByRole('button', { name: 'Back up' }).waitFor({ timeout: 15_000 });
    // Back up: a zip download (or the share/ready sheet).
    const dl = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
    await page.getByRole('button', { name: 'Back up' }).click();
    const sheetOrDownload = await Promise.race([dl, page.getByRole('dialog', { name: 'Your backup is ready' }).waitFor({ timeout: 15_000 }).then(() => 'sheet')]);
    expect(!!sheetOrDownload, 'backup produced a file');
    if (sheetOrDownload === 'sheet') {
      await app.shotTo('settings-phone-light-backup-ready');
      await page.keyboard.press('Escape');
    }
    // Restore opens a file picker.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.getByRole('button', { name: 'Restore…' }).click()]);
    expect(!!chooser, 'restore opens a file picker');
    // Erase: confirm needs the word; Cancel keeps everything and returns focus.
    const eraseBtn = page.getByRole('button', { name: 'Erase…' });
    await eraseBtn.scrollIntoViewIfNeeded();
    await eraseBtn.click();
    const sheet = page.getByRole('dialog', { name: 'Erase everything?' });
    await sheet.waitFor();
    const confirm = sheet.getByRole('button', { name: 'Erase everything' });
    expect(await confirm.isDisabled(), 'erase disabled until the word is typed');
    await sheet.getByRole('textbox').fill('erase');
    expect(!(await confirm.isDisabled()), 'erase enabled once ERASE is typed');
    await app.shotTo('settings-phone-light-erase');
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await sheet.waitFor({ state: 'hidden' });
    await sleep(250);
    expect(await eraseBtn.evaluate((el) => el === document.activeElement), 'focus returns to Erase… after cancelling');
    expect(await page.evaluate(async () => (await window.__urnd.db.docs.count()) > 0), 'nothing erased');

    // Reset settings: cancel keeps them; confirm resets but keeps the key.
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('urnd-settings'));
      raw.state.accent = 'mint';
      localStorage.setItem('urnd-settings', JSON.stringify(raw));
    });
    await reload(page);
    await sectionHeading(page, 'Data');
    expect((await page.evaluate(() => document.documentElement.dataset.accent)) === 'mint', 'accent changed before reset');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const resetDialog = page.getByRole('dialog', { name: 'Reset settings?' });
    await resetDialog.getByRole('button', { name: 'Cancel' }).click();
    expect((await state(page)).accent === 'mint', 'cancel keeps settings');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await resetDialog.getByRole('button', { name: 'Reset settings' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.accent === 'solar');
    const st = await state(page);
    expect(st.accent === 'solar' && st.onboarded === true, `reset to defaults but stays onboarded: accent=${st.accent} onboarded=${st.onboarded}`);
    expect((await storedKey(page)).local === TEST_KEY, 'reset keeps the key');

    // Sample
    await page.getByRole('button', { name: 'Add sample' }).click();
    await page.locator('[role="status"]', { hasText: /sample/i }).first().waitFor({ timeout: 10_000 });

    // Install
    await page.getByRole('link', { name: 'Back' }).or(page.getByRole('button', { name: 'Back' })).first().click();
    await sectionHeading(page, 'Settings');
    await page.getByRole('link', { name: /^Install app/ }).click();
    await sectionHeading(page, 'Install app');
    await app.shotTo('settings-phone-light-install');

    // About: version and every shortcut group.
    await nav(page, '/settings/about');
    await sectionHeading(page, 'About');
    const about = await page.locator('main').innerText();
    expect(/Version\s*\n?\s*\d+\.\d+/.test(about) || /\b\d+\.\d+\.\d+\b/.test(about), 'version shown');
    for (const group of ['Keyboard shortcuts', 'In a document', 'In the library']) {
      expect(about.includes(group), `about lists "${group}"`);
    }
    for (const action of ['Ask about this document', 'Contents', 'Add to or remove from Favourites', 'Edit with AI', 'Edit the Markdown', 'Go deeper', 'Close the side panel']) {
      expect(about.includes(action), `document shortcut "${action}"`);
    }
    await app.shotTo('settings-phone-light-about', { full: false });
    expect((await horizontalOverflow(page)).length === 0, `no overflow on About: ${await horizontalOverflow(page)}`);
    expect(!app.errors.length, `errors: ${app.errors.join('\n')}`);
    await app.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
checks.summary();
