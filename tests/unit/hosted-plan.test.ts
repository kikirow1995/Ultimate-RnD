import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hosted', () => ({ HOSTED: true }));

import { callClaude as call, callStructured } from '@/ai/call';
import { describeError } from '@/ai/client';
import { answerBlocks, MAX_PROMPT_BYTES, planTurns, resetPlanPause, visibleText } from '@/ai/transport/plan';
import { usePlan } from '@/hosted/plan';
import { z } from 'zod';
import { fakeSample, installClaude, type Answer } from '../mocks/claude';

let answer: Answer;
const { sample, calls } = fakeSample((turns, options) => answer(turns, options));
installClaude({ sample });
const plan = (next: Answer) => {
  answer = next;
  calls.length = 0;
  return { calls };
};
const base = { system: 'You are a researcher.', messages: [{ role: 'user' as const, content: 'Tell me about tea.' }], model: 'claude-opus-5-6', kind: 'research' as const };

beforeEach(() => {
  resetPlanPause();
});

describe('asking Claude on the plan', () => {
  it('turns marked addresses into citations, only for pages it really found', async () => {
    const text = 'Tea is old [[https://tea.example/history]]. It is popular [[https://made.up/page]].';
    const { calls } = plan((_t, o) => {
      o.onText?.({ text: 'Tea is old [[https://tea.exa', delta: '' });
      o.onText?.({ text, delta: '' });
      return { text, truncated: false, modelApplied: 'claude-opus-5-6', sources: [{ url: 'https://tea.example/history', title: 'History of tea' }] };
    });
    let shown = '';
    const res = await call({ ...base, effort: 'max', web: { search: true, maxSearches: 3 }, onText: (d) => (shown += d), onRestart: () => (shown = '') });
    expect(res.text).toBe('Tea is old. It is popular.');
    expect(shown).toBe(res.text);
    expect(res.citations.map((c) => c.url)).toEqual(['https://tea.example/history']);
    expect(res.usage.costUsd).toBe(0);
    expect(calls[0].options).toMatchObject({ webSearch: true, effort: 'high', modelTier: 'complex', cache: false });
    expect(calls[0].turns[0].role).toBe('user');
    expect(calls[0].turns[calls[0].turns.length - 1].role).toBe('user');
  });

  it('reads JSON answers', async () => {
    plan(() => ({ text: '```json\n{"n": 3}\n```', truncated: false }));
    const res = await callStructured({ ...base, schema: z.object({ n: z.number() }) });
    expect(res.data).toEqual({ n: 3 });
  });

  it('never sends a failed request again, and pauses after the plan’s limit', async () => {
    const { calls } = plan(() => Promise.reject({ code: 'rate_limited', message: 'x', reason: 'usage_limit' }));
    const err = await call(base).catch((e: unknown) => e);
    expect(describeError(err).kind).toBe('plan_limit');
    await expect(call(base)).rejects.toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('says so when permission is refused', async () => {
    plan(() => Promise.reject({ code: 'not_granted', message: 'x' }));
    const err = await call(base).catch((e: unknown) => e);
    expect(usePlan.getState().status).toBe('declined');
    expect(describeError(err).message).not.toMatch(/API key/i);
  });

  it('stops when cancelled', async () => {
    plan(() => Promise.reject({ code: 'cancelled', message: 'x' }));
    await expect(call(base)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('fits long material under the limit and keeps the instructions whole', () => {
    const turns = planTurns({ system: 'S'.repeat(20_000), messages: [{ role: 'user', content: 'é'.repeat(200_000) }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'Now write.' }] }, false, false);
    expect(turns.reduce((n, t) => n + new TextEncoder().encode(t.content).length, 0)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
    expect(turns[0].content).toContain('S'.repeat(20_000));
    expect(turns[turns.length - 1].content).toBe('Now write.');
  });

  it('holds back a half-written mark but not ordinary brackets', () => {
    expect(visibleText('Up [[htt')).toBe('Up');
    expect(visibleText('A list [1] and [x')).toBe('A list [1] and [x');
    expect(answerBlocks('No marks.', [])).toEqual([{ type: 'text', text: 'No marks.' }]);
  });
});
