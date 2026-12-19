/**
 * Library QA: backup and restore. Export a backup (never containing the API key), erase
 * everything, restore it (replace) into an identical library (folders, documents, versions,
 * notes, tags, favourites, settings), then merge the same backup again without duplicates.
 *
 *   node tests/e2e/qa-l-backup.e2e.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { Checks, expect, launch } from './harness.mjs';
import { devServer, openLab, SHOTS, sleep, waitToast } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-backup');
const server = await devServer();
const browser = await launch();
const OUT = join(SHOTS, 'files');
mkdirSync(OUT, { recursive: true });

/** JSON with object keys sorted, so rows compare by content rather than key order. */
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

const snapshot = (app) =>
  app.page.evaluate(async () => {
    const db = window.__urnd.db;
    const rows = async (t) => (await db[t].toArray()).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const settings = JSON.parse(localStorage.getItem('urnd-settings') ?? '{}').state ?? {};
    return { folders: await rows('folders'), docs: await rows('docs'), versions: await rows('versions'), libraryView: settings.libraryView, librarySort: settings.librarySort };
  });

const app = await openLab(browser, server.url, { device: 'desktop', theme: 'dark', seed: true });
const { page } = app;
let zipPath = '';
let before;

await checks.step('desktop: prepare a library with versions, notes, tags, favourites and settings', async () => {
  await app.db((db) => db.jobs.where('status').anyOf('queued', 'planning', 'researching', 'writing', 'finalizing').delete());
  const first = await app.db((db) => db.docs.toArray().then((a) => a.find((d) => d.title.startsWith('Acme Corp: pricing')).id));
  await app.db(
    (db, id) =>
      db.transaction('rw', db.docs, db.versions, async () => {
        await db.docs.update(id, { notes: 'My private notes — with “quotes” and émojis 🌱', favorite: true, tags: ['pricing', 'q3 review'] });
        await db.versions.add({ id: 'v_qa_1', docId: id, createdAt: Date.now() - 5000, title: 'Older title', content: '# Older\n\nBefore an edit.', sources: [], reason: 'Before AI edit: make it shorter' });
      }),
    first,
  );
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('urnd-settings'));
    raw.state.libraryView = 'list';
    raw.state.librarySort = 'name';
    localStorage.setItem('urnd-settings', JSON.stringify(raw));
  });
  await app.go('/library');
  await page.reload();
  await page.waitForFunction(() => !!window.__urnd);
  before = await snapshot(app);
  expect(before.libraryView === 'list', `libraryView ${before.libraryView}`);
  expect(before.versions.some((v) => v.id === 'v_qa_1'), 'version missing');
});

await checks.step('desktop: back up: the zip holds the library and never the API key', async () => {
  await app.go('/settings/data');
  await page.getByRole('button', { name: 'Back up', exact: true }).first().waitFor();
  await sleep(400);
  await app.shotTo('backup-settings-desktop-dark', { full: true });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), page.getByRole('button', { name: 'Back up', exact: true }).first().click()]);
  zipPath = join(OUT, download.suggestedFilename() || 'backup.zip');
  await download.saveAs(zipPath);
  const bytes = readFileSync(zipPath);
  const files = unzipSync(new Uint8Array(bytes));
  const names = Object.keys(files);
  expect(names.includes('library.json'), `zip has ${names.slice(0, 8)}`);
  for (const [name, data] of Object.entries(files)) expect(!strFromU8(data).includes('sk-ant'), `API key found in ${name}`);
  const lib = JSON.parse(strFromU8(files['library.json']));
  writeFileSync(join(OUT, 'library-keys.txt'), Object.keys(lib).join('\n'));
  expect(names.some((n) => n.startsWith('Library/')), 'no readable Markdown copies');
});

await checks.step('desktop: erase everything asks for ERASE and leaves nothing behind', async () => {
  await page.getByRole('button', { name: /^Erase/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Erase everything?' });
  await sheet.waitFor();
  const go = sheet.getByRole('button', { name: 'Erase everything' });
  expect(await go.isDisabled(), 'erase enabled before typing ERASE');
  await sheet.getByRole('textbox').fill('erase');
  await sleep(200);
  await app.shotTo('backup-erase-desktop-dark');
  await go.click();
  await page.waitForURL(/#\/welcome|#\/$/, { timeout: 20_000 }).catch(() => {});
  await page.waitForFunction(() => !!window.__urnd, null, { timeout: 30_000 });
  await sleep(800);
  const counts = await page.evaluate(async () => [await window.__urnd.db.docs.count(), await window.__urnd.db.folders.count()]);
  expect(counts[0] === 0 && counts[1] === 0, `left behind: ${counts}`);
  const leftovers = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('urnd')));
  expect(!leftovers.some((k) => /api-key/.test(k)), `API key kept after erase: ${leftovers}`);
  // Back through onboarding the quick way: mark it done and reconnect the (fake) key.
  await page.evaluate((key) => {
    localStorage.setItem('urnd-settings', JSON.stringify({ state: { onboarded: true, theme: 'dark' }, version: 1 }));
    localStorage.setItem('urnd-api-key', key);
  }, 'sk-ant-api03-e2e-test-key-000000000000000000000000');
  await page.reload();
  await page.waitForFunction(() => !!window.__urnd, null, { timeout: 30_000 });
});

await checks.step('desktop: restore (replace) gives back an identical library and settings', async () => {
  await app.go('/settings/data');
  await page.getByRole('button', { name: /Restore…/ }).first().waitFor({ timeout: 15_000 });
  await page.locator('input[type="file"]').first().setInputFiles(zipPath);
  const sheet = page.getByRole('dialog', { name: 'Restore from backup' });
  await sheet.waitFor({ timeout: 15_000 });
  await sheet.getByRole('radio', { name: /Replace my library/ }).click();
  await sleep(200);
  await app.shotTo('backup-restore-desktop-dark');
  await sheet.getByRole('button', { name: 'Replace library' }).click();
  const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Replace your library?' })).first();
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: 'Replace library' }).click();
  await waitToast(page, /Restored|restored/, 20_000);
  await sleep(800);
  const after = await snapshot(app);
  for (const key of ['folders', 'docs', 'versions']) {
    const a = canon(after[key]);
    const b = canon(before[key]);
    if (a !== b) {
      const diff = after[key].find((row, i) => canon(row) !== canon(before[key][i]));
      const twin = diff && before[key].find((r) => r.id === diff.id);
      const fields = diff && twin ? [...new Set([...Object.keys(diff), ...Object.keys(twin)])].filter((k) => JSON.stringify(diff[k]) !== JSON.stringify(twin[k])) : [];
      const detail = fields.map((k) => `${k}: ${JSON.stringify(twin[k])?.slice(0, 120)} → ${JSON.stringify(diff[k])?.slice(0, 120)}`).join('; ');
      const ids = new Set(before[key].map((r) => r.id));
      const extra = after[key].filter((r) => !ids.has(r.id)).map((r) => `${r.id} ${r.title ?? r.name} ${r.folderId ?? r.parentId} created ${r.createdAt}`);
      const back = new Set(after[key].map((r) => r.id));
      const lost = before[key].filter((r) => !back.has(r.id)).map((r) => `${r.id} ${r.title ?? r.name} ${r.folderId ?? r.parentId} created ${r.createdAt}`);
      throw new Error(`${key} differ (${after[key].length} vs ${before[key].length}) on ${diff?.id ?? '?'}: ${detail || `extra [${extra}] lost [${lost}]`}`);
    }
  }
  expect(after.libraryView === 'list' && after.librarySort === 'name', `settings not restored: ${after.libraryView}/${after.librarySort}`);
});

await checks.step('desktop: merging the same backup again adds no duplicates', async () => {
  await app.go('/settings/data');
  await page.getByRole('button', { name: /Restore…/ }).first().waitFor();
  await page.locator('input[type="file"]').first().setInputFiles(zipPath);
  const sheet = page.getByRole('dialog', { name: 'Restore from backup' });
  await sheet.waitFor({ timeout: 15_000 });
  await sheet.getByRole('radio', { name: /Merge with my library/ }).click();
  await sheet.getByRole('button', { name: 'Merge backup' }).click();
  await waitToast(page, /Restored|restored|Merged|merged|up to date/i, 20_000);
  await sleep(600);
  const after = await snapshot(app);
  expect(after.docs.length === before.docs.length && after.folders.length === before.folders.length && after.versions.length === before.versions.length, `counts changed: ${after.docs.length}/${after.folders.length}/${after.versions.length}`);
  const local = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(!/sk-ant/.test(await app.db((db) => db.kv.toArray().then((r) => JSON.stringify(r)))), 'API key stored in IndexedDB');
  void local;
});

await checks.step('desktop: no console errors', async () => app.assertNoErrors());
await app.close();

// The data settings on a phone, light theme.
{
  const phone = await openLab(browser, server.url, { device: 'phone', theme: 'light', seed: true });
  await checks.step('phone: data settings look right', async () => {
    await phone.go('/settings/data');
    await phone.page.getByRole('button', { name: 'Back up', exact: true }).first().waitFor();
    await sleep(500);
    await phone.shotTo('backup-settings-phone-light', { full: true });
  });
  await phone.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
