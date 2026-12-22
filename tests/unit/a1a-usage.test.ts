import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { meterMessage, totalOf, type MeteredMessage } from '@/ai/transport/meter';
import { monthToDateSpend, recordUsage, startOfMonth, useMonthSpend, useUsageRecords } from '@/ai/usage';
import { db, kvGet, kvSet } from '@/db/db';
import { formatUsd } from '@/lib/utils';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { UsageRecord } from '@/types';

const MTOK = 1_000_000;

function rec(costUsd: number, over: Partial<UsageRecord> = {}): Omit<UsageRecord, 'id'> {
  return {
    at: Date.now(),
    model: 'claude-opus-5-5',
    kind: 'research',
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
    webFetches: 0,
    costUsd,
    ...over,
  };
}

const titles = () => useUI.getState().toasts.map((t) => t.title);

beforeEach(async () => {
  getSettings().set({ monthlyBudgetUsd: 0 });
  useUI.setState({ toasts: [] });
  await db.usage.clear();
  await db.kv.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('recording usage', () => {
  it('stores records and sums spend for the current local month', async () => {
    const monthStart = startOfMonth();
    await recordUsage(rec(1.25));
    await recordUsage(rec(0.75, { kind: 'chat', jobId: 'job_1' }));
    await recordUsage(rec(50, { at: monthStart - 1 }));
    expect(await db.usage.count()).toBe(3);
    expect(await monthToDateSpend()).toBeCloseTo(2, 9);
    const chat = await db.usage.where('kind').equals('chat').first();
    expect(chat).toMatchObject({ kind: 'chat', jobId: 'job_1', costUsd: 0.75 });
  });

  it('starts months at local midnight on the 1st', () => {
    expect(startOfMonth(new Date(2026, 4, 15, 13, 30).getTime())).toBe(new Date(2026, 4, 1).getTime());
    expect(startOfMonth(new Date(2026, 0, 1, 0, 0, 0).getTime())).toBe(new Date(2026, 0, 1).getTime());
    expect(startOfMonth(new Date(2026, 11, 31, 23, 59, 59).getTime())).toBe(new Date(2026, 11, 1).getTime());
  });
});

describe('monthly budget alert', () => {
  it('alerts once at 80% and once at 100% each month', async () => {
    getSettings().set({ monthlyBudgetUsd: 10 });
    await recordUsage(rec(5));
    expect(titles()).toEqual([]);
    await recordUsage(rec(3.5));
    expect(titles()).toEqual(["You’ve used 80% of your monthly budget"]);
    expect(useUI.getState().toasts[0]).toMatchObject({ tone: 'warning', description: `${formatUsd(8.5)} of ${formatUsd(10)} spent this month.` });
    await recordUsage(rec(0.5));
    expect(titles()).toHaveLength(1);
    await recordUsage(rec(1.5));
    expect(titles()).toEqual(["You’ve used 80% of your monthly budget", 'Monthly budget reached']);
    const reached = useUI.getState().toasts[1];
    expect(reached.duration).toBe(0);
    expect(reached.description).toContain('nothing is blocked');
    await recordUsage(rec(4));
    expect(titles()).toHaveLength(2);
    expect(await kvGet('usage.budgetAlert')).toMatchObject({ level: 1 });
  });

  it('goes straight to the 100% alert when one request crosses both', async () => {
    getSettings().set({ monthlyBudgetUsd: 1 });
    await recordUsage(rec(2));
    expect(titles()).toEqual(['Monthly budget reached']);
  });

  it('alerts again in a new month', async () => {
    getSettings().set({ monthlyBudgetUsd: 10 });
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 3).getTime();
    await recordUsage(rec(9));
    expect(titles()).toHaveLength(1);
    // Last month's spend doesn't count, and last month's alert doesn't silence this one.
    await recordUsage(rec(8.5, { at: nextMonth }));
    expect(titles()).toEqual(["You’ve used 80% of your monthly budget", "You’ve used 80% of your monthly budget"]);
  });

  it('remembers alerts already shown this month (across reloads)', async () => {
    getSettings().set({ monthlyBudgetUsd: 10 });
    const d = new Date();
    await kvSet('usage.budgetAlert', { month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, level: 0.8 });
    await recordUsage(rec(9));
    expect(titles()).toEqual([]);
    await recordUsage(rec(2));
    expect(titles()).toEqual(['Monthly budget reached']);
  });

  it('shows each alert once when parallel requests cross it together', async () => {
    getSettings().set({ monthlyBudgetUsd: 10 });
    await Promise.all(Array.from({ length: 6 }, () => recordUsage(rec(2))));
    const shown = titles();
    expect(new Set(shown).size).toBe(shown.length);
    expect(shown[shown.length - 1]).toBe('Monthly budget reached');
  });

  it('never alerts without a budget', async () => {
    await recordUsage(rec(500));
    expect(titles()).toEqual([]);
  });
});

describe('usage hooks', () => {
  it('useMonthSpend and useUsageRecords update live', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    const root = createRoot(container);
    const since = startOfMonth();
    function Probe() {
      const spend = useMonthSpend();
      const records = useUsageRecords(since);
      return createElement('span', null, `${spend === undefined ? '…' : spend.toFixed(2)} / ${records?.length ?? '…'}`);
    }
    await act(async () => root.render(createElement(Probe)));
    await vi.waitFor(() => expect(container.textContent).toBe('0.00 / 0'));
    await act(async () => {
      await recordUsage(rec(1.5));
      await recordUsage(rec(99, { at: since - 1 }));
    });
    await vi.waitFor(() => expect(container.textContent).toBe('1.50 / 1'));
    await act(async () => root.unmount());
  });
});

describe('meterMessage', () => {
  const msg = (over: Partial<MeteredMessage>): MeteredMessage => ({ model: 'claude-opus-5-5', content: [], stop_reason: 'end_turn', ...over });

  it('prices tokens, cache and searches for the answering model, one request', () => {
    const parts = meterMessage(
      msg({
        usage: {
          input_tokens: MTOK,
          output_tokens: MTOK,
          cache_read_input_tokens: MTOK,
          cache_creation_input_tokens: MTOK,
          server_tool_use: { web_search_requests: 3, web_fetch_requests: 2 },
        },
      }),
    );
    expect(parts).toHaveLength(1);
    expect(parts[0].model).toBe('claude-opus-5-5');
    expect(parts[0].usage).toMatchObject({ inputTokens: MTOK, outputTokens: MTOK, cacheReadTokens: MTOK, cacheWriteTokens: MTOK, webSearches: 3, webFetches: 2, requests: 1 });
    // $4 in + $20 out + $0.20 cache read + $5 cache write + 3 searches at $0.01.
    expect(parts[0].usage.costUsd).toBeCloseTo(29.23, 9);
  });

  it('uses the higher price tier of a long prompt, counting everything that was read', () => {
    const [part] = meterMessage(
      msg({
        model: 'claude-haiku-5-5',
        usage: { input_tokens: 10_000, output_tokens: 0, cache_read_input_tokens: 200_000, cache_creation_input_tokens: 100_000 },
      }),
    );
    expect(part.usage.costUsd).toBeCloseTo(0.0775, 9);
    const [short] = meterMessage(msg({ model: 'claude-haiku-5-5', usage: { input_tokens: 90_000, output_tokens: 1000 } }));
    expect(short.usage.costUsd).toBeCloseTo(0.0095, 9);
  });

  it('bills every attempt of a tool loop, and judges only the one that was declined by its category', () => {
    const run = (category: string) => meterMessage(
      msg({
        model: 'claude-opus-4-8',
        content: [{ type: 'fallback', from: { model: 'claude-opus-5-5' }, trigger: { category } } as { type: string }],
        usage: {
          iterations: [
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 1000, output_tokens: 0 },
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 9000, output_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 500, output_tokens: 100 },
          ],
        },
      }),
    );
    const opus = (category: string) => run(category).find((p) => p.model === 'claude-opus-5-5')?.usage.inputTokens;
    expect(opus('bio')).toBe(10_000);
    // The first attempt ended in a search, not a refusal, so only the second one is free.
    expect(opus('cyber')).toBe(1000);
    expect(run('cyber').find((p) => p.model === 'claude-opus-4-8')?.usage).toMatchObject({ inputTokens: 500, outputTokens: 100, requests: 1 });
  });

  it('skips refusals before any output except billed categories', () => {
    const refusal = (category: string, output: number) =>
      totalOf(meterMessage(msg({ stop_reason: 'refusal', stop_details: { category }, usage: { input_tokens: MTOK, output_tokens: output } })));
    expect(refusal('cyber', 0)).toMatchObject({ inputTokens: 0, costUsd: 0, requests: 1 });
    expect(refusal('general_harms', 0).costUsd).toBe(0);
    for (const billed of ['bio', 'frontier_llm', 'reasoning_extraction']) expect(refusal(billed, 0).costUsd).toBeCloseTo(4, 9);
    // A refusal after some output is billed whatever the category.
    expect(refusal('cyber', 1000).costUsd).toBeCloseTo(4 + 0.02, 9);
  });

  it('splits fallback attempts by model and bills declined attempts by their category', () => {
    const iterations = (firstOutput: number) => [
      { type: 'message', model: 'claude-fable-5-2', input_tokens: MTOK, output_tokens: firstOutput },
      { type: 'fallback_message', model: 'claude-opus-5-5', input_tokens: MTOK, output_tokens: 0 },
      { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: MTOK, output_tokens: MTOK },
    ];
    const content = (first: string, second: string) => [
      { type: 'fallback', trigger: { category: first } },
      { type: 'fallback', trigger: { category: second } },
      { type: 'text' },
    ];
    const run = (firstOutput: number, first: string, second: string) =>
      meterMessage(
        msg({ model: 'claude-opus-4-8', content: content(first, second), usage: { iterations: iterations(firstOutput), server_tool_use: { web_search_requests: 1, web_fetch_requests: 0 } } }),
      );

    // Both declined before output in an unbilled category: only the answering model is billed.
    const unbilled = run(0, 'cyber', 'cyber');
    expect(unbilled.map((p) => p.model)).toEqual(['claude-opus-4-8']);
    expect(unbilled[0].usage).toMatchObject({ inputTokens: MTOK, outputTokens: MTOK, webSearches: 1, requests: 1 });

    // Output before the handoff, and a billed category, are charged at each model's prices.
    const billed = run(500, 'cyber', 'bio');
    expect(billed.map((p) => p.model).sort()).toEqual(['claude-fable-5-2', 'claude-opus-4-8', 'claude-opus-5-5']);
    const fable = billed.find((p) => p.model === 'claude-fable-5-2')!.usage;
    expect(fable.costUsd).toBeCloseTo(8 + (500 * 40) / MTOK, 9);
    expect(fable.requests).toBe(0);
    expect(billed.find((p) => p.model === 'claude-opus-5-5')!.usage.costUsd).toBeCloseTo(4, 9);
    expect(totalOf(billed).requests).toBe(1);
  });

  it('skips a final refusal in an unbilled category even with iterations', () => {
    const parts = meterMessage(
      msg({
        model: 'claude-opus-4-8',
        stop_reason: 'refusal',
        stop_details: { category: 'cyber' },
        content: [{ type: 'fallback' }],
        usage: {
          iterations: [
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 100, output_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 100, output_tokens: 0 },
          ],
        },
      }),
    );
    expect(totalOf(parts)).toMatchObject({ inputTokens: 0, costUsd: 0, requests: 1 });
  });

  it('meters a partial snapshot of a failed stream', () => {
    const parts = meterMessage(msg({ stop_reason: null, usage: { input_tokens: 2000, output_tokens: 1 } }));
    expect(totalOf(parts)).toMatchObject({ inputTokens: 2000, outputTokens: 1, requests: 1 });
  });
});
