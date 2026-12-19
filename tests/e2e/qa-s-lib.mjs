/**
 * Shared helpers for the app-shell QA checks (tests/e2e/qa-s-*.e2e.mjs).
 *
 * The checks run against the dev server on port 5204 (window.__urnd seeds demo data and
 * exposes the database). A server already answering on the port is reused, otherwise one
 * is started and stopped at the end. Screenshots go to test-results/e2e/qa-s/.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT_DIR, openApp, startServer } from './harness.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export const PORT = Number(process.env.QA_PORT) || 5204;
export const SHOTS = join(OUT_DIR, 'qa-s');
mkdirSync(SHOTS, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Home's h1 greeting at any time of day (src/lib/utils.ts greeting()). */
export const GREETING = /Good (morning|afternoon|evening)|Burning the midnight oil/;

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

/** Production checks build into their own folder (never dist/, which other checks share) and serve it here. */
export const PROD_PORT = Number(process.env.QA_PROD_PORT) || 5214;
export const PROD_DIR = process.env.QA_PROD_DIR || '/tmp/urnd-qa-s-dist';

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('exit', (code) => (code === 0 ? resolve(log) : reject(new Error(`${cmd} ${args.join(' ')} failed (${code}):\n${log.slice(-3000)}`))));
  });
}

/**
 * Build the app into PROD_DIR (skipped with QA_NOBUILD=1 when a build is there) and serve it
 * with `vite preview` on PROD_PORT, reusing a preview that is already running there.
 */
export async function prodServer() {
  if (!process.env.QA_NOBUILD || !existsSync(join(PROD_DIR, 'index.html'))) {
    await run('npx', ['vite', 'build', '--outDir', PROD_DIR, '--emptyOutDir']);
  }
  const url = `http://localhost:${PROD_PORT}/`;
  try {
    const res = await fetch(url);
    if (res.ok) return { url, stop: async () => {}, reused: true };
  } catch {
    /* not running */
  }
  // Its own process group, so stopping it also stops the vite process npx starts.
  const child = spawn('npx', ['vite', 'preview', '--outDir', PROD_DIR, '--port', String(PROD_PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, BROWSER: 'none', VITE_CACHE_DIR: '/tmp/vite-cache-qa-s-prod' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const kill = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Preview exited early:\n${log}`);
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) {
      kill('SIGTERM');
      throw new Error(`Preview did not start on ${url}:\n${log}`);
    }
    await sleep(250);
  }
  return {
    url,
    reused: false,
    stop: () =>
      new Promise((done) => {
        if (child.exitCode !== null) return done();
        child.once('exit', () => done());
        kill('SIGTERM');
        setTimeout(() => kill('SIGKILL'), 3000).unref();
      }),
  };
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

/** Add `shotTo(name)` (into SHOTS) to an app from openApp. */
export function withShots(app) {
  app.shotTo = async (name, { full = false, el } = {}) => {
    const file = join(SHOTS, `${name}.png`);
    if (el) await el.screenshot({ path: file });
    else await app.page.screenshot({ path: file, fullPage: full });
    return file;
  };
  return app;
}

/** Wait for the dev helpers (window.__urnd). */
export async function devReady(page) {
  await page.waitForFunction(() => !!window.__urnd, null, { timeout: 60_000 });
}

/**
 * Run page.evaluate, retrying once the page settles if the dev server reloaded it
 * (Vite reloads the page when it optimises a newly discovered dependency).
 */
export async function evaluateSettled(page, fn, arg) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.evaluate(fn, arg);
    } catch (err) {
      if (attempt >= 3 || !/Execution context was destroyed|navigation/i.test(String(err))) throw err;
      await page.waitForLoadState('load').catch(() => {});
      await devReady(page);
    }
  }
}

/** Open the app (dev helpers ready), optionally with demo data. */
export async function openDev(browser, baseUrl, opts = {}) {
  const { seed = false, path = '/', ...rest } = opts;
  const app = withShots(await openApp(browser, baseUrl, rest));
  await app.go(path);
  await devReady(app.page);
  if (seed) {
    // Let the job runner finish its start-up check first, or it would "resume" the seeded
    // running jobs (and toast about each of them).
    await evaluateSettled(app.page, async () => {
      await import('/src/ai/jobs.ts');
      await new Promise((r) => setTimeout(r, 600));
    });
    await evaluateSettled(app.page, async () => {
      const n = await window.__urnd.db.docs.count();
      if (!n) await window.__urnd.seed();
    });
  }
  return app;
}

/**
 * Go to an in-app route without reloading (a reload would resume the seeded "running" jobs
 * and fill the screen with their toasts).
 */
export async function nav(page, path) {
  await page.evaluate((p) => {
    location.hash = `#${p}`;
  }, path);
  // Unknown routes may redirect, so don't insist on the exact hash.
  await page.waitForFunction((p) => location.hash === `#${p}`, path, { timeout: 2000 }).catch(() => {});
}

/** Wipe the database (keeps settings, unlike __urnd.reset which also forgets onboarding). */
export async function clearDb(page) {
  await page.evaluate(async () => {
    const db = window.__urnd.db;
    await Promise.all(db.tables.map((t) => t.clear()));
  });
}

/** Create a document straight in the database (via repo.createDoc). */
export async function createDocDirect(page, fields) {
  return page.evaluate(async (fields) => {
    const repo = await import('/src/db/repo.ts');
    const d = await repo.createDoc(fields);
    return d.id;
  }, fields);
}

/** Create a folder straight in the database. */
export async function createFolderDirect(page, fields) {
  return page.evaluate(async (fields) => {
    const repo = await import('/src/db/repo.ts');
    const f = await repo.createFolder(fields);
    return f.id;
  }, fields);
}

/** Elements whose box sticks out of the viewport horizontally (ignores horizontal scrollers). */
export async function horizontalOverflow(page, root = 'body') {
  return page.evaluate((root) => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll(`${root} *`)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right <= vw + 1 && r.left >= -1) continue;
      let p = el.parentElement;
      let scrolled = false;
      while (p && p !== document.body) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) {
          scrolled = true;
          break;
        }
        p = p.parentElement;
      }
      if (scrolled) continue;
      if (getComputedStyle(el).position === 'fixed' && r.left < -1) continue;
      out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
    }
    return out.slice(0, 12);
  }, root);
}

/**
 * WCAG contrast of an element's text against the colour behind it (walks up to the first
 * opaque background, blending translucent layers on the way). Returns { ratio, fg, bg }.
 */
export async function contrastOf(locator) {
  return locator.evaluate((el) => {
    const parse = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
        return [Number(r), Number(g), Number(b), Number(a)];
      }
      const cvs = document.createElement('canvas');
      cvs.width = cvs.height = 1;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top, bottom) => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
    };
    const layers = [];
    let node = el;
    while (node && node.nodeType === 1) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] >= 1) break;
      node = node.parentElement;
    }
    let bg = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (bg[3] < 1) bg = [10, 11, 14, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    const style = getComputedStyle(el);
    let fg = parse(style.color);
    const opacity = (() => {
      let o = 1;
      let n = el;
      while (n && n.nodeType === 1) {
        o *= Number(getComputedStyle(n).opacity);
        n = n.parentElement;
      }
      return o;
    })();
    fg = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg);
    const lum = ([r, g, b]) => {
      const f = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    return { ratio: Math.round(ratio * 100) / 100, fg: hex(fg), bg: hex(bg), size: style.fontSize, weight: style.fontWeight };
  });
}

/** Tab through the page and collect what gets focus (role, name, visible focus ring). */
export async function tabWalk(page, steps = 30) {
  const seen = [];
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || /rgb|#/.test(s.boxShadow);
      const name = el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.getAttribute('title') || '';
      return { tag: el.tagName.toLowerCase(), name, ring, visible: !!el.getClientRects().length };
    });
    seen.push(info);
  }
  return seen;
}

/** Accessible names of buttons and links without one (icon-only controls). */
export async function unnamedControls(page, root = 'body') {
  return page.evaluate((root) => {
    const out = [];
    for (const el of document.querySelectorAll(`${root} button, ${root} a[href], ${root} [role="button"]`)) {
      if (!el.getClientRects().length) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden') continue;
      const label = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title');
      const text = (el.textContent || '').trim();
      // A <label> (wrapping it, or pointing at it with for=) names a button too.
      const labelled = [...(el.labels ?? [])].some((l) => l.textContent.trim());
      if (!label && !text && !labelled) out.push(el.outerHTML.slice(0, 160));
    }
    return out;
  }, root);
}

/**
 * Text that fails WCAG AA contrast (4.5:1, or 3:1 for large text) against what is behind it,
 * measured from computed colours (opacity included, so wait for entrances to finish first).
 * Skips hidden, decorative, disabled and gradient-backed text, and anything inside `exclude`
 * (selectors), or only looks inside them with `only: true`.
 */
export async function textContrastFailures(page, root = 'body', { exclude = [], only = false } = {}) {
  return page.evaluate(({ root, exclude, only }) => {
    const parse = (c) => {
      const m = c.match(/^rgba?\(([^)]+)\)$/);
      if (m) {
        const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
        return [Number(r), Number(g), Number(b), Number(a)];
      }
      const cvs = document.createElement('canvas');
      cvs.width = cvs.height = 1;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top, bottom) => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
    };
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const out = [];
    const seen = new Set();
    const base = document.querySelector(root) ?? document.body;
    const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const text = n.textContent.trim();
      if (!text) continue;
      const el = n.parentElement;
      if (!el || el.closest('[aria-hidden="true"], .sr-only, svg, script, style, noscript, [inert], .chart-canvas')) continue;
      if (el.closest('button:disabled, [aria-disabled="true"], input:disabled, fieldset:disabled')) continue;
      const excluded = exclude.length > 0 && !!el.closest(exclude.join(', '));
      if (excluded !== only) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.backgroundClip === 'text' || style.webkitBackgroundClip === 'text') continue;
      const layers = [];
      let node = el;
      let opacity = 1;
      let skip = false;
      while (node && node.nodeType === 1) {
        const s = getComputedStyle(node);
        opacity *= Number(s.opacity);
        if (s.backgroundImage !== 'none') {
          skip = true;
          break;
        }
        const bg = parse(s.backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 1) break;
        node = node.parentElement;
      }
      if (skip) continue;
      let bg = parse(getComputedStyle(document.documentElement).backgroundColor);
      if (bg[3] < 1) bg = [10, 11, 14, 1];
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      const fgRaw = parse(style.color);
      const fg = over([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * opacity], bg);
      const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (Number(style.fontWeight) >= 700 && size >= 18.66);
      const need = large ? 3 : 4.5;
      if (ratio + 0.005 >= need) continue;
      const key = `${hex(fg)}/${hex(bg)}/${text.slice(0, 30)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cls = String(el.className).split(' ').filter((c) => /^(text-|opacity|bg-)/.test(c)).join(' ');
      out.push(`${ratio.toFixed(2)} < ${need}: ${hex(fg)} on ${hex(bg)} ${size}px "${text.slice(0, 40)}" <${el.tagName.toLowerCase()} ${cls}>`);
    }
    return out;
  }, { root, exclude, only });
}

/**
 * The focused element's focus indicator: whatever changes between focused and not focused on the
 * element, its pseudo-elements or its nearest ancestors (an outline, a ring-like box-shadow, a
 * border, or a background). Returns the strongest one's contrast against the colour next to it
 * (WCAG 1.4.11 asks 3:1; for a background, focused against unfocused), or ratio 0 for none.
 */
export async function focusIndicator(page) {
  return page.evaluate(async () => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const parse = (c) => {
      const m = c.match(/^rgba?\(([^)]+)\)$/);
      if (m) {
        const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
        return [Number(r), Number(g), Number(b), Number(a)];
      }
      const cvs = document.createElement('canvas');
      cvs.width = cvs.height = 1;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top, bottom) => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
    };
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    /** The colour behind `node` (its own background included when `own`). */
    const behind = (node, own) => {
      const layers = [];
      let n = own ? node : node?.parentElement;
      while (n && n.nodeType === 1) {
        const bg = parse(getComputedStyle(n).backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 1) break;
        n = n.parentElement;
      }
      let bg = parse(getComputedStyle(document.documentElement).backgroundColor);
      if (bg[3] < 1) bg = [10, 11, 14, 1];
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      return bg;
    };
    const SHADOW = /(rgba?\([^)]*\)|oklab\([^)]*\)|oklch\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px(\s+inset)?/gi;
    // Compare resting styles, without transitions caught halfway.
    const freeze = document.createElement('style');
    // (Transitions only: switching animations off and on again would restart entrance animations.)
    freeze.textContent = '*, *::before, *::after { transition: none !important; }';
    document.head.append(freeze);
    const nodes = [];
    for (let n = el, i = 0; n && n !== document.body && n.tagName !== 'MAIN' && i < 6; n = n.parentElement, i++) nodes.push(n);
    const PSEUDOS = [null, '::before', '::after'];
    const snap = () =>
      nodes.map((n) =>
        PSEUDOS.map((p) => {
          const s = getComputedStyle(n, p);
          return {
            content: s.content,
            outline: `${s.outlineStyle}|${s.outlineWidth}|${s.outlineColor}`,
            outlineStyle: s.outlineStyle,
            outlineWidth: s.outlineWidth,
            outlineColor: s.outlineColor,
            boxShadow: s.boxShadow,
            border: `${s.borderTopWidth}|${s.borderTopColor}`,
            borderWidth: s.borderTopWidth,
            borderColor: s.borderTopColor,
            bg: s.backgroundColor,
          };
        }),
      );
    // Components that style focus from state (onFocus/onBlur) re-render a moment later.
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const on = snap();
    el.blur();
    await frame();
    const off = snap();
    el.focus({ preventScroll: true });
    await frame();
    freeze.remove();
    const found = [];
    nodes.forEach((n, i) =>
      PSEUDOS.forEach((p, j) => {
        const a = on[i][j];
        const b = off[i][j];
        if (p && (a.content === 'none' || a.content === 'normal')) return;
        const next = (inset) => behind(n, !!p || inset);
        if (a.outline !== b.outline && a.outlineStyle !== 'none' && parseFloat(a.outlineWidth) >= 1) {
          const c = parse(a.outlineColor);
          if (c[3] > 0) found.push({ kind: 'outline', ratio: ratio(over(c, next(false)), next(false)) });
        }
        if (a.boxShadow !== b.boxShadow) {
          for (const m of a.boxShadow.matchAll(SHADOW)) {
            const [, color, x, y, blur, spread, inset] = m;
            if (Number(x) || Number(y) || Number(blur) || Number(spread) < 1) continue;
            const c = parse(color);
            if (c[3] > 0) found.push({ kind: inset ? 'inset ring' : 'ring', ratio: ratio(over(c, next(!!inset)), next(!!inset)) });
          }
        }
        if (a.border !== b.border && parseFloat(a.borderWidth) >= 1) {
          const c = parse(a.borderColor);
          if (c[3] > 0) found.push({ kind: 'border', ratio: ratio(over(c, next(false)), next(false)) });
        }
        if (!p && a.bg !== b.bg) {
          const out = behind(n, false);
          found.push({ kind: 'background', ratio: ratio(over(parse(a.bg), out), over(parse(b.bg), out)) });
        }
      }),
    );
    const best = found.sort((x, y) => y.ratio - x.ratio)[0];
    const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return { tag: el.tagName.toLowerCase(), name, kind: best?.kind ?? 'none', ratio: best ? Math.round(best.ratio * 100) / 100 : 0, visible: !!el.getClientRects().length };
  });
}
