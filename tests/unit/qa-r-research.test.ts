import { afterEach, describe, expect, it } from 'vitest';
import { announceDone, announceResume } from '@/ai/research/announce';
import { JobContext } from '@/ai/research/context';
import { resolvePlacement } from '@/ai/research/placement';
import { cleanFolderName, shortFolderName, type PlacementChoice } from '@/ai/research/schemas';
import { db } from '@/db/db';
import { emptyUsage } from '@/lib/models';
import { formatTook } from '@/features/research/lib/estimate';
import { agentProgress, estimateProgress } from '@/features/research/lib/progress';
import { runtime } from '@/stores/runtime';
import { useUI } from '@/stores/ui';
import type { AgentState, Job, ResearchRequest } from '@/types';

const request = (over: Partial<ResearchRequest> = {}): ResearchRequest => ({
  topic: 'Grid-scale batteries',
  templateId: 'auto',
  depth: 'standard',
  agents: 4,
  models: { lead: 'claude-opus-5-5', research: 'claude-opus-5-5', writer: 'claude-opus-5-5', utility: 'claude-opus-5-5' },
  effort: 'high',
  webSearch: true,
  webFetch: true,
  searchesPerAgent: 6,
  factCheck: false,
  destination: { mode: 'auto' },
  ...over,
});

const job = (over: Partial<Job> = {}): Job => ({
  id: 'j_test',
  kind: 'research',
  status: 'researching',
  request: request(),
  title: 'Grid-scale batteries',
  agents: [],
  sources: [],
  log: [],
  usage: emptyUsage(),
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

const agent = (status: AgentState['status'], searches = 0): AgentState => ({
  id: `a_${status}_${searches}`,
  status,
  searches: Array.from({ length: searches }, (_, i) => ({ query: `q${i}`, results: 3, at: i })) as AgentState['searches'],
  sourceUrls: [],
});

afterEach(async () => {
  useUI.setState({ toasts: [] });
  await db.folders.clear();
});

describe('folder names Claude proposes are short and sensible', () => {
  it.each([
    ['Energy', 'Energy'],
    ['  Electric   Vehicles ', 'Electric Vehicles'],
    ['"Home Energy"', 'Home Energy'],
    ['🔋 Batteries', 'Batteries'],
    ['Batteries.', 'Batteries'],
    ['Grid / Utility', 'Grid Utility'],
    ['Solid-State Battery Technology for Electric Vehicles', 'Solid-State Battery Technology'],
    ['Market Analysis: Home Heat Pumps in the UK (2026)', 'Market Analysis'],
    ['Electric Vehicles (EVs) and Charging Infrastructure', 'Electric Vehicles'],
    ['Policy and Regulation of Autonomous Vehicles Worldwide', 'Policy and Regulation'],
    ['The Future of Vertical Farming and Controlled Environment Agriculture', 'The Future of Vertical Farming'],
    ['Renewables — Offshore Wind, Tidal and Wave Power in Northern Europe', 'Renewables'],
  ])('%s → %s', (input, expected) => {
    const out = shortFolderName(input);
    expect(out).toBe(expected);
    expect(out.length).toBeLessThanOrEqual(32);
    expect(out).not.toMatch(/…$/);
  });

  it('a single very long word is cut, never left empty', () => {
    const out = shortFolderName('Pneumonoultramicroscopicsilicovolcanoconiosis');
    expect(out.length).toBe(32);
  });

  it('nothing usable gives an empty name (the caller skips it)', () => {
    expect(shortFolderName('  🔋  ')).toBe('');
    expect(shortFolderName('...')).toBe('');
  });

  it('a name the user typed is kept as typed (up to 80 characters, no ellipsis)', () => {
    const typed = 'Client projects for the Northern Powerhouse energy retrofit programme 2026';
    expect(typed.length).toBeGreaterThan(60);
    expect(cleanFolderName(typed)).toBe(typed);
    expect(cleanFolderName('Work/Clients')).toBe('Work Clients');
    expect(cleanFolderName('x'.repeat(100))).toHaveLength(80);
  });

  it('auto-filing creates the short path', async () => {
    const choice: PlacementChoice = {
      action: 'new',
      folderId: 'root',
      newPath: ['Energy and Climate: Technologies, Markets and Policy', 'Battery Storage Systems for Homes and the Grid'],
      newEmojis: ['⚡', '🔋'],
      reason: 'New area.',
    };
    const { folderId } = await resolvePlacement(request(), choice);
    const names: string[] = [];
    for (let f = await db.folders.get(folderId); f; f = f.parentId ? await db.folders.get(f.parentId) : undefined) names.unshift(f.name);
    expect(names).toEqual(['Energy and Climate', 'Battery Storage Systems']);
  });

  it('a new folder the user named keeps its full name', async () => {
    const name = 'Client projects for the Northern Powerhouse energy retrofit programme 2026';
    const { folderId } = await resolvePlacement(request({ destination: { mode: 'new-folder', parentId: 'root', name } }));
    expect((await db.folders.get(folderId))?.name).toBe(name);
  });
});

describe('finished-run timing', () => {
  it('a sub-second run reads 0:01, not 0:00 or a dash', () => {
    expect(formatTook(239)).toBe('0:01');
    expect(formatTook(999)).toBe('0:01');
    expect(formatTook(1000)).toBe('0:01');
    expect(formatTook(3400)).toBe('0:03');
    expect(formatTook(61_000)).toBe('1:01');
    expect(formatTook(0)).toBe('0:00');
  });
});

describe('progress of a stopped run', () => {
  it('a cancelled agent counts only the work it did', () => {
    expect(agentProgress(agent('cancelled'), 6)).toBeCloseTo(0.12);
    expect(agentProgress(agent('cancelled', 3), 6)).toBeCloseTo(0.47);
    expect(agentProgress(agent('done'), 6)).toBe(1);
  });

  it('stopping while every agent was still searching does not jump the bar to the end of research', () => {
    const stopped = job({ status: 'cancelled', phase: 'research', agents: [agent('cancelled', 1), agent('cancelled', 2), agent('cancelled'), agent('cancelled')] });
    expect(estimateProgress(stopped)).toBeLessThan(0.3);
  });
});

describe('announcements', () => {
  it('the "Picking up where it left off" toast goes once the run finishes', () => {
    announceResume(job(), () => {});
    expect(useUI.getState().toasts.map((t) => t.title)).toContain('Picking up where it left off');
    announceDone(job({ status: 'done', docId: 'd_test' }));
    const titles = useUI.getState().toasts.map((t) => t.title);
    expect(titles).not.toContain('Picking up where it left off');
    expect(titles).toContain('Research ready');
  });
});

describe('automatic retries are shown where the user looks', () => {
  it('the status line says Claude is busy while waiting, then goes back', async () => {
    const ctx = new JobContext(job({ id: 'j_retry' }), new AbortController());
    ctx.detail('Planning the research');
    ctx.notices('The planner').onRetry?.(1, 40, 'Claude is busy');
    expect(runtime().jobs.j_retry.detail).toBe('Claude is busy. Trying again in 1s');
    expect(ctx.job.log.at(-1)?.message).toBe('The planner: Claude is busy. Trying again in 1s.');
    await new Promise((r) => setTimeout(r, 80));
    expect(runtime().jobs.j_retry.detail).toBe('Planning the research');
    ctx.close();
  });

  it("an agent's retry shows on its card", () => {
    const ctx = new JobContext(job({ id: 'j_agent' }), new AbortController());
    ctx.notices('Market Analyst', 'a1').onRetry?.(1, 2000, "Couldn't reach Claude");
    expect(runtime().jobs.j_agent.agents.a1.activity).toBe("Couldn't reach Claude. Trying again in 2s");
    ctx.close();
  });
});
