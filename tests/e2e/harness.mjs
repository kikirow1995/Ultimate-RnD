/**
 * End-to-end harness: serves the app, opens it in the preinstalled Chromium with the Claude
 * API mocked (tests/mocks/anthropic.ts), and collects console and page errors.
 *
 *   import { startServer, launch, openApp, Checks } from './harness.mjs';
 *   const server = await startServer();              // `vite preview` of dist/ (run `npm run build` first)
 *   const browser = await launch();
 *   const app = await openApp(browser, server.url, { device: 'phone', key: true });
 *   await app.page.goto(app.url('/new'));
 *   ...
 *   app.assertNoErrors();
 *
 * No real network: api.anthropic.com is answered by the mock, every other outside host is
 * refused. Service workers are blocked unless `serviceWorkers: true`.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { researchScenario, routeAnthropic } from '../mocks/anthropic.ts';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = join(ROOT, 'test-results/e2e');
export const TEST_KEY = 'sk-ant-api03-e2e-test-key-000000000000000000000000';

const DEVICES = {
  phone: { ...devices['iPhone 15 Pro'] },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};

/** Start `vite preview` (default) or the dev server and wait until it answers. */
export async function startServer({ port = 4300 + Math.floor(Math.random() * 500), mode = 'preview' } = {}) {
  const args = mode === 'preview' ? ['vite', 'preview', '--port', String(port), '--strictPort'] : ['vite', '--port', String(port), '--strictPort'];
  const child = spawn('npx', args, {
    cwd: ROOT,
    env: { ...process.env, VITE_CACHE_DIR: `/tmp/vite-cache-e2e-${port}`, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
    // Own process group, so stop() reaches vite itself and not only the npx wrapper.
    detached: true,
  });
  /** Signal the whole group (npx and the vite process it started). */
  const killGroup = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };
  // Never leave a server behind if the test script exits early or is interrupted.
  process.once('exit', () => killGroup('SIGKILL'));
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, () => {
      killGroup('SIGKILL');
      process.exit(130);
    });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const url = `http://localhost:${port}/`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Server exited early:\n${log}`);
    try {
      const res = await fetch(url);
      if (res.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) {
      killGroup('SIGKILL');
      throw new Error(`Server did not start on ${url}:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    url,
    stop: async () => {
      if (child.exitCode === null) {
        const exited = new Promise((done) => child.once('exit', done));
        killGroup('SIGTERM');
        const force = setTimeout(() => killGroup('SIGKILL'), 3000);
        await exited;
        clearTimeout(force);
      }
      // Wait until the port is really free, so the next suite can start on it.
      for (let i = 0; i < 40; i++) {
        try {
          await fetch(url, { signal: AbortSignal.timeout(500) });
        } catch {
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    },
  };
}

export function launch() {
  return chromium.launch();
}

/**
 * Open the app in a fresh browser context.
 * @param {import('playwright').Browser} browser
 * @param {string} baseUrl
 * @param {{ device?: 'phone' | 'desktop', theme?: 'dark' | 'light', key?: boolean, onboarded?: boolean,
 *   scenario?: Parameters<typeof researchScenario>[0], handler?: Function, serviceWorkers?: boolean,
 *   allowErrors?: RegExp[] }} [opts]
 */
export async function openApp(browser, baseUrl, opts = {}) {
  const { device = 'desktop', theme = 'dark', key = false, onboarded = key, serviceWorkers = false } = opts;
  const context = await browser.newContext({
    ...DEVICES[device],
    serviceWorkers: serviceWorkers ? 'allow' : 'block',
    acceptDownloads: true,
    colorScheme: theme,
  });
  await context.addInitScript(
    ({ theme, key, onboarded }) => {
      if (sessionStorage.getItem('__e2e_init')) return;
      sessionStorage.setItem('__e2e_init', '1');
      const raw = localStorage.getItem('urnd-settings');
      const saved = raw ? JSON.parse(raw) : { state: {}, version: 1 };
      saved.state = { ...saved.state, theme, ...(onboarded ? { onboarded: true } : {}) };
      localStorage.setItem('urnd-settings', JSON.stringify(saved));
      if (key) localStorage.setItem('urnd-api-key', key);
    },
    { theme, key: key ? TEST_KEY : null, onboarded },
  );
  // Nothing may leave the device except (mocked) Claude requests.
  await context.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => route.abort('blockedbyclient'));
  // On the dev server, answer Vite's HMR socket ourselves (open and silent), so an edit made
  // elsewhere in the checkout never reloads a page in the middle of a check. hmr: true opts out.
  if (!opts.hmr)
    await context.routeWebSocket((u) => /^wss?:$/.test(u.protocol) && u.searchParams.has('token'), () => {});
  const page = await context.newPage();
  const api = await routeAnthropic(page, opts.handler ?? researchScenario(opts.scenario));

  const errors = [];
  const allow = [/api\.anthropic\.com/, /ERR_BLOCKED_BY_CLIENT/, /net::ERR_FAILED/, ...(opts.allowErrors ?? [])];
  const allowed = (text) => allow.some((re) => re.test(text));
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !allowed(msg.text())) errors.push(`console: ${msg.text()}`);
  });

  const url = (path = '/') => `${baseUrl}#${path}`;
  return {
    context,
    page,
    api,
    errors,
    url,
    /** Go to an in-app route and wait for the shell. */
    async go(path = '/') {
      await page.goto(url(path));
      await page.waitForLoadState('domcontentloaded');
    },
    async shot(name, { full = false } = {}) {
      mkdirSync(OUT_DIR, { recursive: true });
      const file = join(OUT_DIR, `${name}.png`);
      await page.screenshot({ path: file, fullPage: full });
      return file;
    },
    assertNoErrors() {
      if (errors.length) throw new Error(`Console/page errors:\n${errors.join('\n')}`);
    },
    close: () => context.close(),
  };
}

/** A tiny check runner: named steps, a summary, and a non-zero exit code on failure. */
/** QA_ONLY="phone|organiser" runs only the parts whose name contains one of these: splits a slow suite. */
const ONLY = (process.env.QA_ONLY ?? '').split('|').map((s) => s.trim()).filter(Boolean);
export const wanted = (name) => !ONLY.length || ONLY.some((o) => name.includes(o));

export class Checks {
  constructor(name) {
    this.name = name;
    this.results = [];
  }
  async step(label, fn) {
    if (!wanted(label)) return;
    const started = Date.now();
    try {
      await fn();
      this.results.push({ label, ok: true, ms: Date.now() - started });
      console.log(`  ✓ ${label}`);
    } catch (err) {
      this.results.push({ label, ok: false, ms: Date.now() - started, error: err });
      // A failed step fails the suite, however the suite ends.
      process.exitCode = 1;
      console.log(`  ✗ ${label}\n    ${String(err?.stack ?? err).split('\n').slice(0, 6).join('\n    ')}`);
    }
  }
  get failed() {
    return this.results.filter((r) => !r.ok).length;
  }
  summary() {
    const passed = this.results.length - this.failed;
    console.log(`${this.name}: ${passed}/${this.results.length} passed`);
    return this.failed === 0;
  }
}

/** Throw with a message unless `cond` is truthy. */
export function expect(cond, message) {
  if (!cond) throw new Error(message);
}
