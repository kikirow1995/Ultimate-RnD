/** "Bring up to date": a document is checked and rewritten, its citations survive and nothing of the user's is lost. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));
vi.mock('@/pwa/system', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/pwa/system')>()),
  acquireWakeLock: vi.fn(async () => () => {}),
  notify: vi.fn(),
}));

import type { CallOptions } from '@/ai/call';
import { resumeJob, retryJob, startDeepen, waitForJob } from '@/ai/jobs';
import { rewriteBlocker } from '@/ai/research/existing';
import { db } from '@/db/db';
import { createDoc, restoreVersion, updateDoc } from '@/db/repo';
import { buildUpdateRequest } from '@/features/doc/logic/deepen';
import { applyPrefill, buildResearchRequest, prefillFromRequest, stateFromDefaults } from '@/features/research/lib/request';
import { emptyUsage, getModelInfo } from '@/lib/models';
import { ageWorthSaying, researchedAt } from '@/lib/updating';
import { getSettings } from '@/stores/settings';
import type { Doc, Job, Source } from '@/types';
import { baseRequest, claude, PAGES, planData, researcherAnswer, resetWorld, result, sourceNumbers, structured, toastTitles, userText, type StructuredOptions } from './a1b-fixtures';

const DAY = 86_400_000;
const LAST_YEAR = Date.UTC(2025, 2, 12, 12);

let writer: (opts: CallOptions) => string;
let librarian: Record<string, unknown>;

beforeEach(async () => {
  await resetWorld();
  librarian = { title: 'Grid batteries in 2026', subtitle: 'Where they stand', summary: 'Costs have halved.', takeaways: ['Costs fell again [3].', 'Made up [9].'], newTags: ['policy'] };
  claude.mockImplementation(async (opts) => {
    if (opts.kind === 'research') return researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
    const text = writer(opts);
    opts.onText?.(text);
    return result(text);
  });
  structured.mockImplementation((async (opts: StructuredOptions) => {
    const data =
      opts.schemaName === 'research_plan'
        ? planData(2)
        : opts.schemaName === 'fact_check'
          ? { edits: [] }
          : opts.schemaName === 'document_metadata'
            ? { title: 'Grid batteries, updated', subtitle: '', emoji: '🔋', summary: 'S.', takeaways: [], tags: [] }
            : librarian;
    return { data, result: result('{}') };
  }) as never);
});

const source = (n: number, page: { url: string; title: string }, cited = true): Source => ({ n, url: page.url, title: page.title, site: new URL(page.url).host, cited });

/** Written a year ago. Its sources are 1 and 2 (cited) and 4 (consulted), with a gap where one was removed. */
function oldDoc(over: Partial<Doc> = {}) {
  return createDoc({
    title: 'Grid batteries in 2025',
    subtitle: 'Where they stand',
    emoji: '🔋',
    summary: 'Batteries are growing.',
    takeaways: ['Old takeaway [1].'],
    tags: ['energy'],
    content: '## Overview\n\nCapacity grew 20% in 2024 [1]. Safety rules are strict [2].\n',
    sources: [source(1, PAGES.market), source(2, PAGES.review), source(4, PAGES.agency, false)],
    kind: 'research',
    meta: { topic: 'How are grid batteries doing?', instructions: 'For beginners', templateId: 'auto', depth: 'quick', generatedAt: LAST_YEAR, usage: { ...emptyUsage(), requests: 4, costUsd: 1 } },
    ...over,
  });
}

/** Keeps the safety sentence with its source, changes the growth figure and adds news. */
const rewrite = (opts: CallOptions) => {
  const n = sourceNumbers(opts);
  return `## What has changed since 12 March 2025\n\n- Growth sped up to 25% [${n.get(PAGES.market.url)}].\n\n## Overview\n\nCapacity grew 25% in 2025 [${n.get(PAGES.market.url)}]. Costs fell by a third [${n.get(PAGES.outlook.url)}]. Safety rules are strict [${n.get(PAGES.review.url)}].\n`;
};

const update = (doc: Doc, over = {}) => {
  const { defaults } = getSettings();
  return startDeepen(doc.id, { ...buildUpdateRequest(doc, 'Prices', defaults, getModelInfo(defaults.models.research), true), agents: 2, ...over });
};
const finished = async (id: string) => (await waitForJob(id))!;
const call = (kind: string) => claude.mock.calls.map(([o]) => o).find((o) => o.kind === kind)!;
const ask = (schemaName: string) => structured.mock.calls.map(([o]) => o).find((o) => o.schemaName === schemaName)!;

describe('bringing a document up to date', () => {
  it('replaces the text, keeps the numbers of its sources and adds new ones after them', async () => {
    writer = rewrite;
    const doc = await oldDoc();
    const before = Date.now();
    const job = await finished(await update(doc));
    expect(job.status).toBe('done');
    expect(job.docId).toBe(doc.id);
    expect(await db.docs.count()).toBe(1);

    const now = (await db.docs.get(doc.id))!;
    // The market page was [1] and still is; the review keeps [2]; the outlook is new: [5], after the highest there was.
    expect(now.content).toBe(
      '## What has changed since 12 March 2025\n\n- Growth sped up to 25% [1].\n\n## Overview\n\nCapacity grew 25% in 2025 [1]. Costs fell by a third [5]. Safety rules are strict [2].\n',
    );
    expect(now.sources.map((s) => [s.n, s.url, s.cited])).toEqual([
      [1, PAGES.market.url, true],
      [2, PAGES.review.url, true],
      [4, PAGES.agency.url, false],
      [5, PAGES.outlook.url, true],
    ]);
    expect(now.title).toBe('Grid batteries in 2026');
    expect(now.summary).toBe('Costs have halved.');
    // A number the text doesn't cite is taken out of a takeaway.
    expect(now.takeaways).toEqual(['Costs fell again.', 'Made up.']);
    expect(now.tags).toEqual(['energy', 'policy']);
    expect(now.meta?.refreshedAt).toBeGreaterThanOrEqual(before);
    expect(now.meta?.generatedAt).toBe(LAST_YEAR);
    expect(now.meta?.usage?.costUsd).toBeGreaterThan(1);
    expect(now.meta?.followUpJobIds).toEqual([job.id]);
    expect(job.added).toMatchObject({ sources: 1 });
    expect(job.title).toBe('Grid batteries in 2026');
    expect(job.log.at(-1)?.message).toBe('Brought “Grid batteries in 2026” up to date with 1 new source');
    expect(toastTitles()).toContain('Brought up to date');
  });

  it('keeps the version before, and restoring that restores its age', async () => {
    writer = rewrite;
    const doc = await oldDoc();
    await finished(await update(doc));
    const [version] = await db.versions.toArray();
    expect(version).toMatchObject({ title: 'Grid batteries in 2025', content: doc.content, reason: 'Before bringing it up to date (last researched 12 March 2025)' });
    await restoreVersion(version.id);
    const back = (await db.docs.get(doc.id))!;
    expect(back.content).toBe(doc.content);
    expect(researchedAt(back)).toBe(LAST_YEAR);
    // And forward again.
    const updated = (await db.versions.toArray()).find((v) => v.content !== doc.content)!;
    await restoreVersion(updated.id);
    expect(researchedAt((await db.docs.get(doc.id))!)).toBeGreaterThan(LAST_YEAR);
  });

  it('tells the planner, the agents and the writer what is being updated', async () => {
    writer = rewrite;
    const doc = await oldDoc();
    await finished(await update(doc, { factCheck: true }));

    const plan = userText(ask('research_plan'));
    expect(plan).toContain('This is an update, not a follow-up');
    expect(plan).toContain('Last researched: 12 March 2025');
    expect(plan).toContain('Written for this request:\nHow are grid batteries doing?\nFor beginners');
    expect(plan).toContain('Capacity grew 20% in 2024. Safety rules are strict.');
    expect(plan).toContain('<user_instructions>\nPrices\n</user_instructions>');

    expect(userText(call('research'))).toContain('last researched on 12 March 2025');

    const write = userText(call('write'));
    const n = sourceNumbers(call('write'));
    // The document's own sources are on the list, and its text carries the numbers they have there.
    expect(write).toContain(`Capacity grew 20% in 2024 [${n.get(PAGES.market.url)}]. Safety rules are strict [${n.get(PAGES.review.url)}].`);
    expect(n.get(PAGES.review.url)).toBeGreaterThan(0);
    expect(write).toContain('Write the complete document that replaces it');
    expect(write).toContain('## What has changed since 12 March 2025');
    expect(write).not.toContain('Write just the new sections');
    expect(n.has(PAGES.agency.url)).toBe(false);

    const check = userText(ask('fact_check'));
    expect(check).toContain('<earlier_version>');
    expect(check).toContain('leave it alone unless the findings contradict it');
  });

  it('leaves the document alone when it was edited meanwhile, and saves the new version next to it', async () => {
    const doc = await oldDoc();
    writer = (opts) => {
      void updateDoc(doc.id, { content: `${doc.content}\nMy own note.\n` });
      return rewrite(opts);
    };
    const job = await finished(await update(doc));
    expect(job.status).toBe('done');
    expect(job.docId).not.toBe(doc.id);
    expect((await db.docs.get(doc.id))!.content).toContain('My own note.');
    const separate = (await db.docs.get(job.docId!))!;
    expect(separate.folderId).toBe(doc.folderId);
    expect(separate.content).toContain('Capacity grew 25% in 2025 [1].');
    expect(separate.sources.filter((s) => s.cited)).toHaveLength(3);
    expect(job.log.some((l) => l.message.includes('Your edits were left alone'))).toBe(true);
  });

  it('does not replace a whole document with half of one', async () => {
    const doc = await oldDoc();
    claude.mockImplementation(async (opts) => (opts.kind === 'research' ? researcherAnswer(opts, [PAGES.market]) : result('## What has changed\n\nHalf a', { stopReason: 'model_context_window_exceeded' })));
    const job = await finished(await update(doc));
    expect(job.status).toBe('error');
    expect(job.error).toContain('yours was left as it was');
    expect((await db.docs.get(doc.id))!.content).toBe(doc.content);
    expect(await db.versions.count()).toBe(0);
  });

  it('puts long tables back exactly as they were', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ name: `Site ${i}`, mwh: i, note: i === 3 ? 'Checked [2]' : 'ok' }));
    const table = `\`\`\`datatable\n${JSON.stringify({ title: 'Sites', columns: [{ key: 'name', label: 'Site' }, { key: 'mwh', label: 'MWh', type: 'number' }, { key: 'note', label: 'Note' }], rows })}\n\`\`\``;
    const doc = await oldDoc({ content: `## Overview\n\nCapacity grew 20% in 2024 [1].\n\n${table}\n` });
    let seen = '';
    writer = (opts) => {
      seen = userText(opts);
      const stand = /<long-table [^>]*\/>/.exec(seen)![0];
      return `## What has changed\n\n- Nothing much.\n\n## Overview\n\nCapacity grew 25% [${sourceNumbers(opts).get(PAGES.market.url)}].\n\n${stand}\n`;
    };
    await finished(await update(doc));
    expect(seen).not.toContain('Site 57');
    expect(seen).toContain('stands for a long data table');
    const now = (await db.docs.get(doc.id))!;
    expect(now.content).toContain(table);
    expect(now.content).not.toContain('<long-table');
    expect(now.sources.find((s) => s.n === 2)?.cited).toBe(true);
  });

  it('is not applied twice when the run is resumed after it was saved', async () => {
    writer = rewrite;
    const doc = await oldDoc();
    const job = await finished(await update(doc));
    const saved = (await db.docs.get(doc.id))!;
    await db.jobs.put({ ...job, status: 'interrupted', phase: 'finalize', draft: 'Something else.' } as Job);
    await resumeJob(job.id);
    expect((await finished(job.id)).status).toBe('done');
    expect((await db.docs.get(doc.id))!.content).toBe(saved.content);
    expect(await db.versions.count()).toBe(1);
  });

  it('stays an update when it is run again', async () => {
    writer = rewrite;
    const doc = await oldDoc();
    const first = await finished(await update(doc));
    const again = await finished(await retryJob(first.id));
    expect(again.request.append).toMatchObject({ docId: doc.id, mode: 'update' });
    // This time it looks for what changed since the first update.
    expect(again.request.append!.since).toBe((await db.versions.toArray()).find((v) => v.refreshedAt)!.refreshedAt);
    expect(prefillFromRequest(again.request)).toMatchObject({ appendToDocId: doc.id, update: true });
  });
});

describe('when to offer it', () => {
  it('mentions the age of research from about four months on, and only of research', () => {
    const doc = (days: number, over: Partial<Doc> = {}) => ({ kind: 'research', createdAt: Date.now() - days * DAY, ...over }) as Doc;
    expect(ageWorthSaying(doc(90))).toBeNull();
    expect(ageWorthSaying(doc(125))).toBe('4 months');
    expect(ageWorthSaying(doc(360))).toBe('11 months');
    expect(ageWorthSaying(doc(400))).toBe('over a year');
    expect(ageWorthSaying(doc(1100))).toBe('3 years');
    expect(ageWorthSaying(doc(1100, { kind: 'note' }))).toBeNull();
    expect(ageWorthSaying(doc(1100, { meta: { refreshedAt: Date.now() - DAY } }))).toBeNull();
  });

  it('only rewrites what can be rewritten safely; otherwise it asks what has changed', async () => {
    const doc = await oldDoc();
    expect(rewriteBlocker(doc)).toBeUndefined();
    expect(rewriteBlocker({ ...doc, content: 'word '.repeat(30_000) })).toBe('long');
    expect(rewriteBlocker({ ...doc, content: 'As shown before [7].' })).toBe('references');
    expect(rewriteBlocker({ ...doc, content: 'Text.\n\n## References\n\n1. Smith (2019)' })).toBe('references');

    const { defaults } = getSettings();
    const model = getModelInfo(defaults.models.research);
    const instead = buildUpdateRequest(doc, 'Prices', { ...defaults, webSearch: false }, model, false);
    expect(instead).toMatchObject({ topic: 'What has changed since 12 March 2025?', instructions: 'Prices', append: { docId: doc.id }, webSearch: true });
    expect(instead.append).not.toHaveProperty('mode');
  });

  it('keeps the subject, template and depth of the document, in the composer too', async () => {
    const doc = await oldDoc();
    const { defaults } = getSettings();
    const request = buildUpdateRequest(doc, 'Prices', defaults, getModelInfo(defaults.models.research), true);
    expect(request).toMatchObject({ topic: 'How are grid batteries doing?', depth: 'quick', append: { docId: doc.id, mode: 'update' } });
    const state = applyPrefill(stateFromDefaults({ ...defaults, webSearch: false }), prefillFromRequest(request));
    expect(state).toMatchObject({ update: true, webSearch: true, depth: 'quick', agents: defaults.agents });
    expect(buildResearchRequest(state, getModelInfo(defaults.models.research)).append).toEqual({ docId: doc.id, mode: 'update' });
    // Choosing "a new document instead" is an ordinary run.
    expect(buildResearchRequest({ ...state, appendToDocId: undefined, update: undefined }, getModelInfo(defaults.models.research)).append).toBeUndefined();
    expect(baseRequest().append).toBeUndefined();
  });
});

describe('documents with references of their own', () => {
  it('get follow-up sources numbered after them, so none of theirs changes meaning', async () => {
    const paper = await oldDoc({
      kind: 'imported',
      content: '## Results\n\nLosses fell by half [1], as others found [2, 14].\n\n## References\n\n[1] Smith 2019\n[2] Jones 2021\n[14] Lee 2022\n',
      sources: [],
    });
    writer = (opts) => `## What is new\n\nCosts fell by a third [${sourceNumbers(opts).get(PAGES.outlook.url)}].\n`;
    const { defaults } = getSettings();
    const request = { ...buildUpdateRequest(paper, '', defaults, getModelInfo(defaults.models.research), !rewriteBlocker(paper)), agents: 2 };
    const job = await finished(await startDeepen(paper.id, request));
    expect(job.status).toBe('done');
    const now = (await db.docs.get(paper.id))!;
    expect(now.content.startsWith(paper.content.trimEnd())).toBe(true);
    expect(now.content).toContain('Costs fell by a third [15].');
    expect(now.sources.map((s) => [s.n, s.url])).toEqual([[15, PAGES.outlook.url]]);
  });
});
