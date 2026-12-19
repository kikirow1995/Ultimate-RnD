/**
 * Document journey, part 7: the Markdown editor. Opening it (M, the Edit menu, phone More),
 * the toolbar (with undo), every Insert item producing a valid block that renders, the live
 * preview (side by side on desktop, a Write/Preview toggle on phones), Ctrl+S (keeps a version
 * of the old text), the unsaved-changes guard, the draft kept on the device, keyboard focus
 * (Tab stays inside, Escape closes a menu first), and new notes: a brand-new empty note opens
 * straight in the editor and is discarded when closed untouched.
 *
 *   node tests/e2e/qa-d-editor.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { researchScenario } from '../mocks/anthropic.ts';
import { createDocDirect, devServer, docIdByTitle, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-editor');
const server = await devServer();
const browser = await launch();
const handler = researchScenario();

const ORIGINAL = 'Plain intro sentence.\n\n## Notes\n\nSome notes here.\n';
const editor = (page) => page.getByRole('dialog', { name: 'Edit Markdown' });
const textArea = (page) => page.locator('#doc-editor-body');
const previewPane = (page) => editor(page).locator('section[aria-label="Preview"]');
const writePane = (page) => editor(page).locator('section[aria-label="Write"]');
const dbDoc = (page, id) => page.evaluate((id) => window.__urnd.db.docs.get(id), id);
const dbVersions = (page, id) => page.evaluate((id) => window.__urnd.db.versions.where('docId').equals(id).sortBy('createdAt'), id);
const draftOf = (page, id) => page.evaluate((id) => JSON.parse(localStorage.getItem(`urnd-doc-draft:${id}`) ?? 'null'), id);
const activeInEditor = (page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="Edit Markdown"]'));
const status = (page) => editor(page).locator('header p').innerText();
async function cursorToEnd(page) {
  await textArea(page).evaluate((el) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
}
async function selectText(page, text) {
  await textArea(page).evaluate((el, text) => {
    const at = el.value.lastIndexOf(text);
    el.focus();
    el.setSelectionRange(at, at + text.length);
  }, text);
}
/** Wait until no dialog or menu is open (closing animations included), so page shortcuts work. */
async function calm(page) {
  await page.waitForFunction(() => !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'), null, { timeout: 5000 });
}
async function removeDoc(page, id) {
  await page.evaluate((id) => Promise.all([window.__urnd.db.docs.delete(id), window.__urnd.db.versions.where('docId').equals(id).delete()]), id);
}

/* ───────────────────────────── Desktop ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark', handler });
  const { page } = app;
  const old = await docIdByTitle(page, 'QA editor copy');
  if (old) await removeDoc(page, old);
  const id = await createDocDirect(page, { title: 'QA editor copy', content: ORIGINAL });
  await openDoc(app, id);
  let saved = ORIGINAL;

  await checks.step('desktop: M opens the editor side by side, focus in the text', async () => {
    await page.mouse.click(5, 300);
    await page.keyboard.press('m');
    await editor(page).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'doc-editor-body', null, { timeout: 3000 });
    expect((await writePane(page).isVisible()) && (await previewPane(page).isVisible()), 'write and preview side by side');
    expect((await status(page)).includes('All changes saved'), `status: ${await status(page)}`);
    expect((await editor(page).getByRole('button', { name: 'Done' }).count()) === 1, 'Done button');
    expect((await previewPane(page).innerText()).includes('Some notes here.'), 'the preview shows the text');
    await app.shotTo('editor-desktop-open');
  });

  await checks.step('desktop: the toolbar formats the selection (undo works) and the preview follows', async () => {
    await cursorToEnd(page);
    await page.keyboard.type('\nAn important word.');
    await selectText(page, 'important');
    await editor(page).getByRole('button', { name: /^Bold/ }).click();
    expect((await textArea(page).inputValue()).includes('An **important** word.'), 'bold wraps the selection');
    await previewPane(page).locator('strong', { hasText: 'important' }).waitFor({ timeout: 3000 });
    await page.keyboard.press('Control+z');
    expect((await textArea(page).inputValue()).includes('An important word.'), `undo removes it: ${(await textArea(page).inputValue()).slice(-40)}`);
    await selectText(page, 'word');
    await page.keyboard.press('Control+i');
    expect((await textArea(page).inputValue()).includes('important _word_.'), 'Ctrl+I makes it italic');
    await editor(page).getByRole('button', { name: 'Subheading' }).click();
    expect((await textArea(page).inputValue()).includes('### An important _word_.'), 'subheading on the current line');
    await previewPane(page).locator('h3', { hasText: 'An important word.' }).waitFor({ timeout: 3000 });
    expect((await status(page)).includes('Unsaved changes'), 'status says unsaved');
    expect((await editor(page).getByRole('button', { name: 'Save', exact: true }).count()) === 1, 'the button says Save');
  });

  let inserted = [];
  await checks.step('desktop: every Insert item adds a valid block that renders in the preview', async () => {
    await editor(page).getByRole('button', { name: 'Insert', exact: true }).click();
    const names = await page.getByRole('menuitem').allInnerTexts();
    await page.keyboard.press('Escape');
    await sleep(200);
    expect(names.length >= 13, `Insert offers every block (${names.length}): ${names.join(', ')}`);
    inserted = names;
    for (const name of names) {
      if (!(await editor(page).isVisible())) break;
      await cursorToEnd(page);
      await editor(page).getByRole('button', { name: 'Insert', exact: true }).click();
      await page.getByRole('menuitem', { name, exact: true }).click();
      await sleep(80);
    }
    expect(await editor(page).isVisible(), 'the editor is still open');
    const value = await textArea(page).inputValue();
    for (const lang of ['chart', 'stats', 'timeline', 'mermaid', 'scorecard', 'proscons', 'faq', 'calculator', 'flashcards', 'quiz', 'datatable'])
      expect(value.includes('```' + lang), `inserted a ${lang} block`);
    expect(/^> \[!/m.test(value) && /^\|.+\|$/m.test(value), 'inserted a callout and a table');
    await sleep(1500);
    const pane = previewPane(page);
    for (let y = 0; y < 30; y++) {
      await pane.evaluate((el, y) => el.scrollTo(0, y * 700), y);
      await sleep(60);
    }
    await sleep(800);
    const blocks = await pane.locator('.urnd-block').count();
    const errors = await pane.locator('.md-block-error').allInnerTexts();
    expect(errors.length === 0, `no error cards: ${errors.join(' | ').slice(0, 300)}`);
    const rich = names.filter((n) => !/callout|table$|^Table/i.test(n)).length;
    expect(blocks >= rich - 1, `rich blocks render (${blocks} for ${rich} rich items)`);
    await pane.evaluate((el) => el.scrollTo(0, 0));
    await app.shotTo('editor-desktop-inserted');
  });

  await checks.step('desktop: Ctrl+S saves and keeps editing; the old text is kept as a version', async () => {
    await textArea(page).focus();
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('[aria-label="Edit Markdown"] header p')?.textContent?.includes('All changes saved'), null, { timeout: 5000 });
    expect(await editor(page).isVisible(), 'still editing');
    const value = await textArea(page).inputValue();
    expect((await dbDoc(page, id)).content === value, 'saved to the document');
    saved = value;
    const versions = await dbVersions(page, id);
    expect(versions.length === 1 && versions[0].reason === 'Before manual edit' && versions[0].content === ORIGINAL, `a version of the old text (${versions.map((v) => v.reason).join(', ')})`);
    await page.keyboard.press('Control+s');
    await sleep(400);
    expect((await dbVersions(page, id)).length === 1, 'saving again makes no extra version');
  });

  await checks.step('desktop: unsaved text is kept as a draft on the device', async () => {
    await cursorToEnd(page);
    await page.keyboard.type('\n\nDraft line.');
    await sleep(1200);
    const draft = await draftOf(page, id);
    expect(draft && draft.content.endsWith('Draft line.'), 'the draft is in local storage');
  });

  await checks.step('desktop: Escape asks before discarding; Keep editing keeps the text', async () => {
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Discard your changes?' })).first();
    await confirm.waitFor();
    await app.shotTo('editor-desktop-discard-confirm');
    await confirm.getByRole('button', { name: 'Keep editing' }).click();
    await confirm.waitFor({ state: 'hidden' });
    expect(await editor(page).isVisible(), 'still editing');
    expect((await textArea(page).inputValue()).endsWith('Draft line.'), 'the text is still there');
    await sleep(200);
    expect(await activeInEditor(page), 'focus is back in the editor');
    await page.keyboard.press('Escape');
    await confirm.waitFor();
    await confirm.getByRole('button', { name: 'Discard', exact: true }).click();
    await editor(page).waitFor({ state: 'hidden' });
    expect((await dbDoc(page, id)).content === saved, 'the saved text is unchanged');
    expect((await draftOf(page, id)) === null, 'the draft is cleared');
  });

  await checks.step('desktop: a draft left behind is offered back and can be saved', async () => {
    await page.evaluate(
      ([id, content]) => localStorage.setItem(`urnd-doc-draft:${id}`, JSON.stringify({ title: 'QA editor copy', content, at: Date.now() - 120_000 })),
      [id, `${saved}\n\nRecovered line.`],
    );
    await calm(page);
    await page.keyboard.press('m');
    await editor(page).waitFor();
    const banner = editor(page).getByText(/You have unsaved edits from/);
    await banner.waitFor();
    expect((await banner.innerText()).includes('2m ago'), `banner: ${await banner.innerText()}`);
    await app.shotTo('editor-desktop-draft');
    await editor(page).getByRole('button', { name: 'Restore them' }).click();
    expect((await textArea(page).inputValue()).endsWith('Recovered line.'), 'the draft is restored');
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await editor(page).waitFor({ state: 'hidden' });
    await page.getByText('Saved', { exact: true }).first().waitFor();
    expect((await dbDoc(page, id)).content.endsWith('Recovered line.'), 'saved');
    saved = (await dbDoc(page, id)).content;
    await page.locator('.urnd-prose', { hasText: 'Recovered line.' }).waitFor();
  });

  await checks.step('desktop: Escape closes the Insert menu first, not the editor', async () => {
    await calm(page);
    await page.keyboard.press('m');
    await editor(page).waitFor();
    await cursorToEnd(page);
    await page.keyboard.type('\n\nOne more.');
    await editor(page).getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('menu').waitFor();
    await page.keyboard.press('Escape');
    await sleep(300);
    const menus = await page.getByRole('menu').count();
    const confirms = await page.getByRole('dialog', { name: 'Discard your changes?' }).count();
    expect(menus === 0, 'the menu closed');
    expect(confirms === 0 && (await editor(page).isVisible()), 'the editor stays open with no discard prompt');
    if (confirms) await page.getByRole('button', { name: 'Keep editing' }).click();
  });

  await checks.step('desktop: Tab stays inside the editor', async () => {
    await textArea(page).focus();
    const seen = new Set();
    for (let i = 0; i < 90; i++) {
      await page.keyboard.press('Tab');
      expect(await activeInEditor(page), `Tab ${i + 1} left the editor`);
      seen.add(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.id || document.activeElement?.textContent?.trim().slice(0, 20)));
    }
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await activeInEditor(page), `Shift+Tab ${i + 1} left the editor`);
    }
    // It wraps: back from the first control to the last one (in the preview), and on again.
    await editor(page).getByRole('button', { name: 'Close editor' }).focus();
    await page.keyboard.press('Shift+Tab');
    const last = await page.evaluate(() => (document.activeElement?.closest('section[aria-label="Preview"]') ? 'preview' : document.activeElement?.tagName));
    expect(last === 'preview' && (await activeInEditor(page)), `Shift+Tab from the first control goes to the last (${last})`);
    await page.keyboard.press('Tab');
    expect((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Close editor', 'Tab from the last control wraps to the first');
    expect(seen.has('Close editor') && seen.has('doc-editor-title') && seen.has('doc-editor-body'), `Tab goes round every control (${seen.size} seen)`);
    // Discard the extra line and close.
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('dialog', { name: 'Discard your changes?' });
    await confirm.waitFor();
    await confirm.getByRole('button', { name: 'Discard', exact: true }).click();
    await editor(page).waitFor({ state: 'hidden' });
    expect((await dbDoc(page, id)).content === saved, 'nothing else was saved');
  });

  await checks.step('desktop: a brand-new note opens in the editor and is discarded when closed untouched', async () => {
    await app.go('/library');
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New note' }).click();
    await editor(page).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'doc-editor-title', null, { timeout: 3000 });
    const noteId = decodeURIComponent(page.url().split('/doc/')[1] ?? '');
    expect(!!noteId && !!(await dbDoc(page, noteId)), `the note exists (${noteId})`);
    await app.shotTo('editor-desktop-new-note');
    await page.keyboard.press('Escape');
    await editor(page).waitFor({ state: 'hidden' });
    await page.getByText('Empty note discarded').waitFor();
    expect(!(await dbDoc(page, noteId)), 'the empty note was deleted');
    expect(!page.url().includes('/doc/'), `left the note (${page.url()})`);
  });

  await checks.step('desktop: a new note that gets a title and text is kept', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New note' }).click();
    await editor(page).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'doc-editor-title', null, { timeout: 3000 });
    await page.keyboard.type('QA shopping list');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.id === 'doc-editor-body'), 'Enter moves to the text');
    await page.keyboard.type('- Milk\n- Bread');
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await editor(page).waitFor({ state: 'hidden' });
    const noteId = decodeURIComponent(page.url().split('/doc/')[1] ?? '');
    const note = await dbDoc(page, noteId);
    expect(note?.title === 'QA shopping list' && note.content.includes('- Bread'), 'title and text saved');
    expect((await page.locator('#doc-title').innerText()).includes('QA shopping list'), 'the page shows the title');
    await removeDoc(page, noteId);
  });

  await app.assertNoErrors();
  await removeDoc(page, id);
  await app.close();
}

/* ───────────────────────────── Phone ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const old = await docIdByTitle(page, 'QA editor phone');
  if (old) await removeDoc(page, old);
  const id = await createDocDirect(page, { title: 'QA editor phone', content: ORIGINAL });
  await openDoc(app, id);

  await checks.step('phone: More → Edit Markdown; Write and Preview toggle', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit Markdown' }).click();
    await editor(page).waitFor();
    await sleep(400);
    expect((await writePane(page).isVisible()) && !(await previewPane(page).count()), 'only the text is shown');
    const views = editor(page).getByRole('radiogroup', { name: 'Editor view' });
    expect((await views.getByRole('radio', { name: 'Write' }).getAttribute('aria-checked')) === 'true', 'Write is selected');
    await app.shotTo('editor-phone-write');
    await views.getByRole('radio', { name: 'Preview' }).click();
    await previewPane(page).waitFor();
    expect(!(await writePane(page).count()), 'only the preview is shown');
    expect((await previewPane(page).innerText()).includes('Some notes here.'), 'the preview renders');
    await app.shotTo('editor-phone-preview');
    await views.getByRole('radio', { name: 'Write' }).click();
    await writePane(page).waitFor();
  });

  await checks.step('phone: Insert opens as a sheet and adds a block that renders', async () => {
    await cursorToEnd(page);
    await editor(page).getByRole('button', { name: 'Insert', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Insert' });
    await sheet.waitFor();
    await sleep(400);
    await app.shotTo('editor-phone-insert');
    await sheet.getByRole('menuitem', { name: 'Timeline' }).click();
    await sheet.waitFor({ state: 'hidden' });
    expect((await textArea(page).inputValue()).includes('```timeline'), 'a timeline block was inserted');
    await editor(page).getByRole('radiogroup', { name: 'Editor view' }).getByRole('radio', { name: 'Preview' }).click();
    await previewPane(page).locator('.urnd-block').first().waitFor({ timeout: 5000 });
    expect((await previewPane(page).locator('.md-block-error').count()) === 0, 'no error card');
    await sleep(600);
    await app.shotTo('editor-phone-preview-block');
  });

  await checks.step('phone: Save closes and the page shows the new text', async () => {
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await editor(page).waitFor({ state: 'hidden' });
    expect((await dbDoc(page, id)).content.includes('```timeline'), 'saved');
    await page.locator('.urnd-prose .urnd-block').first().waitFor();
  });

  await app.assertNoErrors();
  await removeDoc(page, id);
  await app.close();
}

await browser.close();
await server.stop();
checks.summary();
