/**
 * Document journey, parts 6 and 8: AI edit and Versions.
 *
 * AI edit: presets and a custom instruction, the whole document and one section (including a
 * renamed heading and a duplicate heading), the waiting state with Stop, the result screen
 * (summary, word delta, preview), Discard, Change request, Apply (a version first; Undo works),
 * an error with Try again, that section edits splice back exactly in place, and that text
 * added while Claude works (a follow-up landing) is kept or, for a whole-document edit, warned
 * about. The mock
 * editor reads the request (<document>, <section_to_edit>, <request>) and sends back revised
 * text ending with the <<<SUMMARY>>> line.
 *
 * Versions: the list, a preview, and restore (which keeps the current text as a version first).
 *
 *   node tests/e2e/qa-d-edit.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { apiErrors, lastUserText, messageResponse, researchScenario, systemText } from '../mocks/anthropic.ts';
import { createDocDirect, deferred, devServer, docIdByTitle, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-edit');
const server = await devServer();
const browser = await launch();

const FENCE = '```';
const LONG_SENTENCE = ' The effect is strongest over long periods, and it rewards patience more than a higher rate.';
const ORIGINAL = [
  'Saving early beats saving more later, because growth compounds [1].',
  '',
  '## Background',
  '',
  'Interest earns interest once it is added to the balance [1].',
  '',
  '### A worked example',
  '',
  '£1,000 at 5% becomes £1,629 after ten years [2].',
  '',
  '## Findings',
  '',
  `Starting ten years earlier nearly doubles the final pot [2].${LONG_SENTENCE}`,
  '',
  `${FENCE}stats`,
  JSON.stringify({ items: [{ label: 'Pot at 65', value: '£243k' }, { label: 'Paid in', value: '£82k' }] }),
  FENCE,
  '',
  '## Overview',
  '',
  'First overview.',
  '',
  '## Overview',
  '',
  'Second overview, about fees [2].',
  '',
  '## What to do next',
  '',
  '- Start now',
  '- Automate it',
  '',
].join('\n');
const SOURCES = [
  { n: 1, url: 'https://www.example-money.org/compounding', title: 'How compounding works', site: 'Example Money' },
  { n: 2, url: 'https://data.example-stats.com/pensions', title: 'Pension pots by starting age', site: 'Example Stats' },
];
/** The text of a section as the app sends it (heading to the next heading at its level). */
const sectionOf = (md, heading, nth = 0) => {
  const lines = md.split('\n');
  const starts = lines.flatMap((l, i) => (l === heading ? [i] : []));
  const at = starts[nth];
  const level = heading.match(/^#+/)[0].length;
  let end = lines.findIndex((l, i) => i > at && /^#{1,6} /.test(l) && l.match(/^#+/)[0].length <= level);
  if (end < 0) end = lines.length;
  return lines.slice(at, end).join('\n').trim();
};

/* ── The mock editor ── */
const editRequests = [];
let editPlan = [];
/** For 'gate': the reply waits for this. */
let gate = deferred();
const SUMMARY = '<<<SUMMARY>>>';
function editorReply(req) {
  const user = lastUserText(req);
  const doc = user.match(/<document title="[^"]*">\n([\s\S]*?)\n<\/document>/)?.[1] ?? '';
  const section = user.match(/<section_to_edit heading="[^"]*">\n([\s\S]*?)\n<\/section_to_edit>/)?.[1];
  const request = user.match(/<request>\n([\s\S]*?)\n<\/request>/)?.[1] ?? '';
  let text;
  let summary;
  if (/third shorter/.test(request)) {
    text = (section ?? doc).replace(LONG_SENTENCE, '');
    summary = 'Shortened the findings and kept every figure.';
  } else if (/^Rename/.test(request)) {
    text = '## Next steps\n\n- [ ] Start now\n- [ ] Automate it';
    summary = 'Renamed the section and turned it into a checklist.';
  } else if (/fees/i.test(request)) {
    text = `${section ?? doc}\n\nFees eat into the final pot too [2].`;
    summary = 'Added a line about fees.';
  } else if (/executive summary/i.test(request)) {
    text = `**In short**\n\n- Start early: time does most of the work [1].\n- Keep going: the last decade adds the most [2].\n\n${doc}`;
    summary = 'Added a short executive summary at the start.';
  } else {
    text = `${section ?? doc}\n\nOne more closing line.`;
    summary = 'Added a closing line.';
  }
  return messageResponse(req, {
    model: req.body?.model,
    blocks: [{ thinking: 'Working out which lines to change.' }, { text: `${text}\n${SUMMARY} ${summary}` }],
  });
}
const base = researchScenario();
const handler = async (req) => {
  if (req.path === '/v1/messages' && systemText(req).startsWith('You are the editor inside')) {
    editRequests.push(req);
    const next = editPlan.shift() ?? 'reply';
    if (next === 'hold') return new Promise(() => {});
    if (next === 'gate') return gate.promise.then(() => editorReply(req));
    if (next === 'bad') return apiErrors.badRequest('messages.0.content: too many tokens for this model');
    return editorReply(req);
  }
  return base(req);
};

const dbDoc = (page, id) => page.evaluate((id) => window.__urnd.db.docs.get(id), id);
const dbVersions = (page, id) => page.evaluate((id) => window.__urnd.db.versions.where('docId').equals(id).sortBy('createdAt'), id);
const sheet = (page) => page.getByRole('dialog', { name: 'Edit with AI' });

/** Start a step from a calm page (so one failure doesn't cascade into the next). */
async function settle(page) {
  editPlan = [];
  for (let i = 0; i < 4 && (await page.getByRole('dialog').count()); i++) {
    const s = sheet(page);
    if (await s.getByRole('button', { name: 'Stop' }).isVisible().catch(() => false)) await s.getByRole('button', { name: 'Stop' }).click();
    await page.keyboard.press('Escape');
    await sleep(350);
  }
}

/* ───────────────────────────── Desktop ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark', handler, allowErrors: [/status of 400/] });
  const { page } = app;
  const old = await docIdByTitle(page, 'QA edit copy');
  if (old) await page.evaluate((id) => Promise.all([window.__urnd.db.docs.delete(id), window.__urnd.db.versions.where('docId').equals(id).delete()]), old);
  const id = await createDocDirect(page, { title: 'QA edit copy', content: ORIGINAL, sources: SOURCES, tags: ['qa'] });
  await openDoc(app, id);
  const findingsLine = page.locator('.urnd-prose p', { hasText: 'Starting ten years earlier' });
  await findingsLine.waitFor();

  await checks.step('desktop: E opens the sheet with focus in the request; presets fill it', async () => {
    await settle(page);
    await page.mouse.click(5, 300);
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'doc-ai-edit', null, { timeout: 3000 });
    const preview = sheet(page).getByRole('button', { name: 'Preview changes' });
    expect(await preview.isDisabled(), 'Preview is disabled until there is a request');
    const chips = sheet(page).locator('[aria-label="Suggestions"] button');
    expect((await chips.count()) >= 6, `presets shown (${await chips.count()})`);
    await chips.filter({ hasText: 'Make it shorter' }).click();
    const value = await page.locator('#doc-ai-edit').inputValue();
    expect(value.startsWith('Make it about a third shorter'), `preset fills the request: ${value.slice(0, 50)}`);
    expect((await chips.filter({ hasText: 'Make it shorter' }).getAttribute('aria-pressed')) === 'true', 'the chosen preset is pressed');
    expect(!(await preview.isDisabled()), 'Preview is enabled');
    const scope = await page.locator('#doc-ai-scope option').allTextContents();
    expect(scope[0] === 'The whole document' && scope.includes('Findings') && scope.some((s) => s.includes('A worked example')), `scope options: ${scope.join(' | ')}`);
    await app.shotTo('edit-desktop-compose');
  });

  await checks.step('desktop: the waiting state can be stopped (and Escape does not close it)', async () => {
    editPlan = ['hold'];
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('Rewriting the whole document…').waitFor();
    await app.shotTo('edit-desktop-waiting');
    await page.keyboard.press('Escape');
    await sleep(300);
    expect(await sheet(page).isVisible(), 'Escape does not close the sheet mid-edit');
    await sheet(page).getByRole('button', { name: 'Stop' }).click();
    await page.locator('#doc-ai-edit').waitFor();
    expect((await page.locator('#doc-ai-edit').inputValue()).startsWith('Make it about'), 'the request is kept after Stop');
    expect(!(await page.getByText('Rewriting').isVisible()), 'the waiting state is gone');
  });

  await checks.step('desktop: whole-document result (summary, word delta, preview); the request is right', async () => {
    const before = editRequests.length;
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    const req = editRequests[before];
    const user = lastUserText(req);
    expect(req.body.messages.length === 1 && req.body.messages[0].role === 'user', 'one user message');
    expect(user.includes('<document title="QA edit copy">') && user.includes('Second overview, about fees [2].'), 'the whole document is sent');
    expect(user.includes('<sources>') && user.includes('How compounding works'), 'the sources are sent');
    expect(user.includes('<request>\nMake it about a third shorter'), 'the request is sent');
    expect(!user.includes('<section_to_edit'), 'no section for a whole-document edit');
    expect(typeof req.body.model === 'string' && req.body.max_tokens > 0, `model ${req.body.model}, max_tokens ${req.body.max_tokens}`);
    console.log(`      edit request: model=${req.body.model} thinking=${JSON.stringify(req.body.thinking)} output_config=${JSON.stringify(req.body.output_config)}`);
    const body = await sheet(page).innerText();
    expect(body.includes('Shortened the findings and kept every figure.'), 'the summary is shown');
    expect(body.includes('−16 words'), `the word delta is shown (${body.match(/[+−]\d+ words|Same length/)?.[0]})`);
    expect(!body.includes('rewards patience'), 'the preview shows the new text');
    expect(!body.includes(SUMMARY), 'the summary marker never shows');
    // The stats block in the preview counts up to its real values.
    await sheet(page).getByText('£243k').first().waitFor({ timeout: 5000 });
    await sleep(1400);
    await app.shotTo('edit-desktop-result');
  });

  await checks.step('desktop: Discard keeps the document as it was and makes no version', async () => {
    await sheet(page).getByRole('button', { name: 'Discard' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    expect((await dbDoc(page, id)).content === ORIGINAL, 'content unchanged');
    expect((await dbVersions(page, id)).length === 0, 'no version');
    expect(await findingsLine.innerText().then((t) => t.includes('rewards patience')), 'the page still shows the old text');
  });

  await checks.step('desktop: Change request goes back; Apply saves a version first, then Undo restores', async () => {
    await settle(page);
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    expect((await page.locator('#doc-ai-edit').inputValue()).startsWith('Make it about'), 'the request is still there');
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    await sheet(page).getByRole('button', { name: 'Change request' }).click();
    await page.locator('#doc-ai-edit').waitFor();
    // Ctrl+Enter runs it from the field.
    await page.locator('#doc-ai-edit').focus();
    await page.keyboard.press('Control+Enter');
    await sheet(page).getByText('What changed').waitFor();
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    const toast = page.getByText('Changes applied');
    await toast.waitFor();
    const after = await dbDoc(page, id);
    expect(after.content.trim() === ORIGINAL.replace(LONG_SENTENCE, '').trim(), 'the new text is saved');
    const versions = await dbVersions(page, id);
    expect(versions.length === 1 && versions[0].content === ORIGINAL, 'a version of the old text was saved');
    expect(versions[0].reason.startsWith('Before AI edit: Make it about a third shorter'), `version reason: ${versions[0].reason}`);
    await page.waitForFunction(() => !document.querySelector('.urnd-prose')?.textContent?.includes('rewards patience'));
    await app.shotTo('edit-desktop-applied');
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => document.querySelector('.urnd-prose')?.textContent?.includes('rewards patience'));
    expect((await dbDoc(page, id)).content === ORIGINAL, 'Undo restores the old text');
  });

  await checks.step('desktop: a section edit sends that section and splices back exactly in place', async () => {
    await settle(page);
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    await page.locator('#doc-ai-scope').selectOption({ label: 'Findings' });
    await page.locator('#doc-ai-edit').fill('Add a sentence about fees.');
    const before = editRequests.length;
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    const user = lastUserText(editRequests[before]);
    const original = sectionOf(ORIGINAL, '## Findings');
    expect(user.includes(`<section_to_edit heading="Findings">\n${original}\n</section_to_edit>`), 'exactly the Findings section is sent');
    const body = await sheet(page).innerText();
    expect(body.includes('+8 words'), `the word delta counts the section (${body.match(/[+−]\d+ words|Same length/)?.[0]})`);
    expect(!body.includes('Interest earns interest'), 'the preview shows the section only');
    expect(body.includes('Fees eat into the final pot too'), 'the preview shows the new line');
    await app.shotTo('edit-desktop-section-result');
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    const expected = ORIGINAL.replace(original, `${original}\n\nFees eat into the final pot too [2].`);
    const saved = (await dbDoc(page, id)).content;
    expect(saved === expected, `spliced exactly in place${saved === expected ? '' : `:\n${saved}`}`);
  });

  await checks.step('desktop: a section whose heading Claude renames previews only that section', async () => {
    await settle(page);
    const start = (await dbDoc(page, id)).content;
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    await page.locator('#doc-ai-scope').selectOption({ label: 'What to do next' });
    await page.locator('#doc-ai-edit').fill('Rename this section to Next steps and make it a checklist.');
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    const body = await sheet(page).innerText();
    expect(!body.includes('Interest earns interest') && !body.includes('First overview'), 'the preview shows the renamed section only');
    expect(body.includes('−2 words'), `the word delta counts the section (${body.match(/[+−][\d,]+ words|Same length/)?.[0]})`);
    await app.shotTo('edit-desktop-renamed-result');
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    const saved = (await dbDoc(page, id)).content;
    const expected = start.replace(sectionOf(start, '## What to do next'), '## Next steps\n\n- [ ] Start now\n- [ ] Automate it');
    expect(saved === expected, 'the renamed section replaced the old one in place');
  });

  await checks.step('desktop: after a rename the scope falls back to the whole document (no stale section)', async () => {
    await settle(page);
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    const shown = await page.locator('#doc-ai-scope').evaluate((s) => s.options[s.selectedIndex]?.text);
    expect(shown === 'The whole document', `the picker shows ${shown}`);
    await page.locator('#doc-ai-edit').fill('Add a closing line.');
    const before = editRequests.length;
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText(/What changed|Couldn't edit|Something went wrong/).first().waitFor();
    const body = await sheet(page).innerText();
    expect(!body.includes("isn't in the document any more"), 'no "section is gone" error for what looks like a whole-document edit');
    expect(editRequests.length === before + 1 && !lastUserText(editRequests[before]).includes('<section_to_edit'), 'a whole-document request was sent');
    if (await sheet(page).getByRole('button', { name: 'Discard' }).isVisible()) await sheet(page).getByRole('button', { name: 'Discard' }).click();
    else {
      await sheet(page).getByRole('button', { name: 'Back' }).click();
      await sheet(page).getByRole('button', { name: 'Cancel' }).click();
    }
    await sheet(page).waitFor({ state: 'hidden' });
  });

  await checks.step('desktop: the second of two same-named sections is the one edited', async () => {
    await settle(page);
    const start = (await dbDoc(page, id)).content;
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    const values = await page.locator('#doc-ai-scope option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
    const second = values.filter(([, t]) => t === 'Overview')[1]?.[0];
    expect(!!second, `two Overview options (${values.map(([v]) => v).join(', ')})`);
    await page.locator('#doc-ai-scope').selectOption(second);
    await page.locator('#doc-ai-edit').fill('Say more about fees.');
    const before = editRequests.length;
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    const user = lastUserText(editRequests[before]);
    expect(user.includes('<section_to_edit heading="Overview">\n## Overview\n\nSecond overview, about fees [2].\n</section_to_edit>'), 'the second Overview is sent');
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    const saved = (await dbDoc(page, id)).content;
    const expected = start.replace('Second overview, about fees [2].', 'Second overview, about fees [2].\n\nFees eat into the final pot too [2].');
    expect(saved === expected, 'only the second Overview changed');
  });

  await checks.step('desktop: text added while Claude edits (a follow-up landing) is kept, or the sheet warns', async () => {
    await settle(page);
    const start = (await dbDoc(page, id)).content;
    const setContent = (content) => page.evaluate(({ id, content }) => window.__urnd.db.docs.update(id, { content }), { id, content });
    const preview = async (scope, request) => {
      gate = deferred();
      editPlan = ['gate'];
      await page.keyboard.press('e');
      await sheet(page).waitFor();
      await page.locator('#doc-ai-scope').selectOption({ label: scope });
      await page.locator('#doc-ai-edit').fill(request);
      await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
      await sheet(page).getByRole('button', { name: 'Stop' }).waitFor();
    };
    // A section edit: a follow-up adds a section while Claude works; Apply keeps both.
    const added = `${start.trimEnd()}\n\n## Added meanwhile\n\nA follow-up added this section [1].\n`;
    await preview('Findings', 'Add a sentence about fees.');
    await setContent(added);
    gate.resolve();
    await sheet(page).getByText('What changed').waitFor();
    expect(!(await sheet(page).innerText()).includes('changed while Claude'), 'no warning: the section goes back into the newer text');
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    const findings = sectionOf(start, '## Findings');
    const expected = added.replace(findings, `${findings}\n\nFees eat into the final pot too [2].`);
    const saved = (await dbDoc(page, id)).content;
    expect(saved === expected, `the section added meanwhile is kept and the edit applied${saved === expected ? '' : `:\n${saved}`}`);
    // A whole-document edit made from older text says so before it would replace it.
    await settle(page);
    await preview('The whole document', 'Add a closing line.');
    await setContent(`${saved.trimEnd()}\n\nOne more follow-up paragraph [1].\n`);
    gate.resolve();
    await sheet(page).getByText('What changed').waitFor();
    await sheet(page).getByRole('status').filter({ hasText: 'This document changed while Claude was editing it' }).waitFor({ timeout: 3000 });
    await sleep(300);
    await app.shotTo('edit-desktop-stale-warning');
    await sheet(page).getByRole('button', { name: 'Discard' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    await setContent(start);
  });

  await checks.step('desktop: an error shows calmly, and Try again works', async () => {
    await settle(page);
    editPlan = ['bad'];
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    await page.locator('#doc-ai-scope').selectOption({ label: 'The whole document' });
    await page.locator('#doc-ai-edit').fill('Add a closing line.');
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    const alert = sheet(page).getByRole('alert');
    await alert.waitFor();
    console.log(`      error: ${(await alert.innerText()).replace(/\n/g, ' / ')}`);
    await app.shotTo('edit-desktop-error');
    await sheet(page).getByRole('button', { name: 'Try again' }).click();
    await sheet(page).getByText('What changed').waitFor();
    await sheet(page).getByRole('button', { name: 'Discard' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
  });

  await checks.step('desktop: the Edit menu opens the sheet; Escape closes it', async () => {
    await settle(page);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('menuitem', { name: /Edit with AI/ }).click();
    await sheet(page).waitFor();
    await page.keyboard.press('Escape');
    await sheet(page).waitFor({ state: 'hidden' });
    // Known (components/ui, reported): focus isn't returned to "Edit" after a menu item was clicked.
    await sleep(300);
    console.log(`      focus after closing: ${await page.evaluate(() => document.activeElement?.tagName)}`);
  });

  await checks.step('desktop: Versions lists, previews and restores (keeping the current text first)', async () => {
    await settle(page);
    const current = (await dbDoc(page, id)).content;
    const versionsBefore = await dbVersions(page, id);
    // From the keyboard: the footer button opens the list, Escape returns focus to it.
    const footerButton = page.getByRole('button', { name: `${versionsBefore.length} versions` });
    await footerButton.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: 'Versions' }).waitFor();
    await sleep(300);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Versions' }).waitFor({ state: 'hidden' });
    await sleep(200);
    expect(await footerButton.evaluate((b) => b === document.activeElement), 'focus returns to the footer button');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /Versions/ }).click();
    // The sheet's title becomes the version's reason in the preview, so find it by role alone.
    const vs = page.getByRole('dialog').last();
    await page.getByRole('dialog', { name: 'Versions' }).waitFor();
    const rows = vs.locator('ul li button');
    expect((await rows.count()) === versionsBefore.length, `one row per version (${await rows.count()} / ${versionsBefore.length})`);
    const text = await vs.innerText();
    expect(text.includes('Current version') && text.includes('Before AI edit:'), 'current version and AI edit versions listed');
    await app.shotTo('versions-desktop-list');
    // The oldest version is the original text.
    await rows.last().click();
    await vs.getByRole('button', { name: 'Restore this version' }).waitFor();
    await vs.locator('.urnd-prose').first().waitFor();
    expect((await vs.innerText()).includes('rewards patience'), 'the preview shows that version');
    await sleep(1600);
    await app.shotTo('versions-desktop-preview');
    await vs.getByRole('button', { name: 'Restore this version' }).click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Restore this version?' }));
    await confirm.first().waitFor();
    await confirm.first().getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByText('Version restored').waitFor();
    const saved = await dbDoc(page, id);
    expect(saved.content === ORIGINAL, 'the original text is back');
    const versionsAfter = await dbVersions(page, id);
    const last = versionsAfter[versionsAfter.length - 1];
    expect(versionsAfter.length === versionsBefore.length + 1 && last.content === current && /restor/i.test(last.reason), `the text before restoring was kept (${last.reason})`);
    await page.waitForFunction(() => document.querySelector('.urnd-prose')?.textContent?.includes('rewards patience'));
  });

  await app.assertNoErrors();
  await page.evaluate((id) => Promise.all([window.__urnd.db.docs.delete(id), window.__urnd.db.versions.where('docId').equals(id).delete()]), id);
  await app.close();
}

/* ───────────────────────────── Phone ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const old = await docIdByTitle(page, 'QA edit phone');
  if (old) await page.evaluate((id) => Promise.all([window.__urnd.db.docs.delete(id), window.__urnd.db.versions.where('docId').equals(id).delete()]), old);
  const id = await createDocDirect(page, { title: 'QA edit phone', content: ORIGINAL, sources: SOURCES });
  await openDoc(app, id);

  await checks.step('phone: More → Edit with AI, a preset, the result and Apply', async () => {
    await settle(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit with AI' }).click();
    await sheet(page).waitFor();
    await sleep(500);
    await app.shotTo('edit-phone-compose');
    await sheet(page).locator('[aria-label="Suggestions"] button', { hasText: 'Executive summary' }).click();
    await sheet(page).getByRole('button', { name: 'Preview changes' }).click();
    await sheet(page).getByText('What changed').waitFor();
    await sleep(400);
    await app.shotTo('edit-phone-result');
    const box = await sheet(page).boundingBox();
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(box && Math.round(box.x + box.width) <= vw && Math.round(box.x) >= 0, `the sheet fits the screen (${JSON.stringify(box)}, ${vw}px wide)`);
    await sheet(page).getByRole('button', { name: 'Apply changes' }).click();
    await sheet(page).waitFor({ state: 'hidden' });
    await page.getByText('Changes applied').waitFor();
    expect((await dbDoc(page, id)).content.startsWith('**In short**'), 'the summary was added');
    await page.locator('.urnd-prose', { hasText: 'Start early' }).waitFor();
    await app.shotTo('edit-phone-applied');
  });

  await checks.step('phone: Versions sheet lists the AI edit', async () => {
    await settle(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /Versions/ }).click();
    const vs = page.getByRole('dialog', { name: 'Versions' });
    await vs.waitFor();
    await sleep(400);
    expect((await vs.innerText()).includes('Before AI edit: Add a short executive summary'), 'the version is listed');
    await app.shotTo('versions-phone-list');
    await page.keyboard.press('Escape');
  });

  await app.assertNoErrors();
  await page.evaluate((id) => Promise.all([window.__urnd.db.docs.delete(id), window.__urnd.db.versions.where('docId').equals(id).delete()]), id);
  await app.close();
}

/* ───────────────────────────── No key ───────────────────────────── */
{
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'light', handler, key: false });
  const { page } = app;
  const id = await docIdByTitle(page, 'How compound interest builds wealth');
  await openDoc(app, id);
  await checks.step('no key: the sheet explains how to connect and cannot run', async () => {
    await page.mouse.click(5, 300);
    await page.keyboard.press('e');
    await sheet(page).waitFor();
    expect(await sheet(page).getByText('Connect your Claude account to edit with AI.').isVisible(), 'connect prompt');
    await page.locator('#doc-ai-edit').fill('Make it shorter.');
    expect(await sheet(page).getByRole('button', { name: 'Preview changes' }).isDisabled(), 'Preview stays disabled');
    await app.shotTo('edit-desktop-nokey');
  });
  await app.assertNoErrors();
  await app.close();
}

await browser.close();
await server.stop();
checks.summary();
