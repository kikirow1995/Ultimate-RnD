/**
 * Document journey: a visual sweep of the document page's surfaces in the theme and device
 * pairs the other checks see least (desktop in light, phone in dark): the hero, an answer in
 * Ask, Notes, a citation, Versions, Edit with AI, the Markdown editor, Export and Reading
 * settings. Each must open without errors, fit the screen (no sideways scrolling on the
 * phone) and be screenshotted for review.
 *
 *   node tests/e2e/qa-d-visual.e2e.mjs
 */
import { Checks, expect, launch } from './harness.mjs';
import { messageResponse, researchScenario } from '../mocks/anthropic.ts';
import { SHOTS, devServer, docIdByTitle, horizontalOverflow, openDoc, openSeeded, sleep } from './qa-d-lib.mjs';

const checks = new Checks('qa-d-visual');
const server = await devServer();
const browser = await launch();
const SAMPLE = 'How compound interest builds wealth';

const handler = researchScenario({
  structured: (req, schema) => (schema?.properties?.questions ? { questions: ['Why does time matter more than rate?', 'How accurate is the rule of 72?'] } : {}),
  respond: {
    chat: (req) =>
      messageResponse(req, {
        model: req.body?.model,
        blocks: [
          { thinking: 'Answering from the document.' },
          { text: 'Time matters most: each year adds interest on all the interest before it, so the curve steepens [1]. The rule of 72 gives a quick estimate [2, 3].' },
        ],
      }),
  },
});

/** Wait for motion to finish, then screenshot. */
const still = async (app, name) => {
  await sleep(700);
  await app.shotTo(name);
};
const noOverflow = async (page, what) => {
  const over = await horizontalOverflow(page);
  expect(over.length === 0, `${what}: nothing sticks out sideways: ${over.join('; ')}`);
};
const closeAll = async (page) => {
  for (let i = 0; i < 3 && (await page.locator('[role="dialog"], [role="menu"]').count()); i++) {
    await page.keyboard.press('Escape');
    await sleep(350);
  }
};

for (const { device, theme } of [
  { device: 'desktop', theme: 'light' },
  { device: 'phone', theme: 'dark' },
]) {
  const tag = `${device}-${theme}`;
  const phone = device === 'phone';
  const app = await openSeeded(browser, server.url, { device, theme, handler });
  const { page } = app;
  const id = await docIdByTitle(page, SAMPLE);
  const more = async (item) => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: new RegExp(`^${item}`) }).click();
  };

  await checks.step(`${tag}: the hero and the first screen`, async () => {
    await openDoc(app, id);
    await still(app, `visual-${tag}-hero`);
    if (phone) await noOverflow(page, 'hero');
  });

  await checks.step(`${tag}: Ask answers with citations`, async () => {
    await (phone ? page.locator('[aria-label="Document actions"]') : page).getByRole('button', { name: 'Ask', exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Your question' });
    await input.waitFor();
    await input.fill('What matters most?');
    // On touch screens Return adds a line, so send with the button there.
    if (phone) await page.getByRole('button', { name: 'Send question' }).click();
    else await page.keyboard.press('Enter');
    await page.getByText('Time matters most', { exact: false }).waitFor({ timeout: 15_000 });
    await still(app, `visual-${tag}-ask`);
    if (phone) await noOverflow(page, 'Ask');
  });

  await checks.step(`${tag}: Notes`, async () => {
    if (phone) {
      await closeAll(page);
      await page.getByRole('button', { name: 'Notes', exact: true }).click();
    } else await page.getByRole('radio', { name: 'Notes' }).click();
    const notes = page.getByRole('textbox', { name: 'Your notes' });
    await notes.waitFor();
    await notes.fill('## To check\n\n- Fees on the index fund\n- **Ask** about the ISA allowance');
    await sleep(900);
    await still(app, `visual-${tag}-notes`);
    if (phone) await noOverflow(page, 'Notes');
    if (phone) await closeAll(page);
    else await page.getByRole('button', { name: 'Close panel (Esc)' }).click();
  });

  await checks.step(`${tag}: a citation shows its source`, async () => {
    await closeAll(page);
    const pill = page.locator('main .urnd-prose .cite-pill').first();
    await pill.scrollIntoViewIfNeeded();
    if (phone) await pill.click();
    else await pill.hover();
    await (phone ? page.getByRole('dialog').last() : page.locator('.cite-card')).waitFor({ timeout: 3000 });
    await sleep(600);
    await still(app, `visual-${tag}-citation`);
    if (phone) await noOverflow(page, 'citation');
    await page.mouse.move(5, 5);
    await closeAll(page);
  });

  await checks.step(`${tag}: Versions`, async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await more('Versions');
    await page.getByRole('dialog').last().waitFor();
    await still(app, `visual-${tag}-versions`);
    if (phone) await noOverflow(page, 'Versions');
    await closeAll(page);
  });

  await checks.step(`${tag}: Edit with AI`, async () => {
    if (phone) await more('Edit with AI');
    else {
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Edit with AI/ }).click();
    }
    await page.getByRole('dialog', { name: 'Edit with AI' }).waitFor();
    await still(app, `visual-${tag}-ai-edit`);
    if (phone) await noOverflow(page, 'Edit with AI');
    await closeAll(page);
  });

  await checks.step(`${tag}: the Markdown editor`, async () => {
    if (phone) await more('Edit Markdown');
    else {
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Edit Markdown/ }).click();
    }
    const editor = page.getByRole('dialog', { name: 'Edit Markdown' });
    await editor.waitFor();
    await still(app, `visual-${tag}-editor`);
    if (phone) await noOverflow(page, 'editor');
    await editor.getByRole('button', { name: 'Close editor' }).click();
    await editor.waitFor({ state: 'detached' });
  });

  await checks.step(`${tag}: Export and Reading settings`, async () => {
    if (phone) {
      await more('Export');
      await page.getByRole('dialog').last().waitFor();
    } else {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menu').waitFor();
    }
    await still(app, `visual-${tag}-export`);
    if (phone) await noOverflow(page, 'Export');
    await closeAll(page);
    await more('Reading settings');
    await page.getByRole('dialog', { name: 'Reading' }).waitFor();
    await still(app, `visual-${tag}-reading`);
    if (phone) await noOverflow(page, 'Reading settings');
    await closeAll(page);
  });

  await checks.step(`${tag}: no console or page errors`, async () => app.assertNoErrors());
  await app.close();
}

console.log(`  screenshots: ${SHOTS}/visual-*.png`);
await browser.close();
await server.stop();
checks.summary();
