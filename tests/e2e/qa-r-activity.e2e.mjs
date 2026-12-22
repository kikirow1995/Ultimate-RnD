/**
 * Research journey, part 5: the other ways in. The Activity page (sections, filters, needs
 * attention, resume, clear finished), status pills that stay readable in dark and light,
 * the sidebar's running list, the Home quick research box (Research and Customise) and the
 * "Connect Claude" sheet for people without a key.
 *
 *   node tests/e2e/qa-r-activity.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { lastUserText } from '../mocks/anthropic.ts';
import { Gate, callsOf, contrast, getServer, jobIdOf, messageCalls, openQa, qaHandler, sleep, waitJob, withMarks } from './qa-r-lib.mjs';

const checks = new Checks('qa-r activity and entry points');
const server = await getServer();
const browser = await launch();

/** Park every research stream after its last search result until "research" is released. */
function holdingHandler(extra = {}) {
  const respond = {};
  const handler = qaHandler({ respond, ...extra });
  respond.research = async (req) => {
    const res = await handler.base(req);
    const last = (res.chunks ?? []).map((c, i) => (c.includes('web_search_tool_result') ? i : -1)).filter((i) => i >= 0).at(-1);
    return withMarks(res, { [last + 1]: 'hold-research' });
  };
  return handler;
}

/**
 * Seed the dev library and jobs; drop the two fake "running" jobs unless asked to keep them.
 * Start-up recovery pauses every job that no tab is running, so it has to be over (on the
 * still empty database) before those go in, or they arrive "Paused" when the app loads slowly.
 */
async function seed(app, { keepFakeRunning = false } = {}) {
  const loaded = () => performance.getEntriesByType('resource').some((e) => new URL(e.name).pathname === '/src/ai/jobs.ts');
  await app.page.waitForFunction(loaded, null, { timeout: 30_000 });
  // The app calls initJobRunner() as soon as this module has run, before this import resolves.
  await app.page.evaluate(async () => (await window.__qaImport('/src/ai/jobs.ts')).recoverInterruptedJobs());
  await app.db(() => window.__urnd.seed());
  if (!keepFakeRunning) await app.db(() => window.__urnd.db.jobs.bulkDelete(['job_running', 'job_writing']));
}

/** Text and effective background of every status pill on the page, with their contrast. */
async function pills(page) {
  await page.mouse.move(1, 1);
  await sleep(500);
  const raw = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const paint = (layers) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1, 1);
      for (const c of layers) {
        ctx.fillStyle = '#000000';
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    const labels = ['Queued', 'Planning', 'Researching', 'Writing', 'Reviewing', 'Filing', 'Done', 'Failed', 'Stopped', 'Paused'];
    const out = [];
    for (const span of document.querySelectorAll('span.animate-fade-in')) {
      const text = span.textContent.trim();
      const pill = span.parentElement;
      if (!labels.includes(text) || !pill?.className.includes('rounded-full') || !pill.offsetParent) continue;
      const layers = [];
      for (let n = pill; n; n = n.parentElement) layers.unshift(getComputedStyle(n).backgroundColor);
      const bg = paint(layers);
      const fg = paint([...layers, getComputedStyle(span).color]);
      out.push({ text, fg, bg, size: getComputedStyle(span).fontSize });
    }
    return out;
  });
  return raw.map((p) => ({ ...p, ratio: Math.round(contrast(p.fg, p.bg) * 100) / 100 }));
}

/**
 * Contrast as rendered: screenshot the element, take the commonest colour as the background
 * and the pixel furthest from it in luminance as the text. Catches glows and tints that the
 * DOM does not show.
 */
async function pixelContrast(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  await sleep(400);
  const png = await locator.screenshot();
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const canvas = new OffscreenCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, img.width, img.height).data;
    const lum = (r, g, b) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const counts = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const rgb = (k) => [k >> 16, (k >> 8) & 255, k & 255];
    const bg = rgb([...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    const lb = lum(...bg);
    let best = 1;
    let fg = bg;
    for (const k of counts.keys()) {
      const c = rgb(k);
      const l = lum(...c);
      const r = (Math.max(l, lb) + 0.05) / (Math.min(l, lb) + 0.05);
      if (r > best) [best, fg] = [r, c];
    }
    return { ratio: Math.round(best * 100) / 100, bg: `rgb(${bg})`, fg: `rgb(${fg})` };
  }, png.toString('base64'));
}

/** Is a focus indicator drawn on the focused element? */
async function focusRing(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { ok: false, what: 'nothing focused' };
    const s = getComputedStyle(el);
    const ok = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
    return { ok, what: `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}"` };
  });
}

const chipTexts = async (page) => (await page.getByRole('group', { name: 'Filter runs' }).getByRole('button').allTextContents()).map((t) => t.trim());
const regionNames = async (page) =>
  page.evaluate(() => [...document.querySelectorAll('main section[aria-label]')].map((s) => s.getAttribute('aria-label')));

/* ───────────────────────── Status pills ───────────────────────── */

for (const theme of ['dark', 'light']) {
  await checks.step(`status pills are readable on the Activity page (desktop, ${theme})`, async () => {
    const app = await openQa(browser, server.url, { device: 'desktop', theme, settings: { autoResume: false } });
    const { page } = app;
    await app.go('/activity');
    await seed(app, { keepFakeRunning: true });
    // A stopped run too, so every tone is on the page.
    await app.db(async () => {
      const done = await window.__urnd.db.jobs.get('job_done');
      await window.__urnd.db.jobs.put({ ...done, id: 'job_cancelled', status: 'cancelled', docId: undefined, seen: true, title: 'Smart thermostats compared', emoji: '🌡️' });
    });
    await page.getByRole('region', { name: 'Running now' }).waitFor();
    await sleep(600);
    const list = await pills(page);
    const seen = [...new Set(list.map((p) => p.text))].sort();
    expect(['Done', 'Failed', 'Paused', 'Researching', 'Stopped', 'Writing'].every((t) => seen.includes(t)), `pills on the page: ${seen.join(', ')}`);
    const low = list.filter((p) => p.ratio < 4.5);
    console.log(`    ${theme}: ${[...new Map(list.map((p) => [p.text, p])).values()].map((p) => `${p.text} ${p.ratio}:1`).join(', ')}`);
    expect(!low.length, `pills below 4.5:1 in ${theme}: ${low.map((p) => `${p.text} ${p.ratio}:1 (${p.fg} on ${p.bg})`).join('; ')}`);
    await app.snap(`activity-desktop-${theme}-pills`, { full: true });
    // And as painted: the row labels (the reported "faint Done pill" was a full-page capture
    // replaying their fade-in; on screen they are solid).
    for (const label of ['Done', 'Paused', 'Failed']) {
      const shot = await pixelContrast(page, page.locator('main article span.animate-fade-in', { hasText: new RegExp(`^${label}$`) }).first());
      expect(shot.ratio >= 4.5, `${label} label as painted (${theme}): ${shot.ratio}:1 (${shot.fg} on ${shot.bg})`);
    }
    // Live runs use the accent colour: every accent must hold up too.
    const accents = await app.db(async () => (await window.__qaImport('/src/stores/settings.ts')).ACCENTS.map((a) => a.id));
    const worst = [];
    for (const accent of accents) {
      await app.setSettings({ accent });
      const live = (await pills(page)).filter((p) => p.text === 'Researching' || p.text === 'Writing');
      const min = Math.min(...live.map((p) => p.ratio));
      worst.push(`${accent} ${min}:1`);
      expect(min >= 4.5, `live pill with the ${accent} accent in ${theme}: ${min}:1 (${live[0].fg} on ${live[0].bg})`);
    }
    console.log(`    ${theme} accents: ${worst.join(', ')}`);
    app.assertNoErrors();
    await app.close();
  });
}

await checks.step('the Done pill on a finished mission and in Recent runs (dark and light, rendered pixels)', async () => {
  const results = [];
  for (const theme of ['dark', 'light']) {
    const app = await openQa(browser, server.url, { device: 'desktop', theme, settings: { autoResume: false } });
    const { page } = app;
    await app.go('/');
    await seed(app);
    // Home's Recent runs list (desktop side column).
    const recent = page.locator('main span.animate-fade-in', { hasText: /^Done$/ }).first();
    await recent.waitFor({ timeout: 15_000 });
    await page.mouse.move(1, 1);
    await sleep(700);
    results.push({ where: `${theme} Home recent runs`, ...(await pixelContrast(page, recent)) });
    // The mission hero glows in a colour taken from the title: try a green one (hue 134) and the seeded one.
    for (const title of ['Garden study 21', null]) {
      if (title) await app.db((t) => window.__urnd.db.jobs.update('job_done', { title: t }), title);
      await app.go('/job/job_done');
      const pill = page.locator('section[aria-labelledby="mission-title"] span.animate-fade-in', { hasText: /^Done$/ });
      await pill.waitFor();
      await sleep(700);
      results.push({ where: `${theme} mission hero (${title ?? 'seeded title'})`, ...(await pixelContrast(page, pill)) });
      if (title) await app.snap(`mission-done-hero-${theme}-green`);
      if (title) await app.db(() => window.__urnd.db.jobs.update('job_done', { title: 'The state of solid-state batteries' }));
    }
    app.assertNoErrors();
    await app.close();
  }
  console.log(results.map((r) => `    ${r.where}: ${r.ratio}:1 (${r.fg} on ${r.bg})`).join('\n'));
  const low = results.filter((r) => r.ratio < 4.5);
  expect(!low.length, `Done pill below 4.5:1: ${low.map((r) => `${r.where} ${r.ratio}:1`).join('; ')}`);
});

/* ───────────────────────── Activity journey ───────────────────────── */

await checks.step('quick research, sidebar running list and the Activity page (desktop, dark)', async () => {
  const handler = holdingHandler();
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler, settings: { autoResume: false } });
  const { page } = app;
  await app.go('/');
  await seed(app);
  const docsBefore = await app.db(() => window.__urnd.db.docs.count());

  // Home → quick research with the Comparison template.
  const hero = page.getByRole('region', { name: 'Start research' });
  const box = page.locator('#quick-research');
  await box.waitFor();
  await box.fill('Air fryers versus convection ovens for a small kitchen');
  const templates = hero.getByRole('radiogroup', { name: 'Template' });
  await templates.getByRole('radio', { name: 'Compare' }).click();
  expect((await templates.getByRole('radio', { name: 'Compare' }).getAttribute('aria-checked')) === 'true', 'Compare template not selected');
  await hero.getByRole('button', { name: 'Research', exact: true }).click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const id = jobIdOf(page);
  await app.reached('research');
  const plan = callsOf(app.api, 'plan');
  expect(plan.length === 1, `${plan.length} plan calls`);
  const pu = lastUserText(plan[0]);
  expect(pu.includes('Air fryers versus convection ovens for a small kitchen'), 'topic missing from the plan request');
  expect(pu.includes('Comparison') && pu.includes('Identify the realistic options'), 'Compare template guidance missing from the plan request');

  // Sidebar: the run is listed with status and progress, and links back to it.
  const side = page.locator('section[aria-labelledby="sidebar-running"]');
  await side.waitFor({ timeout: 10_000 });
  const runLink = side.getByRole('link', { name: /^Air fryers versus convection ovens for a small kitchen: Researching, \d+%$/ });
  expect((await runLink.count()) === 1, `sidebar running links: ${await side.getByRole('link').allTextContents()}`);
  await app.snap('activity-sidebar-running-desktop-dark');

  // Activity, from the sidebar.
  await side.getByRole('link', { name: 'Activity', exact: true }).click();
  await page.waitForURL(/#\/activity/);
  await page.getByRole('region', { name: 'Running now' }).waitFor();
  await sleep(500);
  expect(JSON.stringify(await chipTexts(page)) === JSON.stringify(['All4', 'Running1', 'Done1', 'Unfinished2']), `filter chips: ${await chipTexts(page)}`);
  expect(JSON.stringify(await regionNames(page)) === JSON.stringify(['Running now', 'Needs attention', 'This week']), `sections: ${await regionNames(page)}`);
  const running = page.getByRole('region', { name: 'Running now' });
  expect((await running.getByRole('link', { name: /^Air fryers.*: Researching, \d+%$/ }).count()) === 1, 'running card missing');
  const attention = page.getByRole('region', { name: 'Needs attention' });
  const attentionRows = attention.locator('article');
  expect((await attentionRows.count()) === 2, `${await attentionRows.count()} rows need attention`);
  expect((await attention.getByRole('link', { name: 'The best e-readers for 2026: Paused' }).count()) === 1, 'paused run not in Needs attention');
  expect((await attention.getByRole('link', { name: 'Lithium supply chain risks: Failed' }).count()) === 1, 'failed run not in Needs attention');
  expect((await attention.getByRole('button', { name: 'Resume' }).count()) === 1 && (await attention.getByRole('button', { name: 'Try again' }).count()) === 1, 'Resume / Try again buttons missing');
  await app.snap('activity-desktop-dark', { full: true });

  // Filters, by keyboard: Tab onto the chips, Space to choose, focus ring visible.
  const chips = page.getByRole('group', { name: 'Filter runs' }).getByRole('button');
  await chips.first().focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const ring = await focusRing(page);
  expect(ring.ok, `no visible focus ring on ${ring.what}`);
  await page.keyboard.press('Space');
  expect((await chips.nth(2).getAttribute('aria-pressed')) === 'true', 'Space did not choose the Done filter');
  await sleep(300);
  expect(JSON.stringify(await regionNames(page)) === JSON.stringify(['This week']), `Done filter shows ${await regionNames(page)}`);
  await chips.nth(3).click();
  await sleep(300);
  expect(JSON.stringify(await regionNames(page)) === JSON.stringify(['Needs attention']), `Unfinished filter shows ${await regionNames(page)}`);
  expect((await page.locator('main article').count()) === 2, 'Unfinished filter does not show just the failed and the paused run');
  await chips.nth(1).click();
  await sleep(300);
  expect(JSON.stringify(await regionNames(page)) === JSON.stringify(['Running now']), `Running filter shows ${await regionNames(page)}`);
  await chips.nth(0).click();

  // The run finishes while we watch: it moves to Today, marked new.
  await app.releaseStream('research');
  const done = await waitJob(app, id, ['done'], 60_000);
  await page.getByRole('region', { name: 'Today' }).waitFor({ timeout: 10_000 });
  const today = page.getByRole('region', { name: 'Today' });
  const newRow = today.locator('article', { has: page.getByRole('link', { name: `${done.title}: Done` }) });
  expect((await newRow.count()) === 1, 'finished run is not under Today');
  expect((await newRow.getByRole('img', { name: 'New' }).count()) === 1, 'finished run is not marked new');
  expect((await page.getByRole('region', { name: 'Running now' }).count()) === 0, 'Running now still shown');
  expect((await page.locator('section[aria-labelledby="sidebar-running"]').count()) === 0, 'sidebar still lists a running run');

  // Open document from the row marks it seen.
  await newRow.getByRole('button', { name: 'Open document' }).click();
  await page.waitForURL(new RegExp(`#/doc/${done.docId}`));
  await page.locator('.urnd-prose').first().waitFor();
  expect((await app.db((j) => window.__urnd.db.jobs.get(j), id)).seen === true, 'opening the document did not mark the run seen');
  await page.goBack();
  await page.getByRole('region', { name: 'Today' }).waitFor();
  expect((await page.getByRole('region', { name: 'Today' }).getByRole('img', { name: 'New' }).count()) === 0, 'New dot still shown after opening');

  // Looking at the failure takes it out of Needs attention.
  await page.getByRole('link', { name: 'Lithium supply chain risks: Failed' }).click();
  await page.waitForURL(/#\/job\/job_error/);
  await page.getByRole('heading', { level: 2 }).first().waitFor();
  await sleep(400);
  await app.snap('activity-failed-job-desktop-dark');
  await page.goBack();
  await page.getByRole('region', { name: 'Needs attention' }).waitFor();
  await sleep(300);
  expect((await page.getByRole('region', { name: 'Needs attention' }).locator('article').count()) === 1, 'the seen failure still needs attention');

  // Resume the paused run from its row.
  await page.getByRole('region', { name: 'Needs attention' }).getByRole('button', { name: 'Resume' }).click();
  await page.getByText('Resuming the research').first().waitFor();
  const resumed = await waitJob(app, 'job_interrupted', ['done'], 60_000);
  expect(resumed.resumeCount === 1, `resumeCount ${resumed.resumeCount}`);
  await sleep(500);
  expect((await page.getByRole('region', { name: 'Needs attention' }).count()) === 0, 'Needs attention still shown after resuming');

  // Clear finished: confirm, focus stays inside, documents stay.
  const clearable = await app.db(() => window.__urnd.db.jobs.filter((j) => ['done', 'error', 'cancelled'].includes(j.status)).count());
  await page.getByRole('button', { name: 'Clear finished' }).click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog')).first();
  await dialog.waitFor();
  await sleep(250);
  expect((await dialog.getByRole('heading').first().textContent()).trim() === 'Clear finished runs?', 'clear dialog title');
  const message = (await dialog.textContent()).replace(/\s+/g, ' ');
  expect(message.includes(`This removes ${clearable} records of finished, failed and stopped runs. Your documents stay exactly where they are.`), `clear dialog says: ${message}`);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement)), 'focus left the clear dialog');
  }
  await dialog.getByRole('button', { name: 'Clear records' }).click();
  await page.getByText(`Cleared ${clearable} records`).first().waitFor();
  await page.getByRole('heading', { name: 'No research yet' }).waitFor();
  expect((await app.db(() => window.__urnd.db.jobs.count())) === 0, 'job records left after clearing');
  expect((await app.db(() => window.__urnd.db.docs.count())) === docsBefore + 2, 'clearing runs changed the documents');
  await sleep(300);
  await app.snap('activity-desktop-dark-cleared');
  app.assertNoErrors();
  await app.close();
});

/* ───────────────────────── Quick research on a phone ───────────────────────── */

await checks.step('quick research box: hints, Enter to start, Customise, running badge (phone, light)', async () => {
  const plan = new Gate();
  const handler = qaHandler({ gates: { plan } });
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'light', handler, settings: { autoResume: false } });
  const { page } = app;
  await app.go('/');
  await seed(app);
  const box = page.getByRole('textbox', { name: 'What do you want to research?' });
  await box.waitFor();
  const hero = page.getByRole('region', { name: 'Start research' });
  const researchBtn = hero.getByRole('button', { name: 'Research', exact: true });

  // Hints: empty, then too short; typing clears them.
  await researchBtn.click();
  const hint = page.locator('#quick-research-hint');
  expect((await hint.textContent()) === 'Type a topic first.', `empty hint: ${await hint.textContent()}`);
  expect((await hint.getAttribute('role')) === 'alert', 'hint is not announced');
  expect((await box.getAttribute('aria-invalid')) === 'true' && (await box.getAttribute('aria-describedby')) === 'quick-research-hint', 'textbox not linked to its hint');
  expect(await box.evaluate((el) => el === document.activeElement), 'focus did not return to the topic box');
  await box.fill('EV');
  await researchBtn.click();
  expect((await hint.textContent()) === 'Add a few more words so the team knows what to look for.', `short hint: ${await hint.textContent()}`);
  await sleep(200);
  await app.snap('quick-research-phone-light-hint');
  await box.fill('EVs');
  expect((await hint.count()) === 0, 'hint still shown after typing');

  // Customise: the composer opens with the topic and template.
  await box.fill('Heat pumps for Victorian terraces');
  await hero.getByRole('radiogroup', { name: 'Template' }).getByRole('radio', { name: 'Buying guide' }).click();
  await hero.getByRole('button', { name: 'Customise', exact: true }).click();
  await page.waitForURL(/#\/new/);
  await page.locator('#research-topic').waitFor();
  expect((await page.locator('#research-topic').inputValue()) === 'Heat pumps for Victorian terraces', 'Customise lost the topic');
  expect((await page.getByRole('radio', { name: /Buying guide/ }).first().getAttribute('aria-checked')) === 'true', 'Customise lost the template');
  expect(messageCalls(app.api).length === 0, 'Customise sent a request');

  // Enter starts a run with the defaults.
  await app.go('/');
  await box.fill('Heat pumps for Victorian terraces');
  await box.press('Enter');
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const id = jobIdOf(page);
  await waitJob(app, id, ['planning'], 10_000);
  const tab = page.getByRole('link', { name: /^Activity\s*, 1 running$/ });
  expect((await tab.count()) === 1, `tab bar: ${await page.getByRole('navigation').last().getByRole('link').allTextContents()}`);
  await app.go('/');
  await page.getByText('1 research run in progress').waitFor();
  expect((await page.locator('#quick-research').inputValue()) === '', 'quick box kept the topic after starting');
  await sleep(400);
  await app.snap('home-phone-light-running', { full: true });
  await app.go('/activity');
  await page.getByRole('region', { name: 'Running now' }).waitFor();
  await sleep(400);
  await app.snap('activity-phone-light', { full: true });
  expect((await page.getByRole('button', { name: 'Clear finished records' }).count()) === 1, 'phone has no Clear finished button');
  plan.release();
  await waitJob(app, id, ['done'], 60_000);
  app.assertNoErrors();
  await app.close();
});

/* ───────────────────────── No key ───────────────────────── */

await checks.step('without a key: the Connect Claude sheet (phone, dark)', async () => {
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'dark', key: false, onboarded: true });
  const { page } = app;
  await app.go('/');
  const topic = 'Solar panel payback in Scotland';
  const box = page.locator('#quick-research');
  await box.waitFor();
  await box.fill(topic);
  const hero = page.getByRole('region', { name: 'Start research' });
  const researchBtn = hero.getByRole('button', { name: 'Research', exact: true });

  const openSheet = async () => {
    await researchBtn.click();
    const sheet = page.getByRole('dialog');
    await sheet.waitFor();
    await sleep(450);
    return sheet;
  };
  let sheet = await openSheet();
  expect((await sheet.getByRole('heading', { name: 'Connect Claude to start' }).count()) === 1, 'sheet heading');
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
  expect(focused === 'Connect Claude', `focus starts on "${focused}"`);
  await app.snap('nokey-phone-dark');
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await sheet.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1} left the sheet`);
  }
  const link = sheet.getByRole('link', { name: /Claude Console/ });
  expect((await link.getAttribute('target')) === '_blank' && (await link.getAttribute('rel'))?.includes('noopener'), 'Console link should open safely in a new tab');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await sleep(200);
  const back = await page.evaluate(() => document.activeElement?.textContent?.trim());
  expect(back === 'Research', `focus returned to "${back}"`);

  sheet = await openSheet();
  await sheet.getByRole('button', { name: 'Not now' }).click();
  await sheet.waitFor({ state: 'detached' });
  expect((await box.inputValue()) === topic, 'Not now cleared the topic');

  sheet = await openSheet();
  await sheet.getByRole('button', { name: 'Connect Claude' }).click();
  await page.waitForURL(/#\/settings\/account/);
  // "Come back here. Your topic will be waiting."
  await app.go('/');
  await page.locator('#quick-research').waitFor();
  await sleep(300);
  const kept = await page.locator('#quick-research').inputValue();
  expect(kept === topic, `back on Home the topic box holds "${kept}"`);
  await app.go('/new');
  await page.locator('#research-topic').waitFor();
  expect((await page.locator('#research-topic').inputValue()) === topic, 'composer lost the topic');

  // The composer asks too.
  await page.getByRole('button', { name: /^start research$/i }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Connect Claude to start' }).waitFor();
  expect(messageCalls(app.api).length === 0, 'a request went out without a key');
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
