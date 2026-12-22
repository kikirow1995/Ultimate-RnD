/**
 * Library QA: scale. 2,000 documents in 200 folders (plus a 300-document folder): the library
 * page, sidebar tree, folder pages, select-all and a bulk move stay responsive (navigation
 * under ~500 ms, no long tasks over ~200 ms while scrolling).
 *
 *   node tests/e2e/qa-l-scale.e2e.mjs
 */
import { Checks, expect, launch, wanted } from './harness.mjs';
import { clearDb, devServer, openLab, sleep, waitToast, watchLongTasks } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-scale');
const server = await devServer();
const browser = await launch();
const COLORS = ['red', 'orange', 'amber', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink'];

async function build(app) {
  await clearDb(app);
  await app.page.evaluate(async (colors) => {
    const db = window.__urnd.db;
    const now = Date.now();
    const folders = [];
    for (let t = 0; t < 20; t++) {
      folders.push({ id: `t${t}`, parentId: 'root', name: `Area ${t + 1}`, color: colors[t % colors.length], createdAt: now, updatedAt: now, deletedAt: null, createdBy: 'user' });
      for (let s = 0; s < 9; s++) folders.push({ id: `t${t}s${s}`, parentId: `t${t}`, name: `Topic ${t + 1}.${s + 1}`, color: colors[(t + s) % colors.length], createdAt: now, updatedAt: now, deletedAt: null, createdBy: 'user' });
    }
    folders.push({ id: 'big', parentId: 'root', name: 'Big folder', color: 'blue', createdAt: now, updatedAt: now, deletedAt: null, createdBy: 'user' });
    const docs = [];
    const body = '## Section\n\n' + 'Some realistic sentence about the topic at hand. '.repeat(25);
    folders.filter((f) => f.id !== 'big').forEach((f, i) => {
      for (let k = 0; k < 10; k++)
        docs.push({ id: `d${i}_${k}`, folderId: f.id, title: `Document ${i}-${k} about ${f.name}`, summary: 'A short summary of what this document covers.', tags: [`tag${k}`], content: body, sources: [], status: 'ready', kind: 'research', favorite: k === 0, pinned: false, wordCount: 260, readingMinutes: 2, hue: (i * 13 + k * 29) % 360, createdAt: now - i * 1000 - k, updatedAt: now - i * 1000 - k, deletedAt: null });
    });
    for (let k = 0; k < 300; k++)
      docs.push({ id: `b${k}`, folderId: 'big', title: `Big folder doc ${k}`, summary: 'Lots of these.', tags: [], content: body, sources: [], status: 'ready', kind: 'note', favorite: false, pinned: false, wordCount: 260, readingMinutes: 2, hue: (k * 7) % 360, createdAt: now - k, updatedAt: now - k, deletedAt: null });
    await db.transaction('rw', db.folders, db.docs, async () => {
      await db.folders.bulkPut(folders);
      await db.docs.bulkPut(docs);
    });
  }, COLORS);
}

/** Time from `action` to the level-1 heading matching `re`. */
async function timed(page, action, re) {
  const t0 = Date.now();
  await action();
  await page.getByRole('heading', { level: 1, name: re }).waitFor({ timeout: 10_000 });
  return Date.now() - t0;
}

for (const [device, theme] of [
  ['desktop', 'dark'],
  ['phone', 'light'],
]) {
  const tag = `${device}-${theme}`;
  if (!wanted(tag)) continue;
  const app = await openLab(browser, server.url, { device, theme, seed: false });
  const { page } = app;
  await build(app);
  const counts = await app.db(async (db) => [await db.docs.count(), await db.folders.count()]);

  await checks.step(`${tag}: ${counts[0]} documents in ${counts[1]} folders: library opens quickly`, async () => {
    await app.go('/');
    await page.waitForLoadState('domcontentloaded');
    await sleep(800);
    const ms = await timed(page, () => app.go('/library'), /^Library$/);
    await page.locator('main [data-grid-item][href*="/library/t0"]').first().waitFor({ timeout: 10_000 });
    console.log(`    library: ${ms} ms`);
    await sleep(700); // let the entrance animation finish before the screenshot
    await app.shotTo(`scale-library-${tag}`);
    expect(ms < 1500, `library took ${ms} ms`);
    const text = await page.locator('main').innerText();
    expect(/2,300 documents in 201 folders/.test(text), 'the library subtitle should read "2,300 documents in 201 folders"');
  });

  await checks.step(`${tag}: folder pages open in under ~500 ms`, async () => {
    const times = [];
    for (const [id, name] of [
      ['t3', /Area 4/],
      ['t3s2', /Topic 4\.3/],
      ['t12', /Area 13/],
    ]) {
      times.push(await timed(page, () => page.evaluate((h) => (location.hash = h), `#/library/${id}`), name));
      await sleep(200);
    }
    times.push(await timed(page, () => page.goBack(), /Topic 4\.3/));
    console.log(`    navigation: ${times.join(', ')} ms`);
    expect(Math.max(...times) < 500, `slow navigation: ${times}`);
  });

  if (device === 'desktop')
    await checks.step(`${tag}: sidebar tree expands and scrolls without long tasks`, async () => {
      const read = await watchLongTasks(page);
      for (const n of [1, 2, 3, 4, 5, 6]) {
        const btn = page.getByRole('button', { name: `Expand Area ${n}`, exact: true });
        if (await btn.count()) await btn.click();
      }
      const tree = page.locator('[role="tree"]').first();
      await tree.hover();
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, 400);
        await sleep(60);
      }
      const long = await read();
      console.log(`    tree long tasks: ${JSON.stringify(long)}`);
      await app.shotTo(`scale-tree-${tag}`);
      expect(!long.some((d) => d > 200), `long tasks: ${long}`);
    });

  await checks.step(`${tag}: a 300-document folder scrolls without long tasks`, async () => {
    const ms = await timed(page, () => page.evaluate(() => (location.hash = '#/library/big')), /Big folder/);
    console.log(`    big folder: ${ms} ms`);
    await sleep(500);
    // Scroll the document list itself (not the sidebar the mouse may be resting on).
    const vp = page.viewportSize();
    await page.mouse.move(vp.width * 0.65, vp.height * 0.6);
    const scrolled = () =>
      page.evaluate(() => {
        const card = document.querySelector('main [data-grid-item]');
        let el = card?.parentElement;
        while (el && !(el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
        return Math.round((el ?? document.scrollingElement).scrollTop);
      });
    const top0 = await scrolled();
    const read = await watchLongTasks(page);
    for (let i = 0; i < 25; i++) {
      await page.mouse.wheel(0, 900);
      await sleep(80);
    }
    await sleep(400);
    const long = await read();
    const top1 = await scrolled();
    console.log(`    scroll long tasks: ${JSON.stringify(long)}; scrolled ${top0} -> ${top1}`);
    expect(top1 > top0 + 5000, `the list did not scroll (${top0} -> ${top1})`);
    expect(!long.some((d) => d > 200), `long tasks: ${long}`);
    expect(ms < 800, `big folder took ${ms} ms`);
    // Keep going: the very last document must be reachable.
    const last = page.locator('main [data-grid-item]').filter({ hasText: 'Big folder doc 299' });
    for (let i = 0; i < 40 && !(await last.count()); i++) {
      await page.mouse.wheel(0, 4000);
      await sleep(120);
    }
    const shown = await page.locator('main [data-grid-item][href*="/doc/"]').count();
    console.log(`    cards rendered at the end: ${shown}`);
    expect(await last.count(), 'the last document never rendered');
    await last.first().scrollIntoViewIfNeeded();
    await sleep(700); // freshly rendered cards fade up
    await app.shotTo(`scale-big-folder-end-${tag}`);
  });

  if (device === 'desktop')
    await checks.step(`${tag}: select all 300 and move them, quickly`, async () => {
      await page.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.keyboard.press('Control+a');
      const bar = page.getByRole('toolbar', { name: 'Selected items' });
      await bar.waitFor();
      expect((await bar.innerText()).includes('300'), `selected: ${await bar.innerText()}`);
      await bar.getByRole('button', { name: 'Move' }).click();
      const dialog = page.getByRole('dialog', { name: /^Move/ });
      await dialog.getByLabel('Search folders').fill('Area 20');
      await dialog.locator('[role="treeitem"][data-id="t19"]').click();
      const t0 = Date.now();
      await dialog.getByRole('button', { name: /^Move (here|to )/ }).click();
      await waitToast(page, /Moved 300 documents/, 15_000);
      const ms = Date.now() - t0;
      console.log(`    bulk move: ${ms} ms`);
      const n = await app.db((db) => db.docs.where('folderId').equals('t19').count());
      expect(n === 310, `t19 holds ${n}`);
      expect(ms < 1500, `bulk move took ${ms} ms`);
    });

  await checks.step(`${tag}: no console errors`, async () => app.assertNoErrors());
  await app.close();
}

/* ───────────── The organiser on 1,500 loose documents ───────────── */
if (wanted('organiser')) {
  const NEW = [
    ['N1', 'Energy', '⚡', 'amber', 'root'],
    ['N2', 'Health', '🩺', 'green', 'root'],
    ['N3', 'Travel', '🧳', 'teal', 'root'],
    ['N4', 'Money', '💷', 'lime', 'root'],
    ['N5', 'Work', '💼', 'blue', 'root'],
    ['N6', 'Home', '🏡', 'orange', 'root'],
    ['N7', 'Solar', '☀️', 'amber', 'N1'],
    ['N8', 'Batteries', '🔋', 'green', 'N1'],
    ['N9', 'Clients', '🤝', 'indigo', 'N5'],
    ['N10', 'Recipes', '🍲', 'red', 'N6'],
  ];
  const promptBlocks = (req) => {
    const c = req.body?.messages?.[0]?.content;
    return typeof c === 'string' ? [c] : (c ?? []).map((b) => b.text ?? '');
  };
  const props = (schema) => Object.keys(schema?.properties ?? {});
  const calls = { structure: 0, filing: 0, enrich: 0 };
  const structured = (req, schema) => {
    const keys = props(schema);
    if (keys.includes('placements')) {
      calls.filing++;
      const batch = promptBlocks(req).at(-1);
      const refs = [...batch.matchAll(/^(D\d+) \|/gm)].map((m) => m[1]);
      return { placements: refs.map((ref) => ({ doc: ref, folder: NEW[Number(ref.slice(1)) % NEW.length][0] })) };
    }
    if (keys.includes('docs')) {
      calls.enrich++;
      const refs = [...new Set(promptBlocks(req).join('\n').match(/\bD\d+\b/g) ?? [])];
      return { docs: refs.map((ref) => ({ ref, title: `Untitled note ${ref}`, emoji: '📝', subtitle: '', summary: `What ${ref} is about.`, tags: ['loose'], takeaways: [] })) };
    }
    if (keys.includes('newFolders')) {
      calls.structure++;
      return {
        summary: 'Sorted 1,500 loose documents into ten topic folders.',
        newFolders: NEW.map(([key, name, emoji, color, parent]) => ({ key, name, emoji, color, parent, purpose: `${name} documents` })),
        renameFolders: [],
        moveFolders: [],
        removeFolders: [],
      };
    }
    return {};
  };
  const app = await openLab(browser, server.url, { device: 'desktop', theme: 'light', seed: false, scenario: { structured } });
  const { page } = app;
  await clearDb(app);
  await page.evaluate(async () => {
    const db = window.__urnd.db;
    const now = Date.now();
    const docs = [];
    for (let k = 0; k < 1500; k++)
      docs.push({ id: `l${k}`, folderId: 'root', title: `Loose document ${k}`, summary: k < 1460 ? `Notes on item ${k}.` : '', tags: [], content: `Some text about item ${k}: what it is, why it matters and what to do next.`, sources: [], status: 'ready', kind: 'note', favorite: false, pinned: false, wordCount: 6, readingMinutes: 1, hue: (k * 11) % 360, createdAt: now - k * 1000, updatedAt: now - k * 1000, deletedAt: null });
    await db.docs.bulkPut(docs);
  });
  const snapshot = () =>
    app.db(async (db) => ({
      folders: (await db.folders.filter((f) => !f.deletedAt).toArray()).length,
      docs: (await db.docs.toArray()).map((d) => [d.id, d.folderId, d.title, d.summary, (d.tags ?? []).join(',')]).sort().join('|'),
    }));
  const before = await snapshot();
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();

  await checks.step('organiser: 1,500 loose documents → plan → review, quickly and without long tasks', async () => {
    await page.getByRole('button', { name: 'Organise', exact: true }).first().click();
    const setup = page.getByRole('dialog', { name: /Organise with AI/ });
    await setup.waitFor();
    const read = await watchLongTasks(page);
    const t0 = Date.now();
    await setup.getByRole('button', { name: 'Suggest a structure' }).click();
    const review = page.getByRole('dialog', { name: 'Review the plan' });
    await review.getByText(/Sorted 1,500 loose documents/).waitFor({ timeout: 30_000 });
    const ms = Date.now() - t0;
    await sleep(600);
    const long = await read();
    console.log(`    proposal + review: ${ms} ms; requests ${JSON.stringify(calls)}; long tasks ${JSON.stringify(long)}`);
    await app.shotTo('scale-organise-review-desktop-light');
    expect(calls.filing === 25 && calls.structure === 1 && calls.enrich === 5, `unexpected requests: ${JSON.stringify(calls)}`);
    expect(ms < 6000, `the proposal took ${ms} ms`);
    expect(!long.some((d) => d > 400), `long tasks while reviewing: ${long}`);
    const unchanged = await snapshot();
    expect(unchanged.docs === before.docs && unchanged.folders === before.folders, 'the library changed before the plan was applied');
  });

  await checks.step('organiser: "Pick changes" stays quick with 1,500 moves', async () => {
    const review = page.getByRole('dialog', { name: 'Review the plan' });
    const read = await watchLongTasks(page);
    const t0 = Date.now();
    await review.getByRole('radio', { name: 'Pick changes' }).click();
    await review.getByRole('heading', { name: /Documents moved/ }).waitFor();
    const ms = Date.now() - t0;
    await sleep(300);
    const long = await read();
    console.log(`    pick changes: ${ms} ms; long tasks ${JSON.stringify(long)}`);
    await app.shotTo('scale-organise-pick-desktop-light');
    const rows = await review.locator('[role="checkbox"]').count();
    expect(rows < 200, `${rows} rows rendered at once`);
    expect(!long.some((d) => d > 300), `long tasks: ${long}`);
  });

  await checks.step('organiser: apply 1,500 moves, then Undo puts everything back', async () => {
    const review = page.getByRole('dialog', { name: 'Review the plan' });
    const t0 = Date.now();
    await review.getByRole('button', { name: /^Apply/ }).click();
    const toast = await waitToast(page, /Organised|Tidied|moved/i, 20_000);
    const ms = Date.now() - t0;
    const after = await app.db(async (db) => ({
      root: await db.docs.where('folderId').equals('root').count(),
      folders: (await db.folders.toArray()).map((f) => f.name).sort(),
      enriched: (await db.docs.filter((d) => (d.tags ?? []).includes('loose')).count()),
    }));
    console.log(`    apply: ${ms} ms; ${JSON.stringify(after)}`);
    expect(after.root === 0, `${after.root} documents left at the top level`);
    expect(after.folders.length === 10, `folders: ${after.folders}`);
    expect(after.enriched === 40, `${after.enriched} documents got the summaries Claude wrote`);
    expect(ms < 5000, `applying took ${ms} ms`);
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    await sleep(500);
    await app.shotTo('scale-organise-applied-desktop-light');
    const t1 = Date.now();
    await toast.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(async () => (await window.__urnd.db.docs.where('folderId').equals('root').count()) === 1500, null, { timeout: 20_000 });
    console.log(`    undo: ${Date.now() - t1} ms`);
    await sleep(800);
    const back = await snapshot();
    expect(back.docs === before.docs, 'Undo did not restore every document exactly');
    expect(back.folders === before.folders, `Undo left ${back.folders} folders`);
  });

  await checks.step('organiser: no console errors', async () => app.assertNoErrors());
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
