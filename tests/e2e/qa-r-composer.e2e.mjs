/**
 * Research journey, part 1: the composer (/new). Every control must reach the requests
 * sent to Claude, and the finished document must land where the user asked.
 *
 *   node tests/e2e/qa-r-composer.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import {
  LIVE_MODELS,
  callKind,
  callsOf,
  folderPath,
  getServer,
  messageCalls,
  openQa,
  qaHandler,
  sleep,
  startFromComposer,
  waitJob,
} from './qa-r-lib.mjs';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const checks = new Checks('qa-r composer');
const server = await getServer();
const browser = await launch();

/** Nothing the 2026-10-21 API rejects, and no forced tool choice or thinking budget. */
function assertClean(api) {
  for (const r of messageCalls(api)) {
    const b = r.body ?? {};
    for (const k of ['temperature', 'top_p', 'top_k']) expect(!(k in b), `${callKind(r)} call sent ${k}`);
    expect(!JSON.stringify(b).includes('budget_tokens'), `${callKind(r)} call sent budget_tokens`);
    expect(!['any', 'tool'].includes(b.tool_choice?.type), `${callKind(r)} call forced tool_choice`);
    expect(b.messages?.at(-1)?.role === 'user', `${callKind(r)} call ends with an assistant turn (prefill)`);
    expect(b.stream === true, `${callKind(r)} call is not streamed`);
    // Only research turns resend their own history; caching a one-shot call would cost more and never be read.
    expect((b.cache_control?.type === 'ephemeral') === (callKind(r) === 'research'), `${callKind(r)} call: cache_control ${JSON.stringify(b.cache_control)}`);
  }
}

const userText = (r) => {
  const m = r.body.messages.filter((x) => x.role === 'user').at(-1);
  return typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join('');
};
const sys = (r) => (typeof r.body.system === 'string' ? r.body.system : r.body.system.map((s) => s.text).join(''));
const tool = (r, name) => r.body.tools?.find((t) => t.name === name);
const hasFallbacks = (r) => r.body.fallbacks === 'default' && r.betas.includes(FALLBACK_BETA);
const noFallbacks = (r) => r.body.fallbacks === undefined && !r.betas.includes(FALLBACK_BETA);

async function team(page) {
  const agents = Number(await page.getByRole('group', { name: 'Number of research agents' }).locator('[aria-live]').textContent());
  const searchesEl = page.getByRole('slider', { name: 'Searches per agent' });
  const searches = (await searchesEl.count()) ? Number(await searchesEl.inputValue()) : null;
  return { agents, searches };
}

async function setAgents(page, n) {
  const group = page.getByRole('group', { name: 'Number of research agents' });
  for (let guard = 0; guard < 20; guard++) {
    const cur = Number(await group.locator('[aria-live]').textContent());
    if (cur === n) return;
    await group.getByRole('button', { name: cur < n ? 'Increase' : 'Decrease' }).click();
  }
  throw new Error(`could not set agents to ${n}`);
}

async function setSearches(page, n) {
  const slider = page.getByRole('slider', { name: 'Searches per agent' });
  await slider.focus();
  for (let guard = 0; guard < 30; guard++) {
    const cur = Number(await slider.inputValue());
    if (cur === n) return;
    await page.keyboard.press(cur < n ? 'ArrowRight' : 'ArrowLeft');
  }
  throw new Error(`could not set searches to ${n}`);
}

/** The Switch for a TeamSection row. Prefers an accessible name; falls back to the row. */
async function rowSwitch(page, title) {
  const named = page.getByRole('switch', { name: new RegExp(`^${title}`, 'i') });
  if (await named.count()) return { el: named.first(), named: true };
  const row = page.locator('div.px-4.py-4').filter({ has: page.getByText(title, { exact: true }) }).first();
  return { el: row.getByRole('switch').first(), named: false };
}

async function setSwitch(page, title, on) {
  const { el } = await rowSwitch(page, title);
  if ((await el.getAttribute('aria-checked')) !== String(on)) await el.click();
  expect((await el.getAttribute('aria-checked')) === String(on), `${title} switch did not turn ${on ? 'on' : 'off'}`);
}

async function pickModel(page, roleLabel, modelName) {
  await page.getByRole('button', { name: new RegExp(`^${roleLabel}`) }).click();
  const list = page.getByRole('listbox', { name: `${roleLabel}: choose a model` });
  await list.waitFor();
  await list.getByRole('option', { name: new RegExp(modelName.replace('.', '\\.')) }).click();
  await list.waitFor({ state: 'detached' });
}

async function chooseFolder(page, sheetTitle, name) {
  const sheet = page.getByRole('dialog', { name: sheetTitle });
  await sheet.waitFor();
  await sheet.getByRole('textbox', { name: 'Find a folder' }).fill(name);
  await sheet.getByRole('option', { name: new RegExp(`^${name}`) }).first().click();
  await sheet.waitFor({ state: 'detached' });
}

/* ─────────────── Run 1: custom roles, Max effort, Comparison, chosen folder ─────────────── */

await checks.step('desktop: every composer control reaches the requests (custom roles, chosen folder)', async () => {
  const handler = qaHandler();
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler, settings: { liveModels: LIVE_MODELS, showThinking: true, serverFallbacks: true } });
  const { page } = app;
  await app.go('/');
  await page.waitForFunction(() => !!window.__urnd);
  await page.evaluate(async () => {
    const repo = await window.__qaImport('/src/db/repo.ts');
    await repo.ensureFolderPath(['Work', 'Energy']);
  });
  await app.go('/new');
  await page.locator('#research-topic').fill('Home battery storage in the UK');

  // Instructions + chips (toggle on, off, on again).
  await page.locator('#research-instructions').fill('Keep it practical for a homeowner.');
  const chips = page.getByRole('group', { name: 'Quick additions' });
  await chips.getByRole('button', { name: /UK focus/ }).click();
  await chips.getByRole('button', { name: /Executive summary first/ }).click();
  await chips.getByRole('button', { name: /Lots of charts/ }).click();
  await chips.getByRole('button', { name: /Lots of charts/ }).click();
  const instructions = await page.locator('#research-instructions').inputValue();
  expect(instructions.includes('Keep it practical for a homeowner.'), 'typed instructions lost');
  expect(instructions.includes('Focus on the UK.'), `UK focus chip not added: ${instructions}`);
  expect(!/charts/i.test(instructions), `chip toggled off but text left: ${instructions}`);

  // Template + every depth preset.
  await page.getByRole('radio', { name: /Comparison/ }).click();
  expect((await page.getByRole('radio', { name: /Comparison/ }).getAttribute('aria-checked')) === 'true', 'template not selected');
  const depth = (label) => page.getByRole('radiogroup', { name: 'How deep?' }).getByRole('radio', { name: new RegExp(label) });
  await depth('Quick brief').click();
  let t = await team(page);
  expect(t.agents === 2 && t.searches === 3, `Quick brief preset gave ${JSON.stringify(t)}`);
  expect((await (await rowSwitch(page, 'Fact-check')).el.getAttribute('aria-checked')) === 'false', 'Quick brief should not fact-check');
  await depth('Deep dive').click();
  t = await team(page);
  expect(t.agents === 6 && t.searches === 10, `Deep dive preset gave ${JSON.stringify(t)}`);
  expect((await (await rowSwitch(page, 'Fact-check')).el.getAttribute('aria-checked')) === 'true', 'Deep dive should fact-check');
  await depth('Standard').click();
  t = await team(page);
  expect(t.agents === 4 && t.searches === 6, `Standard preset gave ${JSON.stringify(t)}`);

  // Team: 4 agents, per-role models, Max effort, 5 searches, fetch on, fact-check on.
  await setAgents(page, 4);
  await page.getByRole('button', { name: /^Models/ }).click();
  await page.getByRole('switch', { name: /Use one model for all roles/ }).click();
  await pickModel(page, 'Lead planner', 'Claude Fable 5.2');
  await pickModel(page, 'Research agents', 'Claude Sonnet 5.6');
  await pickModel(page, 'Writer', 'Claude Opus 5.6');
  await pickModel(page, 'Utility', 'Claude Haiku 5.5');
  await page.getByRole('radiogroup', { name: 'Effort for Claude Sonnet 5.6' }).getByRole('radio', { name: 'Max' }).click();
  await setSearches(page, 5);
  await setSwitch(page, 'Search the web', true);
  await setSwitch(page, 'Read full pages', true);
  await setSwitch(page, 'Fact-check', true);

  // Destination: an existing nested folder.
  await page.getByRole('radio', { name: 'Choose folder' }).click();
  await chooseFolder(page, 'Save the document in…', 'Energy');
  await page.getByText('· in Work').waitFor();
  await app.snap('composer-desktop-dark-configured', { full: true });

  const jobId = await startFromComposer(app, 'Home battery storage in the UK');
  const job = await waitJob(app, jobId, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run ended ${job.status}: ${job.error}`);
  const api = app.api;
  assertClean(api);

  const plan = callsOf(api, 'plan');
  expect(plan.length === 1, `expected 1 plan call, got ${plan.length}`);
  const p = plan[0];
  expect(p.body.model === 'claude-fable-5-2', `plan used ${p.body.model}`);
  expect(p.body.output_config?.effort === 'max', `plan effort ${p.body.output_config?.effort}`);
  expect(!!p.body.output_config?.format, 'plan is not structured');
  expect(p.body.thinking?.type === 'adaptive' && p.body.thinking?.display === 'summarized', `plan thinking ${JSON.stringify(p.body.thinking)}`);
  expect(hasFallbacks(p), 'plan call should opt into server-side fallbacks');
  const pu = userText(p);
  expect(pu.includes('Keep it practical for a homeowner.') && pu.includes('Focus on the UK.'), 'instructions missing from planner prompt');
  expect(pu.includes('Comparison') && pu.includes('Identify the realistic options'), 'template guidance missing from planner prompt');
  expect(pu.includes('Brief exactly 4 research agents. Each can run up to 5 web searches and read up to 3 full pages.'), 'team line wrong in planner prompt');

  const research = callsOf(api, 'research');
  expect(research.length === 4, `expected 4 research calls, got ${research.length}`);
  for (const r of research) {
    expect(r.body.model === 'claude-sonnet-5-6', `research used ${r.body.model}`);
    expect(tool(r, 'web_search')?.type === 'web_search_20260318' && tool(r, 'web_search')?.max_uses === 5, `web_search tool ${JSON.stringify(tool(r, 'web_search'))}`);
    expect(tool(r, 'web_fetch')?.type === 'web_fetch_20260318' && tool(r, 'web_fetch')?.max_uses === 3, `web_fetch tool ${JSON.stringify(tool(r, 'web_fetch'))}`);
    expect(r.body.output_config?.effort === 'max', `research effort ${r.body.output_config?.effort}`);
    expect(!r.body.output_config?.format, 'research call must not use structured output with web tools');
    expect(hasFallbacks(r), 'research call should opt into fallbacks');
  }
  const write = callsOf(api, 'write');
  expect(write.length === 1 && write[0].body.model === 'claude-opus-5-6', `writer calls ${write.map((w) => w.body.model)}`);
  expect(write[0].body.output_config?.effort === 'max', 'writer effort');
  expect(userText(write[0]).includes('Focus on the UK.'), 'instructions missing from writer prompt');
  expect(sys(write[0]).includes('Template for this document: Comparison'), 'template missing from writer system prompt');
  expect(!write[0].body.tools, 'writer should not get web tools');
  const fc = callsOf(api, 'factcheck');
  expect(fc.length === 1 && fc[0].body.model === 'claude-opus-5-6', `fact-check calls: ${fc.map((x) => x.body.model)}`);
  const fin = callsOf(api, 'finalize');
  expect(fin.length >= 1 && fin.every((f) => f.body.model === 'claude-haiku-5-5'), `finalize used ${fin.map((f) => f.body.model)}`);
  expect(fin[0].body.output_config?.effort === 'medium', `finalize effort ${fin[0].body.output_config?.effort} (expected capped to medium)`);
  expect(noFallbacks(fin[0]), 'Haiku 5.5 must not get the fallback beta');

  const doc = await app.db((id) => window.__urnd.db.docs.get(id), job.docId);
  const path = await folderPath(app, doc.folderId);
  expect(path.join('/') === 'Work/Energy', `doc filed in ${path.join('/')}`);
  await page.getByRole('link', { name: 'Work › Energy' }).waitFor();
  app.assertNoErrors();
  await app.close();
});

/* ─────────────── Run 2: one agent, no web, Haiku 4.5, thinking hidden, new folder ─────────────── */

await checks.step('phone: one agent, web off, Haiku 4.5, new folder under a parent', async () => {
  const handler = qaHandler();
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'light', handler, settings: { liveModels: LIVE_MODELS, showThinking: false } });
  const { page } = app;
  await app.go('/');
  await page.waitForFunction(() => !!window.__urnd);
  await page.evaluate(async () => {
    const repo = await window.__qaImport('/src/db/repo.ts');
    await repo.ensureFolderPath(['Work']);
  });
  await app.go('/new');
  await page.locator('#research-topic').fill('How do heat pumps work?');
  await page.getByRole('radiogroup', { name: 'How deep?' }).getByRole('radio', { name: /Quick brief/ }).click();
  await setAgents(page, 1);
  await page.getByRole('button', { name: /^Models/ }).click();
  // "Use one model for all roles" is on by default: one picker named "Model".
  await page.getByRole('button', { name: /^Model\b/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Model' });
  await sheet.waitFor();
  await sheet.getByRole('option', { name: /Claude Haiku 4\.5/ }).scrollIntoViewIfNeeded();
  await app.snap('composer-phone-light-model-sheet');
  await sheet.getByRole('option', { name: /Claude Haiku 4\.5/ }).click();
  await sheet.waitFor({ state: 'detached' });
  await page.getByText('Claude Haiku 4.5 has no effort setting.', { exact: false }).waitFor();
  await setSwitch(page, 'Search the web', false);
  expect((await page.getByRole('slider', { name: 'Searches per agent' }).count()) === 0, 'searches slider should hide with web search off');
  await setSwitch(page, 'Fact-check', false);
  await page.getByRole('radio', { name: 'New folder' }).click();
  // Starting without a name must be refused with a clear message.
  await page.getByRole('button', { name: /^Start research$/ }).click();
  const err = page.locator('#destination [role="alert"]');
  await err.waitFor();
  const errText = (await err.textContent()).trim();
  await page.getByRole('textbox', { name: 'New folder name' }).fill('Battery notes');
  await page.getByRole('button', { name: /Create it inside/ }).click();
  await chooseFolder(page, 'Create the folder inside…', 'Work');
  await app.snap('composer-phone-light-new-folder', { full: true });

  const jobId = await startFromComposer(app, 'How do heat pumps work?');
  const job = await waitJob(app, jobId, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run ended ${job.status}: ${job.error}`);
  const api = app.api;
  assertClean(api);
  const research = callsOf(api, 'research');
  expect(research.length === 1, `expected 1 research call, got ${research.length}`);
  for (const r of messageCalls(api)) {
    expect(r.body.model === 'claude-haiku-4-5', `${callKind(r)} used ${r.body.model}`);
    expect(!r.body.thinking, `${callKind(r)}: Haiku 4.5 has no adaptive thinking, sent ${JSON.stringify(r.body.thinking)}`);
    expect(!r.body.output_config?.effort, `${callKind(r)}: Haiku 4.5 has no effort, sent ${r.body.output_config?.effort}`);
    expect(noFallbacks(r), `${callKind(r)}: Haiku 4.5 must not get fallbacks`);
  }
  expect(!research[0].body.tools, `web search off but research call has tools ${JSON.stringify(research[0].body.tools)}`);
  expect(userText(callsOf(api, 'plan')[0]).includes('Web search is off for this run'), 'planner not told web search is off');
  expect(callsOf(api, 'factcheck').length === 0, 'fact-check ran although it was off');
  const doc = await app.db((id) => window.__urnd.db.docs.get(id), job.docId);
  const path = await folderPath(app, doc.folderId);
  expect(path.join('/') === 'Work/Battery notes', `doc filed in ${path.join('/')}`);
  console.log(`    (new-folder validation message: "${errText}")`);
  app.assertNoErrors();
  await app.close();
});

/* ─────────────── Run 3: twelve agents, fetch off, Low effort, auto-file ─────────────── */

await checks.step('desktop light: 12 agents, fetch off, Low effort, auto-file, maxParallel respected', async () => {
  const handler = qaHandler({ delayMs: { research: 250 } });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'light', handler, settings: { showThinking: true } });
  const { page } = app;
  await app.go('/new');
  await page.locator('#research-topic').fill('The future of vertical farming');
  await setAgents(page, 12);
  await setSwitch(page, 'Read full pages', false);
  await page.getByRole('radiogroup', { name: /^Effort for/ }).getByRole('radio', { name: 'Low' }).click();
  expect((await page.getByRole('radio', { name: 'Auto-file' }).getAttribute('aria-checked')) === 'true', 'auto-file should be the default');
  await app.snap('composer-desktop-light-12-agents', { full: true });
  const jobId = await startFromComposer(app, 'The future of vertical farming');
  const job = await waitJob(app, jobId, ['done', 'error'], 90_000);
  expect(job.status === 'done', `run ended ${job.status}: ${job.error}`);
  const api = app.api;
  assertClean(api);
  const research = callsOf(api, 'research');
  expect(research.length === 12, `expected 12 research calls, got ${research.length}`);
  for (const r of research) {
    expect(tool(r, 'web_search')?.max_uses === 6, 'searches per agent should stay 6');
    expect(!tool(r, 'web_fetch'), 'web_fetch sent although "Read full pages" is off');
  }
  expect(!userText(callsOf(api, 'plan')[0]).includes('full pages'), 'planner told agents they can read full pages');
  for (const r of messageCalls(api)) {
    expect(r.body.model === 'claude-opus-5-6', `${callKind(r)} used ${r.body.model}`);
    expect(r.body.output_config?.effort === 'low', `${callKind(r)} effort ${r.body.output_config?.effort}`);
    expect(hasFallbacks(r), `${callKind(r)}: Opus 5.6 should opt into fallbacks`);
  }
  expect(handler.state.maxInFlight <= 4, `maxParallel 4 exceeded: ${handler.state.maxInFlight} requests in flight`);
  expect(handler.state.maxInFlight >= 3, `requests never ran in parallel (max ${handler.state.maxInFlight})`);
  const doc = await app.db((id) => window.__urnd.db.docs.get(id), job.docId);
  const path = await folderPath(app, doc.folderId);
  console.log(`    (auto-filed in: ${path.join(' › ')})`);
  expect(path.length >= 1 && path.length <= 3, `auto-file path depth ${path.length}`);
  for (const name of path) expect(name.length <= 40 && !name.endsWith('…'), `auto-created folder name too long or truncated: "${name}"`);
  await app.snap('mission-desktop-light-done-12-agents', { full: true });
  app.assertNoErrors();
  await app.close();
});

/* ─────────────── Accessibility of the composer ─────────────── */

await checks.step('composer switches and pickers have accessible names; keyboard works', async () => {
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler: qaHandler() });
  const { page } = app;
  await app.go('/new');
  await page.locator('#research-topic').waitFor();
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll('button, [role="switch"], [role="radio"], input, textarea, [role="slider"]')]
      .filter((el) => el.offsetParent !== null)
      .filter((el) => {
        const name = (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || '').trim();
        const by = el.getAttribute('aria-labelledby');
        return !name && !by;
      })
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  for (const title of ['Search the web', 'Read full pages', 'Fact-check']) {
    const { named } = await rowSwitch(page, title);
    expect(named, `the "${title}" switch has no accessible name`);
  }
  expect(unnamed.length === 0, `controls without an accessible name:\n${unnamed.join('\n')}`);
  // Keyboard: arrow keys move through the depth radio group.
  await page.getByRole('radiogroup', { name: 'How deep?' }).getByRole('radio', { checked: true }).focus();
  await page.keyboard.press('ArrowRight');
  const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
  expect(/Deep dive/.test(focused), `ArrowRight in depth group focused "${focused}"`);
  app.assertNoErrors();
  await app.close();
});

/* ─────────────── Saved templates, one-tap teams, "New research like this" ─────────────── */

await checks.step('phone: a saved template fills in everything but the topic, here and on Home', async () => {
  const handler = qaHandler();
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const card = (name) => page.getByRole('list', { name: 'Your templates' }).getByRole('button', { name: new RegExp(`^${name}`) });
  const instructions = page.locator('#research-instructions');
  const templates = () => page.evaluate(() => JSON.parse(localStorage.getItem('urnd-settings')).state.templates);
  const saveAs = async (name) => {
    await page.getByRole('button', { name: 'Save as template…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Save as template' });
    const field = dialog.getByRole('textbox', { name: 'Name' });
    await field.waitFor();
    if (name) await field.fill(name);
    const value = await field.inputValue();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await dialog.waitFor({ state: 'detached' });
    return value;
  };

  // Set the page up once and save it.
  await app.go('/new');
  expect((await page.getByText('Your templates', { exact: true }).count()) === 0, 'an empty "Your templates" section is shown');
  await instructions.fill('Focus on the UK.');
  await page.getByRole('radio', { name: /Comparison/ }).click();
  await page.getByRole('radio', { name: /Deep dive.*fact-checked/i }).click();
  await page.getByRole('group', { name: 'Model for the whole team' }).getByRole('button', { name: 'Faster' }).click();
  await page.getByText('Claude Sonnet 5.6 for everything').waitFor();
  await saveAs('Supplier check');
  await card('Supplier check').waitFor();
  expect((await card('Supplier check').getAttribute('aria-pressed')) === 'true', 'the template just saved is not marked as in use');
  await card('Supplier check').scrollIntoViewIfNeeded();
  await sleep(300);
  await app.snap('templates-composer-phone-light');

  // On Home it needs a topic and one tap.
  await app.go('/');
  const chip = page.getByRole('radio', { name: 'Supplier check' });
  await chip.click();
  await page.getByText('6 agents').first().waitFor();
  await sleep(400);
  await app.snap('templates-home-phone-light');
  await page.locator('#quick-research').fill('Acme Batteries Ltd');
  await page.getByRole('button', { name: 'Research', exact: true }).click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const job = await waitJob(app, page.url().split('/job/')[1], ['done', 'error'], 60_000);
  expect(job.status === 'done', `run ended ${job.status}: ${job.error}`);
  const r = job.request;
  expect(r.topic === 'Acme Batteries Ltd' && r.instructions === 'Focus on the UK.' && r.templateId === 'compare' && r.depth === 'deep', `request ${JSON.stringify(r)}`);
  expect(r.agents === 6 && r.factCheck && Object.values(r.models).every((m) => m === 'claude-sonnet-5-6'), `team ${JSON.stringify(r)}`);

  // From the document: the same way again, in the same folder.
  await app.go(`/doc/${job.docId}`);
  await page.locator('.urnd-prose').first().waitFor();
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'New research like this' }).click();
  await page.waitForURL(/#\/new/);
  expect((await page.locator('#research-topic').inputValue()) === 'Acme Batteries Ltd', 'topic not carried over');
  expect((await instructions.inputValue()) === 'Focus on the UK.', 'instructions not carried over');
  expect((await team(page)).agents === 6, 'team not carried over');
  expect((await page.getByRole('radio', { name: 'Choose folder' }).getAttribute('aria-checked')) === 'true', 'not set to the document’s folder');

  // It never throws away what was typed: Undo brings that back and keeps the topic.
  await instructions.fill('My own words');
  await page.locator('#research-topic').fill('Beta Cells plc');
  await card('Supplier check').click();
  expect((await instructions.inputValue()) === 'Focus on the UK.', 'template not applied');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await instructions.inputValue()) === 'My own words', 'Undo did not bring the instructions back');
  expect((await page.locator('#research-topic').inputValue()) === 'Beta Cells plc', 'Undo changed the topic');

  // Use it, change it, save it under its own name: still one template, with the change.
  await card('Supplier check').click();
  await setAgents(page, 3);
  expect((await card('Supplier check').getAttribute('aria-pressed')) === 'false', 'still marked as in use after a change');
  expect((await saveAs()) === 'Supplier check', 'the name of the template in use is not offered');
  let list = await templates();
  expect(list.length === 1 && list[0].team.agents === 3, `templates ${JSON.stringify(list)}`);

  // Delete, and get it back.
  await page.getByRole('button', { name: 'Options for “Supplier check”' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await card('Supplier check').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await card('Supplier check').waitFor();
  list = await templates();
  expect(list.length === 1 && list[0].name === 'Supplier check', 'Undo did not bring the template back');
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
