import { describe, expect, it } from 'vitest';
import {
  agentCounts,
  agentProgress,
  approxWords,
  currentPhaseIndex,
  estimateProgress,
  fallbackDetail,
  isActiveStatus,
  isFinishedStatus,
  jobTiming,
  remainingMs,
  wordTarget,
  writeFraction,
} from '@/features/research/lib/progress';
import type { AgentState, Job, ResearchRequest } from '@/types';
import { DEFAULT_ROLE_MODELS } from '@/lib/models';

const request = (patch: Partial<ResearchRequest> = {}): ResearchRequest => ({
  topic: 'Solid-state batteries',
  templateId: 'auto',
  depth: 'standard',
  agents: 4,
  models: { ...DEFAULT_ROLE_MODELS },
  effort: 'high',
  webSearch: true,
  webFetch: true,
  searchesPerAgent: 6,
  factCheck: false,
  destination: { mode: 'auto' },
  ...patch,
});

const agent = (id: string, status: AgentState['status'], searches = 0): AgentState => ({
  id,
  status,
  searches: Array.from({ length: searches }, (_, i) => ({ query: `query ${i + 1}`, at: i })),
  sourceUrls: [],
});

const job = (patch: Partial<Job> = {}): Job => ({
  id: 'job_1',
  kind: 'research',
  status: 'researching',
  phase: 'research',
  request: request(),
  title: 'Solid-state batteries',
  agents: [],
  sources: [],
  log: [],
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, webFetches: 0, requests: 0, costUsd: 0 },
  createdAt: 1_000,
  updatedAt: 1_000,
  ...patch,
});

describe('phases', () => {
  it('maps statuses to the stepper', () => {
    expect(currentPhaseIndex({ status: 'queued' })).toBe(0);
    expect(currentPhaseIndex({ status: 'planning' })).toBe(0);
    expect(currentPhaseIndex({ status: 'researching' })).toBe(1);
    expect(currentPhaseIndex({ status: 'writing' })).toBe(2);
    expect(currentPhaseIndex({ status: 'reviewing' })).toBe(3);
    expect(currentPhaseIndex({ status: 'finalizing' })).toBe(4);
    expect(currentPhaseIndex({ status: 'done' })).toBe(5);
  });

  it('remembers where a stopped run was', () => {
    expect(currentPhaseIndex({ status: 'error', phase: 'write' })).toBe(2);
    expect(currentPhaseIndex({ status: 'interrupted', phase: 'research' })).toBe(1);
    expect(currentPhaseIndex({ status: 'cancelled' })).toBe(0);
  });

  it('knows which statuses are live or finished', () => {
    expect(isActiveStatus('writing')).toBe(true);
    expect(isActiveStatus('interrupted')).toBe(false);
    expect(isFinishedStatus('cancelled')).toBe(true);
    expect(isFinishedStatus('interrupted')).toBe(false);
  });
});

describe('progress estimate', () => {
  it('moves running agents along with their searches, capped below done', () => {
    expect(agentProgress(agent('a', 'waiting'), 6)).toBe(0);
    expect(agentProgress(agent('a', 'running'), 6)).toBeCloseTo(0.12);
    expect(agentProgress(agent('a', 'running', 6), 6)).toBeCloseTo(0.82);
    expect(agentProgress(agent('a', 'running', 20), 6)).toBe(0.9);
    expect(agentProgress(agent('a', 'running', 3), 6, false)).toBe(0.5);
    expect(agentProgress(agent('a', 'error'), 6)).toBe(1);
  });

  it('weights each phase', () => {
    expect(estimateProgress(job({ status: 'queued' }))).toBe(0);
    expect(estimateProgress(job({ status: 'planning' }))).toBeCloseTo(0.036);
    const allDone = ['a', 'b', 'c', 'd'].map((id) => agent(id, 'done'));
    expect(estimateProgress(job({ status: 'researching', agents: allDone }))).toBeCloseTo(0.6);
    expect(estimateProgress(job({ status: 'writing', agents: allDone }))).toBeCloseTo(0.6);
    expect(estimateProgress(job({ status: 'done' }))).toBe(1);
  });

  it('counts agents the plan has not created yet as not started', () => {
    const half = job({ status: 'researching', agents: [agent('a', 'done'), agent('b', 'done')] });
    expect(estimateProgress(half)).toBeCloseTo(0.08 + 0.52 * 0.5);
  });

  it('uses the live draft length while writing', () => {
    const chars = Math.round((wordTarget('standard') / 2) * 6.2);
    expect(estimateProgress(job({ status: 'writing' }), chars)).toBeCloseTo(0.6 + 0.28 * 0.5, 2);
    // Falls back to the persisted draft.
    expect(estimateProgress(job({ status: 'writing', draft: 'x'.repeat(chars) }))).toBeCloseTo(0.74, 2);
  });

  it('never reports 100% before the run is done', () => {
    expect(estimateProgress(job({ status: 'finalizing' }))).toBeLessThan(1);
    expect(estimateProgress(job({ status: 'writing' }), 10_000_000)).toBeLessThanOrEqual(0.99);
  });

  it('derives word targets from the depth presets', () => {
    expect(wordTarget('quick')).toBe(1200);
    expect(wordTarget('standard')).toBe(2750);
    expect(wordTarget('deep')).toBe(5250);
    expect(approxWords(620)).toBe(100);
    // "Go deeper" runs write about half as much.
    expect(writeFraction(Math.round(1375 * 6.2), 'standard', 'deepen')).toBe(0.95);
    expect(writeFraction(Math.round(1375 * 6.2), 'standard', 'research')).toBeCloseTo(0.5, 2);
  });
});

describe('agent counts and detail lines', () => {
  it('counts agents, including ones not created yet', () => {
    const j = job({ agents: [agent('a', 'done'), agent('b', 'running'), agent('c', 'waiting'), agent('d', 'error')], request: request({ agents: 6 }) });
    expect(agentCounts(j)).toEqual({ total: 6, done: 1, running: 1, waiting: 3, failed: 1 });
  });

  it('describes a run without live data', () => {
    expect(fallbackDetail(job({ status: 'researching', agents: [agent('a', 'done')] }))).toBe('1 of 4 agents finished');
    expect(fallbackDetail(job({ status: 'writing', kind: 'deepen' }))).toBe('Writing the new sections');
    expect(fallbackDetail(job({ status: 'reviewing', request: request({ factCheck: true }) }))).toMatch(/Fact-checking/);
    expect(fallbackDetail(job({ status: 'interrupted' }))).toBe('Paused when the app closed');
  });
});

describe('timing', () => {
  it('runs the clock while live', () => {
    const t = jobTiming(job({ status: 'researching', startedAt: 10_000 }), 70_000);
    expect(t).toEqual({ start: 10_000, end: 70_000, elapsed: 60_000, live: true });
  });

  it('stops the clock when finished', () => {
    const t = jobTiming(job({ status: 'done', startedAt: 10_000, finishedAt: 130_000 }), 999_999);
    expect(t.elapsed).toBe(120_000);
    expect(t.live).toBe(false);
  });

  it('copes with a start time recorded after the finish', () => {
    const t = jobTiming(job({ status: 'done', createdAt: 0, startedAt: 500_000, finishedAt: 300_000 }), 999_999);
    expect(t.start).toBe(0);
    expect(t.elapsed).toBe(300_000);
  });

  it('only predicts time left once the estimate means something', () => {
    expect(remainingMs(60_000, 0.1)).toBeUndefined();
    expect(remainingMs(10_000, 0.5)).toBeUndefined();
    expect(remainingMs(60_000, 0.99)).toBeUndefined();
    expect(remainingMs(60_000, 0.5)).toBe(60_000);
    expect(remainingMs(90_000, 0.75)).toBe(30_000);
  });
});
