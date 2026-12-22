/**
 * Document journey, part 10: states and performance. A document still being written (the
 * banner names the phase and links to the run; half-written blocks show a calm placeholder),
 * a failed run, a "Go deeper" run (running and paused), a document in the Bin (restore it),
 * a missing document, and a very long document (30 sections, 25 blocks) that must scroll
 * smoothly and whose blocks must not re-render when unrelated state changes.
 *
 *   node tests/e2e/qa-d-states.e2e.mjs
 */
import { Checks, expect, launch, wanted } from './harness.mjs';
import { researchScenario } from '../mocks/anthropic.ts';
import { createDocDirect, devServer, docIdByTitle, horizontalOverflow, openDoc, openSeeded, patchDoc, scrollThrough, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-states');
const server = await devServer();
const browser = await launch();
const handler = researchScenario();

const banner = (page, title) => page.getByRole('status').filter({ hasText: title });
const hashOf = (page) => decodeURIComponent(new URL(page.url()).hash);
const RICH = ['chart', 'datatable', 'stats', 'timeline', 'mermaid', 'scorecard', 'proscons', 'faq', 'calculator', 'flashcards', 'quiz'];

/** A document that is still being written: a finished section, then a chart cut off mid-way. */
const PARTIAL = [
  '## Early findings',
  '',
  'Heat pumps move heat rather than making it, so they deliver more energy than they use [1].',
  '',
  '```chart',
  '{"type":"bar","title":"Running costs","x":["Gas","Heat pump"],"series":[{"name":"£ a year","data":[1200',
].join('\n');

/** Long prose for the performance document. */
const para = (i, j) =>
  `Paragraph ${j + 1} of section ${i + 1}. Researchers compared the evidence from several studies and found that the effect holds across groups [${(i % 8) + 1}]. ` +
  'The pattern is steady over time, although the size of the effect depends on how it is measured, who took part and how long they were followed. ' +
  'Where the studies disagree, the larger and more recent ones carry more weight, and the text says so plainly rather than averaging everything together. ' +
  `A short worked example makes the point concrete: with a typical starting value of ${(i + 1) * 120} the result changes by about ${(j + 2) * 3}% [${((i + j) % 8) + 1}].`;

/** 30 sections and 25 rich blocks taken from the Block gallery (the deliberately broken chart left out). */
async function createLongDoc(page) {
  const { fences, sources } = await page.evaluate(async (RICH) => {
    const gallery = await window.__urnd.db.docs.filter((d) => d.title === 'Block gallery').first();
    const fences = [...gallery.content.matchAll(/```([a-z]+)\n[\s\S]*?\n```/g)].filter((m) => RICH.includes(m[1]) && !m[0].includes('Broken chart')).map((m) => m[0]);
    return { fences, sources: gallery.sources };
  }, RICH);
  const parts = ['A long report that exercises scrolling, the contents and every kind of block [1].'];
  for (let i = 0; i < 30; i++) {
    parts.push(`## ${i + 1}. Section ${i + 1} of the long report`);
    parts.push(para(i, 0), para(i, 1));
    if (i % 3 === 1) parts.push(`### A closer look at part ${i + 1}`, para(i, 2));
    if (i < 25) parts.push(fences[i % fences.length]);
    parts.push(para(i, 3));
  }
  const content = parts.join('\n\n');
  const id = await createDocDirect(page, { title: 'QA long report', content, sources, summary: 'A very long document for the performance checks.', takeaways: ['It has 30 sections.', 'It has 25 blocks.'], tags: ['qa'] });
  return { id, kinds: new Set(fences.map((f) => f.slice(3, f.indexOf('\n')))).size, fenceCount: fences.length };
}

/**
 * Count React renders per component name through the DevTools hook (React Refresh installs it
 * in the dev build). A fiber rendered in a commit when it has the PerformedWork flag; subtrees
 * React reused without cloning are skipped, as React DevTools does.
 */
async function installRenderCounter(page) {
  return page.evaluate(() => {
    const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    if (!hook) return false;
    if (window.__qaRenders) return true;
    const counts = (window.__qaRenders = {});
    const FN = new Set([0, 1, 11, 15]); // function, class, forwardRef, simple memo (a custom-compare memo renders its inner function fiber)
    const PERFORMED_WORK = 1;
    const nameOf = (f) => {
      const t = f.type;
      if (typeof t === 'function') return t.displayName || t.name;
      const inner = t && (t.type || t.render);
      return typeof inner === 'function' ? inner.displayName || inner.name : undefined;
    };
    const bump = (f) => {
      const n = nameOf(f);
      if (n) counts[n] = (counts[n] || 0) + 1;
    };
    const mount = (f) => {
      if (FN.has(f.tag)) bump(f);
      for (let c = f.child; c; c = c.sibling) mount(c);
    };
    const update = (next, prev) => {
      if (FN.has(next.tag) && next.flags & PERFORMED_WORK) bump(next);
      if (next.child === prev.child) return;
      for (let c = next.child; c; c = c.sibling) {
        if (c.alternate) update(c, c.alternate);
        else mount(c);
      }
    };
    const prevCommit = hook.onCommitFiberRoot;
    hook.onCommitFiberRoot = function (id, root, ...rest) {
      try {
        const next = root.current;
        if (next.alternate) update(next, next.alternate);
        else mount(next);
      } catch {
        /* never break the app */
      }
      return prevCommit?.apply(this, [id, root, ...rest]);
    };
    return true;
  });
}
const resetRenders = (page) => page.evaluate(() => Object.keys(window.__qaRenders).forEach((k) => delete window.__qaRenders[k]));
/** Renders of the document body and its blocks since the last reset. */
const bodyRenders = (page) =>
  page.evaluate(() =>
    Object.fromEntries(Object.entries(window.__qaRenders).filter(([n]) => /^(Renderer|DocRenderer|MarkdownChunk|BlockChunk|RichBlock|ChartCanvas)$|.Block$/.test(n))),
  );
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);

/** Scroll through the page one step per frame and measure frame times and long tasks. */
const measureScroll = (page, step = 60) =>
  page.evaluate(async (step) => {
    const longTasks = [];
    const obs = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(Math.round(e.duration))));
    try {
      obs.observe({ type: 'longtask' });
    } catch {
      /* not supported */
    }
    window.scrollTo(0, 0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const max = document.documentElement.scrollHeight - innerHeight;
    const frames = [];
    let last = performance.now();
    let y = 0;
    await new Promise((resolve) => {
      const tick = (t) => {
        frames.push(t - last);
        last = t;
        y += step;
        window.scrollTo(0, y);
        if (y >= max) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await new Promise((r) => setTimeout(r, 300));
    obs.disconnect();
    const sorted = [...frames].sort((a, b) => a - b);
    const at = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
    return { frames: frames.length, median: at(0.5), p95: at(0.95), worst: at(1), slow: frames.filter((f) => f > 50).length, longTasks: longTasks.length, longest: Math.max(0, ...longTasks), height: max + innerHeight };
  }, step);

/* ───────────────────────────── Desktop, dark ───────────────────────────── */
if (wanted('desktop')) {
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark', handler });
  const { page } = app;

  const setJob = (id, patch) => page.evaluate(([id, patch]) => window.__urnd.db.jobs.update(id, patch), [id, patch]);

  await checks.step('desktop: a document still being written shows the phase, links to the run and a calm placeholder for the unfinished block', async () => {
    // The app marks runs left over from an earlier session as paused when it starts: make this one live again.
    await setJob('job_running', { status: 'researching' });
    const sources = (await page.evaluate(() => window.__urnd.db.docs.filter((d) => d.title === 'Block gallery').first())).sources;
    const id = await createDocDirect(page, { title: 'QA still being written', content: PARTIAL, sources, status: 'generating', meta: { jobId: 'job_running' } });
    await openDoc(app, id);
    const b = banner(page, 'This document is still being written');
    await b.waitFor();
    await b.getByText('Agents are researching. It updates here as soon as it is ready.').waitFor({ timeout: 5000 }).catch(() => {});
    const text = await b.innerText();
    expect(text.includes('Agents are researching. It updates here as soon as it is ready.'), `phase in the banner: ${text}`);
    const link = b.getByRole('link', { name: 'Watch live' });
    expect((await link.getAttribute('href'))?.endsWith('/job/job_running'), 'links to the run');
    await page.getByText('Building chart…').waitFor();
    expect((await page.locator('.md-block-error').count()) === 0, 'no error card for the half-written chart');
    // Go deeper needs a finished document: neither the shortcut nor the menu offers it.
    await page.keyboard.press('d');
    await sleep(300);
    expect((await page.getByRole('dialog').count()) === 0, 'D does nothing while it is being written');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    expect((await page.getByRole('menuitem', { name: 'Go deeper' }).count()) === 0, 'no Go deeper in the menu');
    await page.keyboard.press('Escape');
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-generating');

    // A paused run does not claim the document is still being written.
    await setJob('job_running', { status: 'interrupted' });
    const paused = banner(page, 'Writing paused');
    await paused.waitFor();
    expect((await paused.innerText()).includes('The app was closed while it ran. Open the run to resume it.'), 'says how to carry on');
    expect((await paused.getByRole('link', { name: 'Open the run' }).getAttribute('href'))?.endsWith('/job/job_running'), 'paused: links to the run');
    expect((await banner(page, 'This document is still being written').count()) === 0, 'no "still being written" while paused');
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-generating-paused');
    // Nor does a run that failed.
    await setJob('job_running', { status: 'error', error: 'Claude is overloaded right now.' });
    const failed = banner(page, 'The research stopped before it finished');
    await failed.waitFor();
    expect((await failed.innerText()).includes('Claude is overloaded right now.'), 'failed: shows the error');
    await setJob('job_running', { status: 'researching', error: undefined });
    await b.waitFor();
    await b.getByRole('link', { name: 'Watch live' }).click();
    await page.waitForFunction(() => location.hash.includes('/job/job_running'));
    expect(hashOf(page).includes('/job/job_running'), `opened the run: ${hashOf(page)}`);
    await setJob('job_running', { status: 'interrupted' });
  });

  await checks.step('desktop: an empty document still being written shows a skeleton that says so', async () => {
    const id = await createDocDirect(page, { title: 'QA not started yet', content: '', status: 'generating', meta: { jobId: 'job_running' } });
    await openDoc(app, id, { waitFor: '[aria-label="Writing the document"]' });
    await page.getByRole('status', { name: 'Writing the document' }).waitFor();
    expect((await page.getByRole('button', { name: 'Start writing' }).count()) === 0, 'no "Start writing" offer while it is being written');
  });

  await checks.step('desktop: a failed run explains what happened and links to the run', async () => {
    const id = await createDocDirect(page, { title: 'QA stopped early', content: '## What we found\n\nThe first part was written before the run stopped [1].', sources: [{ n: 1, url: 'https://example.org/a', title: 'Example source' }], status: 'error', meta: { jobId: 'job_error' } });
    await openDoc(app, id);
    const b = banner(page, 'The research stopped before it finished');
    await b.waitFor();
    const text = await b.innerText();
    expect(text.includes('Your API key does not have access to this model.'), `the run's error: ${text}`);
    expect((await b.getByRole('link', { name: 'Open the run' }).getAttribute('href'))?.endsWith('/job/job_error'), 'links to the run');
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-error');
    // Without a run to open, it still says what is below.
    await patchDoc(page, id, { meta: {} });
    await page.getByText('What was written so far is below.', { exact: true }).waitFor();
    expect((await b.getByRole('link').count()) === 0, 'no link without a run');
  });

  await checks.step('desktop: a "Go deeper" run shows while it runs, when it is paused, and goes away when it is done', async () => {
    const id = await docIdByTitle(page, 'How compound interest builds wealth');
    await openDoc(app, id);
    await page.evaluate(async (docId) => {
      const job = await window.__urnd.db.jobs.get('job_running');
      await window.__urnd.db.jobs.put({ ...job, id: 'qa_deepen', kind: 'deepen', createdAt: Date.now(), request: { ...job.request, topic: 'Fees and taxes', append: { docId } } });
    }, id);
    await setJob('qa_deepen', { status: 'researching' });
    const running = banner(page, 'Going deeper: Fees and taxes');
    await running.waitFor();
    expect((await running.innerText()).includes('Agents are researching. New sections will appear at the end.'), 'says what happens next');
    expect((await running.getByRole('link', { name: 'Watch' }).getAttribute('href'))?.endsWith('/job/qa_deepen'), 'links to the run');
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-deepen');
    await page.evaluate(() => window.__urnd.db.jobs.update('qa_deepen', { status: 'interrupted' }));
    const paused = banner(page, 'Follow-up paused: Fees and taxes');
    await paused.waitFor();
    expect((await paused.innerText()).includes('The app was closed while it ran. Open it to resume.'), 'paused copy');
    await page.evaluate(() => window.__urnd.db.jobs.update('qa_deepen', { status: 'done' }));
    await paused.waitFor({ state: 'detached' });
    await page.evaluate(() => window.__urnd.db.jobs.delete('qa_deepen'));
  });

  await checks.step('desktop: a document in the Bin can be restored with the keyboard', async () => {
    const id = await createDocDirect(page, { title: 'QA binned report', content: '## Kept safe\n\nStill here after a trip to the Bin.' });
    await patchDoc(page, id, { deletedAt: Date.now() - 3_600_000 });
    await app.go(`/doc/${id}`);
    await page.getByRole('heading', { name: 'This document is in the Bin' }).waitFor();
    const text = await page.locator('main, #root').first().innerText();
    const said = text.replace(/\s+/g, ' ').match(/QA binned report was moved to the Bin (.+?)\. Restore it to read and edit it again\./)?.[1];
    expect(!!said && /^(\d+[mh] ago|yesterday|on .+)$/.test(said), `names the document and when it was binned, mid-sentence: "${said}"`);
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-trashed');
    const restore = page.getByRole('button', { name: 'Restore' });
    await restore.focus();
    await page.keyboard.press('Enter');
    await page.getByText('Restored from the Bin').waitFor();
    await page.locator('#doc-title').waitFor();
    await page.getByText('Still here after a trip to the Bin.').waitFor();
    expect((await page.evaluate((id) => window.__urnd.db.docs.get(id), id)).deletedAt == null, 'restored in the database');
    // "Open the Trash" goes to the Bin.
    await patchDoc(page, id, { deletedAt: Date.now() });
    await page.getByRole('button', { name: 'Open the Bin' }).click();
    await page.waitForFunction(() => location.hash.includes('/trash'));
  });

  await checks.step('desktop: a missing document says so and leads back to the Library', async () => {
    await app.go('/doc/d_does_not_exist');
    await page.getByRole('heading', { name: "This document isn’t here" }).waitFor();
    await sleep(800); // let the page fade in (and menus fade out)
    await app.shotTo('states-desktop-missing');
    await page.getByRole('button', { name: 'Go to the Library' }).click();
    await page.waitForFunction(() => location.hash.includes('/library'));
  });

  let longId = '';
  await checks.step('desktop: a very long document renders every section and block without errors', async () => {
    const { id, kinds, fenceCount } = await createLongDoc(page);
    longId = id;
    expect(fenceCount >= 11 && kinds === 11, `gallery fences: ${fenceCount}, kinds ${kinds}`);
    await openDoc(app, id);
    await scrollThrough(page, { step: 500, pause: 120 });
    await page.waitForFunction(() => document.querySelectorAll('.urnd-block').length >= 25 && !document.querySelector('.md-block-skeleton, .md-block-pending'), null, { timeout: 30_000 });
    const counts = await page.evaluate(() => ({ h2: document.querySelectorAll('.doc-article h2[id^="h-"]').length, blocks: document.querySelectorAll('.urnd-block').length, errors: document.querySelectorAll('.md-block-error').length }));
    expect(counts.h2 === 30, `30 sections (${counts.h2})`);
    expect(counts.blocks === 25, `25 blocks (${counts.blocks})`);
    expect(counts.errors === 0, `no error cards (${counts.errors})`);
    const tocItems = await page.getByRole('navigation', { name: 'Sections' }).locator('a, button').count();
    expect(tocItems >= 30, `the contents rail lists every section (${tocItems})`);
  });

  await checks.step('desktop: the long document scrolls smoothly', async () => {
    const short = await docIdByTitle(page, 'How compound interest builds wealth');
    await openDoc(app, short);
    await scrollThrough(page, { step: 500, pause: 100 });
    const base = await measureScroll(page);
    await openDoc(app, longId);
    await scrollThrough(page, { step: 500, pause: 100 });
    await sleep(800);
    const long = await measureScroll(page);
    console.log(`    short doc: ${JSON.stringify(base)}\n    long doc:  ${JSON.stringify(long)}`);
    expect(long.height > 20_000, `it is long (${long.height}px)`);
    expect(long.median <= 34, `median frame ${long.median}ms`);
    expect(long.p95 <= Math.max(60, base.p95 * 2), `95th percentile frame ${long.p95}ms (short doc ${base.p95}ms)`);
    expect(long.longest < 200, `no long task over 200 ms (longest ${long.longest}ms, ${long.longTasks} long tasks)`);
  });

  await checks.step('desktop: blocks do not re-render when unrelated state changes', async () => {
    expect(await installRenderCounter(page), 'React DevTools hook present in the dev build');
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(1500);
    const results = {};
    const measure = async (name, act) => {
      await resetRenders(page);
      await act();
      await sleep(900);
      results[name] = await bodyRenders(page);
    };
    const favourite = () => page.evaluate((id) => window.__urnd.db.docs.get(id).then((d) => d.favorite), longId);
    const wasFavourite = await favourite();
    await measure('favourite (F)', async () => {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('f');
      await page.waitForFunction(([id, was]) => window.__urnd.db.docs.get(id).then((d) => d.favorite !== was), [longId, wasFavourite]);
    });
    const closePanel = async () => {
      await page.getByRole('button', { name: 'Close panel (Esc)' }).click();
      await page.locator('aside[aria-label="Ask about this document"], aside[aria-label="Your notes"]').waitFor({ state: 'detached' });
    };
    const articleWidth = () => page.locator('.doc-article').evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const before = await articleWidth();
    let during = 0;
    await measure('Ask panel opens (the page makes room, so the column narrows)', async () => {
      await page.keyboard.press('a');
      await page.getByRole('textbox', { name: 'Your question' }).waitFor();
      await sleep(600);
      during = await articleWidth();
    });
    await measure('notes typed and saved', async () => {
      await page.getByRole('radio', { name: 'Notes' }).click();
      await page.getByRole('textbox', { name: 'Your notes' }).click();
      await page.keyboard.type('A private note that must not re-render the document.');
      await page.waitForFunction((id) => window.__urnd.db.docs.get(id).then((d) => (d.notes ?? '').includes('must not re-render')), longId, { timeout: 5000 });
    });
    await measure('panel closes (the column widens again)', closePanel);
    // Blocks that lay out by width (charts, scorecards, pros and cons, diagrams) re-render when the column width changes.
    const resized = new Set(['Ask panel opens (the page makes room, so the column narrows)', 'panel closes (the column widens again)']);
    expect(during < before, `the column narrows while the panel is open (${before}px → ${during}px)`);
    await measure('title renamed', async () => {
      await page.locator('#doc-title button').click();
      await page.getByRole('textbox', { name: 'Document title' }).fill('QA long report, renamed');
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { level: 1, name: 'QA long report, renamed' }).waitFor();
    });
    // On a narrower desktop the panel floats over the page: nothing in the document moves.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1100, height: size.height });
    await sleep(1500);
    let floatWidths = [];
    await measure('Ask panel floats over the page (1100px) and closes', async () => {
      floatWidths.push(await articleWidth());
      await page.keyboard.press('a');
      await page.getByRole('textbox', { name: 'Your question' }).waitFor();
      await sleep(600);
      floatWidths.push(await articleWidth());
      await closePanel();
    });
    expect(floatWidths[0] === floatWidths[1], `the column keeps its width under a floating panel (${floatWidths.join(' → ')})`);
    await page.setViewportSize(size);
    await sleep(1500);
    await measure('reading position saved while scrolling', async () => {
      for (let y = 0; y <= 6000; y += 300) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        await sleep(40);
      }
      await sleep(1500);
    });
    const progress = await page.evaluate((id) => window.__urnd.db.docs.get(id).then((d) => d.readProgress), longId);
    console.log(`    renders: ${JSON.stringify(results)}\n    saved progress ${progress}`);
    expect(progress > 0, `reading position saved (${progress})`);
    const blocks = await page.locator('.urnd-block').count();
    for (const [name, c] of Object.entries(results)) {
      const outer = (c.Renderer ?? 0) + (c.DocRenderer ?? 0) + (c.MarkdownChunk ?? 0) + (c.BlockChunk ?? 0) + (c.RichBlock ?? 0);
      expect(outer === 0, `${name}: the document body did not re-render (${JSON.stringify(c)})`);
      if (resized.has(name)) expect(total(c) <= blocks * 3, `${name}: only a resize re-render for each block (${total(c)} renders for ${blocks} blocks)`);
      else if (name !== 'reading position saved while scrolling') expect(total(c) === 0, `${name}: no block re-rendered (${JSON.stringify(c)})`);
    }
  });

  app.assertNoErrors();
  await app.close();
}

/* ───────────────────────────── Phone, light ───────────────────────────── */
if (wanted('phone')) {
  const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;

  await checks.step('phone: the being-written and failed banners fit and read well', async () => {
    const gen = await createDocDirect(page, { title: 'QA still being written on a phone', content: PARTIAL, status: 'generating', meta: { jobId: 'job_running' } });
    await openDoc(app, gen);
    await banner(page, 'This document is still being written').waitFor();
    await banner(page, 'This document is still being written').scrollIntoViewIfNeeded();
    await sleep(400);
    await app.shotTo('states-phone-generating');
    expect((await horizontalOverflow(page)).length === 0, `no sideways overflow: ${await horizontalOverflow(page)}`);
    const err = await createDocDirect(page, { title: 'QA stopped early on a phone', content: '## What we found\n\nThe first part was written [1].', status: 'error', meta: { jobId: 'job_error' } });
    await openDoc(app, err);
    const b = banner(page, 'The research stopped before it finished');
    await b.waitFor();
    await b.scrollIntoViewIfNeeded();
    await sleep(400);
    await app.shotTo('states-phone-error');
    expect((await horizontalOverflow(page)).length === 0, `no sideways overflow: ${await horizontalOverflow(page)}`);
    await b.getByRole('link', { name: 'Open the run' }).click();
    await page.waitForFunction(() => location.hash.includes('/job/job_error'));
  });

  await checks.step('phone: Bin and missing states', async () => {
    const id = await createDocDirect(page, { title: 'QA binned on a phone', content: 'Body.' });
    await patchDoc(page, id, { deletedAt: Date.now() - 86_400_000 * 2 });
    await app.go(`/doc/${id}`);
    await page.getByRole('heading', { name: 'This document is in the Bin' }).waitFor();
    await sleep(400);
    await app.shotTo('states-phone-trashed');
    expect((await horizontalOverflow(page)).length === 0, `no sideways overflow: ${await horizontalOverflow(page)}`);
    await page.getByRole('button', { name: 'Restore' }).click();
    await page.getByText('Restored from the Bin').waitFor();
    await page.locator('#doc-title').waitFor();
    await app.go('/doc/d_missing_on_phone');
    await page.getByRole('heading', { name: "This document isn’t here" }).waitFor();
    await sleep(400);
    await app.shotTo('states-phone-missing');
    await page.getByRole('button', { name: 'Back' }).click();
    await page.waitForFunction(() => !location.hash.includes('d_missing_on_phone'));
  });

  await checks.step('phone: the long document scrolls smoothly', async () => {
    const { id } = await createLongDoc(page);
    await openDoc(app, id);
    await scrollThrough(page, { step: 500, pause: 100 });
    await sleep(800);
    const long = await measureScroll(page, 40);
    console.log(`    phone long doc: ${JSON.stringify(long)}`);
    expect((await page.locator('.md-block-error').count()) === 0, 'no error cards');
    expect(long.median <= 34, `median frame ${long.median}ms`);
    expect(long.longest < 200, `no long task over 200 ms (longest ${long.longest}ms)`);
  });

  app.assertNoErrors();
  await app.close();
}

await browser.close();
await server.stop();
checks.summary();
