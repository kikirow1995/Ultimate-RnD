/**
 * Shared helpers for the document-journey QA checks (tests/e2e/qa-d-*.e2e.mjs).
 *
 * Every check runs against the dev server (window.__urnd seeds demo data and exposes the
 * database). If a dev server already answers on the port it is reused, otherwise one is
 * started (and stopped at the end).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, openApp, startServer } from './harness.mjs';

export const PORT = Number(process.env.QA_PORT) || 5202;
export const SHOTS = join(OUT_DIR, 'qa-d');
mkdirSync(SHOTS, { recursive: true });

/** Reuse a running dev server on PORT, or start one. */
export async function devServer() {
  const url = `http://localhost:${PORT}/`;
  try {
    const res = await fetch(url);
    if (res.ok) return { url, stop: async () => {}, reused: true };
  } catch {
    /* not running */
  }
  const server = await startServer({ mode: 'dev', port: PORT });
  return { ...server, reused: false };
}

/** A promise you resolve from the test (to hold a mocked response). */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Open the app, wait for the dev helpers and seed the demo data (once per context). */
export async function openSeeded(browser, baseUrl, opts = {}) {
  const app = await openApp(browser, baseUrl, { key: true, ...opts });
  // Other work in the same checkout makes the dev server hot-reload every open page. Answer
  // Vite's HMR socket ourselves (it stays open and silent) so a check never reloads mid-way.
  await app.page.routeWebSocket(/^wss?:\/\/localhost:\d+\/?(\?.*)?$/, () => {});
  await app.go('/');
  await app.page.waitForFunction(() => !!window.__urnd, null, { timeout: 60_000 });
  await app.page.evaluate(async () => {
    const n = await window.__urnd.db.docs.count();
    if (!n) await window.__urnd.seed();
  });
  app.shotTo = async (name, { full = false, el } = {}) => {
    const file = join(SHOTS, `${name}.png`);
    if (el) await el.screenshot({ path: file });
    else await app.page.screenshot({ path: file, fullPage: full });
    return file;
  };
  return app;
}

/** Id of the first document with this exact title. */
export async function docIdByTitle(page, title) {
  return page.evaluate(async (t) => (await window.__urnd.db.docs.filter((d) => d.title === t).first())?.id, title);
}

/** Open a document and wait until its body has rendered. */
export async function openDoc(app, id, { waitFor = '.urnd-prose' } = {}) {
  await app.go(`/doc/${id}`);
  await app.page.locator('#doc-title').waitFor({ timeout: 30_000 });
  if (waitFor) await app.page.locator(waitFor).first().waitFor({ timeout: 30_000 });
}

/** Scroll the whole page slowly to the bottom (to trigger in-view effects), then back to the top. */
export async function scrollThrough(page, { step = 600, pause = 60, back = true } = {}) {
  await page.evaluate(
    async ({ step, pause }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await sleep(pause);
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(pause * 4);
    },
    { step, pause },
  );
  if (back) await page.evaluate(() => window.scrollTo(0, 0));
}

/** Patch a document straight in the database. */
export async function patchDoc(page, id, patch) {
  await page.evaluate(([id, patch]) => window.__urnd.db.docs.update(id, patch), [id, patch]);
}

/** Create a document straight in the database (via repo.createDoc through a dynamic import). */
export async function createDocDirect(page, fields) {
  return page.evaluate(async (fields) => {
    const repo = await import('/src/db/repo.ts');
    const d = await repo.createDoc(fields);
    return d.id;
  }, fields);
}

/** Text of a download. */
export async function downloadText(download) {
  const path = await download.path();
  const { readFile } = await import('node:fs/promises');
  return readFile(path, 'utf8');
}

/** Elements whose box overflows the viewport horizontally (a common phone layout bug). */
export async function horizontalOverflow(page, root = 'body') {
  return page.evaluate((root) => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll(`${root} *`)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > vw + 1 || r.left < -1) {
        // Ignore things inside a horizontal scroller.
        let p = el.parentElement;
        let scrolled = false;
        while (p && p !== document.body) {
          const s = getComputedStyle(p);
          if ((s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowX === 'hidden' || s.overflowX === 'clip') && p.scrollWidth >= p.clientWidth) {
            scrolled = true;
            break;
          }
          p = p.parentElement;
        }
        if (!scrolled) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(r.right)} vw=${vw}`);
      }
    }
    return out.slice(0, 12);
  }, root);
}

/** Wait until an element stops moving (smooth scrolls, late layout), then return its top. */
export async function settledTop(locator, { timeout = 5000 } = {}) {
  const start = Date.now();
  let last = Number.NaN;
  let still = 0;
  while (Date.now() - start < timeout) {
    const top = Math.round(await locator.evaluate((el) => el.getBoundingClientRect().top));
    still = top === last ? still + 1 : 0;
    last = top;
    if (still >= 3) break;
    await sleep(150);
  }
  // The page settles twice (see settleOn in src/features/doc/lib/dom.ts): give it a moment.
  await sleep(500);
  return Math.round(await locator.evaluate((el) => el.getBoundingClientRect().top));
}
