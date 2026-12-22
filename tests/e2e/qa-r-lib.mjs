/**
 * Shared helpers for the research-journey E2E checks (tests/e2e/qa-r-*.e2e.mjs).
 *
 *   - getServer(): the Vite dev server on :5201 (window.__urnd dev helpers), or the one in
 *     QA_R_BASE when set (handy while iterating).
 *   - openQa(): openApp() plus settings patches and a streaming shim. Playwright delivers a
 *     mocked SSE body in one piece; the shim re-streams it event by event in the page, can
 *     slow it down (": slow-<ms>"), park it (": hold-<name>" until released) or cut it
 *     (": drop", like a lost connection). Those markers are SSE comments, so without the
 *     shim the SDK just ignores them.
 *   - qaHandler(): the research scenario with per-call overrides, gates that hold whole
 *     requests in Node, and in-flight counting.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, openApp, startServer } from './harness.mjs';
import { DEFAULT_MODELS, fakeFromSchema, lastUserText, researchScenario, systemText, topicOf } from '../mocks/anthropic.ts';

export const QA_DIR = join(OUT_DIR, 'qa-r');
export const PORT = Number(process.env.QA_PORT) || 5201;

// A held route that is fulfilled after its page went away rejects inside Playwright; that is
// expected when a test cancels or reloads mid-request.
process.on('unhandledRejection', (err) => {
  const msg = String(err?.message ?? err);
  if (/closed|Route is already handled|disposed|Target page|has been closed/i.test(msg)) return;
  console.error('Unhandled rejection:', err);
  process.exitCode = 1;
});

export async function getServer() {
  if (process.env.QA_R_BASE) return { url: process.env.QA_R_BASE, stop: async () => {} };
  // The previous script's server can still be shutting down (npx → sh → vite). Starting now
  // would fail on --strictPort while the old one still passed the readiness check, and then
  // vanish mid-test.
  await freePort();
  const server = await startServer({ mode: 'dev', port: PORT });
  return {
    ...server,
    stop: async () => {
      await server.stop();
      await freePort();
    },
  };
}

/** True while something answers on the QA port. */
async function portAnswers() {
  try {
    await fetch(`http://localhost:${PORT}/`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

/** Wait for the QA port to close; a dev server of ours still holding it after 5 s is stopped. */
async function freePort() {
  for (let i = 0; i < 60 && (await portAnswers()); i++) {
    if (i === 20) {
      try {
        execFileSync('pkill', ['-f', `vite --port ${PORT} --strictPort`]);
      } catch {
        /* already gone */
      }
    }
    await sleep(250);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What a Messages request is for, from the opening of its system prompt. */
export function callKind(req) {
  if (req.path === '/v1/models') return 'models';
  if (req.path !== '/v1/messages' || req.method !== 'POST') return 'other';
  const sys = systemText(req);
  if (sys.startsWith('You are the lead researcher of Ultimate R&D')) return 'plan';
  if (sys.startsWith('You are a research agent in Ultimate R&D')) return 'research';
  if (sys.startsWith('You are the lead writer of Ultimate R&D')) return 'write';
  if (sys.startsWith('You are a meticulous fact-checker')) return 'factcheck';
  if (sys.startsWith('You repair broken interactive blocks')) return 'repair';
  if (sys.startsWith('You are the librarian of Ultimate R&D')) return 'finalize';
  return 'other';
}

export const messageCalls = (api) => api.requests.filter((r) => r.path === '/v1/messages' && r.method === 'POST');
export const callsOf = (api, kind) => messageCalls(api).filter((r) => callKind(r) === kind);

const PERSONAS = [
  ['Market Analyst', 'Sizes the market and tracks growth.', 'How big is it, and how fast is it growing?'],
  ['Technology Scout', 'Explains how it works and what is improving.', 'How does the technology work, and where is it heading?'],
  ['Policy Watcher', 'Follows regulation, subsidies and standards.', 'Which rules and incentives shape it?'],
  ['Cost Detective', 'Breaks down prices and running costs.', 'What does it cost, and how is that changing?'],
  ['Risk Assessor', 'Looks for the weak points and open questions.', 'What could go wrong, and how likely is it?'],
  ['Customer Researcher', 'Finds out what buyers actually experience.', 'What do real users report?'],
  ['Supply Chain Tracker', 'Maps suppliers, materials and bottlenecks.', 'Where do the parts come from, and what is scarce?'],
  ['Competitor Mapper', 'Profiles the leading companies.', 'Who leads, and how do they compete?'],
  ['Historian', 'Traces how we got here.', 'Which milestones explain today?'],
  ['Futurist', 'Collects forecasts and scenarios.', 'What do credible forecasts say about 2030?'],
  ['Data Hunter', 'Chases the hard numbers.', 'Which figures can we chart with confidence?'],
  ['Sceptic', 'Tests the boldest claims.', 'Which claims fall apart under scrutiny?'],
];

/** A plausible research plan with distinct agents (the schema faker gives every agent one name). */
export function planFor(topic, agents) {
  const t = topic.charAt(0).toUpperCase() + topic.slice(1);
  return {
    title: t.slice(0, 68),
    subtitle: `What the evidence says about ${topic}, with the numbers that matter.`,
    emoji: '🔋',
    objective: `Explain ${topic} for a curious non-specialist and say what to watch next.`,
    agents: Array.from({ length: agents }, (_, i) => {
      const [name, role, focus] = PERSONAS[i % PERSONAS.length];
      return { name: i < PERSONAS.length ? name : `${name} ${Math.floor(i / PERSONAS.length) + 1}`, role, focus, instructions: `Find recent, well-sourced figures on: ${focus}`, queries: [`${topic} ${name.toLowerCase()}`, `${topic} 2026 data`] };
    }),
    outline: [
      { heading: 'The short answer', purpose: 'Bottom line first.', visuals: [] },
      { heading: 'The numbers at a glance', purpose: 'Key figures.', visuals: ['stats: market size, adoption, cost'] },
      { heading: 'How adoption grew', purpose: 'The trend since 2022.', visuals: ['chart: line of adoption 2022-2026'] },
      { heading: 'What to watch', purpose: 'Risks and open questions.', visuals: [] },
    ],
    dataWishlist: ['Adoption rate by year, 2022-2026', 'Average cost per unit, 2023-2026'],
  };
}

/** structured() for qaHandler: realistic plans, schema-faked JSON for everything else. */
export function realisticStructured(req, schema) {
  if (callKind(req) === 'plan') {
    const n = Number(lastUserText(req).match(/Brief exactly (\d+) research agent/)?.[1] ?? 4);
    return planFor(topicOf(req), n);
  }
  return fakeFromSchema(schema, topicOf(req));
}

/** A promise gate: requests wait on it until release(). */
export class Gate {
  constructor(open = false) {
    this.open = open;
    this.waiters = [];
    this.arrived = 0;
  }
  async wait() {
    this.arrived++;
    if (this.open) return;
    await new Promise((r) => this.waiters.push(r));
  }
  release() {
    this.open = true;
    this.waiters.splice(0).forEach((r) => r());
  }
  close() {
    this.open = false;
  }
}

/**
 * The research scenario plus:
 *   respond[kind](req, n) → MockResponse | undefined (undefined = default answer; n counts calls of that kind from 1)
 *   gates[kind]           → Gate the request waits on before it is answered
 *   delayMs[kind]         → fixed wait before answering (for concurrency checks)
 * handler.state: { counts, inFlight, maxInFlight, log }.
 */
export function qaHandler({ respond = {}, gates = {}, delayMs = {}, structured = realisticStructured, models } = {}) {
  const base = researchScenario({ structured, models });
  const state = { counts: {}, inFlight: 0, maxInFlight: 0, log: [] };
  const handler = async (req) => {
    const kind = callKind(req);
    const n = (state.counts[kind] = (state.counts[kind] ?? 0) + 1);
    const isMsg = kind !== 'models' && kind !== 'other';
    if (isMsg) {
      state.inFlight++;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    }
    state.log.push({ kind, n, at: Date.now() });
    try {
      if (gates[kind]) await gates[kind].wait();
      if (delayMs[kind]) await sleep(delayMs[kind]);
      const custom = respond[kind] ? await respond[kind](req, n) : undefined;
      return custom ?? (await base(req));
    } finally {
      if (isMsg) state.inFlight--;
    }
  };
  handler.state = state;
  handler.base = base;
  return handler;
}

/** Insert stream markers into an SSE MockResponse: marks = { [afterEventIndex]: 'hold-x' | 'drop' | 'slow-40' }. */
export function withMarks(res, marks) {
  const chunks = res.chunks ?? [res.body];
  const out = [];
  if (marks[0]) out.push(`: ${marks[0]}\n\n`);
  chunks.forEach((c, i) => {
    out.push(c);
    if (marks[i + 1]) out.push(`: ${marks[i + 1]}\n\n`);
  });
  return { ...res, chunks: out, body: out.join('') };
}

/** Index of the first chunk containing `needle` (e.g. '"text_delta"'), or -1. */
export function chunkIndex(res, needle) {
  return (res.chunks ?? [res.body]).findIndex((c) => c.includes(needle));
}

/* ───────────── In-page streaming shim ───────────── */

function streamShim() {
  window.__qaShifts = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        const nodes = (e.sources || []).map((src) => {
          const n = src.node;
          if (!n || n.nodeType !== 1) return String(n && n.nodeName);
          return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}.${String(n.className).split(' ').slice(0, 3).join('.')} "${(n.textContent || '').trim().slice(0, 40)}"`;
        });
        window.__qaShifts.push({ value: e.value, at: Math.round(performance.now()), nodes });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    /* not supported */
  }
  const orig = window.fetch.bind(window);
  const cfg = (window.__qaStream = { delayMs: 0, released: {}, reached: {}, open: 0 });
  window.fetch = async function qaFetch(input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // Playwright answers routed requests even when the context is offline; a real network doesn't.
    if (navigator.onLine === false && url.startsWith('https://api.anthropic.com/')) throw new TypeError('Failed to fetch');
    const res = await orig(input, init);
    const type = res.headers.get('content-type') || '';
    if (!url.startsWith('https://api.anthropic.com/') || !type.includes('text/event-stream')) return res;
    const text = await res.text();
    const events = text.split(/(?<=\n\n)/);
    const signal = init && init.signal;
    const enc = new TextEncoder();
    let i = 0;
    let delay = cfg.delayMs;
    cfg.open++;
    let closed = false;
    const done = () => {
      if (!closed) {
        closed = true;
        cfg.open--;
      }
    };
    const body = new ReadableStream({
      async pull(controller) {
        for (;;) {
          if (signal && signal.aborted) {
            done();
            controller.error(new DOMException('The operation was aborted.', 'AbortError'));
            return;
          }
          if (i >= events.length) {
            done();
            controller.close();
            return;
          }
          const ev = events[i];
          const m = ev.match(/^: (hold|drop|slow)(?:-([\w-]+))?/);
          if (m) {
            if (m[1] === 'hold') {
              cfg.reached[m[2]] = (cfg.reached[m[2]] || 0) + (cfg.reached[`${m[2]}@${i}`] ? 0 : 1);
              cfg.reached[`${m[2]}@${i}`] = 1;
              if (!cfg.released[m[2]]) {
                await new Promise((r) => setTimeout(r, 40));
                continue;
              }
            } else if (m[1] === 'drop') {
              done();
              controller.error(new TypeError('network error'));
              return;
            } else if (m[1] === 'slow') delay = Number(m[2]) || 40;
            i++;
            continue;
          }
          i++;
          if (delay) await new Promise((r) => setTimeout(r, delay));
          controller.enqueue(enc.encode(ev));
          return;
        }
      },
      cancel() {
        done();
      },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
}

/**
 * import() a source module the way the app loaded it. On a long-running dev server, files
 * edited since start-up are served with a "?t=<HMR time>" query; a bare import would create a
 * second copy of the module (and of its store).
 */
function appImportShim() {
  try {
    performance.setResourceTimingBufferSize(20_000);
  } catch {
    /* older engines */
  }
  window.__qaImport = (path) => {
    const hits = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((n) => {
        try {
          return new URL(n).pathname === path;
        } catch {
          return false;
        }
      });
    return import(/* @vite-ignore */ hits.at(-1) ?? path);
  };
}

/** Patch persisted settings once per browser session (after the harness's own init). */
function settingsPatch(patch) {
  if (sessionStorage.getItem('__qa_r_init')) return;
  sessionStorage.setItem('__qa_r_init', '1');
  const raw = localStorage.getItem('urnd-settings');
  const saved = raw ? JSON.parse(raw) : { state: {}, version: 1 };
  const defaults = { ...(saved.state.defaults || {}), ...(patch.defaults || {}) };
  saved.state = { ...saved.state, ...patch, ...(patch.defaults ? { defaults } : {}) };
  localStorage.setItem('urnd-settings', JSON.stringify(saved));
}

/** Models the mock key "has" (adds Claude Haiku 4.5 to the pickers). */
export const LIVE_MODELS = DEFAULT_MODELS.map((m) => ({ id: m.id, display_name: m.display_name, max_input_tokens: m.max_input_tokens, max_tokens: m.max_tokens }));

/**
 * openApp() with the streaming shim and optional settings. opts.settings is merged into
 * the persisted settings (defaults merged one level deep).
 */
export async function openQa(browser, baseUrl, opts = {}) {
  const { settings, shim = true, ...rest } = opts;
  const app = await openApp(browser, baseUrl, { key: true, ...rest });
  // Other agents edit this checkout while these checks run, and the dev server pushes every
  // edit into open pages as a hot update or a full reload (a reload mid-run turns running
  // jobs into paused ones). Vite's HMR socket is answered here instead: open and silent.
  await app.context.routeWebSocket((u) => /^wss?:$/.test(u.protocol) && u.searchParams.has('token'), () => {});
  if (settings) await app.context.addInitScript(settingsPatch, settings);
  if (shim) await app.context.addInitScript(streamShim);
  await app.context.addInitScript(appImportShim);
  const page = app.page;
  return {
    ...app,
    /**
     * Screenshot into test-results/e2e/qa-r/. "full" grows the viewport to the page height
     * instead of using Playwright's full-page capture, which paints fixed bars mid-page and
     * replays the fade-in of anything behind a responsive display class (status labels in
     * Activity rows came out almost invisible that way).
     */
    async snap(name, { full = false } = {}) {
      mkdirSync(QA_DIR, { recursive: true });
      const file = join(QA_DIR, `${name}.png`);
      const size = page.viewportSize();
      const height = full ? await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)) : 0;
      if (height <= size.height) {
        await page.screenshot({ path: file });
        return file;
      }
      const shifts = await page.evaluate(() => (window.__qaShifts || []).length);
      await page.setViewportSize({ width: size.width, height: Math.min(height, 10_000) });
      await sleep(300);
      await page.screenshot({ path: file });
      await page.setViewportSize(size);
      await sleep(150);
      // Layout shifts caused by the resize are the screenshot's, not the app's.
      await page.evaluate((n) => window.__qaShifts?.splice(n), shifts);
      return file;
    },
    /** Wait until a ": hold-<name>" marker is reached in the page. */
    async reached(name, timeout = 30_000) {
      try {
        await page.waitForFunction((n) => (window.__qaStream?.reached?.[n] ?? 0) > 0, name, { timeout });
      } catch (err) {
        const state = await page
          .evaluate(async () => {
            const id = decodeURIComponent(location.hash.split('#/job/')[1] ?? '').split(/[?#/]/)[0];
            const job = id ? await window.__urnd?.db.jobs.get(id) : undefined;
            return {
              url: location.hash,
              reached: window.__qaStream?.reached,
              open: window.__qaStream?.open,
              job: job && { status: job.status, error: job.error, agents: job.agents.map((a) => a.status), log: job.log.slice(-6).map((l) => l.message) },
            };
          })
          .catch((e) => String(e));
        throw new Error(`stream mark "${name}" not reached: ${JSON.stringify(state)}\n${err.message.split('\n')[0]}`);
      }
    },
    async releaseStream(name) {
      await page.evaluate((n) => (window.__qaStream.released[n] = true), name);
    },
    /** Read from IndexedDB through the dev helpers. */
    async db(fn, arg) {
      await page.waitForFunction(() => !!window.__urnd, null, { timeout: 20_000 });
      return page.evaluate(fn, arg);
    },
    /** Layout shifts (no recent input) since the last call: { total, worst[] }. */
    async layoutShifts() {
      const list = await page.evaluate(() => (window.__qaShifts || []).splice(0));
      const total = list.reduce((s, e) => s + e.value, 0);
      return { total, worst: list.sort((a, b) => b.value - a.value).slice(0, 5) };
    },
    /** Change settings live (dev server module graph). */
    async setSettings(patch) {
      await page.evaluate(async (p) => {
        const m = await window.__qaImport('/src/stores/settings.ts');
        m.useSettings.getState().set(p);
      }, patch);
    },
  };
}

/** The job id from the current #/job/<id> URL. */
export function jobIdOf(page) {
  return decodeURIComponent(page.url().split('#/job/')[1] ?? '').split(/[?#/]/)[0];
}

/** A job record from IndexedDB. */
export async function getJob(app, id) {
  return app.db((jobId) => window.__urnd.db.jobs.get(jobId), id);
}

/** Wait until the job reaches one of `statuses` (and `until(job)` holds); returns the record. */
export async function waitJob(app, id, statuses, timeout = 60_000, until = () => true) {
  const list = Array.isArray(statuses) ? statuses : [statuses];
  const deadline = Date.now() + timeout;
  let job;
  for (;;) {
    job = await getJob(app, id);
    if (job && list.includes(job.status) && until(job)) return job;
    if (Date.now() > deadline) throw new Error(`job ${id} did not reach ${list.join('/')} in ${timeout} ms (now ${job?.status}: ${job?.error ?? ''})`);
    await sleep(150);
  }
}

/** "Parent › Child" names of a folder id, from IndexedDB. */
export async function folderPath(app, folderId) {
  return app.db(async (id) => {
    const names = [];
    let cur = id ? await window.__urnd.db.folders.get(id) : undefined;
    while (cur) {
      names.unshift(cur.name);
      cur = cur.parentId ? await window.__urnd.db.folders.get(cur.parentId) : undefined;
    }
    return names;
  }, folderId);
}

/** Fill the composer topic and start a run; returns the job id. */
export async function startFromComposer(app, topic) {
  const { page } = app;
  await page.locator('#research-topic').fill(topic);
  await page.getByRole('button', { name: /^start research$/i }).click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  return jobIdOf(page);
}

/** Relative luminance contrast ratio of two CSS colours (rgb/rgba strings, alpha ignored). */
export function contrast(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
