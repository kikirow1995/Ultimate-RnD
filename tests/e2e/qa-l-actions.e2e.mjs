/**
 * Library QA: folder and document actions. Rename, recolour, icon, move (descendants blocked),
 * new note, favourite, tag, duplicate, trash with Undo, multi-select bulk actions (Ctrl-click
 * on a desktop, select mode on a phone), drag and drop (card → folder, folder → folder,
 * card → sidebar tree) and keyboard selection.
 *
 *   node tests/e2e/qa-l-actions.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { clearDb, clickToastAction, devServer, horizontalOverflow, openLab, putDocs, putFolders, sleep, waitToast } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-actions');
const server = await devServer();
const browser = await launch();

const FOLDERS = [
  { id: 'fa', name: 'Projects', parentId: 'root', color: 'blue', emoji: '📁' },
  { id: 'fb', name: 'Clients', parentId: 'root', color: 'green' },
  { id: 'fb1', name: 'Acme', parentId: 'fb', color: 'orange' },
  { id: 'fb2', name: 'Globex', parentId: 'fb1', color: 'pink' },
  { id: 'fc', name: 'Archive', parentId: 'root', color: 'amber' },
];
const DOCS = [
  { id: 'd1', title: 'Solar panel costs', emoji: '☀️' },
  { id: 'd2', title: 'Heat pump guide', emoji: '🔥' },
  { id: 'd3', title: 'Acme pricing', folderId: 'fb1' },
  { id: 'd4', title: 'Reading list', emoji: '📚' },
  { id: 'd5', title: 'Old notes', folderId: 'fc' },
];

async function fresh(app) {
  await clearDb(app);
  await putFolders(app, FOLDERS);
  await putDocs(app, DOCS);
  await app.go('/library');
  await app.page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  await sleep(300);
}

const docCard = (page, id) => page.locator(`[data-grid-item][href*="/doc/${id}"]`).first();
const folderCard = (page, id) => page.locator(`main [data-grid-item][href*="/library/${id}"]`).first();
const get = (app, table, id) => app.db((db, [t, i]) => db[t].get(i), [table, id]);

async function menuOn(page, locator, item) {
  await locator.click({ button: 'right' });
  await page.getByRole('menuitem', { name: item }).click();
}

{
  const app = await openLab(browser, server.url, { device: 'desktop', theme: 'dark', seed: false });
  const { page } = app;
  await fresh(app);

  await checks.step('desktop: rename, recolour and change the icon of a folder', async () => {
    await menuOn(page, folderCard(page, 'fa'), 'Edit name & look…');
    const dialog = page.getByRole('dialog', { name: /folder/i });
    await dialog.getByLabel('Name').fill('Client projects');
    await dialog.getByRole('radio', { name: 'Violet' }).click();
    await dialog.getByLabel('Type any emoji').fill('🚀');
    await app.shotTo('actions-folder-editor-desktop-dark');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await sleep(300);
    const f = await get(app, 'folders', 'fa');
    expect(f.name === 'Client projects' && f.color === 'violet' && f.emoji === '🚀', `folder is ${JSON.stringify(f)}`);
  });

  await checks.step('desktop: move dialog blocks the folder itself and its descendants; Undo moves back', async () => {
    await menuOn(page, folderCard(page, 'fb'), 'Move to…');
    const dialog = page.getByRole('dialog', { name: /^Move/ });
    await dialog.getByRole('searchbox').or(dialog.getByRole('textbox')).first().fill('glob');
    const globex = dialog.locator('[role="treeitem"][data-id="fb2"]');
    await globex.waitFor();
    expect((await globex.getAttribute('aria-disabled')) === 'true', 'Globex (a descendant) should be disabled');
    await globex.click({ force: true });
    expect(await dialog.getByRole('button', { name: /^Move (here|to )/ }).isDisabled(), 'Move here enabled for a descendant');
    await dialog.getByRole('searchbox').or(dialog.getByRole('textbox')).first().fill('');
    await dialog.locator('[role="treeitem"][data-id="fa"]').click();
    await dialog.getByRole('button', { name: /^Move (here|to )/ }).click();
    await waitToast(page, /Moved “Clients” to Client projects/);
    expect((await get(app, 'folders', 'fb')).parentId === 'fa', 'Clients not moved');
    await clickToastAction(page, /Moved “Clients”/);
    await sleep(400);
    expect((await get(app, 'folders', 'fb')).parentId === 'root', 'Undo did not move Clients back');
  });

  await checks.step('desktop: favourite, tag and duplicate a document from its menu', async () => {
    await menuOn(page, docCard(page, 'd1'), 'Add to Favourites');
    await sleep(200);
    expect((await get(app, 'docs', 'd1')).favorite === true, 'not a favourite');
    await menuOn(page, docCard(page, 'd1'), 'Add tag…');
    const prompt = page.getByRole('dialog', { name: /tag/i });
    await prompt.getByRole('textbox').fill('#Energy ');
    await app.shotTo('actions-tag-prompt-desktop-dark');
    await prompt.getByRole('button', { name: 'Add tag' }).click();
    await waitToast(page, /Tagged document #energy/);
    expect((await get(app, 'docs', 'd1')).tags.includes('energy'), 'tag missing');
    await menuOn(page, docCard(page, 'd2'), 'Duplicate');
    await waitToast(page, /Duplicated/);
    const copies = await app.db((db) => db.docs.toArray().then((a) => a.filter((d) => /Heat pump guide/.test(d.title)).map((d) => d.title)));
    expect(copies.length === 2, `copies: ${copies}`);
  });

  await checks.step('desktop: tag and favourites pages list the document', async () => {
    await app.go('/tags/energy');
    await page.getByText('Solar panel costs').first().waitFor({ timeout: 5000 });
    await app.shotTo('actions-tag-page-desktop-dark');
    await app.go('/favorites');
    await page.getByText('Solar panel costs').first().waitFor({ timeout: 5000 });
    await app.go('/library');
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  });

  await checks.step('desktop: trashing a folder asks first, takes its contents, and Undo restores', async () => {
    await menuOn(page, folderCard(page, 'fc'), 'Move to Bin');
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: /Bin/ })).first();
    await confirm.waitFor();
    await confirm.getByRole('button', { name: 'Move to Bin' }).click();
    await waitToast(page, /Moved “Archive” to the Bin/);
    expect((await get(app, 'folders', 'fc')).deletedAt && (await get(app, 'docs', 'd5')).deletedAt, 'folder or its doc not trashed');
    await clickToastAction(page, /Moved “Archive” to the Bin/);
    await sleep(500);
    expect(!(await get(app, 'folders', 'fc')).deletedAt && !(await get(app, 'docs', 'd5')).deletedAt, 'Undo did not restore');
  });

  await checks.step('desktop: Ctrl-click multi-select, bulk tag, favourite, move (Undo) and trash (Undo)', async () => {
    await docCard(page, 'd1').click({ modifiers: ['Control'] });
    await docCard(page, 'd4').click({ modifiers: ['Control'] });
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.waitFor();
    expect((await bar.innerText()).includes('2'), 'selection count');
    await app.shotTo('actions-selection-desktop-dark');
    await bar.getByRole('button', { name: 'Tag' }).click();
    const prompt = page.getByRole('dialog', { name: /Tag 2 documents/ });
    await prompt.getByRole('textbox').fill('to read');
    await prompt.getByRole('button', { name: 'Add tag' }).click();
    await waitToast(page, /Tagged 2 documents #to read/);
    expect((await get(app, 'docs', 'd4')).tags.includes('to read') && (await get(app, 'docs', 'd1')).tags.includes('to read'), 'bulk tag');
    await bar.getByRole('button', { name: /Favourite|Unstar/ }).click();
    await sleep(300);
    expect((await get(app, 'docs', 'd4')).favorite === true, 'bulk favourite');
    await bar.getByRole('button', { name: 'Move' }).click();
    const dialog = page.getByRole('dialog', { name: /^Move/ });
    await dialog.locator('[role="treeitem"][data-id="fc"]').click();
    await dialog.getByRole('button', { name: /^Move (here|to )/ }).click();
    await waitToast(page, /Moved 2 documents to Archive/);
    expect((await get(app, 'docs', 'd1')).folderId === 'fc' && (await get(app, 'docs', 'd4')).folderId === 'fc', 'bulk move');
    await clickToastAction(page, /Moved 2 documents to Archive/);
    await sleep(400);
    expect((await get(app, 'docs', 'd1')).folderId === 'root', 'bulk move Undo');
    // Select again and trash with the keyboard.
    await docCard(page, 'd1').click({ modifiers: ['Control'] });
    await docCard(page, 'd2').click({ modifiers: ['Control'] });
    await page.keyboard.press('Delete');
    await waitToast(page, /Moved 2 documents to the Bin/);
    expect((await get(app, 'docs', 'd2')).deletedAt, 'Delete key did not trash');
    await clickToastAction(page, /Moved 2 documents to the Bin/);
    await sleep(400);
    expect(!(await get(app, 'docs', 'd2')).deletedAt, 'trash Undo');
    await page.keyboard.press('Escape');
  });

  await checks.step('desktop: drag a document onto a folder card, a folder into a folder, and onto the sidebar tree', async () => {
    await fresh(app);
    await docCard(page, 'd4').dragTo(folderCard(page, 'fc'));
    await waitToast(page, /Moved “Reading list” to Archive/);
    expect((await get(app, 'docs', 'd4')).folderId === 'fc', 'doc → folder card');
    await folderCard(page, 'fa').dragTo(folderCard(page, 'fb'));
    await waitToast(page, /Moved “Projects” to Clients/);
    expect((await get(app, 'folders', 'fa')).parentId === 'fb', 'folder → folder card');
    // Projects leaves the sidebar's top level, and the rows below it move up: aim once they have.
    await page.locator('[data-tree-link="fa"]').waitFor({ state: 'detached' });
    await docCard(page, 'd1').dragTo(page.locator('[data-tree-link="fb"]'));
    await waitToast(page, /Moved “Solar panel costs” to Clients/);
    expect((await get(app, 'docs', 'd1')).folderId === 'fb', 'doc → sidebar tree');
    // A folder dropped on its own subfolder (in the sidebar tree) is refused.
    await app.go('/library');
    await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    const expand = page.getByRole('button', { name: 'Expand Clients' });
    if (await expand.count()) await expand.click();
    await page.locator('[data-tree-link="fb1"]').waitFor();
    await folderCard(page, 'fb').dragTo(page.locator('[data-tree-link="fb1"]'), { timeout: 8000 });
    await sleep(500);
    expect((await get(app, 'folders', 'fb')).parentId === 'root', 'Clients moved into its own subfolder');
    expect((await get(app, 'folders', 'fb1')).parentId === 'fb', 'folder moved into itself');
    // The folders stay where they are when a drag begins, and "Move to the top level" appears above them.
    const row = page.locator('[data-tree-link="fc"]');
    const before = (await row.boundingBox()).y;
    const from = await page.locator('[data-tree-link="fb1"]').boundingBox();
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2 + 4, { steps: 3 });
    const top = page.getByText('Move to the top level');
    await top.waitFor({ timeout: 3000 });
    await sleep(350);
    expect(Math.abs((await row.boundingBox()).y - before) < 1, `the sidebar's folders moved during a drag: ${before} → ${(await row.boundingBox()).y}`);
    const to = await top.boundingBox();
    await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 4 });
    await sleep(200);
    await app.shotTo('actions-drag-top-level-desktop-dark');
    await page.mouse.up();
    await waitToast(page, /Moved “Acme” to/);
    expect((await get(app, 'folders', 'fb1')).parentId === 'root', 'dropped on the top level');
    await top.waitFor({ state: 'detached', timeout: 3000 });
  });

  await checks.step('desktop: new note lands in the open folder', async () => {
    await app.go('/library/fc');
    await page.getByRole('heading', { name: /Archive/, level: 1 }).waitFor();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New note' }).click();
    await sleep(800);
    const notes = await app.db((db) => db.docs.toArray().then((a) => a.filter((d) => d.kind === 'note').map((d) => [d.title, d.folderId])));
    expect(notes.some(([, f]) => f === 'fc'), `notes: ${JSON.stringify(notes)}`);
  });

  await checks.step('desktop: no console errors', async () => app.assertNoErrors());
  await app.close();
}

{
  const app = await openLab(browser, server.url, { device: 'phone', theme: 'light', seed: false });
  const { page } = app;
  await fresh(app);

  await checks.step('phone: select mode, bulk tag from More, bulk move', async () => {
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Select' }).click();
    await docCard(page, 'd1').click();
    await docCard(page, 'd2').click();
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.waitFor();
    await sleep(400);
    const over = await horizontalOverflow(page, '[role="toolbar"]');
    expect(over.length === 0, `selection bar overflows: ${over}`);
    const barBox = await bar.boundingBox();
    expect(barBox.x >= 0 && barBox.x + barBox.width <= 390, `bar spans ${barBox.x}..${barBox.x + barBox.width}`);
    await app.shotTo('actions-selection-phone-light');
    const more = bar.getByRole('button', { name: 'More' });
    if (await more.count()) {
      await more.click();
      await page.getByRole('menuitem', { name: 'Add tag…' }).click();
    } else await bar.getByRole('button', { name: 'Tag' }).click();
    const prompt = page.getByRole('dialog', { name: /Tag 2 documents/ });
    await prompt.getByRole('textbox').fill('home');
    await prompt.getByRole('button', { name: 'Add tag' }).click();
    await waitToast(page, /Tagged 2 documents #home/);
    await bar.getByRole('button', { name: 'Move' }).click();
    const dialog = page.getByRole('dialog', { name: /^Move/ });
    await dialog.locator('[role="treeitem"][data-id="fb"]').click();
    await dialog.getByRole('button', { name: /^Move (here|to )/ }).click();
    await waitToast(page, /Moved 2 documents to Clients/);
    expect((await get(app, 'docs', 'd2')).folderId === 'fb' && (await get(app, 'docs', 'd2')).tags.includes('home'), 'phone bulk');
  });

  await checks.step('phone: no console errors', async () => app.assertNoErrors());
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
