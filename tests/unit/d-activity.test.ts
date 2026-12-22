import { describe, expect, it } from 'vitest';
import type { AgentState, Job } from '@/types';
import { DEFAULT_ROLE_MODELS } from '@/lib/models';
import { activitySections, dayKey, groupByDay, isClearable, matchesFilter, needsAttention, whenLabel } from '@/features/research/lib/group';
import { activityLine, agentError, agentViews, displayStatus, thinkingTail } from '@/features/research/mission/agentView';

const NOW = new Date(2026, 11, 18, 15, 0).getTime();
const DAY = 86_400_000;

const job = (id: string, patch: Partial<Job> = {}): Job => ({
  id,
  kind: 'research',
  status: 'done',
  request: {
    topic: id,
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
  },
  title: id,
  agents: [],
  sources: [],
  log: [],
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, webFetches: 0, requests: 0, costUsd: 0 },
  createdAt: NOW - DAY,
  updatedAt: NOW - DAY,
  ...patch,
});

const agentState = (patch: Partial<AgentState> = {}): AgentState => ({ id: 'a1', status: 'running', searches: [], sourceUrls: [], ...patch });

describe('filters', () => {
  it('sorts statuses into filters', () => {
    expect(matchesFilter({ status: 'writing' }, 'running')).toBe(true);
    expect(matchesFilter({ status: 'interrupted' }, 'running')).toBe(false);
    for (const status of ['interrupted', 'error', 'cancelled'] as const) expect(matchesFilter({ status }, 'unfinished'), status).toBe(true);
    expect(matchesFilter({ status: 'done' }, 'unfinished')).toBe(false);
    expect(matchesFilter({ status: 'writing' }, 'unfinished')).toBe(false);
    expect(matchesFilter({ status: 'error' }, 'all')).toBe(true);
  });

  it('flags paused runs and failures not yet seen', () => {
    expect(needsAttention({ status: 'interrupted' })).toBe(true);
    expect(needsAttention({ status: 'error' })).toBe(true);
    expect(needsAttention({ status: 'error', seen: true })).toBe(false);
    expect(needsAttention({ status: 'done' })).toBe(false);
  });

  it('only clears runs that are over', () => {
    expect(isClearable({ status: 'done' })).toBe(true);
    expect(isClearable({ status: 'cancelled' })).toBe(true);
    expect(isClearable({ status: 'interrupted' })).toBe(false);
    expect(isClearable({ status: 'researching' })).toBe(false);
  });
});

describe('grouping by day', () => {
  it('names days relative to now', () => {
    expect(dayKey(NOW - 60_000, NOW)).toBe('today');
    expect(dayKey(new Date(2026, 11, 17, 23, 59).getTime(), NOW)).toBe('yesterday');
    expect(dayKey(NOW - 4 * DAY, NOW)).toBe('week');
    expect(dayKey(NOW - 30 * DAY, NOW)).toBe('earlier');
  });

  it('groups newest first and drops empty groups', () => {
    const items = [NOW - 30 * DAY, NOW - 1000, NOW - 2000, NOW - 4 * DAY];
    const groups = groupByDay(items, (t) => t, NOW);
    expect(groups.map((g) => g.label)).toEqual(['Today', 'This week', 'Earlier']);
    expect(groups[0].items).toEqual([NOW - 1000, NOW - 2000]);
  });

  it('builds the activity sections', () => {
    const jobs = [
      job('running', { status: 'researching', createdAt: NOW - 1000 }),
      job('paused', { status: 'interrupted' }),
      job('failed', { status: 'error', finishedAt: NOW - 2 * DAY }),
      job('done-today', { finishedAt: NOW - 3_600_000 }),
      job('done-old', { finishedAt: NOW - 40 * DAY }),
    ];
    const all = activitySections(jobs, 'all', NOW);
    expect(all.running.map((j) => j.id)).toEqual(['running']);
    expect(all.attention.map((j) => j.id).sort()).toEqual(['failed', 'paused']);
    expect(all.finished.map((g) => [g.label, g.items.map((j) => j.id)])).toEqual([
      ['Today', ['done-today']],
      ['Earlier', ['done-old']],
    ]);
    expect(all.counts).toEqual({ all: 5, running: 1, done: 2, unfinished: 2 });
    const unfinished = activitySections(jobs, 'unfinished', NOW);
    expect(unfinished.running).toEqual([]);
    expect(unfinished.attention.map((j) => j.id).sort()).toEqual(['failed', 'paused']);
    expect(unfinished.finished).toEqual([]);
  });
});

describe('list times', () => {
  it('shows finished runs by when they ended and paused runs by when they started', () => {
    expect(whenLabel({ status: 'done', createdAt: NOW - 3 * 3_600_000, finishedAt: NOW - 60_000 * 5, updatedAt: NOW }, NOW)).toBe('5m ago');
    const paused = { status: 'interrupted' as const, createdAt: NOW - DAY, startedAt: NOW - DAY, updatedAt: NOW };
    expect(whenLabel(paused, NOW)).toBe('Started yesterday');
    expect(whenLabel({ ...paused, startedAt: NOW - 10_000 }, NOW)).toBe('Started just now');
  });
});

describe('agent cards', () => {
  it('pairs agents with their briefs', () => {
    const j = job('j', {
      agents: [agentState({ id: 'a2' }), agentState({ id: 'a1' })],
      plan: {
        title: 't',
        subtitle: 's',
        emoji: '🔋',
        objective: 'o',
        outline: [],
        dataWishlist: [],
        agents: [
          { id: 'a1', name: 'Analyst', role: 'r', focus: 'f', instructions: 'i', queries: [] },
          { id: 'a2', name: 'Scout', role: 'r', focus: 'f', instructions: 'i', queries: [] },
        ],
      },
    });
    expect(agentViews(j).map((v) => [v.state.id, v.brief?.name, v.index])).toEqual([
      ['a2', 'Scout', 0],
      ['a1', 'Analyst', 1],
    ]);
  });

  it('shows running agents of a stopped run as paused', () => {
    expect(displayStatus('running', false)).toBe('paused');
    expect(displayStatus('running', true)).toBe('running');
    expect(displayStatus('done', false)).toBe('done');
  });

  it('says what an agent is doing', () => {
    const live = { activity: 'Reading: “Solid electrolytes”', thinking: '', text: '', lastResults: [] };
    expect(activityLine(agentState(), 'running', live)).toBe('Reading: “Solid electrolytes”');
    expect(activityLine(agentState({ searches: [{ query: 'toyota battery', at: 1 }] }), 'running', undefined)).toBe('Searching: “toyota battery”');
    expect(activityLine(agentState({ sourceUrls: ['a', 'b'] }), 'done', undefined)).toBe('Finished with 2 sources');
    expect(activityLine(agentState({ error: 'Rate limited' }), 'error', undefined)).toBe('Rate limited');
  });

  it('says that a working agent is waiting while the device is offline', () => {
    const live = { activity: 'Reading: “Solid electrolytes”' };
    expect(activityLine(agentState(), 'running', live, true)).toBe('Waiting for a connection');
    expect(activityLine(agentState({ sourceUrls: ['a'] }), 'done', undefined, true)).toBe('Finished with 1 source');
  });

  it('leaves out advice to try again, which one agent can’t do', () => {
    expect(agentError('Anthropic’s servers are overloaded right now. Try again in a minute.')).toBe('Anthropic’s servers are overloaded right now.');
    expect(agentError('The answer stopped part-way. Try again.')).toBe('The answer stopped part-way.');
    expect(agentError('Too many requests at once. Wait a moment, or lower parallel requests in Settings.')).toBe('Too many requests at once.');
    // Advice that says more than "again" stays, and so does a message that is nothing but advice.
    for (const kept of ['Check your internet connection and try again.', 'Reconnect to the internet and try again.', 'Try again.', 'Claude declined to research this topic.']) {
      expect(agentError(kept)).toBe(kept);
    }
  });

  it('keeps the end of long reasoning, from a word boundary', () => {
    expect(thinkingTail('short thought')).toBe('short thought');
    const long = `${'alpha beta gamma '.repeat(30)}final words`;
    const tail = thinkingTail(long, 60);
    expect(tail.startsWith('…')).toBe(true);
    expect(tail.endsWith('final words')).toBe(true);
    expect(tail.length).toBeLessThanOrEqual(61);
    expect(tail[1]).not.toBe(' ');
  });
});
