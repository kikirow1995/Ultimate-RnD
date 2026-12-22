/**
 * Library QA: browsing. Empty states, seeded library, folder colours, view and sort, empty
 * folder, 15 levels of folders made through the UI and 40 through the database, on a phone
 * and on a desktop (breadcrumbs, sidebar tree, no sideways overflow).
 *
 *   node tests/e2e/qa-l-browse.e2e.mjs
 */
import { Checks, expect, launch, wanted } from './harness.mjs';
import { clearDb, devServer, horizontalOverflow, openLab, putFolders, sleep } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-browse');
const server = await devServer();
const browser = await launch();

/** Make a folder through New ▾ → New folder in the folder now on screen; returns its id. */
async function newFolderViaUi(app, name) {
  const { page } = app;
  await page.getByRole('button', { name: 'New', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'New folder' }).click();
  const dialog = page.getByRole('dialog', { name: /folder/i });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Create folder' }).click();
  await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  for (let i = 0; i < 50; i++) {
    const id = await app.db((db, n) => db.folders.toArray().then((all) => all.find((f) => f.name === n && !f.deletedAt)?.id ?? null), name);
    if (id) return id;
    await sleep(100);
  }
  throw new Error(`folder ${name} was not created`);
}

async function titleText(page) {
  return (await page.locator('h1').first().innerText()).trim();
}

for (const [device, theme] of [
  ['desktop', 'dark'],
  ['phone', 'light'],
]) {
  const tag = `${device}-${theme}`;
  if (!wanted(tag)) continue;
  const app = await openLab(browser, server.url, { device, theme, seed: false });
  const { page } = app;

  await checks.step(`${tag}: empty library shows a welcoming empty state`, async () => {
    await clearDb(app);
    await app.go('/library');
    await page.getByText('Folders in folders').waitFor({ timeout: 10_000 });
    await app.shotTo(`browse-empty-${tag}`);
    expect((await horizontalOverflow(page)).length === 0, `overflow: ${await horizontalOverflow(page)}`);
  });

  await checks.step(`${tag}: seeded folders all get a colour (not slate)`, async () => {
    await page.evaluate(() => window.__urnd.seed());
    // Running demo jobs would resume and file new documents mid-check: stop them.
    await app.db((db) => db.jobs.where('status').anyOf('queued', 'planning', 'researching', 'writing', 'finalizing').delete());
    const colours = await app.db((db) => db.folders.toArray().then((all) => all.map((f) => [f.name, f.color ?? null])));
    const grey = colours.filter(([, c]) => !c || c === 'slate');
    expect(grey.length === 0, `folders without colour: ${JSON.stringify(grey)}`);
    await app.go('/library');
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    await sleep(600);
    await app.shotTo(`browse-library-${tag}`);
  });

  await checks.step(`${tag}: list view and sorting by name`, async () => {
    if (device === 'desktop') {
      await page.getByRole('radio', { name: 'List' }).click().catch(async () => page.getByTitle('List view').click());
      await page.getByRole('button', { name: /^Sort:/ }).click();
    } else {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('menuitemradio', { name: 'List' }).or(page.getByRole('menuitem', { name: 'List' })).first().click();
      await page.getByRole('button', { name: 'More options' }).click();
    }
    const byName = page.getByRole('menuitemradio', { name: /^Name/ }).or(page.getByRole('menuitem', { name: /^Name/ })).first();
    await byName.click();
    await sleep(400);
    const view = await page.evaluate(() => JSON.parse(localStorage.getItem('urnd-settings') ?? '{}').state?.libraryView);
    expect(view === 'list', `libraryView is ${view}`);
    await app.shotTo(`browse-list-${tag}`, { full: true });
    expect((await horizontalOverflow(page)).length === 0, `overflow: ${await horizontalOverflow(page)}`);
  });

  await checks.step(`${tag}: an empty folder says so`, async () => {
    const archive = await app.db((db) => db.folders.toArray().then((all) => all.find((f) => f.name === 'Archive').id));
    await app.go(`/library/${archive}`);
    await page.getByRole('heading', { name: /Archive/, level: 1 }).waitFor();
    const text = await page.locator('main').innerText();
    expect(/empty|nothing/i.test(text), 'no empty-folder message');
    await app.shotTo(`browse-empty-folder-${tag}`);
  });

  await checks.step(`${tag}: 15 levels of folders through the UI, each usable`, async () => {
    await app.go('/library');
    let parent = null;
    const ids = [];
    for (let level = 1; level <= 15; level++) {
      if (parent) await app.go(`/library/${parent}`);
      await page.getByRole('heading', { level: 1 }).waitFor();
      const name = `Level ${level} with a fairly long folder name`;
      parent = await newFolderViaUi(app, name);
      ids.push(parent);
    }
    for (const [i, id] of ids.entries()) {
      await app.go(`/library/${id}`);
      await page.getByRole('heading', { level: 1, name: new RegExp(`Level ${i + 1} with`) }).waitFor({ timeout: 5000 });
      const over = await horizontalOverflow(page);
      expect(over.length === 0, `level ${i + 1} overflows: ${over}`);
    }
    // The deepest folder: breadcrumbs collapse on a phone, the title stays readable.
    if (device === 'phone') {
      const more = page.getByRole('button', { name: /^Show \d+ more levels?$/ });
      expect(await more.isVisible(), 'phone breadcrumbs should collapse the middle levels');
      await more.click();
      await page.getByRole('menuitem', { name: /Level 7 with/ }).waitFor({ timeout: 3000 });
      await app.shotTo(`browse-deep15-crumbs-${tag}`);
      await page.keyboard.press('Escape');
    } else {
      const link = page.locator(`[data-tree-link="${ids[14]}"]`);
      await link.waitFor({ timeout: 5000 });
      const box = await link.locator('span.truncate').boundingBox();
      expect(box && box.width >= 60, `deepest name in the sidebar is only ${box?.width}px wide`);
    }
    expect((await titleText(page)).includes('Level 15'), 'title missing');
    await app.shotTo(`browse-deep15-${tag}`);
  });

  await checks.step(`${tag}: 40 levels through the database stay usable`, async () => {
    const list = Array.from({ length: 40 }, (_, i) => ({
      id: `deep_${i + 1}`,
      name: `Deep level ${i + 1} — quarterly planning notes`,
      parentId: i ? `deep_${i}` : 'root',
      color: 'teal',
    }));
    await putFolders(app, list);
    await app.go('/library/deep_40');
    await page.getByRole('heading', { level: 1, name: /Deep level 40/ }).waitFor({ timeout: 8000 });
    await sleep(500);
    const over = await horizontalOverflow(page);
    expect(over.length === 0, `deepest of 40 overflows: ${over}`);
    const crumbs = await page.getByRole('navigation', { name: 'Folder path' }).boundingBox();
    expect(crumbs && crumbs.height <= 40, `breadcrumbs take ${crumbs?.height}px (should collapse to one line)`);
    expect(await page.getByRole('button', { name: /^Show \d+ more levels$/ }).isVisible(), 'collapsed breadcrumb levels button missing');
    if (device === 'desktop') {
      const link = page.locator('[data-tree-link="deep_40"]');
      await link.waitFor({ timeout: 5000 });
      await link.scrollIntoViewIfNeeded();
      const name = await link.locator('span.truncate').boundingBox();
      const side = await page.locator('aside, nav[aria-label="Sidebar"]').first().boundingBox();
      expect(name && name.width >= 60, `level-40 name in the sidebar is ${name?.width}px wide`);
      expect(!side || name.x + name.width <= side.x + side.width + 1, 'level-40 name runs past the sidebar');
    }
    await app.shotTo(`browse-deep40-${tag}`);
    // The move dialog lists all 40 levels without pushing names off screen.
    await page.getByRole('button', { name: device === 'desktop' ? 'Folder options' : 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Move to…' }).click();
    const dialog = page.getByRole('dialog', { name: /^Move/ });
    await dialog.waitFor();
    await dialog.getByRole('searchbox').or(dialog.getByRole('textbox')).first().fill('Deep level 39');
    await sleep(300);
    const over2 = await horizontalOverflow(page, '[role="dialog"]');
    expect(over2.length === 0, `move dialog overflows: ${over2}`);
    await app.shotTo(`browse-deep40-move-${tag}`);
    await page.keyboard.press('Escape');
  });

  await checks.step(`${tag}: no console errors`, async () => app.assertNoErrors());
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
