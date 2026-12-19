/**
 * Research journey, part 4: stopping and interruptions. Stop during research and during
 * writing (confirm dialog, focus trap, nothing left running, no stray requests), reload
 * mid-run with auto-resume on (finished agents are reused) and off (Resume button).
 *
 *   node tests/e2e/qa-r-cancel.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { lastUserText } from '../mocks/anthropic.ts';
import { Gate, callsOf, chunkIndex, getServer, messageCalls, openQa, qaHandler, sleep, startFromComposer, waitJob, withMarks } from './qa-r-lib.mjs';

const checks = new Checks('qa-r cancel and resume');
const server = await getServer();
const browser = await launch();

const holdResearch = (handler) => async (req) => {
  const res = await handler.base(req);
  const last = (res.chunks ?? []).map((c, i) => (c.includes('web_search_tool_result') ? i : -1)).filter((i) => i >= 0).at(-1);
  return withMarks(res, { [last + 1]: 'hold-research' });
};

/** Open the stop dialog, check focus is trapped inside it, then confirm or keep going. */
async function stopViaDialog(app, { confirm }) {
  const { page } = app;
  const stopBtn = page.getByRole('button', { name: 'Stop', exact: true });
  await stopBtn.click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog')).first();
  await dialog.waitFor();
  await sleep(250);
  const title = (await dialog.getByRole('heading').first().textContent()).trim();
  expect(title === 'Stop this research?', `dialog title "${title}"`);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    const inside = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(inside, `Tab ${i + 1} moved focus out of the stop dialog`);
  }
  if (!confirm) {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await sleep(200);
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
    expect(focused === 'Stop', `focus went to "${focused}" after the dialog closed, not back to Stop`);
    return;
  }
  await dialog.getByRole('button', { name: 'Stop research' }).click();
  await dialog.waitFor({ state: 'detached' });
}

await checks.step('stop during research: confirm dialog, cancelled state, nothing left running', async () => {
  const handler = qaHandler({});
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler: wrap(handler, { research: holdResearch(handler) }) });
  const { page } = app;
  await app.go('/new');
  const id = await startFromComposer(app, 'Home battery storage in the UK');
  await app.reached('research');
  await sleep(400);
  // "Keep going" leaves it running.
  await stopViaDialog(app, { confirm: false });
  expect((await waitJob(app, id, ['researching'], 2000)).status === 'researching', 'Keep going stopped the run');
  await stopViaDialog(app, { confirm: true });
  const job = await waitJob(app, id, ['cancelled'], 10_000);
  expect(job.agents.every((a) => a.status !== 'running'), `agents still running: ${job.agents.map((a) => a.status)}`);
  await page.getByRole('heading', { name: 'You stopped this research' }).waitFor();
  await sleep(500);
  await app.snap('cancel-desktop-dark-research');
  const before = messageCalls(app.api).length;
  await app.releaseStream('research');
  await sleep(3000);
  const open = await page.evaluate(() => window.__qaStream.open);
  expect(open === 0, `${open} response streams still open after stopping`);
  expect(messageCalls(app.api).length === before, `requests after stopping: ${messageCalls(app.api).length - before}`);
  const after = await app.db((jobId) => window.__urnd.db.jobs.get(jobId), id);
  expect(after.status === 'cancelled', `job became ${after.status}`);
  expect((await app.db(() => window.__urnd.db.docs.count())) === 0, 'a document was filed');
  // The sidebar no longer lists it as running.
  expect((await page.getByText('Running', { exact: true }).count()) === 0, 'sidebar still shows a running section');
  app.assertNoErrors();
  await app.close();
});

await checks.step('stop during writing (phone): cancelled, no document, no stray requests', async () => {
  const handler = qaHandler({});
  const app = await openQa(browser, server.url, {
    device: 'phone',
    theme: 'light',
    handler: wrap(handler, {
      write: async (req) => {
        const res = await handler.base(req);
        const first = chunkIndex(res, '"text_delta"');
        return withMarks(res, { [first + 20]: 'hold-write' });
      },
    }),
  });
  const { page } = app;
  await app.go('/new');
  const id = await startFromComposer(app, 'Solid-state batteries for electric cars');
  await app.reached('write');
  await sleep(500);
  await stopViaDialog(app, { confirm: true });
  const job = await waitJob(app, id, ['cancelled'], 10_000);
  await page.getByRole('heading', { name: 'You stopped this research' }).waitFor();
  await sleep(500);
  await app.snap('cancel-phone-light-writing');
  const before = messageCalls(app.api).length;
  await app.releaseStream('write');
  await sleep(2500);
  expect(messageCalls(app.api).length === before, 'requests were sent after stopping');
  expect((await app.db(() => window.__urnd.db.docs.count())) === 0, 'a document was filed');
  expect(job.phase === 'write', `phase ${job.phase}`);
  // Run it again starts a fresh run.
  await page.getByRole('button', { name: 'Run it again' }).click();
  await page.waitForURL((u) => !u.hash.includes(id), { timeout: 10_000 });
  app.assertNoErrors();
  await app.close();
});

/** Two agents finish, two are held; then the page reloads. */
async function interruptedRun({ autoResume, device, theme }) {
  let hold = true;
  const gate = new Gate();
  const handler = qaHandler({});
  const app = await openQa(browser, server.url, {
    device,
    theme,
    settings: { autoResume },
    handler: wrap(handler, {
      research: async (req) => {
        const text = lastUserText(req);
        if (hold && !text.includes('Name: Market Analyst') && !text.includes('Name: Technology Scout')) await gate.wait();
        return undefined;
      },
    }),
  });
  const { page } = app;
  await app.go('/new');
  const id = await startFromComposer(app, 'Heat pumps in older homes');
  // Wait until two agents have finished (polled from here: IndexedDB reads are async).
  for (let i = 0; i < 100; i++) {
    const j = await app.db((jobId) => window.__urnd.db.jobs.get(jobId), id);
    if (j.agents.filter((a) => a.status === 'done').length === 2) break;
    await sleep(150);
  }
  const researchBefore = callsOf(app.api, 'research').length;
  hold = false;
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  return { app, id, gate, researchBefore };
}

await checks.step('reload mid-run with auto-resume: picks up and reuses finished agents', async () => {
  const { app, id, gate, researchBefore } = await interruptedRun({ autoResume: true, device: 'desktop', theme: 'light' });
  const job = await waitJob(app, id, ['done', 'error'], 40_000);
  gate.release();
  expect(job.status === 'done', `resumed run ended ${job.status}: ${job.error}`);
  const research = callsOf(app.api, 'research').length - researchBefore;
  expect(research === 2, `expected 2 new research calls after the reload, got ${research}`);
  expect(callsOf(app.api, 'plan').length === 1, 'the plan was made again');
  expect(job.resumeCount === 1, `resumeCount ${job.resumeCount}`);
  expect(job.log.some((l) => /Reusing findings from 2 finished agents/.test(l.message)), 'no "Reusing findings" log line');
  await app.page.getByRole('heading', { name: 'Your document is ready' }).waitFor();
  const badge = await app.page.getByText('Resumed once').count();
  expect(badge >= 1, 'no "Resumed once" badge');
  // The "Picking up where it left off" toast (with its Cancel button) goes once the run is done.
  await sleep(300);
  expect((await app.page.getByText('Picking up where it left off').count()) === 0, 'resume toast still offers Cancel after the run finished');
  await app.page.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);
  await app.snap('resume-desktop-light-auto');
  app.assertNoErrors();
  await app.close();
});

await checks.step('reload mid-run with auto-resume off: Paused panel, Resume finishes it', async () => {
  const { app, id, gate, researchBefore } = await interruptedRun({ autoResume: false, device: 'phone', theme: 'dark' });
  const paused = await waitJob(app, id, ['interrupted'], 15_000);
  expect(paused.status === 'interrupted', `status ${paused.status}`);
  const { page } = app;
  await page.getByRole('heading', { name: 'Paused when the app closed' }).waitFor();
  await sleep(500);
  await app.snap('resume-phone-dark-paused');
  await sleep(1500);
  expect(callsOf(app.api, 'research').length === researchBefore, 'research restarted although auto-resume is off');
  await page.getByRole('button', { name: 'Resume' }).first().click();
  const job = await waitJob(app, id, ['done', 'error'], 40_000);
  gate.release();
  expect(job.status === 'done', `resumed run ended ${job.status}: ${job.error}`);
  expect(callsOf(app.api, 'research').length - researchBefore === 2, 'finished agents were not reused');
  app.assertNoErrors();
  await app.close();
});

/** Layer per-kind responders over a qaHandler (keeps its counting and gates). */
function wrap(handler, respond) {
  const wrapped = async (req) => {
    const { callKind } = await import('./qa-r-lib.mjs');
    const kind = callKind(req);
    if (respond[kind]) {
      const custom = await respond[kind](req);
      if (custom) return custom;
    }
    return handler(req);
  };
  wrapped.state = handler.state;
  return wrapped;
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
