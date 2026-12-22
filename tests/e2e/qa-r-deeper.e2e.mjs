/**
 * Research journey, part 6: "Go deeper" on a finished document. The follow-up's new sections
 * are appended, its sources are merged into the document's list (a source both runs found
 * keeps its number, new ones are numbered after the last), every citation in the new
 * sections still points at the source the writer meant (prose and block JSON alike), a
 * version snapshot is taken first and the document shows it.
 *
 * "Bring up to date": the document is rewritten, what is kept keeps its citations, and the
 * version before is kept too.
 *
 *   node tests/e2e/qa-r-deeper.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { lastUserText, messageResponse, topicOf } from '../mocks/anthropic.ts';
import { callsOf, chunkIndex, getServer, jobIdOf, openQa, qaHandler, sleep, startFromComposer, waitJob, withMarks } from './qa-r-lib.mjs';

const checks = new Checks('qa-r go deeper');
const server = await getServer();
const browser = await launch();

const GROUP = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\](?![([:])/g;
const expand = (g) =>
  g.split(/\s*,\s*/).flatMap((part) => {
    const [a, b] = part.split(/\s*[–-]\s*/).map(Number);
    return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
  });
/** Citation groups in reading order, each as a sorted list of URLs. */
const citedUrls = (markdown, sources) => {
  const byN = new Map(sources.map((s) => [s.n, s.url]));
  return [...markdown.matchAll(GROUP)].map((m) => expand(m[1]).map((n) => byN.get(n) ?? `missing #${n}`).sort());
};

/** "[n] Title — site — url — published …" lines of the writer's <sources> block. */
function promptSources(req) {
  const block = lastUserText(req).match(/<sources>([\s\S]*?)<\/sources>/)?.[1] ?? '';
  return [...block.matchAll(/^\[(\d+)\] .*? — (https?:\/\/\S+)/gm)].map((m) => ({ n: Number(m[1]), url: m[2] }));
}

/**
 * The research scenario for a follow-up: the first follow-up agent finds the original
 * topic's sources again (so both runs share some), and the follow-up writer cites one
 * shared source and two new ones, in prose and inside a stats block.
 */
function deeperHandler({ original, question, holdWriter = false }) {
  const asTopic = question.replace(/[.?!]+$/, ''); // topicOf() drops the question mark
  const respond = {};
  const handler = qaHandler({ respond });
  let followUpResearch = 0;
  const plan = { originalUrls: new Set() };
  respond.research = async (req) => {
    if (topicOf(req) !== asTopic) return undefined;
    if (++followUpResearch !== 1) return undefined;
    const body = JSON.parse(JSON.stringify(req.body).split(question).join(original));
    return handler.base({ ...req, body });
  };
  respond.write = async (req) => {
    if (topicOf(req) !== asTopic) return undefined;
    const list = promptSources(req);
    const shared = list.find((s) => plan.originalUrls.has(s.url));
    const fresh = list.filter((s) => !plan.originalUrls.has(s.url));
    plan.writer = { shared, fresh: fresh.slice(0, 2), list };
    if (!shared || fresh.length < 2) return undefined;
    const [a, b] = [fresh[0].n, fresh[1].n];
    const o = shared.n;
    const fence = '```';
    const text = [
      '## How heat pumps cope in deep cold',
      '',
      `Cold-climate models keep heating down to about minus 25 °C, though output falls by roughly a third at minus 20 °C [${a}]. Installers now size systems for the coldest week rather than the average one [${b}, ${o}].`,
      '',
      `${fence}stats`,
      JSON.stringify({ items: [{ label: 'Output at −20 °C', value: '68%', note: `Of rated output [${a}]` }, { label: 'Backup heat', value: '10–15%', note: `Of annual heat [${b}]` }] }),
      fence,
      '',
      '## What it means for running costs',
      '',
      `The earlier finding still holds: costs fell by about 40% since 2023 [${o}]. In deep cold, backup heating adds 10 to 15% to annual bills [${b}].`,
    ].join('\n');
    plan.writer.text = text;
    const res = messageResponse(req, { model: req.body?.model, blocks: [{ thinking: 'Building on the existing document.' }, { text }] });
    if (!holdWriter) return res;
    const t = chunkIndex(res, '"text_delta"');
    return withMarks(res, { [t]: 'slow-30', [t + 4]: 'hold-deeper' });
  };
  handler.plan = plan;
  return handler;
}

const ORIGINAL = 'Heat pumps in cold climates';
const QUESTION = 'How do heat pumps cope at minus 20 degrees?';

/** A normal run first: the document to go deeper on. */
async function firstDocument(app, handler, topic = ORIGINAL) {
  await app.go('/new');
  const id = await startFromComposer(app, topic);
  const job = await waitJob(app, id, ['done'], 60_000);
  const doc = await app.db((docId) => window.__urnd.db.docs.get(docId), job.docId);
  for (const s of doc.sources) handler.plan.originalUrls.add(s.url);
  return doc;
}

await checks.step('go deeper: sections appended, sources merged and renumbered, citations intact, version kept (desktop, dark)', async () => {
  const handler = deeperHandler({ original: ORIGINAL, question: QUESTION, holdWriter: true });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler });
  const { page } = app;
  const before = await firstDocument(app, handler);
  const k = before.sources.length;
  expect(k >= 3, `first document has ${k} sources`);

  // Doc page → Go deeper.
  await app.go(`/doc/${before.id}`);
  await page.locator('.urnd-prose').first().waitFor();
  await page.getByRole('button', { name: 'Go deeper' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Go deeper' });
  await sheet.waitFor();
  await sleep(350);
  const start = sheet.getByRole('button', { name: 'Start research' });
  expect(await start.isDisabled(), 'Start research is enabled with no question');
  expect(await sheet.getByRole('textbox', { name: 'What should the team look into?' }).evaluate((el) => el === document.activeElement), 'question box not focused');
  await sheet.getByRole('textbox', { name: 'What should the team look into?' }).fill(QUESTION);
  await app.snap('deeper-sheet-desktop-dark');
  await start.click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const id = jobIdOf(page);

  // Live: the hero says it is going deeper, the draft panel says it writes new sections.
  await app.reached('deeper', 40_000);
  await page.getByText('Follow-up', { exact: true }).first().waitFor();
  await page.getByText('Writing the new sections').first().waitFor();
  const heroStatus = page.locator('section[aria-labelledby="mission-title"] [data-detail]');
  await heroStatus.filter({ hasText: /^Writing the new sections/ }).waitFor({ timeout: 5000 });
  await sleep(300);
  await app.snap('deeper-mission-writing-desktop-dark');

  // What the planner and the writer were told.
  const plan = callsOf(app.api, 'plan').at(-1);
  const pu = lastUserText(plan);
  expect(pu.includes('<existing_document>') && pu.includes(`Title: ${before.title}`), 'planner was not shown the document');
  expect(!/\[\d+\]/.test(pu.split('<existing_document>')[1].split('</existing_document>')[0]), 'planner saw citation numbers from the document');
  const write = callsOf(app.api, 'write').at(-1);
  const wu = lastUserText(write);
  expect(wu.includes('Full text (citation numbers removed') && wu.includes('Write just the new sections'), 'writer was not told to append');
  expect(handler.plan.writer?.shared && handler.plan.writer.fresh.length === 2, `writer sources: ${JSON.stringify(handler.plan.writer?.list)}`);

  await app.releaseStream('deeper');
  const job = await waitJob(app, id, ['done'], 60_000);
  await page.getByRole('heading', { name: 'New sections added' }).waitFor();
  await sleep(500);
  await app.snap('deeper-mission-done-desktop-dark', { full: true });
  expect(job.docId === before.id, 'follow-up filed a separate document');

  // The document: old text untouched, new sections at the end.
  const after = await app.db((docId) => window.__urnd.db.docs.get(docId), before.id);
  const head = before.content.trimEnd();
  expect(after.content.startsWith(head), 'the original text changed');
  const appended = after.content.slice(head.length);
  expect(/^\n\n## How heat pumps cope in deep cold/.test(appended), `appended text starts: ${JSON.stringify(appended.slice(0, 60))}`);
  expect(appended.includes('## What it means for running costs'), 'second new section missing');
  expect((await app.db((docId) => window.__urnd.db.docs.count(), null)) === 1, 'a second document was created');

  // Sources: the first k keep their numbers and URLs; exactly the two new cited ones follow.
  for (let i = 0; i < k; i++) {
    expect(after.sources[i].n === before.sources[i].n && after.sources[i].url === before.sources[i].url, `source ${i + 1} changed`);
  }
  const added = after.sources.slice(k);
  const { shared, fresh } = handler.plan.writer;
  expect(added.length === 2, `added ${added.length} sources: ${added.map((s) => s.url)}`);
  expect(added.map((s) => s.n).join() === `${k + 1},${k + 2}`, `new numbers ${added.map((s) => s.n)}`);
  expect(added.map((s) => s.url).join() === fresh.map((s) => s.url).join(), 'new sources are not the ones the follow-up cited');
  expect(added.every((s) => s.cited), 'a new source is not marked cited');
  for (let i = 0; i < k; i++) {
    const want = before.sources[i].cited || before.sources[i].url === shared.url;
    expect(!!after.sources[i].cited === !!want, `source ${i + 1} cited=${after.sources[i].cited}, expected ${want}`);
  }
  const sharedN = after.sources.find((s) => s.url === shared.url)?.n;
  expect(sharedN && sharedN <= k, `the shared source got number ${sharedN}, not its original one`);
  expect(new Set(after.sources.map((s) => s.url)).size === after.sources.length, 'duplicate URLs in the merged list');

  // Every citation group in the new sections points at the same URLs the writer cited.
  const want = citedUrls(handler.plan.writer.text, handler.plan.writer.list);
  const got = citedUrls(appended, after.sources);
  expect(want.length === 6 && JSON.stringify(want) === JSON.stringify(got), `citations moved:\n  wanted ${JSON.stringify(want)}\n  got    ${JSON.stringify(got)}`);
  expect(appended.includes(`Of rated output [${k + 1}]`), 'citation inside the stats block was not renumbered');
  expect(appended.includes(`[${[k + 2, sharedN].sort((x, y) => x - y).join(', ')}]`), 'mixed group not renumbered');
  expect(after.meta?.followUpJobIds?.includes(id), 'job not recorded in meta.followUpJobIds');
  expect(after.meta?.usage?.costUsd > (before.meta?.usage?.costUsd ?? 0), 'document usage not increased');

  // The version snapshot holds the old text.
  const versions = await app.db((docId) => window.__urnd.db.versions.where('docId').equals(docId).toArray(), before.id);
  expect(versions.length === 1, `${versions.length} versions`);
  expect(versions[0].reason === `Before follow-up research: ${QUESTION}`, `version reason "${versions[0].reason}"`);
  expect(versions[0].content === before.content && versions[0].sources.length === k, 'snapshot is not the old document');

  // The document page shows it all.
  await page.getByRole('button', { name: 'Open document' }).first().click();
  await page.waitForURL(new RegExp(`#/doc/${before.id}`));
  const newHeading = page.getByRole('heading', { name: 'How heat pumps cope in deep cold' });
  await newHeading.waitFor();
  const cite = page.getByRole('button', { name: `Source ${k + 1}: ${added[0].title}` });
  expect((await cite.count()) >= 1, `no citation pill for the new source ${k + 1}`);
  await newHeading.scrollIntoViewIfNeeded();
  await sleep(400);
  await app.snap('deeper-doc-new-sections-desktop-dark');
  const versionsBtn = page.getByRole('button', { name: '1 version' });
  await versionsBtn.scrollIntoViewIfNeeded();
  await versionsBtn.click();
  const vSheet = page.getByRole('dialog');
  await vSheet.getByText(`Before follow-up research: ${QUESTION}`).waitFor();
  await sleep(350);
  await app.snap('deeper-versions-desktop-dark');
  await page.keyboard.press('Escape');
  await vSheet.waitFor({ state: 'detached' });
  app.assertNoErrors();
  await app.close();
});

await checks.step('go deeper from the phone: Customise opens the composer in follow-up mode (phone, light)', async () => {
  const handler = deeperHandler({ original: ORIGINAL, question: QUESTION });
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const before = await firstDocument(app, handler);
  await app.go(`/doc/${before.id}`);
  await page.locator('.urnd-prose').first().waitFor();
  // The footer invitation.
  const footerBtn = page.getByRole('button', { name: 'Go deeper' }).last();
  await footerBtn.scrollIntoViewIfNeeded();
  await footerBtn.click();
  const sheet = page.getByRole('dialog', { name: 'Go deeper' });
  await sheet.waitFor();
  await sleep(400);
  await app.snap('deeper-sheet-phone-light');
  await sheet.getByRole('textbox', { name: 'What should the team look into?' }).fill(QUESTION);
  await sheet.getByRole('button', { name: 'Customise' }).click();
  await page.waitForURL(/#\/new/);
  await page.locator('#research-topic').waitFor();
  expect((await page.locator('#research-topic').inputValue()) === QUESTION, 'composer lost the follow-up question');
  const banner = page.getByText('Going deeper on', { exact: true }).locator('..').locator('..');
  await banner.waitFor();
  expect((await banner.textContent()).includes(before.title), `deepen banner: ${await banner.textContent()}`);
  await sleep(300);
  await app.snap('deeper-composer-phone-light', { full: true });
  await page.getByRole('button', { name: 'Go deeper', exact: true }).last().click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const job = await waitJob(app, jobIdOf(page), ['done'], 60_000);
  expect(job.kind === 'deepen' && job.docId === before.id, `kind ${job.kind}, doc ${job.docId}`);
  const after = await app.db((docId) => window.__urnd.db.docs.get(docId), before.id);
  expect(after.content.includes('## How heat pumps cope in deep cold'), 'new sections missing');
  await page.getByRole('heading', { name: 'New sections added' }).waitFor();
  await sleep(500);
  await app.snap('deeper-mission-done-phone-light', { full: true });
  app.assertNoErrors();
  await app.close();
});

await checks.step('go deeper when the document is deleted mid-run: saved as its own document (desktop, light)', async () => {
  const handler = deeperHandler({ original: ORIGINAL, question: QUESTION, holdWriter: true });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'light', handler });
  const { page } = app;
  const before = await firstDocument(app, handler);
  await app.go(`/doc/${before.id}`);
  await page.locator('.urnd-prose').first().waitFor();
  await page.getByRole('button', { name: 'Go deeper' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Go deeper' });
  await sheet.getByRole('textbox', { name: 'What should the team look into?' }).fill(QUESTION);
  await sheet.getByRole('textbox', { name: 'What should the team look into?' }).press('Control+Enter');
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const id = jobIdOf(page);
  await app.reached('deeper', 40_000);
  await app.db((docId) => window.__urnd.db.docs.update(docId, { deletedAt: Date.now() }), before.id);
  await app.releaseStream('deeper');
  const job = await waitJob(app, id, ['done'], 60_000);
  expect(job.docId && job.docId !== before.id, 'follow-up still pointed at the deleted document');
  const saved = await app.db((docId) => window.__urnd.db.docs.get(docId), job.docId);
  expect(saved && !saved.deletedAt && saved.content.includes('## How heat pumps cope in deep cold'), 'follow-up text not saved as its own document');
  expect(job.log.some((l) => /has been deleted, so the new sections were saved as a separate document/.test(l.message)), 'no log note about the deleted document');
  const trashed = await app.db((docId) => window.__urnd.db.docs.get(docId), before.id);
  expect(trashed.content === before.content, 'the trashed document was changed');
  await sleep(500);
  await app.snap('deeper-deleted-doc-desktop-light', { full: true });
  app.assertNoErrors();
  await app.close();
});

/* ───────────── Bring up to date ───────────── */

/** The writer keeps the document's text, changes its first paragraph and says at the top what changed. */
function updateHandler({ holdWriter = false } = {}) {
  const respond = {};
  const handler = qaHandler({ respond });
  const plan = { originalUrls: new Set() };
  // Five months on, the search finds other pages.
  respond.research = async (req) => {
    if (!lastUserText(req).includes('<update>')) return undefined;
    return handler.base({ ...req, body: JSON.parse(JSON.stringify(req.body).split(ORIGINAL).join('Heat pump prices this winter')) });
  };
  respond.write = async (req) => {
    const prompt = lastUserText(req);
    if (!prompt.includes('This is an update.')) return undefined;
    const old = prompt.split('Full text, with its citation numbers (they are in <sources>):\n')[1]?.split('\n</existing_document>')[0] ?? '';
    const list = promptSources(req);
    const fresh = list.find((s) => !plan.originalUrls.has(s.url));
    const text = `## What has changed since then\n\n- Prices fell again, to about £2,850 for a typical home [${fresh.n}].\n\n${old}`;
    plan.writer = { old, list, fresh, text };
    const res = messageResponse(req, { model: req.body?.model, blocks: [{ thinking: 'Checking each figure.' }, { text }] });
    if (!holdWriter) return res;
    const t = chunkIndex(res, '"text_delta"');
    return withMarks(res, { [t + 1]: 'hold-update' });
  };
  handler.plan = plan;
  return handler;
}

/** Research from five months ago. */
const makeOld = (app, id) => app.db((docId) => window.__urnd.db.docs.update(docId, { createdAt: Date.now() - 152 * 86_400_000, 'meta.generatedAt': Date.now() - 152 * 86_400_000 }), id);

await checks.step('bring up to date: an old document is rewritten, keeps its citations and its old version (desktop, dark)', async () => {
  const handler = updateHandler({ holdWriter: true });
  const app = await openQa(browser, server.url, { device: 'desktop', theme: 'dark', handler });
  const { page } = app;
  const before = await firstDocument(app, handler);
  await makeOld(app, before.id);

  await app.go(`/doc/${before.id}`);
  await page.locator('.urnd-prose').first().waitFor();
  const note = page.getByRole('button', { name: '5 months old: bring up to date' });
  await note.waitFor();
  await sleep(300);
  await app.snap('update-age-desktop-dark');
  await note.click();
  const sheet = page.getByRole('dialog', { name: 'Bring up to date' });
  await sheet.getByText(/^Last researched on /).waitFor();
  await sleep(350);
  await app.snap('update-sheet-desktop-dark');
  await sheet.getByRole('button', { name: 'Bring up to date' }).click(); // nothing has to be typed
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const id = jobIdOf(page);
  await app.reached('update', 40_000);
  await page.getByText('Update', { exact: true }).first().waitFor();
  await page.getByRole('heading', { name: before.title }).first().waitFor();
  await page.getByText('Updating the document').first().waitFor();
  await app.snap('update-mission-desktop-dark');

  // The document says so while it runs, and still shows what it said.
  await app.go(`/doc/${before.id}`);
  await page.getByText('Bringing this document up to date').waitFor();
  expect((await page.getByRole('button', { name: 'bring up to date' }).count()) === 0, 'offers an update while one is running');
  await sleep(300);
  await app.snap('update-banner-desktop-dark');
  await app.releaseStream('update');
  const job = await waitJob(app, id, ['done'], 60_000);
  expect(job.docId === before.id, 'the update filed a separate document');

  // The open page changes by itself.
  await page.getByRole('heading', { name: 'What has changed since then' }).waitFor();
  expect((await page.getByText('Bringing this document up to date').count()) === 0, 'the banner stayed');
  expect((await note.count()) === 0, 'still called old after the update');
  await page.getByText(/^· updated just now$/).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);
  await app.snap('update-doc-desktop-dark');

  const after = await app.db((docId) => window.__urnd.db.docs.get(docId), before.id);
  const { fresh, old, list } = handler.plan.writer;
  // What was kept cites the same pages with the same numbers; the new page comes after them.
  expect(after.content.endsWith(before.content.trim() + '\n'), 'the text that was kept is not what it was');
  expect(JSON.stringify(citedUrls(old, list)) === JSON.stringify(citedUrls(before.content, before.sources)), 'the writer saw other citations than the document has');
  const added = after.sources.find((s) => s.url === fresh.url);
  expect(added.cited && added.n > Math.max(...before.sources.map((s) => s.n)), `new source: ${JSON.stringify(added)}`);
  const versions = await app.db((docId) => window.__urnd.db.versions.where('docId').equals(docId).toArray(), before.id);
  expect(versions.length === 1 && versions[0].content === before.content, 'the old version was not kept');
  await app.go(`/job/${id}`);
  await page.getByRole('heading', { name: 'Brought up to date' }).waitFor();
  await sleep(500);
  await app.snap('update-done-desktop-dark');
  app.assertNoErrors();
  await app.close();
});

await checks.step('bring up to date from the phone: the menu, Customise and the composer (phone, light)', async () => {
  const handler = updateHandler();
  const app = await openQa(browser, server.url, { device: 'phone', theme: 'light', handler });
  const { page } = app;
  const before = await firstDocument(app, handler);
  await makeOld(app, before.id);
  await app.go(`/doc/${before.id}`);
  await page.locator('.urnd-prose').first().waitFor();
  await sleep(300);
  await app.snap('update-age-phone-light');
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Bring up to date' }).click();
  const sheet = page.getByRole('dialog', { name: 'Bring up to date' });
  await sheet.getByRole('textbox', { name: 'Anything to look at in particular?' }).fill('Prices');
  await sleep(400);
  await app.snap('update-sheet-phone-light');
  await sheet.getByRole('button', { name: 'Customise' }).click();
  await page.waitForURL(/#\/new/);
  await page.getByRole('heading', { name: 'Bring it up to date' }).waitFor();
  expect((await page.locator('#research-topic').count()) === 0, 'an update asks for a topic');
  expect((await page.locator('#research-instructions').inputValue()) === 'Prices', 'the focus was lost');
  expect((await page.getByRole('switch', { name: 'Search the web' }).count()) === 0, 'web search can be turned off for an update');
  await sleep(300);
  await app.snap('update-composer-phone-light', { full: true });
  await page.getByRole('button', { name: 'Bring up to date', exact: true }).last().click();
  await page.waitForURL(/#\/job\//, { timeout: 20_000 });
  const job = await waitJob(app, jobIdOf(page), ['done'], 60_000);
  expect(job.request.append?.mode === 'update' && job.docId === before.id, `append ${JSON.stringify(job.request.append)}, doc ${job.docId}`);
  await page.getByRole('heading', { name: 'Brought up to date' }).waitFor();
  await sleep(500);
  await app.snap('update-done-phone-light', { full: true });
  app.assertNoErrors();
  await app.close();
});

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
