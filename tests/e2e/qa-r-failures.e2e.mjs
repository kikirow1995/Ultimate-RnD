/**
 * Research journey, part 3: failures. Bad key, no credit, an overloaded API that recovers,
 * agents that decline or fail while others succeed, every agent failing (then Try again),
 * a writer refusal and connections that drop part-way through a stream. Messages must be
 * plain English with a useful next step.
 *
 *   node tests/e2e/qa-r-failures.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { apiErrors, lastUserText, messageResponse } from '../mocks/anthropic.ts';
import { callsOf, getServer, openQa, qaHandler, sleep, startFromComposer, waitJob, withMarks } from './qa-r-lib.mjs';

const checks = new Checks('qa-r failures');
const server = await getServer();
const browser = await launch();

const refusal = (req, category = 'cyber') =>
  messageResponse(req, { model: req.body?.model, blocks: [{ text: '' }], stopReason: 'refusal', stopDetails: { type: 'refusal', category } });

/** Open the composer with quick retries (the retry policy is tunable for tests). */
async function setup(opts) {
  // The browser itself logs every 4xx/5xx response; those are the mocked failures under test.
  const app = await openQa(browser, server.url, { allowErrors: [/Failed to load resource: the server responded with a status of \d{3}/], ...opts });
  await app.go('/new');
  await app.page.locator('#research-topic').waitFor();
  await app.page.evaluate(async () => {
    const m = await import('/src/ai/transport/retry.ts');
    m.retryPolicy.baseDelayMs = 120;
    m.retryPolicy.maxDelayMs = 500;
  });
  return app;
}

const errorPanel = (page) => page.locator('section[role="alert"]');

async function expectErrorPanel(app, { title, settings }) {
  const panel = errorPanel(app.page);
  await panel.waitFor({ timeout: 20_000 });
  const heading = (await panel.getByRole('heading').textContent()).trim();
  expect(title.test(heading), `error title "${heading}" does not match ${title}`);
  const hasSettings = (await panel.getByRole('button', { name: 'Open settings' }).count()) > 0;
  expect(hasSettings === settings, `"Open settings" ${hasSettings ? 'shown' : 'missing'} for "${heading}"`);
  const text = (await panel.innerText()).replace(/\s+/g, ' ');
  return { heading, text };
}

await checks.step('401 bad key: friendly error with a way to Settings', async () => {
  const handler = qaHandler({ respond: { plan: () => apiErrors.auth() } });
  const app = await setup({ device: 'desktop', theme: 'dark', handler });
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  const job = await waitJob(app, id, ['error', 'done'], 30_000);
  expect(job.status === 'error', `expected error, got ${job.status}`);
  const { text } = await expectErrorPanel(app, { title: /key/i, settings: true });
  console.log(`    (panel: ${text.slice(0, 220)})`);
  expect(callsOf(app.api, 'plan').length === 1, `a rejected key was retried (${callsOf(app.api, 'plan').length} plan calls)`);
  expect(!/sk-ant/.test(text) && !/sk-ant/.test(JSON.stringify(job)), 'the API key leaked into the error');
  await sleep(600);
  await app.snap('failure-desktop-dark-401');
  await errorPanel(app.page).getByRole('button', { name: 'Open settings' }).click();
  await app.page.waitForURL(/#\/settings\/account/);
  app.assertNoErrors();
  await app.close();
});

await checks.step('400 credit balance: billing message', async () => {
  const handler = qaHandler({ respond: { plan: () => apiErrors.creditBalance() } });
  const app = await setup({ device: 'phone', theme: 'light', handler });
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  await waitJob(app, id, ['error', 'done'], 30_000);
  const { text } = await expectErrorPanel(app, { title: /billing|credit/i, settings: true });
  console.log(`    (panel: ${text.slice(0, 220)})`);
  expect(/credit/i.test(text), 'billing panel does not mention credit');
  await app.page.locator('section[role="alert"]').scrollIntoViewIfNeeded();
  await app.snap('failure-phone-light-billing');
  app.assertNoErrors();
  await app.close();
});

await checks.step('404 model not available: explains it and carries on with another model', async () => {
  const handler = qaHandler({ respond: { plan: (req) => (req.body.model === 'claude-opus-5-6' ? apiErrors.notFound(req.body.model) : undefined) } });
  const app = await setup({ device: 'desktop', theme: 'light', handler });
  const { page } = app;
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  const failed = await waitJob(app, id, ['error', 'done'], 30_000);
  const { text } = await expectErrorPanel(app, { title: /model/i, settings: true });
  console.log(`    (panel: ${text.slice(0, 220)})`);
  // The result is right there on the page: no toast on top of it.
  await sleep(400);
  expect((await page.getByText('Couldn’t finish “').count()) === 0, 'a toast repeats what the page already says');
  await errorPanel(page).getByRole('button', { name: 'Use another model' }).click();
  const sheet = page.getByRole('dialog', { name: 'Carry on with another model' });
  await sheet.waitFor();
  const names = await sheet.getByRole('option').allTextContents();
  expect(names.length >= 2 && !names.some((n) => n.includes('Opus 5.6')), `the model that failed is offered again: ${names}`);
  await sleep(350);
  await app.snap('failure-desktop-light-other-model');
  await sheet.getByRole('option', { name: /Sonnet 5\.6/ }).click();
  const job = await waitJob(app, id, ['done', 'error'], 60_000, (j) => (j.resumeCount ?? 0) > (failed.resumeCount ?? 0));
  expect(job.status === 'done', `carrying on with another model ended ${job.status}: ${job.error}`);
  expect(callsOf(app.api, 'plan').at(-1).body.model === 'claude-sonnet-5-6', 'the plan was not made with the chosen model');
  expect(Object.values(job.request.models).every((m) => m === 'claude-sonnet-5-6'), `models ${JSON.stringify(job.request.models)}`);
  app.assertNoErrors();
  await app.close();
});

await checks.step('529 overloaded: the user is told and the run recovers on its own', async () => {
  const handler = qaHandler({ respond: { plan: (req, n) => (n === 1 ? apiErrors.overloaded(2500) : undefined) } });
  const app = await setup({ device: 'desktop', theme: 'dark', handler });
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  // The hero's live status line (not just the event log further down) says what is happening.
  const status = app.page.locator('section[aria-labelledby="mission-title"] [data-detail]');
  await status.filter({ hasText: /busy/i }).waitFor({ timeout: 10_000 });
  console.log(`    (while waiting: "${(await status.textContent()).trim()}")`);
  await app.page.waitForTimeout(450); // let the page's fade-in settle
  await app.snap('failure-desktop-dark-529-waiting');
  const job = await waitJob(app, id, ['done', 'error'], 40_000);
  expect(job.status === 'done', `run did not recover: ${job.status} ${job.error}`);
  expect(callsOf(app.api, 'plan').length === 2, `expected 2 plan calls, got ${callsOf(app.api, 'plan').length}`);
  app.assertNoErrors();
  await app.close();
});

await checks.step('one agent declines and one fails; the others still produce the document', async () => {
  const handler = qaHandler({
    respond: {
      research: (req) => {
        const text = lastUserText(req);
        if (text.includes('Name: Market Analyst')) return refusal(req, 'bio');
        if (text.includes('Name: Technology Scout')) return apiErrors.server();
        return undefined;
      },
    },
  });
  const app = await setup({ device: 'phone', theme: 'dark', handler });
  const id = await startFromComposer(app, 'Gene therapy costs');
  const job = await waitJob(app, id, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run failed: ${job.error}`);
  const byName = Object.fromEntries(job.plan.agents.map((b, i) => [b.name, job.agents[i]?.status]));
  expect(byName['Market Analyst'] === 'declined', `Market Analyst is ${byName['Market Analyst']}`);
  expect(byName['Technology Scout'] === 'error', `Technology Scout is ${byName['Technology Scout']}`);
  expect(Object.values(byName).filter((s) => s === 'done').length === 2, `statuses ${JSON.stringify(byName)}`);
  const writer = callsOf(app.api, 'write')[0];
  const findings = lastUserText(writer);
  expect(!findings.includes('name="Market Analyst"') && !findings.includes('name="Technology Scout"'), 'failed agents reached the writer');
  await app.page.getByRole('button', { name: /^Market Analyst: Declined/ }).scrollIntoViewIfNeeded();
  await sleep(300);
  await app.snap('failure-phone-dark-partial-agents');
  const cardText = (await app.page.getByRole('button', { name: /^Technology Scout: / }).locator('xpath=ancestor::article[1]').innerText()).replace(/\s+/g, ' ');
  console.log(`    (failed card: ${cardText.slice(0, 200)})`);
  app.assertNoErrors();
  await app.close();
});

await checks.step('every agent fails: job error, then Try again finishes the run without re-planning', async () => {
  let broken = true;
  const handler = qaHandler({ respond: { research: () => (broken ? apiErrors.server() : undefined) } });
  const app = await setup({ device: 'desktop', theme: 'light', handler, settings: { defaults: { agents: 2 } } });
  const id = await startFromComposer(app, 'Ocean shipping emissions');
  const job = await waitJob(app, id, ['error', 'done'], 60_000);
  expect(job.status === 'error', `expected error, got ${job.status}`);
  const { text } = await expectErrorPanel(app, { title: /./, settings: false });
  console.log(`    (panel: ${text.slice(0, 260)})`);
  await app.snap('failure-desktop-light-all-agents');
  broken = false;
  await errorPanel(app.page).getByRole('button', { name: 'Try again' }).click();
  // Until the resumed run has saved, the record still holds the first run's error.
  const resumed = (j) => (j.resumeCount ?? 0) > (job.resumeCount ?? 0);
  const again = await waitJob(app, id, ['done', 'error'], 60_000, resumed);
  expect(again.status === 'done', `Try again did not finish: ${again.status} ${again.error}`);
  expect(callsOf(app.api, 'plan').length === 1, 'Try again planned the research again');
  await app.page.getByRole('heading', { name: 'Your document is ready' }).waitFor();
  app.assertNoErrors();
  await app.close();
});

await checks.step('writer refusal: clear message, no document filed', async () => {
  const handler = qaHandler({ respond: { write: (req) => refusal(req, 'cyber') } });
  const app = await setup({ device: 'desktop', theme: 'dark', handler });
  const id = await startFromComposer(app, 'How ransomware gangs operate');
  const job = await waitJob(app, id, ['error', 'done'], 40_000);
  expect(job.status === 'error', `expected error, got ${job.status}`);
  const { heading, text } = await expectErrorPanel(app, { title: /declin/i, settings: false });
  console.log(`    (panel: ${text.slice(0, 260)})`);
  expect(!/Retry to continue from where it stopped/.test(text), `refusal shows a generic hint: ${heading}`);
  const docs = await app.db(() => window.__urnd.db.docs.count());
  expect(docs === 0, `a document was filed after the writer refused (${docs})`);
  await app.snap('failure-desktop-dark-writer-refusal');
  // The composer opens with the same request, ready to be reworded.
  await errorPanel(app.page).getByRole('button', { name: 'Edit and run again' }).click();
  await app.page.waitForURL(/#\/new/);
  expect((await app.page.locator('#research-topic').inputValue()) === 'How ransomware gangs operate', 'the topic was not carried over');
  app.assertNoErrors();
  await app.close();
});

await checks.step('offline mid-run: says so, asks for nothing, carries on by itself (phone)', async () => {
  const handler = qaHandler({
    respond: {
      research: async (req) => {
        const res = await handler.base(req);
        const last = res.chunks.map((c, i) => (c.includes('web_search_tool_result') ? i : -1)).filter((i) => i >= 0).at(-1);
        return withMarks(res, { [last + 1]: 'hold-research' });
      },
    },
  });
  const app = await setup({ device: 'phone', theme: 'light', handler, settings: { defaults: { agents: 2 } }, allowErrors: [/Failed to load resource/, /ERR_INTERNET_DISCONNECTED/] });
  const { page } = app;
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  await app.reached('research');
  const hero = page.locator('section[aria-labelledby="mission-title"]');
  await hero.locator('[data-detail]', { hasText: '2 agents are researching' }).waitFor({ timeout: 5000 });
  await app.context.setOffline(true);
  await hero.locator('[data-detail]', { hasText: 'Waiting for a connection' }).waitFor({ timeout: 5000 });
  expect((await hero.getByRole('status').textContent()) === 'Waiting for a connection', 'going offline is not announced');
  await page.getByText('It carries on by itself once you’re back online.').waitFor();
  expect((await page.getByRole('button', { name: /try again|retry/i }).count()) === 0, 'asks for a retry while it only waits');
  await app.releaseStream('research'); // the agents finish; the writer has to wait for the connection
  await sleep(1500);
  await app.snap('failure-phone-light-offline');
  const waiting = await app.db((j) => window.__urnd.db.jobs.get(j), id);
  expect(waiting.status === 'writing', `offline run is ${waiting.status}: ${waiting.error}`);
  expect(callsOf(app.api, 'write').length === 0, 'the writer was asked while offline');
  await app.context.setOffline(false);
  const job = await waitJob(app, id, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run did not carry on: ${job.status} ${job.error}`);
  app.assertNoErrors();
  await app.close();
});

await checks.step('connection drops mid-stream (agent and writer): retried, document intact', async () => {
  const handler = qaHandler({
    respond: {
      research: async (req, n) => {
        if (n !== 1) return undefined;
        const res = await handler.base(req);
        return withMarks(res, { [Math.floor(res.chunks.length / 2)]: 'drop' });
      },
      write: async (req, n) => {
        if (n !== 1) return undefined;
        const res = await handler.base(req);
        return withMarks(res, { [Math.floor(res.chunks.length * 0.6)]: 'drop' });
      },
    },
  });
  const app = await setup({ device: 'desktop', theme: 'dark', handler, settings: { defaults: { agents: 2 } } });
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  const job = await waitJob(app, id, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run failed after a dropped connection: ${job.error}`);
  expect(callsOf(app.api, 'write').length === 2, `writer calls: ${callsOf(app.api, 'write').length}`);
  const doc = await app.db((docId) => window.__urnd.db.docs.get(docId), job.docId);
  const intro = 'has moved from pilot projects to early mass adoption';
  const count = doc.content.split(intro).length - 1;
  expect(count === 1, `the intro appears ${count} times in the filed document`);
  const log = job.log.map((l) => l.message).filter((m) => /again/i.test(m));
  console.log(`    (log: ${log.join(' | ')})`);
  expect(log.length >= 1, 'no retry note in the event log');
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
