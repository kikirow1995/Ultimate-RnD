/**
 * Research journey, part 7: usage and concurrency. Every request of a run is recorded once
 * with its model and cost, the run's cost is their sum, Settings → Usage shows the same
 * totals (and exports them), the monthly budget alert fires without blocking anything, and
 * settings.maxParallel caps simultaneous requests, also when it is changed mid-run.
 *
 *   node tests/e2e/qa-r-usage.e2e.mjs
 */
import { readFileSync } from 'node:fs';
import { Checks, expect, launch } from './harness.mjs';
import { Gate, callKind, callsOf, getServer, messageCalls, openQa, qaHandler, sleep, startFromComposer, waitJob } from './qa-r-lib.mjs';

const checks = new Checks('qa-r usage and concurrency');
const server = await getServer();
const browser = await launch();

const money = (n) => `$${n.toFixed(2)}`;

await checks.step('usage: one record per request, run cost is their sum, Settings → Usage agrees, budget alert (desktop, light)', async () => {
  const handler = qaHandler({ delayMs: { research: 300 } });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'light', handler, settings: { maxParallel: 2, monthlyBudgetUsd: 0.05 } });
  const { page } = app;
  await app.go('/new');
  const id = await startFromComposer(app, 'Community energy schemes in Wales');
  // Two research requests at a time: the others wait, and say so.
  await page.getByText('Waiting for a free slot').first().waitFor({ timeout: 20_000 });
  await app.snap('usage-waiting-for-slot-desktop-light');
  const job = await waitJob(app, id, ['done'], 90_000);
  expect(handler.state.maxInFlight === 2, `maxParallel 2 but ${handler.state.maxInFlight} requests ran at once`);

  // Budget alert: shown, nothing blocked.
  await page.getByText('Monthly budget reached').first().waitFor({ timeout: 10_000 });
  const toastText = (await page.getByText('Monthly budget reached').first().locator('..').textContent()).replace(/\s+/g, ' ');
  expect(toastText.includes('This is only an alert, nothing is blocked.'), `budget toast: ${toastText}`);

  // One usage record per Messages request, with the request's model and kind.
  const calls = messageCalls(app.api);
  const records = await app.db((jobId) => window.__urnd.db.usage.where('jobId').equals(jobId).toArray(), id);
  expect(records.length === calls.length, `${records.length} usage records for ${calls.length} requests`);
  const sentModels = calls.map((c) => c.body.model).sort().join();
  expect(records.map((r) => r.model).sort().join() === sentModels, `recorded models ${records.map((r) => r.model)} vs sent ${sentModels}`);
  const kinds = records.map((r) => r.kind).sort();
  const sentKinds = calls.map(callKind).sort();
  console.log(`    ${records.length} records: ${kinds.join(', ')} (requests: ${sentKinds.join(', ')})`);
  expect(kinds.filter((k) => k === 'research').length === callsOf(app.api, 'research').length, 'research records do not match research requests');
  const sum = records.reduce((s, r) => s + r.costUsd, 0);
  expect(Math.abs(sum - job.usage.costUsd) < 1e-9, `run cost ${job.usage.costUsd} but records add up to ${sum}`);
  expect(records.reduce((s, r) => s + r.outputTokens, 0) === job.usage.outputTokens, 'output tokens differ');
  expect(records.every((r) => r.costUsd > 0 && r.inputTokens > 0), 'a record has no cost or tokens');

  // Settings → Usage shows the same totals.
  await app.go('/settings/usage');
  const kpi = (label) => page.getByText(label, { exact: true }).first().locator('..');
  await kpi('Spend').waitFor();
  await sleep(500);
  const spend = (await kpi('Spend').textContent()).replace(/\s+/g, ' ');
  expect(spend.includes(money(sum)), `Spend card "${spend}", expected ${money(sum)}`);
  const requests = (await kpi('Requests').textContent()).replace(/\s+/g, ' ');
  expect(requests.includes(String(records.length)), `Requests card "${requests}", expected ${records.length}`);
  const table = page.getByRole('table');
  for (const model of new Set(records.map((r) => r.model))) {
    const name = await app.db(async (m) => (await window.__qaImport('/src/lib/modelsLive.ts')).liveModelInfo(m).name, model);
    expect((await table.getByRole('rowheader', { name }).count()) === 1, `usage table has no row for ${name}`);
  }
  await app.snap('usage-settings-desktop-light', { full: true });

  // Export CSV: a header and one row per record.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await (await download).path();
  const lines = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  expect(lines.length === records.length + 1, `CSV has ${lines.length} lines for ${records.length} records`);
  expect(!/sk-ant-/.test(readFileSync(file, 'utf8')), 'the API key is in the CSV');
  app.assertNoErrors();
  await app.close();
});

await checks.step('maxParallel 1, then raised to 3 mid-run: queued requests start at once (desktop, dark)', async () => {
  const gate = new Gate();
  const handler = qaHandler({ gates: { research: gate } });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler, settings: { maxParallel: 1, defaults: { agents: 4 } } });
  const { page } = app;
  await app.go('/new');
  const id = await startFromComposer(app, 'Rainwater harvesting for terraced houses');
  await page.getByText('Waiting for a free slot').first().waitFor({ timeout: 20_000 });
  await sleep(800);
  expect(gate.arrived === 1, `${gate.arrived} research requests sent with maxParallel 1`);
  const waiting = await page.getByText('Waiting for a free slot').count();
  expect(waiting >= 3, `${waiting} agents say they are waiting`);
  await app.setSettings({ maxParallel: 3 });
  await sleep(1000);
  expect(gate.arrived === 3, `${gate.arrived} research requests in flight after raising the limit to 3`);
  gate.release();
  await waitJob(app, id, ['done'], 60_000);
  expect(handler.state.maxInFlight === 3, `max in flight ${handler.state.maxInFlight}`);
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
