import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callClaude, type CallOptions } from '@/ai/call';
import { describeError, isAbortError, setTestFetch } from '@/ai/client';
import { limiterSnapshot } from '@/ai/limiter';
import { retryAfterMs, retryDelay, retryPolicy, sleep, waitUntilReachable } from '@/ai/transport/retry';
import { db } from '@/db/db';
import { setApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import {
  apiErrors,
  createMockFetch,
  errorEvent,
  errorResponse,
  lastUserText,
  messageResponse,
  messageStart,
  networkError,
  scriptEvents,
  sseResponse,
  textEvents,
  type MessageScript,
  type MockHandler,
} from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';
const policy = { ...retryPolicy };

function useMock(handler: MockHandler) {
  const mock = createMockFetch(handler);
  setTestFetch(mock.fetch);
  return mock;
}

const base = (over: Partial<CallOptions> = {}): CallOptions => ({
  kind: 'research',
  model: 'claude-opus-5-5',
  system: 'You are a careful researcher.',
  messages: [{ role: 'user', content: 'Topic: tidal power' }],
  ...over,
});

const ask = (text: string): Partial<CallOptions> => ({ messages: [{ role: 'user', content: text }] });

/** Fail the first `n` requests with `fail`, then answer with `script`. */
function failThen(n: number, fail: () => ReturnType<MockHandler>, script: MessageScript = { blocks: [{ text: 'Recovered.' }] }): MockHandler {
  let count = 0;
  return (req) => (count++ < n ? fail() : messageResponse(req, script));
}

/** What a UI would show: everything streamed after the last onRestart. */
function shownAfterRestarts(log: string[], prefix: string): string {
  const last = log.lastIndexOf('restart');
  return log
    .slice(last + 1)
    .filter((l) => l.startsWith(prefix))
    .map((l) => l.slice(prefix.length))
    .join('');
}

let visibility: DocumentVisibilityState = 'visible';
let online = true;

beforeEach(async () => {
  setApiKey(KEY);
  getSettings().set({ serverFallbacks: true, showThinking: true, maxParallel: 4, monthlyBudgetUsd: 0 });
  Object.assign(retryPolicy, { baseDelayMs: 1, maxDelayMs: 5 });
  visibility = 'visible';
  online = true;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  await db.usage.clear();
});

afterEach(() => {
  setTestFetch(null);
  Object.assign(retryPolicy, policy);
  Reflect.deleteProperty(document, 'visibilityState');
  Reflect.deleteProperty(navigator, 'onLine');
  expect(limiterSnapshot()).toMatchObject({ active: 0, queued: 0 });
});

describe('automatic retries', () => {
  it('retries a 529 and succeeds, honouring retry-after-ms', async () => {
    const mock = useMock(failThen(1, () => apiErrors.overloaded(7)));
    const retries: unknown[][] = [];
    const status: string[] = [];
    const result = await callClaude(base({ onRetry: (...a) => retries.push(a), onStatus: (s) => status.push(s) }));
    expect(result.text).toBe('Recovered.');
    expect(retries).toEqual([[1, 7, 'Claude is busy']]);
    expect(status).toEqual(['running', 'running']);
    expect(mock.messageRequests()).toHaveLength(2);
    expect(result.usage.requests).toBe(1);
  });

  it('retries 429 and 5xx with backoff', async () => {
    const rateLimited = () => errorResponse(429, 'rate_limit_error', 'Slow down.', { headers: { 'retry-after-ms': '3' } });
    useMock(failThen(1, rateLimited));
    const retries: unknown[][] = [];
    await callClaude(base({ onRetry: (...a) => retries.push(a) }));
    expect(retries).toEqual([[1, 3, 'Rate limit reached']]);

    retries.length = 0;
    useMock(failThen(2, () => apiErrors.server()));
    await callClaude(base({ onRetry: (...a) => retries.push(a) }));
    expect(retries.map(([attempt, , reason]) => [attempt, reason])).toEqual([
      [1, 'Claude had a problem'],
      [2, 'Claude had a problem'],
    ]);
    for (const [, wait] of retries) expect(wait).toBeLessThanOrEqual(5);
  });

  it('gives up after four attempts and throws the last error', async () => {
    const mock = useMock(() => apiErrors.server());
    const retries: number[] = [];
    const err = await callClaude(base({ onRetry: (a) => retries.push(a) })).catch((e: unknown) => e);
    expect(describeError(err)).toMatchObject({ kind: 'server', status: 500, retryable: true });
    expect(mock.messageRequests()).toHaveLength(4);
    expect(retries).toEqual([1, 2, 3]);
  });

  it.each([
    ['401', apiErrors.auth, 'auth'],
    ['403', apiErrors.permission, 'permission'],
    ['404', () => apiErrors.notFound('claude-opus-5-5'), 'not_found'],
    ['400', () => apiErrors.badRequest(), 'invalid_request'],
    ['400 credit balance', apiErrors.creditBalance, 'billing'],
    ['413', apiErrors.tooLarge, 'too_large'],
    ['429 spend limit', apiErrors.spendLimit, 'billing'],
  ] as const)('does not retry %s', async (_name, respond, kind) => {
    const mock = useMock(() => respond());
    const retries: unknown[] = [];
    const err = await callClaude(base({ onRetry: (...a) => retries.push(a) })).catch((e: unknown) => e);
    expect(describeError(err).kind).toBe(kind);
    expect(describeError(err).retryable).toBe(false);
    expect(mock.messageRequests()).toHaveLength(1);
    expect(retries).toEqual([]);
  });

  it('retries a stream that dropped part-way and tells the UI to start over', async () => {
    const script: MessageScript = { blocks: [{ thinking: 'Plan first.' }, { text: 'The full answer arrives in chunks.' }], chunkSize: 8 };
    let n = 0;
    // Chunk 9 is the second text delta: the first try streams "The full answer " and drops.
    const mock = useMock((req) => (n++ === 0 ? sseResponse(scriptEvents(script), { failAfter: 9 }) : messageResponse(req, script)));
    const log: string[] = [];
    const result = await callClaude(
      base({
        onText: (d) => log.push(`text:${d}`),
        onThinking: (d) => log.push(`thinking:${d}`),
        onRestart: () => log.push('restart'),
        onRetry: (attempt, _wait, reason) => log.push(`retry:${attempt}:${reason}`),
      }),
    );
    expect(mock.messageRequests()).toHaveLength(2);
    expect(log.slice(0, 5)).toEqual(['thinking:Plan first.', 'text:The full', 'text: answer ', "retry:1:Couldn’t reach Claude", 'restart']);
    expect(log.filter((l) => l === 'restart')).toHaveLength(1);
    expect(shownAfterRestarts(log, 'text:')).toBe(result.text);
    expect(shownAfterRestarts(log, 'thinking:')).toBe('Plan first.');
    expect(result.text).toBe('The full answer arrives in chunks.');
    // The dropped try was billed for its input too.
    expect(result.usage.requests).toBe(2);
    expect(result.usage.inputTokens).toBe(2_400);
    expect(await db.usage.count()).toBe(2);
  });

  it('retries after an error event inside an otherwise healthy stream', async () => {
    let n = 0;
    useMock((req) =>
      n++ === 0
        ? sseResponse([messageStart(), ...textEvents(0, 'Partial answer'), errorEvent('overloaded_error', 'Overloaded')])
        : messageResponse(req, { blocks: [{ text: 'Complete answer.' }] }),
    );
    const log: string[] = [];
    const result = await callClaude(
      base({ onText: (d) => log.push(`text:${d}`), onRestart: () => log.push('restart'), onRetry: (a, _w, reason) => log.push(`retry:${a}:${reason}`) }),
    );
    expect(log).toContain('retry:1:Claude is busy');
    expect(shownAfterRestarts(log, 'text:')).toBe('Complete answer.');
    expect(result.text).toBe('Complete answer.');
  });

  it('retries a stream that closed early without an error', async () => {
    const script: MessageScript = { blocks: [{ text: 'An answer that gets cut short the first time.' }], chunkSize: 10 };
    let n = 0;
    const mock = useMock((req) => (n++ === 0 ? sseResponse(scriptEvents(script).slice(0, 5)) : messageResponse(req, script)));
    const log: string[] = [];
    const result = await callClaude(
      base({ onText: (d) => log.push(`text:${d}`), onRestart: () => log.push('restart'), onRetry: (a, _w, reason) => log.push(`retry:${a}:${reason}`) }),
    );
    expect(mock.messageRequests()).toHaveLength(2);
    expect(log).toContain('retry:1:Connection interrupted');
    expect(shownAfterRestarts(log, 'text:')).toBe(result.text);
    expect(result.text).toBe('An answer that gets cut short the first time.');
  });

  it('does not call onRestart when nothing was streamed before the failure', async () => {
    useMock(failThen(1, () => apiErrors.overloaded(0)));
    const restarts: number[] = [];
    await callClaude(base({ onRestart: () => restarts.push(1) }));
    expect(restarts).toEqual([]);
  });

  it('re-sends the text of completed continuation rounds after a restart', async () => {
    let n = 0;
    const first: MessageScript = { blocks: [{ text: 'Round one.' }, { toolUse: { name: 'web_search', input: { query: 'q' } } }], stopReason: 'pause_turn' };
    const second: MessageScript = { blocks: [{ text: 'Round two text.' }], chunkSize: 6 };
    useMock((req) => {
      n++;
      if (n === 1) return messageResponse(req, first);
      if (n === 2) return sseResponse(scriptEvents(second), { failAfter: 4 });
      return messageResponse(req, second);
    });
    const log: string[] = [];
    const result = await callClaude(base({ web: { search: { maxUses: 2 } }, onText: (d) => log.push(`text:${d}`), onRestart: () => log.push('restart') }));
    expect(log.filter((l) => l === 'restart')).toHaveLength(1);
    expect(shownAfterRestarts(log, 'text:')).toBe(result.text);
    expect(result.text).toBe('Round one.\n\nRound two text.');
  });
});

describe('network failures, visibility and cancelling', () => {
  it('waits until the app is visible again before retrying a network failure', async () => {
    const mock = useMock(
      failThen(1, () => {
        throw networkError();
      }),
    );
    visibility = 'hidden';
    const retries: unknown[] = [];
    const call = callClaude(base({ onRetry: (...a) => retries.push(a) }));
    await vi.waitFor(() => expect(mock.messageRequests()).toHaveLength(1));
    await sleep(30);
    expect(mock.messageRequests()).toHaveLength(1);
    expect(retries).toEqual([]);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await call).text).toBe('Recovered.');
    expect(retries).toHaveLength(1);
  });

  it('keeps a research run going longer while nothing gets through at all', async () => {
    const unreachable = () => {
      throw networkError();
    };
    const run = useMock(unreachable);
    await expect(callClaude(base({ jobId: 'job_1' }))).rejects.toThrow();
    expect(run.messageRequests()).toHaveLength(8);
    const oneOff = useMock(unreachable);
    await expect(callClaude(base())).rejects.toThrow();
    expect(oneOff.messageRequests()).toHaveLength(4);
    // Other failures of a run are not retried any longer than before.
    const failing = useMock(() => apiErrors.server());
    await expect(callClaude(base({ jobId: 'job_1' }))).rejects.toThrow();
    expect(failing.messageRequests()).toHaveLength(4);
    const recovered = useMock(failThen(6, unreachable as () => ReturnType<MockHandler>));
    expect((await callClaude(base({ jobId: 'job_1' }))).text).toBe('Recovered.');
    expect(recovered.messageRequests()).toHaveLength(7);
  });

  it('waits until the device is back online', async () => {
    const mock = useMock(
      failThen(1, () => {
        throw networkError();
      }),
    );
    online = false;
    const reasons: string[] = [];
    const call = callClaude(base({ onRetry: (_a, _w, reason) => reasons.push(reason) }));
    await vi.waitFor(() => expect(mock.messageRequests()).toHaveLength(1));
    await sleep(30);
    expect(mock.messageRequests()).toHaveLength(1);
    online = true;
    window.dispatchEvent(new Event('online'));
    expect((await call).text).toBe('Recovered.');
    expect(reasons).toEqual(["You’re offline"]);
  });

  it('does not send anything when already cancelled', async () => {
    const mock = useMock(() => apiErrors.server());
    const err = await callClaude(base({ signal: AbortSignal.abort() })).catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(mock.requests).toHaveLength(0);
  });

  it('stops at once when cancelled mid-stream', async () => {
    const controller = new AbortController();
    useMock(() => sseResponse(scriptEvents({ blocks: [{ text: 'x'.repeat(400) }], chunkSize: 10 }), { delayMs: 25 }));
    const text: string[] = [];
    const started = Date.now();
    const err = await callClaude(
      base({
        signal: controller.signal,
        onText: (d) => {
          text.push(d);
          if (text.length === 2) controller.abort();
        },
      }),
    ).catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(describeError(err).kind).toBe('aborted');
    expect(text).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('cancels during the wait before a retry', async () => {
    const controller = new AbortController();
    const mock = useMock(() => apiErrors.overloaded(60_000));
    const started = Date.now();
    const err = await callClaude(base({ signal: controller.signal, onRetry: () => controller.abort() })).catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(mock.messageRequests()).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('cancels while waiting to become reachable again', async () => {
    const controller = new AbortController();
    useMock(() => {
      throw networkError();
    });
    visibility = 'hidden';
    const call = callClaude(base({ signal: controller.signal }));
    await sleep(20);
    controller.abort();
    expect(isAbortError(await call.catch((e: unknown) => e))).toBe(true);
  });
});

describe('concurrency limit', () => {
  it('queues requests over settings.maxParallel and can cancel a queued one', async () => {
    getSettings().set({ maxParallel: 1 });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const mock = useMock(async (req) => {
      if (lastUserText(req) === 'first') await gate;
      return messageResponse(req, { blocks: [{ text: `done ${lastUserText(req)}` }] });
    });
    const statusA: string[] = [];
    const statusB: string[] = [];
    const statusC: string[] = [];
    const a = callClaude(base({ ...ask('first'), onStatus: (s) => statusA.push(s) }));
    await vi.waitFor(() => expect(mock.messageRequests()).toHaveLength(1));
    const controller = new AbortController();
    const b = callClaude(base({ ...ask('second'), signal: controller.signal, onStatus: (s) => statusB.push(s) }));
    const c = callClaude(base({ ...ask('third'), onStatus: (s) => statusC.push(s) }));
    await vi.waitFor(() => expect(limiterSnapshot()).toMatchObject({ active: 1, queued: 2, limit: 1 }));
    expect(statusB).toEqual(['queued']);
    controller.abort();
    expect(isAbortError(await b.catch((e: unknown) => e))).toBe(true);
    expect(limiterSnapshot()).toMatchObject({ active: 1, queued: 1 });
    open();
    expect((await a).text).toBe('done first');
    expect((await c).text).toBe('done third');
    expect(statusA).toEqual(['running']);
    expect(statusC).toEqual(['queued', 'running']);
    expect(mock.messageRequests().map(lastUserText)).toEqual(['first', 'third']);
  });

  it('frees its slot while waiting to retry', async () => {
    getSettings().set({ maxParallel: 1 });
    let failedA = false;
    const mock = useMock((req) => {
      if (lastUserText(req) === 'A' && !failedA) {
        failedA = true;
        return apiErrors.overloaded(100);
      }
      return messageResponse(req, { blocks: [{ text: `done ${lastUserText(req)}` }] });
    });
    let b: Promise<unknown> | undefined;
    // B starts while A waits to retry: it must not have to wait for A's slot.
    const a = callClaude(base({ ...ask('A'), onRetry: () => (b = callClaude(base(ask('B')))) }));
    await a;
    await b;
    expect(mock.messageRequests().map(lastUserText)).toEqual(['A', 'B', 'A']);
  });
});

describe('retry helpers', () => {
  it('reads retry-after-ms, retry-after seconds and dates', () => {
    expect(retryAfterMs(new Headers({ 'retry-after-ms': '250' }))).toBe(250);
    expect(retryAfterMs(new Headers({ 'retry-after': '3' }))).toBe(3_000);
    expect(retryAfterMs(new Headers({ 'retry-after-ms': 'soon', 'retry-after': '2' }))).toBe(2_000);
    const date = retryAfterMs(new Headers({ 'retry-after': new Date(Date.now() + 10_000).toUTCString() }));
    expect(date).toBeGreaterThan(8_000);
    expect(date).toBeLessThanOrEqual(10_000);
    expect(retryAfterMs(new Headers({ 'retry-after': 'not a date' }))).toBeUndefined();
    expect(retryAfterMs(new Headers())).toBeUndefined();
    expect(retryAfterMs(undefined)).toBeUndefined();
  });

  it('backs off exponentially with jitter and caps server hints', () => {
    Object.assign(retryPolicy, policy);
    for (let i = 0; i < 20; i++) {
      const first = retryDelay(1);
      expect(first).toBeGreaterThanOrEqual(1_500);
      expect(first).toBeLessThanOrEqual(2_500);
      const third = retryDelay(3);
      expect(third).toBeGreaterThanOrEqual(6_000);
      expect(third).toBeLessThanOrEqual(10_000);
      expect(retryDelay(10)).toBeLessThanOrEqual(37_500);
    }
    expect(retryDelay(1, 500)).toBe(500);
    expect(retryDelay(1, 10 * 60_000)).toBe(policy.maxRetryAfterMs);
  });

  it('sleep and waitUntilReachable reject on abort', async () => {
    await expect(sleep(5)).resolves.toBeUndefined();
    await expect(sleep(5, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(await waitUntilReachable()).toBe(false);
    visibility = 'hidden';
    await expect(waitUntilReachable(AbortSignal.timeout(10))).rejects.toMatchObject({ name: 'AbortError' });
  });
});
