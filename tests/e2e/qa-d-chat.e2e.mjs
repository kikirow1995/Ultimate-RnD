/**
 * Document journey, parts 4 and 5: Ask (chat) and Notes. Suggested questions, an answer
 * with compact citations, the thinking indicator, Stop mid-answer (the response is held),
 * Retry after an error, the web-search toggle, Copy, Save to notes and Clear. Checks what is
 * sent: the document in the (cached) system prompt, earlier turns replayed as they were,
 * user turns plain text. Notes autosave, preview and survive a reload.
 *
 *   node tests/e2e/qa-d-chat.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { apiErrors, hasTool, lastUserText, messageResponse, researchScenario } from '../mocks/anthropic.ts';
import { deferred, devServer, docIdByTitle, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-chat');
const server = await devServer();
const browser = await launch();
const SAMPLE = 'How compound interest builds wealth';
const SUGGESTED = ['Why does time matter more than rate?', 'How accurate is the rule of 72?', 'Does monthly compounding help much?', 'How does debt compound against me?'];

/**
 * What the next chat request gets: 'answer' (default), 'hold' (never answered: for Stop),
 * 'overloaded' (every try fails), or a function.
 */
let plan = [];
const chatRequests = [];
const answerFor = (req) => {
  const q = lastUserText(req);
  if (hasTool(req, 'web_search'))
    return messageResponse(req, {
      model: req.body?.model,
      blocks: [
        { thinking: 'The document stops in 2026; a quick search for current savings rates.' },
        { search: { query: 'current savings account interest rates', results: [{ url: 'https://rates.example.org/savings', title: 'Savings rates today', pageAge: '2 days ago' }] } },
        { text: 'Easy-access accounts currently pay about 4%', citations: [{ url: 'https://rates.example.org/savings', title: 'Savings rates today', citedText: 'pay about 4%' }] },
        { text: ', so the document’s 7% example is closer to long-run stock returns [1].' },
      ],
    });
  return messageResponse(req, {
    model: req.body?.model,
    blocks: [
      { thinking: `Answering “${q}” from the document's sections.` },
      { text: `Time matters most: each year adds interest on all earlier interest, so the curve steepens [1]. The rule of 72 gives a quick estimate [2, 3].` },
    ],
  });
};

const handler = researchScenario({
  structured: (req, schema) => (schema?.properties?.questions ? { questions: SUGGESTED } : {}),
  respond: {
    chat: async (req) => {
      chatRequests.push(req);
      const next = plan.shift() ?? 'answer';
      if (next === 'hold') return new Promise(() => {});
      if (next === 'overloaded') return apiErrors.overloaded(5);
      if (typeof next === 'function') return next(req);
      return answerFor(req);
    },
  },
});

const panel = (page) => page.locator('#doc-ask-input').locator('xpath=ancestor::*[contains(@class,"flex h-full")][1]');

try {
  // The 529s are the mocked "overloaded" answers this check asks for.
  const app = await openSeeded(browser, server.url, { device: 'desktop', theme: 'dark', handler, allowErrors: [/status of 529/] });
  const { page } = app;
  await app.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url });
  const id = await docIdByTitle(page, SAMPLE);
  const thread = () => page.evaluate((id) => window.__urnd.db.chats?.where?.('docId').equals(id).first?.(), id).catch(() => null);

  await checks.step('desktop: Ask opens with Claude’s suggested questions (asked once, then cached)', async () => {
    await openDoc(app, id);
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    const first = page.getByRole('button', { name: SUGGESTED[0] });
    await first.waitFor({ timeout: 10_000 });
    for (const q of SUGGESTED) expect(await page.getByRole('button', { name: q }).isVisible(), `suggestion "${q}"`);
    // (Sample research jobs resume in the background and make structured requests of their own.)
    const suggestCalls = () => app.api.requests.filter((r) => r.path === '/v1/messages' && r.body?.output_config?.format?.schema?.properties?.questions).length;
    expect(suggestCalls() === 1, `one suggestion request (got ${suggestCalls()})`);
    const focused = await page.waitForFunction(() => document.activeElement?.id === 'doc-ask-input', null, { timeout: 3000 }).then(() => true, () => false);
    expect(focused, 'the question box has focus');
    await app.shotTo('chat-desktop-empty');
    // Close and reopen: cached.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await first.waitFor({ timeout: 5000 });
    expect(suggestCalls() === 1, `suggestions come from the cache the second time (got ${suggestCalls()})`);
  });

  await checks.step('desktop: a suggested question gets an answer with compact citations; the request carries the document', async () => {
    await page.getByRole('button', { name: SUGGESTED[0] }).click();
    const answer = page.locator('text=Time matters most').first();
    await answer.waitFor({ timeout: 15_000 });
    await sleep(300);
    const req = chatRequests.at(-1).body;
    const system = typeof req.system === 'string' ? req.system : (req.system ?? []).map((s) => s.text).join('\n');
    expect(system.includes('How compound interest builds wealth') && /rule of 72/i.test(system), 'the system prompt holds the document');
    const cached = !!req.cache_control || (Array.isArray(req.system) && req.system.some((s) => s.cache_control));
    expect(cached, 'the prompt is cached (cache_control)');
    expect(req.messages.length === 1 && req.messages[0].role === 'user' && req.messages[0].content === SUGGESTED[0], `one user turn: ${JSON.stringify(req.messages).slice(0, 200)}`);
    expect(!req.tools?.some((t) => /web_search/.test(t.type ?? t.name)), 'no web tools while web search is off');
    const bubble = page.locator('.urnd-prose', { hasText: 'Time matters most' }).first();
    const pills = await bubble.locator('.cite-pill').allInnerTexts();
    expect(pills.map((p) => p.replace(/[\s[\]]/g, '')).join(',') === '1,2,3', `citation pills: ${JSON.stringify(pills)}`);
    await app.shotTo('chat-desktop-answer');
  });

  await checks.step('desktop: Copy puts the answer on the clipboard; Save to notes adds it with the question', async () => {
    await page.getByRole('button', { name: 'Copy', exact: true }).first().click();
    await sleep(200);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip.startsWith('Time matters most'), `clipboard: ${clip.slice(0, 60)}`);
    await page.getByRole('button', { name: 'Save to notes' }).first().click();
    await page.getByText('Saved to your notes').first().waitFor({ timeout: 3000 });
    const notes = await page.evaluate((id) => window.__urnd.db.docs.get(id).then((d) => d.notes), id);
    expect(notes.includes(`**Q: ${SUGGESTED[0]}**`) && notes.includes('Time matters most'), `notes: ${notes.slice(0, 120)}`);
  });

  await checks.step('desktop: a follow-up replays the earlier answer as it was (thinking included), user turns plain', async () => {
    const input = page.locator('#doc-ask-input');
    await input.fill('And what about inflation?');
    await page.keyboard.press('Enter');
    await page.locator('text=Time matters most').nth(1).waitFor({ timeout: 15_000 });
    const req = chatRequests.at(-1).body;
    const roles = req.messages.map((m) => m.role).join(',');
    expect(roles === 'user,assistant,user', `roles: ${roles}`);
    const [q1, a1, q2] = req.messages;
    expect(typeof q1.content === 'string' && q1.content === SUGGESTED[0], 'the first question is plain text');
    expect(typeof q2.content === 'string' && q2.content === 'And what about inflation?', 'the new question is plain text');
    expect(Array.isArray(a1.content), 'the earlier answer is replayed as content blocks');
    const types = a1.content.map((b) => b.type);
    expect(types.includes('thinking') && types.includes('text'), `replayed blocks: ${types}`);
    expect(a1.content.find((b) => b.type === 'thinking')?.signature, 'thinking keeps its signature');
    const userBlocks = req.messages.filter((m) => m.role === 'user' && Array.isArray(m.content)).flatMap((m) => m.content);
    expect(!userBlocks.some((b) => b.citations), 'no citation-bearing text in user turns');
  });

  await checks.step('desktop: the thinking indicator shows while waiting; Stop ends the answer and keeps it marked', async () => {
    plan.push('hold');
    const input = page.locator('#doc-ask-input');
    await input.fill('Show me the formula again');
    await page.keyboard.press('Enter');
    const indicator = page.getByText(/Reading the document|Thinking it through/).first();
    await indicator.waitFor({ timeout: 5000 });
    const stop = page.getByRole('button', { name: 'Stop answering' });
    expect(await stop.isVisible(), 'the composer offers Stop');
    await app.shotTo('chat-desktop-waiting');
    await stop.click();
    await page.getByText('You stopped this answer.').waitFor({ timeout: 5000 });
    expect(await page.getByRole('button', { name: 'Ask again' }).isVisible(), 'the stopped answer offers Ask again');
    expect(await page.getByRole('button', { name: 'Send question' }).isVisible(), 'the Send button is back');
    await app.shotTo('chat-desktop-stopped');
  });

  await checks.step('desktop: an error is shown calmly with Retry, and Retry gets the answer', async () => {
    plan.push('overloaded', 'overloaded', 'overloaded', 'overloaded');
    const input = page.locator('#doc-ask-input');
    await input.fill('Is 7% realistic?');
    await page.keyboard.press('Enter');
    const retry = page.getByRole('button', { name: /^(Retry|Try again)$/ }).last();
    await retry.waitFor({ timeout: 20_000 });
    await app.shotTo('chat-desktop-error');
    const before = chatRequests.length;
    await retry.click();
    await page.locator('text=Time matters most').nth(2).waitFor({ timeout: 15_000 });
    expect(chatRequests.length === before + 1, 'Retry sends the question again');
    expect(lastUserText(chatRequests.at(-1)) === 'Is 7% realistic?', 'with the same question');
  });

  await checks.step('desktop: the web-search toggle adds web tools and shows the pages used', async () => {
    const toggle = page.getByRole('switch', { name: 'Web search' });
    await toggle.click();
    expect((await toggle.getAttribute('aria-checked')) === 'true', 'the switch is on');
    const input = page.locator('#doc-ask-input');
    await input.fill('What do savings accounts pay now?');
    await page.keyboard.press('Enter');
    await page.getByText('Easy-access accounts currently pay about 4%').waitFor({ timeout: 15_000 });
    const req = chatRequests.at(-1).body;
    const web = (req.tools ?? []).find((t) => /web_search/.test(t.type ?? ''));
    expect(web && web.max_uses === 4, `web search tool: ${JSON.stringify(req.tools)}`);
    // The saved answer (with its links) replaces the streamed text a moment later.
    await page.locator('a.inline-flex[href="https://rates.example.org/savings"]').waitFor({ timeout: 5000 });
    expect(await page.getByRole('link', { name: /rates\.example\.org.*new tab/ }).first().isVisible(), 'the answer links the page inline');
    await app.shotTo('chat-desktop-web');
    await toggle.click();
  });

  await checks.step('desktop: Add to document makes the answer a section, its page a numbered source; Show goes there; Undo takes it out', async () => {
    const stored = () => page.evaluate((id) => window.__urnd.db.docs.get(id).then((d) => JSON.stringify([d.content, d.sources])), id);
    const before = await stored();
    await page.getByRole('button', { name: 'Add to document' }).last().click();
    const show = page.getByRole('button', { name: 'Show in document' });
    await show.waitFor({ timeout: 5000 });
    const [content, sources] = JSON.parse(await stored());
    expect(content.startsWith(JSON.parse(before)[0].trimEnd()), 'the text before it is unchanged');
    const at = /## What do savings accounts pay now\?\n\nEasy-access accounts currently pay about 4% \[(\d+)\], so/.exec(content);
    expect(at && sources.find((s) => s.n === Number(at[1]))?.url === 'https://rates.example.org/savings', `the page is a source: ${content.slice(-300)}`);
    await show.click();
    await page.waitForFunction(() => {
      const top = [...document.querySelectorAll('article h2')].find((h) => h.textContent.includes('What do savings accounts pay now?'))?.getBoundingClientRect().top;
      return top !== undefined && top >= 0 && top < innerHeight;
    }, null, { timeout: 5000 });
    await sleep(700);
    await app.shotTo('chat-desktop-added');
    const [toast, box] = await Promise.all([page.getByRole('status').filter({ hasText: 'Added to the end' }).boundingBox(), page.locator('aside[data-side-panel]').boundingBox()]);
    expect(toast.x + toast.width <= box.x, `the message leaves the panel free: ${JSON.stringify({ toast, box })}`);
    await page.getByRole('button', { name: 'Undo' }).click();
    await show.waitFor({ state: 'detached', timeout: 5000 });
    expect((await stored()) === before, 'Undo brings the text and the sources back');
  });

  await checks.step('desktop: Clear asks first, then empties the chat', async () => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    const confirm = page.getByRole('dialog').filter({ hasText: 'Clear this chat?' });
    await confirm.waitFor({ timeout: 3000 });
    await app.shotTo('chat-desktop-clear-confirm');
    await confirm.getByRole('button', { name: 'Clear chat' }).click();
    await page.getByRole('button', { name: SUGGESTED[1] }).waitFor({ timeout: 5000 });
    expect((await page.locator('text=Time matters most').count()) === 0, 'the answers are gone');
  });

  await checks.step('desktop: notes autosave, preview, and survive a reload', async () => {
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    const notesTab = page.getByRole('radiogroup', { name: 'Notes view' }).or(page.getByRole('group', { name: 'Notes view' }));
    await notesTab.waitFor({ timeout: 5000 });
    // Saved answer shows in the preview first.
    expect(await page.getByText(`Q: ${SUGGESTED[0]}`).first().isVisible(), 'the saved answer is in the notes');
    await notesTab.getByText('Write').click();
    const area = page.locator('#doc-notes-input');
    await area.waitFor();
    await area.press('End');
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\n## My plan\n\n- Start a monthly saving of **£200**');
    await page.getByText('Saved', { exact: true }).waitFor({ timeout: 4000 });
    const stored = await page.evaluate((id) => window.__urnd.db.docs.get(id).then((d) => d.notes), id);
    expect(stored.includes('## My plan') && stored.includes('£200'), 'the notes are saved as you type');
    await notesTab.getByText('Preview').click();
    await page.getByRole('heading', { name: 'My plan' }).waitFor({ timeout: 3000 });
    await app.shotTo('notes-desktop-preview');
    await page.reload();
    await page.locator('#doc-title').waitFor();
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByRole('heading', { name: 'My plan' }).waitFor({ timeout: 5000 });
  });

  await checks.step('desktop: no console or page errors', async () => app.assertNoErrors());
  await page.evaluate((id) => window.__urnd.db.docs.update(id, { notes: '' }), id);
  await app.close();

  // ---------------------------------------------------------------- phone
  {
    const app2 = await openSeeded(browser, server.url, { device: 'phone', theme: 'light', handler });
    const p = app2.page;
    const sid = await docIdByTitle(p, SAMPLE);
    await checks.step('phone: Ask opens as a sheet; an answer renders and citations open the source sheet', async () => {
      await openDoc(app2, sid);
      await p.locator('[aria-label="Document actions"]').getByRole('button', { name: 'Ask' }).tap();
      await p.getByRole('button', { name: SUGGESTED[0] }).waitFor({ timeout: 10_000 });
      await app2.shotTo('chat-phone-empty');
      await p.getByRole('button', { name: SUGGESTED[1] }).tap();
      await p.locator('text=Time matters most').first().waitFor({ timeout: 15_000 });
      await sleep(400);
      await app2.shotTo('chat-phone-answer');
      const pill = p.locator('.urnd-prose', { hasText: 'Time matters most' }).locator('.cite-pill').nth(1);
      await pill.tap();
      const sheet = p.getByRole('dialog').filter({ hasText: /Sources 2, 3/ });
      await sheet.waitFor({ timeout: 3000 });
      await app2.shotTo('chat-phone-citation');
      await p.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
    });
    await checks.step('phone: an answer can be added to the document and shown there', async () => {
      const add = p.getByRole('button', { name: 'Add to document' });
      await add.tap();
      // The message is on top of the sheet, so Undo can be tapped with the sheet open.
      await p.getByRole('button', { name: 'Undo' }).tap({ timeout: 4000 });
      await add.tap();
      await p.getByRole('button', { name: 'Show in document' }).waitFor({ timeout: 5000 });
      await sleep(500);
      await app2.shotTo('chat-phone-added');
      await p.getByRole('button', { name: 'Show in document' }).tap();
      await p.locator('#doc-ask-input').waitFor({ state: 'hidden', timeout: 5000 });
      await p.waitForFunction((q) => {
        const top = [...document.querySelectorAll('article h2')].find((h) => h.textContent.includes(q))?.getBoundingClientRect().top;
        return top !== undefined && top >= 0 && top < innerHeight / 2;
      }, SUGGESTED[1], { timeout: 6000 });
      await sleep(600);
      await app2.shotTo('chat-phone-shown');
    });
    await checks.step('phone: no console or page errors', async () => app2.assertNoErrors());
    await p.evaluate((sid) => window.__urnd.db.docs.update(sid, { notes: '' }), sid);
    await app2.close();
  }
} finally {
  await browser.close();
  await server.stop();
}

process.exit(checks.summary() ? 0 : 1);
