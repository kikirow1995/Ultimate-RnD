/**
 * Research journey, part 2: mission control (/job/:id) through every phase. Responses are
 * held (whole requests in Node, or part-way through the stream in the page) so each live
 * state can be checked and photographed: planning, researching (agent cards, searches,
 * sources), writing (streaming draft), reviewing (fact-check), then done.
 *
 *   node tests/e2e/qa-r-mission.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { Gate, chunkIndex, getJob, getServer, jobIdOf, openQa, qaHandler, sleep, startFromComposer, waitJob, withMarks } from './qa-r-lib.mjs';

const checks = new Checks('qa-r mission control');
const server = await getServer();
const browser = await launch();

const stat = (page, label) => page.locator('#mission-title').locator('xpath=ancestor::section[1]').locator('dt', { hasText: label }).locator('xpath=following-sibling::dd[1]');

/** One full run with every phase held in turn. */
async function phasedRun({ device, theme, topic }) {
  const tag = `${device}-${theme}`;
  const gates = { plan: new Gate(), factcheck: new Gate() };
  const handler = qaHandler({
    gates,
    respond: {
      // Researchers stream slowly and park once their searches are back.
      research: async (req) => {
        const res = await handler.base(req);
        const last = (res.chunks ?? []).map((c, i) => (c.includes('web_search_tool_result') ? i : -1)).filter((i) => i >= 0).at(-1);
        return withMarks(res, { 0: 'slow-15', [last + 1]: 'hold-research' });
      },
      // The writer streams slowly and parks about half-way through the text.
      write: async (req) => {
        const res = await handler.base(req);
        const first = chunkIndex(res, '"text_delta"');
        const total = res.chunks.length;
        return withMarks(res, { 0: 'slow-12', [Math.floor((first + total) / 2)]: 'hold-write' });
      },
    },
  });
  const app = await openQa(browser, server.url, { device, theme, handler, settings: { defaults: { factCheck: true, agents: 4 } } });
  const { page } = app;
  await app.go('/new');
  await page.locator('#research-topic').waitFor();
  const jobId = await startFromComposer(app, topic);

  // Planning.
  await page.locator('ol[aria-label="Stages"] li[aria-current="step"]', { hasText: 'Plan' }).waitFor();
  await page.locator('#mission-title').waitFor();
  await sleep(600);
  const e1 = (await stat(page, 'Elapsed').textContent()).trim();
  await sleep(2100);
  const e2 = (await stat(page, 'Elapsed').textContent()).trim();
  expect(e1 !== e2, `elapsed time did not move while planning (${e1} → ${e2})`);
  expect((await page.locator('ol[aria-label="Stages"] li[aria-current="step"]').textContent()).startsWith('Plan'), 'stepper should be on Plan');
  await app.snap(`mission-${tag}-1-planning`);
  const costBefore = (await stat(page, 'Cost so far').textContent()).trim();
  gates.plan.release();

  // Researching: agents part-way through, searches back, sources listed.
  await app.reached('research');
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Latest searches"] li').length >= 2, null, { timeout: 15_000 });
  await sleep(500);
  expect((await page.locator('ol[aria-label="Stages"] li[aria-current="step"]').textContent()).startsWith('Research'), 'stepper should be on Research');
  const costPlanned = (await stat(page, 'Cost so far').textContent()).trim();
  expect(costPlanned !== costBefore || costPlanned !== '$0.00', `cost did not update after planning (${costBefore} → ${costPlanned})`);
  const sourcesNow = Number((await stat(page, 'Sources').textContent()).trim());
  await app.snap(`mission-${tag}-2-researching`, { full: true });
  // Agent sheet opens, shows the agent's work, and closes back to its card.
  const card = page.getByRole('button', { name: /^Market Analyst: .*Open details$/ });
  await card.click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await sleep(450);
  await app.snap(`mission-${tag}-3-agent-sheet`);
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await sleep(200);
  const back = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  expect(/Market Analyst/.test(back ?? ''), `focus did not return to the agent card (on ${back})`);
  await app.releaseStream('research');

  // Writing: the draft streams into the preview.
  await app.reached('write', 30_000);
  await sleep(700);
  expect((await page.locator('ol[aria-label="Stages"] li[aria-current="step"]').textContent()).startsWith('Write'), 'stepper should be on Write');
  const draft = page.locator('section[aria-labelledby="draft-heading"]');
  await draft.waitFor();
  const draftText = await draft.innerText();
  expect(/adoption|costs/i.test(draftText), `draft preview shows no streamed text: ${draftText.slice(0, 200)}`);
  const sourcesWriting = Number((await stat(page, 'Sources').textContent()).trim());
  expect(sourcesWriting >= sourcesNow && sourcesWriting >= 1, `sources count ${sourcesNow} → ${sourcesWriting}`);
  await draft.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -70));
  await sleep(300);
  await app.snap(`mission-${tag}-4-writing`);
  await app.releaseStream('write');

  // Reviewing: fact-check held.
  await page.locator('ol[aria-label="Stages"] li[aria-current="step"]', { hasText: 'Review' }).waitFor({ timeout: 30_000 });
  await sleep(400);
  await draft.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -70));
  await sleep(300);
  await app.snap(`mission-${tag}-5-reviewing`);
  const shifts = await app.layoutShifts();
  gates.factcheck.release();

  // Done.
  const job = await waitJob(app, jobId, ['done', 'error'], 60_000);
  expect(job.status === 'done', `run ended ${job.status}: ${job.error}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('heading', { name: 'Your document is ready' }).waitFor();
  await sleep(250);
  await app.snap(`mission-${tag}-6-done`);
  await page.getByRole('heading', { name: 'Your document is ready' }).scrollIntoViewIfNeeded();
  await sleep(300);
  await app.snap(`mission-${tag}-6b-done-panel`);
  const took = (await stat(page, 'Took').textContent()).trim();
  expect(/^\d+:\d\d$/.test(took), `hero "Took" shows "${took}"`);
  const heroCost = (await stat(page, 'Cost').textContent()).trim();
  const usage = await app.db((id) => window.__urnd.db.usage.where('jobId').equals(id).toArray(), jobId);
  const recorded = usage.reduce((s, u) => s + u.costUsd, 0);
  expect(Math.abs(recorded - job.usage.costUsd) < 1e-9, `job cost ${job.usage.costUsd} ≠ recorded usage ${recorded}`);
  expect(heroCost === `$${recorded.toFixed(2)}` || (recorded < 0.01 && heroCost === '<$0.01'), `hero cost ${heroCost} vs recorded ${recorded}`);
  // Event log expands.
  await page.getByRole('button', { name: /Event log/ }).click();
  await page.locator('#event-log').waitFor();
  const logText = await page.locator('#event-log').innerText();
  expect(/Research complete/.test(logText), 'event log lacks the research summary');
  await app.snap(`mission-${tag}-7-event-log`, { full: true });
  // "Filed in" goes to the folder; "Open document" opens the doc.
  const filed = page.locator('section', { has: page.getByRole('heading', { name: 'Your document is ready' }) }).getByRole('link');
  expect((await filed.count()) === 1, 'no "Filed in" link');
  await page.getByRole('button', { name: 'Open document' }).click();
  await page.waitForURL(/#\/doc\//);
  await page.locator('.urnd-prose').first().waitFor({ timeout: 20_000 });
  app.assertNoErrors();
  await app.close();
  return { shifts, jobId };
}

for (const [device, theme, topic] of [
  ['desktop', 'dark', 'Home battery storage in the UK'],
  ['phone', 'light', 'Solid-state batteries for electric cars'],
  ['phone', 'dark', 'Heat pumps in older homes'],
  ['desktop', 'light', 'Vertical farming economics'],
]) {
  await checks.step(`${device} ${theme}: every phase renders live, then done`, async () => {
    const { shifts } = await phasedRun({ device, theme, topic });
    console.log(`    (layout shift while running: ${shifts.total.toFixed(3)})`);
    for (const s of shifts.worst.filter((w) => w.value > 0.05)) console.log(`      shift ${s.value.toFixed(3)} at ${s.at}ms: ${s.nodes.join(' | ')}`);
  });
}

/* A quick run (all mocks instant): the hero must not say "Took —". */
await checks.step('quick run: hero shows how long it took (no "—")', async () => {
  const handler = qaHandler();
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler, settings: { defaults: { agents: 1, factCheck: false } } });
  const { page } = app;
  await app.go('/new');
  await page.locator('#research-topic').waitFor();
  const jobId = await startFromComposer(app, 'A very quick question');
  const job = await waitJob(app, jobId, ['done', 'error'], 30_000);
  expect(job.status === 'done', `run ended ${job.status}`);
  await page.getByRole('heading', { name: 'Your document is ready' }).waitFor();
  const took = (await stat(page, 'Took').textContent()).trim();
  const panelTook = (await page.locator('section', { has: page.getByRole('heading', { name: 'Your document is ready' }) }).locator('dt', { hasText: 'Took' }).locator('xpath=following-sibling::dd[1]').textContent()).trim();
  console.log(`    (run took ${job.finishedAt - (job.startedAt ?? job.createdAt)} ms; hero "${took}", panel "${panelTook}")`);
  await app.snap('mission-desktop-dark-quick-done');
  expect(took !== '—', 'hero shows "Took —" for a quick run');
  expect(took === panelTook, `hero (${took}) and done panel (${panelTook}) disagree`);
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
