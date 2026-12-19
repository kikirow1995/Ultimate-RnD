/**
 * Exploratory screenshots of the app shell (not a pass/fail check): home, library, search,
 * settings sections, onboarding and the palette, on phone and desktop in both themes.
 *
 *   node tests/e2e/qa-s-explore.e2e.mjs [phone|desktop] [dark|light] [routes...]
 */
import { launch } from './harness.mjs';
import { devServer, nav, openDev, sleep } from './qa-s-lib.mjs';

const [deviceArg, themeArg, ...routesArg] = process.argv.slice(2);
const devices = deviceArg ? [deviceArg] : ['phone', 'desktop'];
const themes = themeArg ? [themeArg] : ['dark', 'light'];
const ROUTES = routesArg.length
  ? routesArg
  : ['/', '/library', '/search', '/settings', '/settings/account', '/settings/research', '/settings/appearance', '/settings/usage', '/settings/data', '/settings/install', '/settings/about', '/activity', '/favorites', '/trash', '/nope'];

const server = await devServer();
const browser = await launch();
try {
  for (const device of devices) {
    for (const theme of themes) {
      const app = await openDev(browser, server.url, { device, theme, key: true, seed: true });
      const { page } = app;
      for (const route of ROUTES) {
        await nav(page, route);
        await sleep(1200);
        const name = `explore-${device}-${theme}${route.replace(/\//g, '_') || '_home'}`;
        // Viewport shots down the page (full-page shots misplace fixed bars).
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const vh = page.viewportSize().height;
        for (let i = 0, y = 0; y < height && i < 6; i++, y += vh - 120) {
          await page.evaluate((y) => window.scrollTo(0, y), y);
          await sleep(350);
          await app.shotTo(i ? `${name}-${i}` : name);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      // The palette
      await nav(page, '/');
      await sleep(800);
      await page.keyboard.press('Control+k');
      await sleep(600);
      await app.shotTo(`explore-${device}-${theme}-palette`);
      await page.keyboard.type('heat');
      await sleep(900);
      await app.shotTo(`explore-${device}-${theme}-palette-heat`);
      await page.keyboard.press('Escape');
      console.log(`${device} ${theme}: errors`, app.errors);
      await app.close();
    }
  }
} finally {
  await browser.close();
  await server.stop();
}
