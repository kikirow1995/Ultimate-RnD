/**
 * Shared helpers for the library-journey QA checks (tests/e2e/qa-l-*.e2e.mjs).
 *
 * Every check runs against the dev server on port 5203 (window.__urnd seeds demo data and
 * exposes the database). A dev server already answering on the port is reused; otherwise one
 * is started and stopped at the end.
 *
 *   node tests/e2e/qa-l-browse.e2e.mjs
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, openApp, startServer } from './harness.mjs';

export const PORT = Number(process.env.QA_PORT) || 5203;
export const SHOTS = join(OUT_DIR, 'qa-l');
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

/**
 * Open the app with the dev helpers ready. `seed: true` loads the demo data; `empty: true`
 * leaves the database empty (onboarding is still marked as done).
 */
export async function openLab(browser, baseUrl, opts = {}) {
  const { seed = true, ...rest } = opts;
  const app = await openApp(browser, baseUrl, { key: true, ...rest });
  await app.go('/');
  await app.page.waitForFunction(() => !!window.__urnd, null, { timeout: 60_000 });
  if (seed) {
    await app.page.evaluate(async () => {
      const n = await window.__urnd.db.docs.count();
      if (!n) await window.__urnd.seed();
    });
  }
  app.shotTo = async (name, { full = false, el } = {}) => {
    const file = join(SHOTS, `${name}.png`);
    if (el) await el.screenshot({ path: file });
    else await app.page.screenshot({ path: file, fullPage: full });
    return file;
  };
  /** Run fn(db) in the page (window.__urnd.db) and return its result. */
  app.db = (fn, arg) => app.page.evaluate(([src, a]) => new Function('db', 'arg', `return (${src})(db, arg)`)(window.__urnd.db, a), [fn.toString(), arg]);
  return app;
}

/** Wait until the visible toast region shows text matching `re`. */
export async function waitToast(page, re, timeout = 8000) {
  const toast = page.locator('[data-sonner-toast], [role="status"], [role="alert"]').filter({ hasText: re }).first();
  await toast.waitFor({ timeout });
  return toast;
}

/** Click a toast action button (e.g. "Undo") whose toast text matches `re`. */
export async function clickToastAction(page, re, label = 'Undo') {
  const toast = await waitToast(page, re);
  await toast.getByRole('button', { name: label }).click();
}

/** Build folders in the page DB: [{ id, name, parentId, ... }]. */
export async function putFolders(app, folders) {
  await app.page.evaluate(async (list) => {
    const now = Date.now();
    await window.__urnd.db.folders.bulkPut(
      list.map((f, i) => ({ createdAt: now - i, updatedAt: now - i, deletedAt: null, createdBy: 'user', ...f })),
    );
  }, folders);
}

/** Build documents in the page DB: [{ id, title, folderId, ... }]. */
export async function putDocs(app, docs) {
  await app.page.evaluate(async (list) => {
    const now = Date.now();
    await window.__urnd.db.docs.bulkPut(
      list.map((d, i) => ({
        tags: [],
        content: `## Overview\n\n${d.title}: a short document used by the library checks.\n`,
        sources: [],
        status: 'ready',
        kind: 'research',
        favorite: false,
        pinned: false,
        readProgress: 0,
        wordCount: 12,
        readingMinutes: 1,
        createdAt: now - i * 1000,
        updatedAt: now - i * 1000,
        deletedAt: null,
        folderId: 'root',
        hue: (i * 37) % 360,
        ...d,
      })),
    );
  }, docs);
}

/** Wipe every table (keeps settings and the key) without reloading. */
export async function clearDb(app) {
  await app.page.evaluate(async () => {
    const db = window.__urnd.db;
    await db.transaction('rw', db.tables, async () => {
      for (const t of db.tables) await t.clear();
    });
  });
}

/** Check no element inside `selector` sticks out past the viewport's right edge. */
export async function horizontalOverflow(page, selector = 'body') {
  return page.evaluate((sel) => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll(`${sel} *`)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.position === 'fixed') continue;
      // Ignore things inside horizontal scrollers (chip rows, carousels).
      let p = el.parentElement;
      let scroller = false;
      while (p) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) {
          scroller = true;
          break;
        }
        p = p.parentElement;
      }
      if (scroller) continue;
      if (r.right > vw + 1) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(r.right)}`);
    }
    return out.slice(0, 10);
  }, selector);
}

/** Collect long tasks (PerformanceObserver) from now on; returns a function that reads them. */
export async function watchLongTasks(page) {
  await page.evaluate(() => {
    window.__longTasks = [];
    if (window.__longTaskObserver) return; // one observer per page, or entries are counted twice
    window.__longTaskObserver = true;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__longTasks.push(Math.round(e.duration));
      }).observe({ type: 'longtask', buffered: false });
    } catch {
      /* not supported */
    }
  });
  return async () => page.evaluate(() => window.__longTasks.splice(0));
}
