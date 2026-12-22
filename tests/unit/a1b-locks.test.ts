import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));

import { initJobRunner, isJobRunning, recoverInterruptedJobs, resumeJob, startResearch, waitForJob } from '@/ai/jobs';
import { LOCKED, withJobLock } from '@/ai/research/locks';
import { normalizePlan } from '@/ai/research/schemas';
import { db } from '@/db/db';
import { emptyUsage } from '@/lib/models';
import { getSettings } from '@/stores/settings';
import type { Job } from '@/types';
import {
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
  until,
  type StructuredOptions,
} from './a1b-fixtures';

/** A minimal Web Locks implementation: exclusive locks, ifAvailable, and a way to hold one "in another tab". */
function fakeLocks() {
  const held = new Set<string>();
  const waiting = new Map<string, (() => void)[]>();
  const release = (name: string) => {
    const next = waiting.get(name)?.shift();
    if (next) next();
    else held.delete(name);
  };
  const acquire = (name: string) =>
    new Promise<void>((resolve) => {
      if (!held.has(name)) {
        held.add(name);
        resolve();
      } else waiting.set(name, [...(waiting.get(name) ?? []), resolve]);
    });
  return {
    async request(name: string, options: LockOptions | LockGrantedCallback<unknown>, callback?: LockGrantedCallback<unknown>) {
      const cb = (typeof options === 'function' ? options : callback)!;
      const opts = typeof options === 'function' ? {} : options;
      if (opts.ifAvailable && held.has(name)) return cb(null);
      await acquire(name);
      try {
        return await cb({ name, mode: 'exclusive' } as Lock);
      } finally {
        release(name);
      }
    },
    holdElsewhere(name: string): () => void {
      held.add(name);
      return () => release(name);
    },
    isHeld: (name: string) => held.has(name),
    anyHeld: () => held.size > 0,
  };
}

let locks: ReturnType<typeof fakeLocks>;

const runningJob = (): Job => {
  const request = baseRequest();
  const now = Date.now();
  return {
    id: 'j_other_tab',
    kind: 'research',
    status: 'writing',
    phase: 'write',
    request,
    title: 'Grid batteries',
    plan: normalizePlan(planData(1), request),
    agents: [
      {
        id: 'a1',
        status: 'done',
        searches: [],
        sourceUrls: [PAGES.market.url],
        findings: '### Key findings\n- Capacity grew 25% in 2025 [1].\n- Costs fell by about a third since 2023 [1].\n\n### Open questions\n- None.',
      },
    ],
    sources: [{ n: 1, url: PAGES.market.url, title: PAGES.market.title, site: 'stats.example.org' }],
    log: [],
    usage: emptyUsage(),
    createdAt: now - 10_000,
    updatedAt: now - 1000,
    startedAt: now - 9000,
    resumeCount: 0,
  };
};

beforeEach(async () => {
  await resetWorld();
  locks = fakeLocks();
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  claude.mockImplementation(async (opts) => {
    if (opts.kind === 'research') return researcherAnswer(opts, [PAGES.market]);
    const text = `Capacity grew 25% in 2025 [${sourceNumbers(opts).get(PAGES.market.url)}].\n`;
    return result(text);
  });
  structured.mockImplementation((async (opts: StructuredOptions) => ({
    data:
      opts.schemaName === 'research_plan'
        ? planData(1)
        : { title: 'Grid batteries', subtitle: '', emoji: '🔋', summary: 'Growing.', takeaways: [], tags: ['energy'], placement: { action: 'new', folderId: 'root', newPath: ['Energy'], newEmojis: [], reason: '' } },
    result: result('{}'),
  })) as never);
});

afterEach(() => {
  Object.defineProperty(navigator, 'locks', { value: null, configurable: true });
});

describe('one job, one tab', () => {
  it('holds the job lock while a job runs', async () => {
    const id = await startResearch(baseRequest({ agents: 1 }));
    await until(() => locks.isHeld(`urnd-job:${id}`));
    expect(await withJobLock(id, async () => 'ran')).toBe(LOCKED);
    await waitForJob(id);
    expect(locks.isHeld(`urnd-job:${id}`)).toBe(false);
  });

  it('takes the lock before the job is saved, so another tab never sees it abandoned', async () => {
    const heldWhenSaved: boolean[] = [];
    const onCreate = (id: string) => void heldWhenSaved.push(locks.isHeld(`urnd-job:${id}`));
    db.jobs.hook('creating', onCreate);
    try {
      const id = await startResearch(baseRequest({ agents: 1 }));
      expect(heldWhenSaved).toEqual([true]);
      await waitForJob(id);
    } finally {
      db.jobs.hook('creating').unsubscribe(onCreate);
    }
  });

  it('reports a job that could not be saved, and lets go of its lock', async () => {
    const add = vi.spyOn(db.jobs, 'add').mockRejectedValueOnce(new Error('no room'));
    await expect(startResearch(baseRequest({ agents: 1 }))).rejects.toThrow('no room');
    add.mockRestore();
    await until(() => !locks.anyHeld());
    expect(await db.jobs.count()).toBe(0);
    expect(claude).not.toHaveBeenCalled();
  });

  it('leaves a job alone while another tab runs it, and takes over when that tab closes', async () => {
    getSettings().set({ autoResume: true });
    await db.jobs.put(runningJob());
    const closeOtherTab = locks.holdElsewhere('urnd-job:j_other_tab');

    await recoverInterruptedJobs();
    expect((await db.jobs.get('j_other_tab'))!.status).toBe('writing');
    await resumeJob('j_other_tab');
    expect(isJobRunning('j_other_tab')).toBe(false);

    closeOtherTab();
    await until(async () => (await db.jobs.get('j_other_tab'))!.status === 'done');
    const job = (await db.jobs.get('j_other_tab'))!;
    expect(job.log.map((l) => l.message)).toContain('The tab that was running this research was closed.');
    expect(job.resumeCount).toBe(1);
    expect(claude.mock.calls.map(([o]) => o.kind)).toEqual(['write']);
  });
});

describe('stop requests from other tabs', () => {
  it('stops the run here when another tab cancels the job', async () => {
    initJobRunner();
    claude.mockImplementation(async (opts) => hangUntilAborted(opts.signal));
    const id = await startResearch(baseRequest({ agents: 1 }));
    await until(() => claude.mock.calls.length === 1);
    const otherTab = new BroadcastChannel('urnd-jobs');
    otherTab.postMessage({ type: 'stop', id, reason: 'cancelled' });
    await until(() => !isJobRunning(id));
    otherTab.close();
    expect(claude.mock.calls[0][0].signal?.aborted).toBe(true);
    expect((await db.jobs.get(id))!.status).not.toBe('error');
  });
});
