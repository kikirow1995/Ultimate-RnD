/**
 * Screenshot helper for visual checks during development.
 *
 *   node scripts/shot.mjs --base http://localhost:5181 --path /library --out /tmp/shots/lib.png
 *        [--device phone|tablet|desktop] [--theme dark|light] [--seed] [--full]
 *        [--wait 800] [--click "text=Open"] [--scale 1] [--eval "window.scrollTo(0, 900)"]
 *
 * --seed loads demo data first (window.__urnd.seed(), dev server only) into a fresh profile.
 * Prints console errors and page errors so broken screens are noticed.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const base = opt('base', 'http://localhost:5173');
const path = opt('path', '/');
const out = opt('out', '/tmp/shots/shot.png');
const device = opt('device', 'phone');
const theme = opt('theme', 'dark');
const wait = Number(opt('wait', 900));
const scale = Number(opt('scale', 1));
const sizes = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1440, height: 900 } };

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: sizes[device] ?? sizes.phone,
  deviceScaleFactor: scale,
  isMobile: device === 'phone',
  hasTouch: device !== 'desktop',
  colorScheme: theme === 'light' ? 'light' : 'dark',
});
const page = await context.newPage();
const problems = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`[console.${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText ?? ''}`));

await page.addInitScript((t) => {
  try {
    const raw = localStorage.getItem('urnd-settings');
    const s = raw ? JSON.parse(raw) : { state: {}, version: 1 };
    s.state = { ...s.state, theme: t };
    localStorage.setItem('urnd-settings', JSON.stringify(s));
  } catch {}
}, theme);

await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
if (opt('seed', false)) {
  await page.waitForFunction(() => window.__urnd, null, { timeout: 15000 });
  await page.evaluate(async () => {
    const already = await window.__urnd.db.docs.count();
    if (!already) await window.__urnd.seed();
  });
}
await page.goto(`${base}/#${path}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(wait);
const click = opt('click', null);
if (typeof click === 'string') {
  await page.locator(click).first().click();
  await page.waitForTimeout(wait);
}
const ev = opt('eval', null);
if (typeof ev === 'string') {
  await page.evaluate(ev);
  await page.waitForTimeout(wait);
}
mkdirSync(dirname(out), { recursive: true });
await page.screenshot({ path: out, fullPage: !!opt('full', false) });
console.log(`saved ${out}`);
if (problems.length) console.log(problems.slice(0, 30).join('\n'));
await browser.close();
