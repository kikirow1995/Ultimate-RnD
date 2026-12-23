/**
 * The version that runs inside Claude (npm run build:claude), shown the way Claude shows it: in a
 * sandboxed frame from another origin, with a stand-in for `window.claude`. Several "devices"
 * share one account, so this also covers the library that follows a person around.
 *
 *   npm run build:claude && node tests/e2e/claude.e2e.mjs
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { detectRole, fakeFromSchema, sourcesFor, writerDocument } from '../mocks/anthropic.ts';
import { FakeCloud } from '../mocks/claude.ts';
import { Checks, expect, launch, OUT_DIR, ROOT } from './harness.mjs';
import { createRequire } from 'node:module';

const { devices } = createRequire(import.meta.url)('playwright');
const DIST = join(ROOT, 'dist-claude');
const TOPIC = 'How do heat pumps perform in cold climates?';
/** Words that belong to the version with a key, or to a website. */
const WRONG = /API key|API credit|Console|\$\d|Home Screen|Install app|offline and/i;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('Run `npm run build:claude` first.');
  process.exit(1);
}

/* ───────────── Serving: the app on one origin, the page around it on another ───────────── */

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const listen = (handler) =>
  new Promise((done) => {
    const server = createServer(handler);
    server.listen(0, () => done(server));
  });
const appServer = await listen((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(DIST, path === '/' ? 'index.html' : path);
  if (!file.startsWith(DIST) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
const appUrl = `http://127.0.0.1:${appServer.address().port}/`;
const outer = await listen((_req, res) =>
  res.writeHead(200, { 'content-type': 'text/html' }).end(
    `<!doctype html><title>Viewer</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100dvh;display:block}</style><iframe name="app" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" src="${appUrl}"></iframe>`,
  ),
);
const outerUrl = `http://localhost:${outer.address().port}/`;

/* ───────────── The stand-in for Claude ───────────── */

function answer(turns, options) {
  const system = turns[0].content;
  const body = { system, messages: turns.slice(1) };
  const schemaText = /matches this JSON Schema:\n(\{[\s\S]*\})\n<\/instructions>/.exec(system)?.[1];
  if (schemaText) return { text: JSON.stringify(fakeFromSchema(JSON.parse(schemaText), 'heat pumps')) };
  const role = detectRole({ method: 'POST', path: '/v1/messages', url: '', headers: {}, body });
  if (options.webSearch) {
    const sources = sourcesFor('heat pumps').map(({ url, title }) => ({ url, title }));
    return { text: `Seasonal efficiency stays above 2.5 at −15 °C [[${sources[0].url}]]. Sales rose 41% [[${sources[1].url}]][[${sources[2].url}]].\n\n${'Independent field trials over three winters support this, with some spread between models and installers. '.repeat(6)}`, sources };
  }
  if (role === 'writer') return { text: writerDocument('heat pumps') };
  return { text: 'Efficiency falls as it gets colder, but stays above that of electric heating [1].' };
}

async function openDevice(browser, { device = 'desktop', cloud = new FakeCloud(), noDatabase = false, decline = false, noClaude = false } = {}) {
  const context = await browser.newContext({ ...(device === 'phone' ? devices['iPhone 15 Pro'] : { viewport: { width: 1280, height: 860 } }), deviceScaleFactor: 1, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const asked = [];
  const saved = [];
  const errors = [];
  let refuse = decline;
  await context.exposeBinding('__sample', async (_s, turns, options) => {
    asked.push({ turns, options });
    if (refuse) return { error: { code: 'not_granted', message: 'no' } };
    await new Promise((r) => setTimeout(r, 60));
    return { ok: { truncated: false, modelTierApplied: options.modelTier, modelApplied: options.model, ...answer(turns, options) } };
  });
  await context.exposeBinding('__cloud', async (_s, op, path, arg) => {
    try {
      if (op === 'list') {
        const r = await cloud.collection(path).where('k', '>', arg.after).limit(arg.max).get();
        return { ok: { docs: r.docs.map((d) => ({ id: d.id, exists: true, data: d.data() })) } };
      }
      const doc = cloud.doc(path);
      if (op !== 'get') return { ok: await doc[op](arg) };
      const d = await doc.get();
      return { ok: { id: d.id, exists: d.exists, data: d.data() } };
    } catch (err) {
      return { error: err };
    }
  });
  await context.exposeBinding('__save', (_s, filename, text) => void saved.push({ filename, text }));
  await context.addInitScript(
    ({ noDatabase, noClaude }) => {
      if (window === window.top) return;
      if (noDatabase) IDBFactory.prototype.open = () => { throw new DOMException('denied', 'SecurityError'); };
      if (noClaude) return;
      const un = async (p) => {
        const r = await p;
        if (r.error) throw r.error;
        return r.ok;
      };
      const snap = (d) => ({ id: d.id, exists: d.exists, data: () => d.data, metadata: { fromCache: false } });
      const query = (path, after, max) => ({
        where: (_f, _o, v) => query(path, v, max),
        orderBy: () => query(path, after, max),
        limit: (n) => query(path, after, n),
        get: async () => ({ docs: (await un(window.__cloud('list', path, { after, max }))).docs.map(snap), metadata: { fromCache: false } }),
      });
      const sample = Object.assign(
        async (turns, { onText, signal, ...options } = {}) => {
          const r = await un(window.__sample(turns, options));
          if (signal?.aborted) throw { code: 'cancelled', message: '' };
          for (let i = 400; i < r.text.length; i += 400) {
            onText?.({ text: r.text.slice(0, i), delta: r.text.slice(i - 400, i) });
            await new Promise((d) => setTimeout(d, 5));
          }
          return r;
        },
        { limits: async () => ({ maxPromptBytes: 262144, webSearch: true }) },
      );
      const parts = {
        sample,
        user: { id: async () => 'user-1' },
        db: {
          doc: (path) => ({ get: async () => snap(await un(window.__cloud('get', path))), set: (d) => un(window.__cloud('set', path, d)), delete: () => un(window.__cloud('delete', path)) }),
          collection: (path) => query(path, '', 100),
        },
        downloads: { save: async ({ filename, data }) => (await window.__save(filename, await data.text()), { status: 'saved' }) },
      };
      window.claude = { use: async (name) => parts[name] ?? null };
    },
    { noDatabase, noClaude },
  );
  await context.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (route) => {
    errors.push(`left the device: ${route.request().url()}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/screen-wake-lock/.test(m.text()) && !(noDatabase && /denied/.test(m.text())) && errors.push(`console: ${m.text()}`));
  await page.goto(outerUrl);
  const app = page.frame('app');
  return {
    page,
    app,
    asked,
    saved,
    errors,
    cloud,
    allow: () => (refuse = false),
    go: async (path) => {
      await app.evaluate((p) => (location.hash = `#${p}`), path);
      await page.waitForTimeout(350);
    },
    text: () => app.locator('body').innerText(),
    shot: (name) => page.screenshot({ path: join(OUT_DIR, `claude-${name}.png`) }),
    close: () => context.close(),
  };
}

const kinds = (cloud) => [...cloud.docs.keys()].filter((k) => k.includes('/index/')).map((k) => k.split('/index/')[1].split('.')[0]);
const until = async (what, test, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if (await test()) return;
  throw new Error(`timed out: ${what}`);
};

/* ───────────── The checks ───────────── */

const checks = new Checks('claude');
const browser = await launch();
const cloud = new FakeCloud();

try {
  const a = await openDevice(browser, { cloud });
  await checks.step('first visit: a welcome without keys, prices or installing', async () => {
    for (const heading of [/./, /own Claude does the work/i, /./, /./]) {
      await a.app.locator('[data-step-heading]').filter({ hasText: heading }).first().waitFor({ timeout: 20_000 });
      const text = await a.text();
      expect(!WRONG.test(text), `wrong words: ${WRONG.exec(text)?.[0]}`);
      await a.shot(`welcome-${heading.source.slice(0, 4).replace(/\W/g, '')}${Date.now() % 1000}`);
      const next = a.app.getByRole('button', { name: /^(continue|get started|next|looks good)/i }).first();
      if (!(await next.count())) break;
      await next.click();
      await a.page.waitForTimeout(500);
    }
    await a.go('/new');
    if (!(await a.app.locator('#research-topic').count())) {
      await a.app.getByRole('button', { name: /skip/i }).first().click();
      await a.go('/new');
    }
  });

  await checks.step('research runs on the plan and opens a document', async () => {
    const topic = a.app.locator('#research-topic');
    await topic.waitFor({ timeout: 15_000 });
    expect(!WRONG.test(await a.text()), 'prices or keys on the composer');
    await a.shot('composer');
    await topic.fill(TOPIC);
    await a.app.getByRole('button', { name: /start research/i }).first().click();
    await a.page.waitForTimeout(700);
    await a.shot('mission');
    const open = a.app.getByRole('link', { name: /open document/i }).or(a.app.getByRole('button', { name: /open document/i }));
    await open.first().waitFor({ timeout: 60_000 });
    expect(!WRONG.test(await a.text()), 'prices or keys in mission control');
    expect((await a.app.evaluate(() => location.hash)).startsWith('#p--job--'), 'the address is a plain name');
    await a.shot('mission-done');
    await open.first().click();
    await a.app.locator('.urnd-prose svg').first().waitFor({ timeout: 20_000 });
    expect(/sources/i.test(await a.text()), 'expected sources');
    await a.shot('document');
    expect(a.asked.length >= 4 && a.asked.some((c) => c.options.webSearch), 'expected requests with web search');
    expect(a.asked.every((c) => ['low', 'medium', 'high', undefined].includes(c.options.effort)), 'effort Claude accepts');
  });

  await checks.step('the document is saved in the account', async () => {
    await until('a document in the account', () => kinds(cloud).includes('docs') && kinds(cloud).includes('jobs'), 25_000);
    expect(![...cloud.docs.values()].join('').includes('sk-ant'), 'no key');
  });

  await checks.step('exporting asks Claude to save the file', async () => {
    await a.app.getByRole('button', { name: 'More', exact: true }).first().click();
    const menu = a.app.getByRole('menu').first();
    await menu.waitFor();
    expect(!/print|pdf|share/i.test(await menu.innerText()), 'nothing that a page inside Claude can’t do');
    await menu.getByRole('menuitem', { name: /^markdown/i }).click();
    await until('a saved file', () => a.saved.length > 0);
    expect(/\.md$/.test(a.saved[0].filename) && a.saved[0].text.length > 200, 'a Markdown file');
  });

  await checks.step('no screen mentions keys, prices or installing', async () => {
    const paths = ['/', '/library', '/activity', '/settings/account', '/settings/research', '/settings/appearance', '/settings/data', '/settings/about'];
    const found = [];
    for (const p of paths) {
      await a.go(p);
      await a.page.waitForTimeout(350);
      const text = await a.text();
      if (WRONG.test(text)) found.push(`${p}: ${text.slice(Math.max(0, WRONG.exec(text).index - 60), WRONG.exec(text).index + 60).replace(/\n/g, ' | ')}`);
      await a.shot(`screen${p.replaceAll('/', '-')}`);
    }
    expect(!found.length, found.join('\n'));
    expect(/Saved in your Claude account/.test((await a.go('/settings/data'), await a.page.waitForTimeout(300), await a.text())), 'says that the library is saved');
  });
  await checks.step('the chosen theme stays when the viewer sets another', async () => {
    await a.app.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    await until('the dark theme again', () => a.app.evaluate(() => document.documentElement.dataset.theme === 'dark'), 3000);
  });
  await checks.step('no errors on the first device', async () => expect(!a.errors.length, a.errors.join('\n')));

  // (Each has a browser window of its own, so they can run side by side.)
  const others = [
    ['a phone', { device: 'phone' }],
    ['a browser that keeps nothing', { noDatabase: true }],
  ].map(([name, opts]) =>
    checks.step(`the library is there on ${name}`, async () => {
      const b = await openDevice(browser, { cloud, ...opts });
      await b.app.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 25_000 });
      expect(!/#p--welcome/.test(await b.app.evaluate(() => location.hash)), 'no welcome the second time');
      const link = b.app.getByRole('main').getByRole('link', { name: /heat pumps/i }).first();
      await link.waitFor();
      await b.shot(`home-${name.split(' ')[1]}`);
      await link.click();
      await b.app.locator('.urnd-prose svg').first().waitFor({ timeout: 20_000 });
      await b.shot(`document-${name.split(' ')[1]}`);
      if (opts.device) {
        await b.app.getByRole('button', { name: 'Export', exact: true }).click();
        const sheet = b.app.getByRole('dialog', { name: 'Export' });
        await sheet.waitFor();
        expect(!/print|pdf/i.test(await sheet.innerText()), 'no printing here');
        await b.page.keyboard.press('Escape');
        await b.go('/settings');
        await b.shot('settings-phone');
        await b.go('/settings/data');
        await b.shot('data-phone');
        const wide = await b.app.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(wide <= 0, `sideways scrolling: ${wide}px`);
      }
      expect(!b.errors.length, b.errors.join('\n'));
      await b.close();
    }),
  );

  others.push(checks.step('refusing permission is explained, and nothing is lost', async () => {
    const c = await openDevice(browser, { cloud, decline: true });
    await c.app.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 25_000 });
    await c.go('/new');
    await c.app.locator('#research-topic').fill(TOPIC);
    await c.app.getByRole('button', { name: /start research/i }).first().click();
    await until('an explanation', async () => /choose Allow/i.test(await c.text()));
    await c.shot('declined');
    expect(c.asked.length <= 2, `kept asking: ${c.asked.length}`);
    expect(!WRONG.test(await c.text()), 'talks about keys');
    await c.close();
  }));

  others.push(checks.step('outside Claude it says so instead of breaking', async () => {
    const d = await openDevice(browser, { noClaude: true });
    await d.app.locator('[data-step-heading]').first().waitFor({ timeout: 25_000 });
    await d.app.getByRole('button', { name: /^(continue|get started|next)/i }).first().click();
    await until('the reason', async () => /isn’t available here/i.test(await d.text()));
    await d.shot('outside');
    // Reading works all the same, down to diagrams and formulas.
    await d.app.getByRole('button', { name: /explore the sample/i }).first().click();
    await d.app.locator('.urnd-prose').first().waitFor({ timeout: 20_000 });
    await until('every block drawn', async () => {
      await d.page.mouse.move(700, 500);
      await d.page.mouse.wheel(0, 1200);
      return d.app.evaluate(() => scrollY + innerHeight > document.documentElement.scrollHeight - 5);
    }, 25_000);
    await d.shot('sample-end');
    expect(!d.errors.length, d.errors.join('\n'));
    await d.close();
  }));
  await Promise.all(others);

  await checks.step('erasing removes the account’s copy too', async () => {
    await a.go('/settings/data');
    await a.app.getByRole('button', { name: /erase/i }).first().click();
    await a.app.getByRole('dialog').getByRole('textbox').fill('ERASE');
    await a.app.getByRole('dialog').getByRole('button', { name: /erase everything/i }).click();
    await until('the welcome screen', async () => /p--welcome/.test(await a.page.frame('app').evaluate(() => location.hash).catch(() => '')));
    const left = [...cloud.docs].filter(([k, v]) => k.includes('/parts/') || !JSON.parse(v).del);
    expect(!left.length, `left in the account: ${left.map(([k]) => k).join(', ')}`);
  });
  await a.close();
} finally {
  await browser.close();
  appServer.close();
  outer.close();
}

process.exit(checks.summary() ? 0 : 1);
