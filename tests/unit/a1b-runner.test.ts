import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));
vi.mock('@/pwa/system', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/pwa/system')>()),
  acquireWakeLock: vi.fn(),
  notify: vi.fn(),
}));

import type { CallOptions, CallResult } from '@/ai/call';
import {
  cancelJob,
  deleteJob,
  initJobRunner,
  isJobRunning,
  recoverInterruptedJobs,
  resumeJob,
  retryJob,
  startDeepen,
  startResearch,
  waitForJob,
} from '@/ai/jobs';
import { docIdForJob } from '@/ai/research/phases/finalize';
import { normalizePlan } from '@/ai/research/schemas';
import { db } from '@/db/db';
import { createDoc } from '@/db/repo';
import { emptyUsage } from '@/lib/models';
import { countWords } from '@/lib/utils';
import { acquireWakeLock, notify } from '@/pwa/system';
import { useRuntime } from '@/stores/runtime';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { Job } from '@/types';
import {
  agentName,
  baseRequest,
  claude,
  hangUntilAborted,
  PAGES,
  planData,
  researcherAnswer,
  resetWorld,
  result,
  sourceNumbers,
  structured,
  toastTitles,
  until,
  userText,
  type StructuredOptions,
} from './a1b-fixtures';

let researcher: (opts: CallOptions) => Promise<CallResult>;
let writer: (opts: CallOptions) => string;
const releaseWakeLock = vi.fn();

const metadata = {
  title: 'Grid batteries',
  subtitle: 'Where they stand',
  emoji: '🔋',
  summary: 'Grid batteries are growing fast.',
  takeaways: ['Capacity grew 25% in 2025 [1].'],
  tags: ['energy'],
  placement: { action: 'new', folderId: 'root', newPath: ['Energy'], newEmojis: ['⚡'], reason: 'Energy topic.' },
};

beforeEach(async () => {
  await resetWorld();
  vi.mocked(acquireWakeLock).mockImplementation(async () => releaseWakeLock);
  vi.mocked(notify).mockResolvedValue(undefined);
  researcher = (opts) => researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
  writer = (opts) => {
    const n = sourceNumbers(opts);
    return `Capacity grew 25% in 2025 [${n.get(PAGES.market.url)}].\n\n## Costs\n\nCosts fell [${n.get(PAGES.outlook.url)}].\n`;
  };
  claude.mockImplementation(async (opts) => {
    if (opts.kind === 'research') return researcher(opts);
    const text = writer(opts);
    opts.onText?.(text);
    return result(text);
  });
  structured.mockImplementation((async (opts: StructuredOptions) => {
    const data =
      opts.schemaName === 'research_plan'
        ? planData(2)
        : opts.schemaName === 'summary_update'
          ? { summary: 'Updated summary covering the new sections.', takeaways: ['New takeaway [3].', 'Old takeaway [1].'], newTags: ['Policy', 'energy'] }
          : metadata;
    return { data, result: result('{}') };
  }) as never);
});

afterEach(() => {
  vi.useRealTimers();
});

/** A job saved by an earlier session that stopped in the middle of the research phase. */
function midResearchJob(over: Partial<Job> = {}): Job {
  const request = baseRequest();
  const now = Date.now();
  return {
    id: 'j_earlier',
    kind: 'research',
    status: 'researching',
    phase: 'research',
    request,
    title: 'Grid batteries in 2026',
    plan: normalizePlan(planData(2), request),
    agents: [
      {
        id: 'a1',
        status: 'done',
        searches: [{ query: 'Alpha search', at: now - 40_000, results: 2 }],
        sourceUrls: [PAGES.market.url],
        findings: '### Key findings\n- Alpha found that capacity grew 25% in 2025 [1].\n- Costs fell by about a third [1].\n\n### Open questions\n- Whether growth lasts.',
        startedAt: now - 45_000,
        finishedAt: now - 35_000,
      },
      { id: 'a2', status: 'running', searches: [], sourceUrls: [], startedAt: now - 45_000 },
    ],
    sources: [{ n: 1, url: PAGES.market.url, title: PAGES.market.title, site: 'stats.example.org', agentIds: ['a1'] }],
    log: [],
    usage: emptyUsage(),
    createdAt: now - 60_000,
    updatedAt: now - 30_000,
    startedAt: now - 50_000,
    resumeCount: 0,
    ...over,
  };
}

describe('cancelling', () => {
  it('stops a running job, marks it and its agents cancelled, and saves nothing else', async () => {
    researcher = (opts) => hangUntilAborted(opts.signal);
    const id = await startResearch(baseRequest());
    await until(() => claude.mock.calls.length === 2);
    await cancelJob(id);
    const job = (await waitForJob(id))!;
    expect(job.status).toBe('cancelled');
    expect(job.agents.map((a) => a.status)).toEqual(['cancelled', 'cancelled']);
    expect(job.log.at(-1)?.message).toBe('Research cancelled');
    expect(job.docId).toBeUndefined();
    expect(await db.docs.count()).toBe(0);
    expect(isJobRunning(id)).toBe(false);
    expect(useUI.getState().toasts.some((t) => t.tone === 'danger')).toBe(false);
    expect(claude.mock.calls.every(([o]) => o.signal?.aborted)).toBe(true);
  });

  it('deletes a running job without creating its document', async () => {
    researcher = (opts) => hangUntilAborted(opts.signal);
    const id = await startResearch(baseRequest());
    await until(() => claude.mock.calls.length === 2);
    await deleteJob(id);
    expect(await waitForJob(id)).toBeUndefined();
    expect(await db.docs.count()).toBe(0);
    expect(useRuntime.getState().jobs[id]).toBeUndefined();
  });
});

describe('interrupted jobs', () => {
  it('marks a job left running by an earlier session as interrupted', async () => {
    const saved = midResearchJob();
    await db.jobs.put(saved);
    await recoverInterruptedJobs();
    const job = (await db.jobs.get('j_earlier'))!;
    expect(job.status).toBe('interrupted');
    expect(job.agents.map((a) => a.status)).toEqual(['done', 'waiting']);
    expect(job.log.at(-1)?.message).toBe('The app was closed or reloaded while this research was running.');
    expect(job.updatedAt).toBe(saved.updatedAt);
    expect(isJobRunning('j_earlier')).toBe(false);
    expect(claude).not.toHaveBeenCalled();
  });

  it('auto-resumes it, re-running only the unfinished agent and counting only working time', async () => {
    getSettings().set({ autoResume: true });
    await db.jobs.put(midResearchJob());
    initJobRunner();
    await until(() => isJobRunning('j_earlier'));
    expect(toastTitles()).toContain('Picking up where it left off');
    const job = (await waitForJob('j_earlier'))!;

    expect(job.status).toBe('done');
    expect(job.resumeCount).toBe(1);
    const research = claude.mock.calls.map(([o]) => o).filter((o) => o.kind === 'research');
    expect(research.map(agentName)).toEqual(['Beta']);
    expect(job.agents[0].findings).toContain('Alpha found that capacity grew 25% in 2025 [1].');
    expect(job.agents[1].status).toBe('done');
    expect(job.log.map((l) => l.message)).toContain('Picking up where the research stopped');
    expect(job.log.some((l) => l.message.startsWith('Reusing findings from 1 finished agent'))).toBe(true);

    const doc = (await db.docs.get(job.docId!))!;
    expect(doc.sources[0]).toMatchObject({ url: PAGES.market.url, n: 1, cited: true });
    expect(doc.meta?.durationMs).toBeGreaterThanOrEqual(20_000);
    expect(doc.meta?.durationMs).toBeLessThan(29_000);
  });

  it('does not auto-resume a job that was already resumed three times', async () => {
    getSettings().set({ autoResume: true });
    await db.jobs.put(midResearchJob({ resumeCount: 3 }));
    await recoverInterruptedJobs();
    expect((await db.jobs.get('j_earlier'))!.status).toBe('interrupted');
    expect(isJobRunning('j_earlier')).toBe(false);
  });

  it('resumes a failed job on request, and refuses jobs that are not paused or failed', async () => {
    await db.jobs.put(midResearchJob({ status: 'error', error: 'Claude is busy', finishedAt: Date.now() }));
    await resumeJob('j_earlier');
    const job = (await waitForJob('j_earlier'))!;
    expect(job.status).toBe('done');
    expect(job.error).toBeUndefined();

    await resumeJob('j_earlier');
    expect(isJobRunning('j_earlier')).toBe(false);
  });

  it('carries on with other models when asked to, keeping what is finished', async () => {
    await db.jobs.put(midResearchJob({ status: 'error', error: 'Your API key can’t use this model.', finishedAt: Date.now() }));
    const before = (await db.jobs.get('j_earlier'))!.request.models;
    const models = { ...before, research: 'claude-sonnet-5-6' };
    await resumeJob('j_earlier', models);
    const job = (await waitForJob('j_earlier'))!;
    expect(job.status).toBe('done');
    expect(job.request.models).toEqual(models);
    expect(job.log.map((l) => l.message)).toContain('Carrying on with Claude Sonnet 5.6');
    const research = claude.mock.calls.map(([o]) => o).filter((o) => o.kind === 'research');
    expect(research.map((o) => o.model)).toEqual(['claude-sonnet-5-6']);
    expect(claude.mock.calls.map(([o]) => o).find((o) => o.kind === 'write')!.model).toBe(before.writer);
  });

  it('never saves a second document when a job is resumed after its document was saved', async () => {
    const base = midResearchJob();
    const job: Job = {
      ...base,
      status: 'interrupted',
      phase: 'finalize',
      agents: base.agents.map((a) => ({ ...a, status: 'done', findings: a.findings ?? 'Beta findings that are long enough to count as a real report [1].' })),
      draft: 'Capacity grew [1].\n',
    };
    await db.jobs.put(job);
    await createDoc({ id: docIdForJob(job.id), title: 'Already saved', content: 'Capacity grew [1].\n' });
    await resumeJob(job.id);
    const done = (await waitForJob(job.id))!;
    expect(done.status).toBe('done');
    expect(done.docId).toBe(docIdForJob(job.id));
    expect(await db.docs.count()).toBe(1);
    expect(claude).not.toHaveBeenCalled();
    expect(structured).not.toHaveBeenCalled();
  });
});

describe('retrying', () => {
  it('starts a fresh job with the same request', async () => {
    await db.jobs.put(midResearchJob({ status: 'error' }));
    const id = await retryJob('j_earlier');
    expect(id).not.toBe('j_earlier');
    const job = (await waitForJob(id))!;
    expect(job.request.topic).toBe('Grid-scale batteries');
    expect(job.resumeCount).toBe(0);
    expect(job.status).toBe('done');
  });
});

describe('go deeper', () => {
  async function existingDoc() {
    return createDoc({
      title: 'Grid batteries',
      summary: 'Batteries are growing [1].',
      takeaways: ['Old takeaway [1].'],
      tags: ['energy'],
      content: '## Overview\n\nCapacity grew 25% in 2025 [1]. Policy is shifting [2].\n',
      sources: [
        { n: 1, url: PAGES.market.url, title: PAGES.market.title, site: 'stats.example.org', cited: true },
        { n: 2, url: PAGES.review.url, title: PAGES.review.title, site: 'journal.example.edu', cited: true },
      ],
      meta: { jobId: 'j_original', usage: { ...emptyUsage(), requests: 4, costUsd: 1 } },
    });
  }

  it('appends new sections, merges sources, snapshots a version and updates the summary', async () => {
    const doc = await existingDoc();
    writer = (opts) => {
      const n = sourceNumbers(opts);
      return `# Ignored\n\n## Policy outlook\n\nNew rules arrive in 2027 [${n.get(PAGES.outlook.url)}], building on earlier growth [${n.get(PAGES.market.url)}].\n`;
    };
    const id = await startDeepen(doc.id, baseRequest({ topic: 'What about policy?', destination: { mode: 'auto' } }));
    const job = (await waitForJob(id))!;
    expect(job.status).toBe('done');
    expect(job.kind).toBe('deepen');
    expect(job.docId).toBe(doc.id);
    expect(job.request.destination).toEqual({ mode: 'folder', folderId: doc.folderId });

    const plan = structured.mock.calls.map(([o]) => o).find((o) => o.schemaName === 'research_plan')!;
    expect(userText(plan)).toContain('<existing_document>');
    const write = claude.mock.calls.map(([o]) => o).find((o) => o.kind === 'write')!;
    expect(userText(write)).toContain('Write just the new sections');
    expect(userText(write)).toContain('Capacity grew 25% in 2025. Policy is shifting.');

    const updated = (await db.docs.get(doc.id))!;
    expect(updated.content).toBe(
      '## Overview\n\nCapacity grew 25% in 2025 [1]. Policy is shifting [2].\n\n## Policy outlook\n\nNew rules arrive in 2027 [3], building on earlier growth [1].\n',
    );
    expect(updated.sources.map((s) => [s.n, s.url, s.cited])).toEqual([
      [1, PAGES.market.url, true],
      [2, PAGES.review.url, true],
      [3, PAGES.outlook.url, true],
    ]);
    expect(updated.summary).toBe('Updated summary covering the new sections.');
    expect(updated.takeaways).toEqual(['New takeaway [3].', 'Old takeaway [1].']);
    expect(updated.tags).toEqual(['energy', 'policy']);
    expect(updated.meta?.followUpJobIds).toEqual([id]);
    expect(updated.meta?.jobId).toBe('j_original');
    expect(updated.meta?.usage?.requests).toBeGreaterThan(4);

    const versions = await db.versions.where('docId').equals(doc.id).toArray();
    expect(versions).toHaveLength(1);
    expect(versions[0].reason).toBe('Before follow-up research: What about policy?');
    expect(versions[0].content).toBe(doc.content);
    expect(toastTitles()).toContain('New sections added');
    expect(await db.docs.count()).toBe(1);
    // What the run's page says about it: this run's own share, not the document's totals.
    expect(job.added).toEqual({ sections: 1, words: countWords('## Policy outlook\n\nNew rules arrive in 2027 [3], building on earlier growth [1].'), sources: 1 });
  });

  it('refuses to start when the document is gone', async () => {
    const doc = await existingDoc();
    await db.docs.update(doc.id, { deletedAt: Date.now() });
    await expect(startDeepen(doc.id, baseRequest())).rejects.toThrow('in the Bin or has been deleted');
  });

  it('saves the new sections as a separate document if the original is deleted mid-run', async () => {
    const doc = await existingDoc();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    writer = (opts) => {
      const n = sourceNumbers(opts);
      return `## Policy outlook\n\nNew rules arrive in 2027 [${n.get(PAGES.outlook.url)}].\n`;
    };
    researcher = async (opts) => {
      await gate;
      return researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
    };
    const id = await startDeepen(doc.id, baseRequest({ topic: 'What about policy?' }));
    await until(() => claude.mock.calls.length === 2);
    // Deleted after the writer has read it: gone by the time the sections are appended.
    const original = writer;
    writer = (opts) => {
      void db.docs.update(doc.id, { deletedAt: Date.now() });
      return original(opts);
    };
    release();
    const job = (await waitForJob(id))!;
    expect(job.status).toBe('done');
    expect(job.docId).not.toBe(doc.id);
    const separate = (await db.docs.get(job.docId!))!;
    expect(separate.content).toContain('New rules arrive in 2027 [1].');
    expect(separate.folderId).toBe(doc.folderId);
    expect(job.log.some((l) => l.message.includes('saved as a separate document'))).toBe(true);
    expect((await db.docs.get(doc.id))!.content).toBe(doc.content);
  });
});

describe('while research runs', () => {
  it('keeps the screen awake with one wake lock for several jobs, released when the last one ends', async () => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    researcher = async (opts) => {
      await gate;
      return researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
    };
    const first = await startResearch(baseRequest());
    const second = await startResearch(baseRequest());
    await until(() => claude.mock.calls.length === 4);
    expect(acquireWakeLock).toHaveBeenCalledTimes(1);
    expect(releaseWakeLock).not.toHaveBeenCalled();
    open();
    await waitForJob(first);
    await waitForJob(second);
    await until(() => releaseWakeLock.mock.calls.length === 1);
    expect(acquireWakeLock).toHaveBeenCalledTimes(1);
  });

  it('leaves the screen alone when keep-awake is off', async () => {
    getSettings().set({ keepAwake: false });
    await waitForJob(await startResearch(baseRequest()));
    expect(acquireWakeLock).not.toHaveBeenCalled();
  });

  it('sends a notification for a finished run only when the person asked for them', async () => {
    const job = (await waitForJob(await startResearch(baseRequest())))!;
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Research ready', url: `/doc/${job.docId}`, tag: job.id }));

    vi.mocked(notify).mockClear();
    getSettings().set({ notifyOnComplete: false });
    await waitForJob(await startResearch(baseRequest()));
    expect(notify).not.toHaveBeenCalled();
  });
});
