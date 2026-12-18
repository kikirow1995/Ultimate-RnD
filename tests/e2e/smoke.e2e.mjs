/**
 * Smoke test of the core loop against the production build, with Claude mocked:
 * compose a research request → mission control runs it → the document opens with charts,
 * citations and sources → it is filed in the library.
 *
 *   npm run build && node tests/e2e/smoke.e2e.mjs
 */
import { Checks, expect, launch, openApp, startServer } from './harness.mjs';

const checks = new Checks('smoke');
const server = await startServer();
const browser = await launch();

try {
  for (const device of ['desktop', 'phone']) {
    console.log(`\n${device}`);
    const app = await openApp(browser, server.url, { device, key: true });
    const { page } = app;
    let docUrl = '';

    await checks.step(`${device}: home loads`, async () => {
      await app.go('/');
      await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15_000 });
    });

    await checks.step(`${device}: start research from the composer`, async () => {
      await app.go('/new');
      const topic = page.locator('#research-topic');
      await topic.waitFor({ timeout: 15_000 });
      await topic.fill('How do heat pumps perform in cold climates?');
      await page.getByRole('button', { name: /start research/i }).first().click();
      await page.waitForURL(/#\/job\//, { timeout: 15_000 });
    });

    await checks.step(`${device}: mission control finishes and links the document`, async () => {
      const open = page.getByRole('link', { name: /open document/i }).or(page.getByRole('button', { name: /open document/i }));
      await open.first().waitFor({ timeout: 90_000 });
      await app.shot(`smoke-${device}-mission-done`);
      await open.first().click();
      await page.waitForURL(/#\/doc\//, { timeout: 15_000 });
      docUrl = page.url();
    });

    await checks.step(`${device}: the document renders charts, citations and sources`, async () => {
      await page.locator('.urnd-prose').first().waitFor({ timeout: 20_000 });
      await page.waitForTimeout(1500);
      const svgs = await page.locator('.urnd-prose svg').count();
      expect(svgs > 0, 'expected at least one rendered chart or diagram (svg)');
      const text = await page.locator('body').innerText();
      expect(/sources/i.test(text), 'expected a Sources section');
      await app.shot(`smoke-${device}-doc`);
      await app.shot(`smoke-${device}-doc-full`, { full: true });
    });

    await checks.step(`${device}: the document is filed in the library`, async () => {
      await app.go('/library');
      await page.waitForTimeout(800);
      const text = await page.locator('main').innerText();
      expect(/heat pump/i.test(text) || /folder/i.test(text), 'expected the new document or its folder in the library');
      await app.shot(`smoke-${device}-library`);
    });

    await checks.step(`${device}: no console or page errors`, async () => app.assertNoErrors());
    console.log(`  requests to Claude: ${app.api.requests.length}; doc: ${docUrl}`);
    await app.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

process.exit(checks.summary() ? 0 : 1);
