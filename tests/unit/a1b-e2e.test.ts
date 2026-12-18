/**
 * The whole pipeline through the real call layer (src/ai/call.ts and the Anthropic SDK)
 * against the mock Claude API: streaming, web search results, citations, structured
 * outputs and usage records, with no network and no real key.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setTestFetch } from '@/ai/client';
import { startDeepen, startResearch, waitForJob } from '@/ai/jobs';
import { scanCitations } from '@/ai/research/citations';
import { db } from '@/db/db';
import { validateBlocks } from '@/doc/spec';
import { getSettings } from '@/stores/settings';
import { createMockFetch, researchScenario } from '../mocks/anthropic';
import { baseRequest, resetWorld } from './a1b-fixtures';

let mock: ReturnType<typeof createMockFetch>;

beforeEach(async () => {
  await resetWorld();
  getSettings().set({ maxParallel: 4, serverFallbacks: true, liveModels: [], monthlyBudgetUsd: 0 });
  mock = createMockFetch(researchScenario());
  setTestFetch(mock.fetch);
});

afterEach(() => {
  setTestFetch(null);
});

describe('research against the mock Claude API', () => {
  it('produces a filed document whose citations all point at real sources', async () => {
    const id = await startResearch(baseRequest({ models: { lead: 'claude-opus-5-5', research: 'claude-opus-5-5', writer: 'claude-opus-5-5', utility: 'claude-opus-5-5' } }));
    const job = (await waitForJob(id))!;
    expect(job.error).toBeUndefined();
    expect(job.status).toBe('done');

    const doc = (await db.docs.get(job.docId!))!;
    expect(doc.sources.length).toBeGreaterThan(0);
    expect(doc.sources[0]).toMatchObject({ n: 1, cited: true });
    const cited = doc.sources.filter((s) => s.cited).map((s) => s.n);
    expect(scanCitations(doc.content).sort((a, b) => a - b)).toEqual(cited);
    expect(validateBlocks(doc.content)).toEqual([]);
    expect(await db.folders.get(doc.folderId)).toBeDefined();
    expect(doc.tags.length).toBeGreaterThan(0);

    const requests = mock.messageRequests();
    const research = requests.filter((r) => JSON.stringify(r.body?.tools ?? []).includes('web_search'));
    expect(research).toHaveLength(2);
    expect(job.agents.every((a) => a.status === 'done' && (a.findings ?? '').includes('['))).toBe(true);
    expect(job.agents.every((a) => a.searches.length > 0 && a.searches.every((s) => typeof s.results === 'number'))).toBe(true);
    expect(job.usage.requests).toBe(requests.length);
    expect(await db.usage.where('jobId').equals(id).count()).toBeGreaterThan(0);
  });

  it('extends a document with a follow-up run', async () => {
    const first = (await waitForJob(await startResearch(baseRequest())))!;
    const before = (await db.docs.get(first.docId!))!;
    const id = await startDeepen(before.id, baseRequest({ topic: 'Regulation in 2027' }));
    const job = (await waitForJob(id))!;
    expect(job.status).toBe('done');
    const after = (await db.docs.get(before.id))!;
    expect(after.content.startsWith(before.content.trimEnd())).toBe(true);
    expect(after.content.length).toBeGreaterThan(before.content.length);
    expect(after.meta?.followUpJobIds).toEqual([id]);
    expect(await db.versions.where('docId').equals(before.id).count()).toBe(1);
    const cited = new Set(after.sources.map((s) => s.n));
    expect(scanCitations(after.content).every((n) => cited.has(n))).toBe(true);
  });
});
