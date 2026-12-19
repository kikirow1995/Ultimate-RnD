/**
 * Library QA: the AI organiser. 32 loose documents (varied topics) plus a few folders; a mocked
 * structured plan that reuses existing folders, proposes an empty folder and a duplicate name.
 * The review screen, unticking changes, applying only some, the exact database afterwards,
 * Undo back to exactly the start, summaries not saved before the plan is applied, the request
 * sending summaries (not whole documents), one-folder scope, and friendly 529 / malformed-plan
 * errors.
 *
 *   node tests/e2e/qa-l-organise.e2e.mjs
 */
import { apiErrors, researchScenario } from '../mocks/anthropic.ts';
import { Checks, expect, launch } from './harness.mjs';
import { clearDb, devServer, openLab, putDocs, putFolders, sleep, waitToast, clickToastAction } from './qa-l-lib.mjs';

const checks = new Checks('qa-l-organise');
const server = await devServer();
const browser = await launch();

const TOPICS = {
  energy: ['Solar panel costs 2026', 'Home battery storage', 'Heat pump basics', 'Wind turbines at home', 'Solar inverter guide', 'EV charging at home'],
  health: ['Sleep and memory', 'Running for beginners', 'Vitamin D and winter', 'Meditation evidence'],
  travel: ['Lisbon weekend', 'Japan rail pass', 'Iceland ring road', 'Packing list'],
  finance: ['Pension options', 'ISA allowance 2026', 'Mortgage overpayment', 'Budget template'],
  misc: ['Sourdough starter', 'Weeknight curries', 'Fermenting kimchi', 'Rust vs Go', 'Local-first apps', 'Postgres tuning', 'Mechanical keyboards', 'Learning Spanish', 'Chess openings'],
};
const MARKER = 'BODY-MARKER-QX9';
const FOLDERS = [
  { id: 'fT', name: 'Travel', parentId: 'root', color: 'cyan', emoji: '✈️' },
  { id: 'fF', name: 'Finance', parentId: 'root', color: 'green', emoji: '💰' },
  { id: 'fO', name: 'Old stuff', parentId: 'root', color: 'slate' },
];
function library() {
  const docs = [];
  let i = 0;
  for (const [topic, titles] of Object.entries(TOPICS))
    for (const title of titles) docs.push({ id: `d${++i}`, title, summary: `A ${topic} note about ${title.toLowerCase()}.`, tags: [topic], content: `## ${title}\n\n${'Plenty of words here. '.repeat(120)}${MARKER}\n` });
  // No summaries: the organiser has to ask Claude what these are about.
  docs.push({ id: 'u1', title: 'Untitled note', kind: 'note', content: 'Notes on proving bread dough overnight in the fridge, with timings and flour ratios.' });
  docs.push({ id: 'u2', title: 'Untitled note', kind: 'note', content: 'Ideas for a small garden pond with native plants, a pump and a shallow beach for frogs.' });
  docs.push({ id: 'u3', title: 'Misc thoughts', content: 'Thinking about how to plan the quarter: goals, a weekly review and fewer meetings overall.' });
  docs.push({ id: 'old1', title: 'Old trip notes', folderId: 'fT', summary: 'A trip from years ago.' });
  docs.push({ id: 'old3', title: 'Old hotel bookings', folderId: 'fT', summary: 'Hotels from an old trip.' });
  docs.push({ id: 'old2', title: 'Ancient memo', folderId: 'fO', summary: 'An old memo.' });
  return docs;
}

const promptOf = (req) => {
  const c = req.body?.messages?.[0]?.content;
  return typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n');
};
const props = (schema) => Object.keys(schema?.properties ?? {});
const isPlan = (req) => props(req.body?.output_config?.format?.schema).includes('moveDocs');

/** The plan Claude "proposes", written against the aliases in the prompt. */
function planFor(req) {
  const text = promptOf(req);
  const doc = new Map([...text.matchAll(/^(D\d+) \| "?([^"|]+?)"? \|/gm)].map((m) => [m[2].trim(), m[1]]));
  const folder = new Map([...text.matchAll(/^(F\d+) \| ([^|]+?) \|/gm)].map((m) => [m[2].trim(), m[1]]));
  const moves = [];
  const put = (titles, to) => titles.forEach((t) => doc.has(t) && moves.push({ doc: doc.get(t), folder: to }));
  put(['Home battery storage', 'Heat pump basics', 'Wind turbines at home', 'EV charging at home'], 'N1');
  put(['Solar panel costs 2026', 'Solar inverter guide'], 'N3');
  put(TOPICS.health, 'N2');
  put(TOPICS.travel, 'N5');
  put(TOPICS.finance, folder.get('Finance') ?? 'root');
  return {
    summary: 'Grouped your loose documents by topic and reused your Travel and Finance folders.',
    newFolders: [
      { key: 'N1', name: 'Energy', emoji: '⚡', color: 'amber', parent: 'root' },
      { key: 'N2', name: 'Health', emoji: '🩺', color: 'green', parent: 'root' },
      { key: 'N3', name: 'Solar', emoji: '☀️', color: 'orange', parent: 'N1' },
      { key: 'N4', name: 'Empty idea', emoji: '💡', color: 'blue', parent: 'root' },
      { key: 'N5', name: 'travel', emoji: '🧳', color: 'teal', parent: 'root' },
    ],
    renameFolders: folder.has('Old stuff') ? [{ folder: folder.get('Old stuff'), name: 'Archive', emoji: '🗄️' }] : [],
    moveFolders: [],
    moveDocs: moves,
    removeFolders: [],
  };
}

function metadataFor(req) {
  const refs = [...new Set(promptOf(req).match(/\bD\d+\b/g) ?? [])];
  return { docs: refs.map((ref) => ({ ref, title: `Kitchen and garden ${ref}`, emoji: '🧾', subtitle: `Subtitle ${ref}`, summary: `What ${ref} is about.`, tags: ['qa-enriched'], takeaways: [] })) };
}

const snapshot = (app) =>
  app.db(async (db) => ({
    folders: (await db.folders.toArray()).map((f) => [f.id, f.name, f.parentId, f.emoji ?? null, f.color ?? null, f.deletedAt ?? null]).sort(),
    docs: (await db.docs.toArray()).map((d) => [d.id, d.folderId, d.title, (d.tags ?? []).join(','), d.summary ?? null, d.subtitle ?? null, d.emoji ?? null]).sort(),
  }));

async function openOrganizer(page) {
  await page.getByRole('button', { name: 'Organise', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /Organise with AI/ });
  await dialog.waitFor();
  return dialog;
}

/* ───────────── Whole library: review, pick, apply, undo ───────────── */
{
  const app = await openLab(browser, server.url, {
    device: 'desktop',
    theme: 'dark',
    seed: false,
    scenario: { structured: (req, schema) => (props(schema).includes('moveDocs') ? planFor(req) : props(schema).includes('docs') ? metadataFor(req) : {}) },
  });
  const { page } = app;
  await clearDb(app);
  await putFolders(app, FOLDERS);
  await putDocs(app, library());
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
  const before = await snapshot(app);
  const dialog = await openOrganizer(page);

  await checks.step('desktop: setup → working → review with Claude’s summary, stats and the tree', async () => {
    await app.shotTo('organise-setup-desktop-dark');
    await dialog.getByRole('button', { name: 'Suggest a structure' }).click();
    await page.getByRole('dialog', { name: 'Review the plan' }).waitFor({ timeout: 20_000 });
    const review = page.getByRole('dialog', { name: 'Review the plan' });
    await review.getByText(/Grouped your loose documents/).waitFor();
    await sleep(400);
    await app.shotTo('organise-review-desktop-dark');
    const text = await review.innerText();
    expect(!/Empty idea/.test(text), 'an empty proposed folder is offered');
    expect((text.match(/\btravel\b/gi) ?? []).length >= 1 && !/New\s*travel/i.test(text), 'duplicate travel folder offered');
  });

  await checks.step('desktop: nothing is saved before the plan is applied', async () => {
    const u = await app.db((db) => db.docs.get('u1'));
    expect(!u.summary && u.title === 'Untitled note', `u1 was changed before applying: ${JSON.stringify([u.title, u.summary])}`);
    const reqs = app.api.requests.filter(isPlan);
    expect(reqs.length === 1, `plan requests: ${reqs.length}`);
    const prompt = promptOf(reqs[0]);
    expect(prompt.includes('about: A health note about sleep and memory.'), 'summaries missing from the request');
    expect(!prompt.includes(MARKER), 'whole document bodies were sent');
    expect(prompt.includes('What D'), 'fresh summaries not used in the listing');
  });

  await checks.step('desktop: untick a document and a new folder, then apply only the rest', async () => {
    const review = page.getByRole('dialog', { name: 'Review the plan' });
    await review.getByRole('radio', { name: 'Pick changes' }).click();
    await review.getByRole('checkbox', { name: /Heat pump basics/ }).click();
    await review.getByRole('checkbox', { name: /^Health/ }).click();
    expect((await review.getByRole('checkbox', { name: /Sleep and memory/ }).getAttribute('aria-checked')) === 'false', 'health doc still ticked');
    expect(await review.getByRole('checkbox', { name: /Sleep and memory/ }).isDisabled(), 'health doc not held back');
    await sleep(300);
    await app.shotTo('organise-pick-desktop-dark');
    await review.getByRole('button', { name: 'Apply changes' }).click();
    await waitToast(page, /Organised your Library/);
    const s = await snapshot(app);
    const folders = await app.db((db) => db.folders.toArray());
    const by = (n) => folders.filter((f) => f.name.toLowerCase() === n.toLowerCase());
    expect(by('Energy').length === 1 && by('Energy')[0].parentId === 'root' && by('Energy')[0].color === 'amber', 'Energy');
    expect(by('Solar').length === 1 && by('Solar')[0].parentId === by('Energy')[0].id, 'Solar inside Energy');
    expect(!by('Health').length && !by('Empty idea').length, 'skipped or empty folder created');
    expect(by('Travel').length === 1 && by('Travel')[0].id === 'fT', 'Travel duplicated');
    expect(by('Archive').length === 1 && by('Archive')[0].id === 'fO' && by('Archive')[0].emoji === '🗄️', 'rename');
    const docs = new Map((await app.db((db) => db.docs.toArray())).map((d) => [d.title, d]));
    expect(docs.get('Heat pump basics').folderId === 'root', 'unticked doc moved');
    expect(docs.get('Sleep and memory').folderId === 'root', 'doc for a skipped folder moved');
    expect(docs.get('Home battery storage').folderId === by('Energy')[0].id, 'energy doc');
    expect(docs.get('Solar inverter guide').folderId === by('Solar')[0].id, 'solar doc');
    expect(docs.get('Lisbon weekend').folderId === 'fT' && docs.get('Pension options').folderId === 'fF', 'reused folders');
    expect(s.docs.length === before.docs.length, 'documents lost');
    const u1 = await app.db((db) => db.docs.get('u1'));
    expect(u1.summary && u1.tags.includes('qa-enriched'), 'summaries Claude wrote were not kept');
  });

  await checks.step('desktop: Undo restores folders, parents, titles, tags and summaries exactly', async () => {
    await clickToastAction(page, /Organised your Library/);
    await sleep(800);
    const after = await snapshot(app);
    expect(JSON.stringify(after.folders) === JSON.stringify(before.folders), `folders differ:\n${JSON.stringify(after.folders)}\n${JSON.stringify(before.folders)}`);
    const diff = after.docs.filter((d, i) => JSON.stringify(d) !== JSON.stringify(before.docs[i]));
    expect(!diff.length, `documents differ: ${JSON.stringify(diff.slice(0, 3))}`);
  });

  await checks.step('desktop: one folder scope sends only that folder', async () => {
    await page.locator('main [data-grid-item][href*="/library/fT"]').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Organise with AI' }).click();
    const d = page.getByRole('dialog', { name: /Organise with AI/ });
    await d.getByRole('button', { name: 'Suggest a structure' }).click();
    await page.getByRole('dialog', { name: 'Review the plan' }).waitFor({ timeout: 20_000 });
    const prompt = promptOf(app.api.requests.filter(isPlan).at(-1));
    expect(prompt.includes('Old trip notes') && !prompt.includes('Solar panel costs'), 'folder scope listing is wrong');
    await page.keyboard.press('Escape');
  });

  await checks.step('desktop: no console errors', async () => app.assertNoErrors());
  await app.close();
}

/* ───────────── Errors: overloaded and a malformed plan ───────────── */
for (const [name, respond] of [
  ['overloaded', () => apiErrors.overloaded(0)],
  ['malformed', null],
]) {
  const base = researchScenario({ structured: (req, schema) => (props(schema).includes('moveDocs') ? { summary: 42, newFolders: 'nope', moveDocs: [{ doc: 7 }] } : metadataFor(req)) });
  const handler = async (req) => (respond && isPlan(req) ? respond(req) : base(req));
  const app = await openLab(browser, server.url, { device: 'phone', theme: 'light', seed: false, handler, allowErrors: [/organiser failed/, /status of 529/, /Failed to load resource/] });
  const { page } = app;
  await clearDb(app);
  await putFolders(app, FOLDERS);
  await putDocs(app, library().slice(0, 12));
  await app.go('/library');
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();

  await checks.step(`phone: a ${name} answer shows a friendly problem and nothing changes`, async () => {
    const before = await snapshot(app);
    await page.getByRole('button', { name: 'Organise with AI' }).click();
    const dialog = page.getByRole('dialog', { name: /Organise with AI/ });
    await dialog.getByRole('button', { name: 'Suggest a structure' }).click();
    const problem = dialog.getByText(/busy|overloaded|try again|couldn|didn|unexpected|went wrong/i).first();
    await problem.waitFor({ timeout: 60_000 });
    await sleep(300);
    await app.shotTo(`organise-error-${name}-phone-light`);
    const text = await dialog.innerText();
    expect(!/undefined|null|\[object|ZodError|stack/i.test(text), `raw error shown: ${text.slice(0, 300)}`);
    expect(JSON.stringify(await snapshot(app)) === JSON.stringify(before), 'the library changed');
  });
  await app.close();
}

await browser.close();
await server.stop();
process.exit(checks.summary() ? 0 : 1);
