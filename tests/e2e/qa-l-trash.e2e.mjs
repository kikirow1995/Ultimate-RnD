/**
 * Library QA: Trash, tags and favourites. Trashed documents and folders (with their
 * contents) disappear from search, Home, the sidebar tree, tag and favourites pages; restore
 * puts them back where they were (or at the top level when the parent is gone); delete forever
 * and Empty Trash ask first.
 *
 *   node tests/e2e/qa-l-trash.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { clearDb, devServer, openLab, putDocs, putFolders, sleep, waitToast } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-trash');
const server = await devServer();
const browser = await launch();

const FOLDERS = [
  { id: 'P', name: 'Parents', parentId: 'root', color: 'blue' },
  { id: 'C', name: 'Children', parentId: 'P', color: 'green' },
  { id: 'T', name: 'Taxes', parentId: 'root', color: 'amber' },
  { id: 'T1', name: 'Receipts', parentId: 'T', color: 'red' },
];
const now = Date.now();
const DOCS = [
  { id: 'c1', title: 'Kid doc', folderId: 'C' },
  { id: 't1', title: 'Tax plan', folderId: 'T' },
  { id: 't2', title: 'Receipt scan', folderId: 'T1' },
  { id: 'l1', title: 'Loose idea zebra', tags: ['idea'], favorite: true, lastOpenedAt: now - 60_000 },
  { id: 'l2', title: 'Keeper', tags: ['idea'], favorite: true, lastOpenedAt: now - 120_000 },
];

const get = (app, table, id) => app.db((db, [t, i]) => db[t].get(i), [table, id]);
const docCard = (page, id) => page.locator(`[data-grid-item][href*="/doc/${id}"]`).first();
const folderCard = (page, id) => page.locator(`main [data-grid-item][href*="/library/${id}"]`).first();

async function menuOn(page, locator, item) {
  await locator.click({ button: 'right' });
  await page.getByRole('menuitem', { name: item }).click();
}
async function confirm(page, label) {
  const dlg = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ has: page.getByRole('button', { name: label }) }).last();
  await dlg.getByRole('button', { name: label }).click();
}

for (const [device, theme] of [
  ['desktop', 'dark'],
  ['phone', 'light'],
]) {
  const tag = `${device}-${theme}`;
  const app = await openLab(browser, server.url, { device, theme, seed: false });
  const { page } = app;
  await clearDb(app);
  await putFolders(app, FOLDERS);
  await putDocs(app, DOCS);
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();

  await checks.step(`${tag}: a trashed document leaves search, Home, tags and favourites`, async () => {
    await menuOn(page, docCard(page, 'l1'), 'Move to Trash');
    await waitToast(page, /Moved “Loose idea zebra” to the Trash/);
    for (const path of ['/favorites', '/tags/idea', '/']) {
      await app.go(path);
      // Home shows only the few latest documents: wait for any of them.
      await page.locator('main').getByText(path === '/' ? /Keeper|Kid doc|Tax plan/ : 'Keeper').first().waitFor({ timeout: 6000 }).catch(async () => {
        await app.shotTo(`trash-missing-keeper-${tag}`);
        throw new Error(`"Keeper" not shown on ${path}`);
      });
      expect(!(await page.locator('main').getByText('Loose idea zebra').count()), `trashed doc still on ${path}`);
    }
    await app.go('/search');
    await page.getByRole('searchbox').or(page.getByRole('textbox')).or(page.getByRole('combobox')).first().fill('zebra');
    await sleep(800);
    expect(!(await page.locator('main').getByText('Loose idea zebra').count()), 'trashed doc found by search');
  });

  await checks.step(`${tag}: a trashed folder takes its contents and leaves the tree and search`, async () => {
    await app.go('/library');
    await menuOn(page, folderCard(page, 'T'), 'Move to Trash');
    await confirm(page, 'Move to Trash');
    await waitToast(page, /Moved “Taxes” to the Trash/);
    const gone = await app.db((db) => Promise.all(['T', 'T1'].map((i) => db.folders.get(i)).concat(['t1', 't2'].map((i) => db.docs.get(i)))));
    expect(gone.every((x) => x.deletedAt), 'folder contents not trashed');
    if (device === 'desktop') {
      await page.locator('[data-tree-link="T"]').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
      expect(!(await page.locator('[data-tree-link="T"]').count()), 'trashed folder still in the sidebar tree');
    }
    await app.go('/search');
    await page.getByRole('searchbox').or(page.getByRole('textbox')).or(page.getByRole('combobox')).first().fill('Receipt');
    await sleep(800);
    expect(!(await page.locator('main').getByText('Receipt scan').count()), 'doc in trashed folder found by search');
  });

  await checks.step(`${tag}: Trash lists both and restores the folder exactly`, async () => {
    await app.go('/trash');
    await page.getByRole('region', { name: /“Taxes” and 2 documents inside/ }).or(page.getByText(/“Taxes” and 2 documents inside/)).first().waitFor();
    await sleep(300);
    await app.shotTo(`trash-${tag}`, { full: true });
    await page.getByRole('button', { name: 'Restore “Taxes”' }).click();
    await waitToast(page, /Restored “Taxes”/);
    const back = await app.db((db) => Promise.all([db.folders.get('T'), db.folders.get('T1'), db.docs.get('t1'), db.docs.get('t2')]));
    expect(!back.some((x) => x.deletedAt), 'not restored');
    expect(back[1].parentId === 'T' && back[2].folderId === 'T' && back[3].folderId === 'T1', 'restored to the wrong place');
  });

  await checks.step(`${tag}: a folder whose parent was deleted forever comes back at the top level`, async () => {
    await app.go('/library/P');
    await page.getByRole('heading', { name: /Parents/, level: 1 }).waitFor();
    await menuOn(page, folderCard(page, 'C'), 'Move to Trash');
    await confirm(page, 'Move to Trash');
    await waitToast(page, /Moved “Children” to the Trash/);
    await app.go('/library');
    await menuOn(page, folderCard(page, 'P'), 'Move to Trash');
    await waitToast(page, /Moved “Parents” to the Trash/);
    await app.go('/trash');
    await page.getByRole('button', { name: 'Delete “Parents” forever' }).click();
    await confirm(page, 'Delete forever');
    await waitToast(page, /Deleted forever/);
    expect(!(await get(app, 'folders', 'P')), 'Parents still in the database');
    await page.getByRole('button', { name: 'Restore “Children”' }).click();
    await waitToast(page, /Restored “Children”/);
    const c = await get(app, 'folders', 'C');
    const c1 = await get(app, 'docs', 'c1');
    expect(c && !c.deletedAt && c.parentId === 'root', `Children is ${JSON.stringify(c)}`);
    expect(c1 && !c1.deletedAt && c1.folderId === 'C', 'its document did not come back with it');
  });

  await checks.step(`${tag}: delete forever and Empty Trash ask first`, async () => {
    await page.getByRole('button', { name: 'Delete “Loose idea zebra” forever' }).click();
    await confirm(page, 'Delete forever');
    await waitToast(page, /Deleted forever/);
    expect(!(await get(app, 'docs', 'l1')), 'doc not deleted');
    await app.go('/library');
    await menuOn(page, docCard(page, 'l2'), 'Move to Trash');
    await waitToast(page, /Moved “Keeper” to the Trash/);
    await app.go('/trash');
    await page.getByRole('button', { name: 'Empty Trash' }).first().click();
    await confirm(page, 'Empty Trash');
    await waitToast(page, /Trash emptied/);
    expect(!(await get(app, 'docs', 'l2')), 'Empty Trash left the doc');
    await sleep(300);
    await app.shotTo(`trash-empty-${tag}`);
  });

  await checks.step(`${tag}: no console errors`, async () => app.assertNoErrors());
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
