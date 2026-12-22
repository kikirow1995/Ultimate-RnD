import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callClaude, type CallOptions } from '@/ai/call';
import { describeError, NoApiKeyError, setTestFetch, UnfinishedTurnError } from '@/ai/client';
import { db } from '@/db/db';
import { clearApiKey, setApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import {
  createMockFetch,
  messageResponse,
  sourcesFor,
  type MessageScript,
  type MockHandler,
  type MockRequest,
} from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';

function useMock(handler: MockHandler) {
  const mock = createMockFetch(handler);
  setTestFetch(mock.fetch);
  return mock;
}

/** Answer the n-th /v1/messages request with the n-th script (the last one repeats). */
function scripts(...list: MessageScript[]): MockHandler {
  let n = 0;
  return (req) => messageResponse(req, list[Math.min(n++, list.length - 1)]);
}

const base = (over: Partial<CallOptions> = {}): CallOptions => ({
  kind: 'research',
  model: 'claude-opus-5-5',
  system: 'You are a careful researcher.',
  messages: [{ role: 'user', content: 'Topic: tidal power' }],
  ...over,
});

beforeEach(async () => {
  setApiKey(KEY);
  getSettings().set({ serverFallbacks: true, showThinking: true, maxParallel: 4, monthlyBudgetUsd: 0, liveModels: [] });
  await db.usage.clear();
});

afterEach(() => {
  setTestFetch(null);
});

describe('callClaude: streaming', () => {
  it('streams thinking and text and returns the final text', async () => {
    const mock = useMock(scripts({ blocks: [{ thinking: 'Let me think about tides.' }, { text: 'Tidal power is predictable and clean.' }] }));
    const thinking: string[] = [];
    const text: string[] = [];
    const status: string[] = [];
    const result = await callClaude(base({ onThinking: (d) => thinking.push(d), onText: (d) => text.push(d), onStatus: (s) => status.push(s) }));
    expect(result.text).toBe('Tidal power is predictable and clean.');
    expect(text.join('')).toBe(result.text);
    expect(text.length).toBeGreaterThan(1);
    expect(thinking.join('')).toBe('Let me think about tides.');
    expect(result.stopReason).toBe('end_turn');
    expect(result.refused).toBe(false);
    expect(result.model).toBe('claude-opus-5-5');
    expect(result.content.map((b) => b.type)).toEqual(['thinking', 'text']);
    expect(result.content[0]).toMatchObject({ type: 'thinking', signature: 'sig_mock_thinking' });
    expect(status).toEqual(['running']);
    expect(mock.messageRequests()).toHaveLength(1);
  });

  it('keeps streaming when a handler throws', async () => {
    useMock(scripts({ blocks: [{ text: 'Still works.' }] }));
    const errors = console.error;
    console.error = () => {};
    try {
      const result = await callClaude(
        base({
          onText: () => {
            throw new Error('UI bug');
          },
        }),
      );
      expect(result.text).toBe('Still works.');
    } finally {
      console.error = errors;
    }
  });

  it('returns partial text with stopReason max_tokens', async () => {
    useMock(scripts({ blocks: [{ text: 'A long answer that stops' }], stopReason: 'max_tokens' }));
    const result = await callClaude(base());
    expect(result.stopReason).toBe('max_tokens');
    expect(result.text).toBe('A long answer that stops');
  });

  it('throws NoApiKeyError without a key', async () => {
    clearApiKey();
    const err = await callClaude(base()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NoApiKeyError);
    expect(describeError(err).kind).toBe('no_key');
  });
});

describe('callClaude: request parameters', () => {
  const capture = async (over: Partial<CallOptions> = {}): Promise<MockRequest> => {
    const mock = useMock(scripts({ blocks: [{ text: 'ok' }] }));
    await callClaude(base(over));
    return mock.messageRequests()[0];
  };

  it('sends adaptive thinking, explicit effort, auto caching and fallbacks for Opus 5.5', async () => {
    const req = await capture({ effort: 'xhigh' });
    const body = req.body!;
    expect(req.path).toBe('/v1/messages');
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(32_000);
    expect(body.system).toBe('You are a careful researcher.');
    expect(body.thinking).toEqual({ type: 'adaptive', display: 'summarized' });
    expect(body.output_config).toEqual({ effort: 'xhigh' });
    expect(body.cache_control).toEqual({ type: 'ephemeral' });
    expect(body.fallbacks).toBe('default');
    expect(req.betas).toContain('server-side-fallback-2026-07-01');
    expect(req.apiKey).toBe(KEY);
    for (const banned of ['temperature', 'top_p', 'top_k', 'tool_choice', 'tools', 'betas']) expect(body).not.toHaveProperty(banned);
    expect(JSON.stringify(body)).not.toContain('budget_tokens');
  });

  it('defaults effort to high and hides thinking when showThinking is off', async () => {
    const req = await capture({ showThinking: false });
    expect(req.body!.output_config).toEqual({ effort: 'high' });
    expect(req.body!.thinking).toEqual({ type: 'adaptive', display: 'omitted' });
  });

  it('follows settings.showThinking by default', async () => {
    getSettings().set({ showThinking: false });
    const req = await capture();
    expect(req.body!.thinking).toEqual({ type: 'adaptive', display: 'omitted' });
  });

  it('clamps max_tokens to the model and effort to what it supports', async () => {
    const req = await capture({ model: 'claude-sonnet-4-6', maxTokens: 500_000, effort: 'xhigh' });
    expect(req.body!.max_tokens).toBe(128_000);
    expect(req.body!.output_config).toEqual({ effort: 'high' });
    expect(req.body).not.toHaveProperty('fallbacks');
    expect(req.betas).not.toContain('server-side-fallback-2026-07-01');
  });

  it('sends neither thinking nor effort to Haiku 4.5, and the older web tools', async () => {
    const req = await capture({ model: 'claude-haiku-4-5', web: { search: { maxUses: 3 }, fetch: { maxUses: 2 } } });
    expect(req.body).not.toHaveProperty('thinking');
    expect(req.body).not.toHaveProperty('output_config');
    expect(req.body!.tools).toEqual([
      { name: 'web_search', type: 'web_search_20250305', max_uses: 3 },
      { name: 'web_fetch', type: 'web_fetch_20250910', max_uses: 2, citations: { enabled: true } },
    ]);
  });

  it('builds current web tools with domain filters and a fetch content cap', async () => {
    const req = await capture({
      web: { search: { maxUses: 5, allowedDomains: ['nature.com'], blockedDomains: ['spam.com'] }, fetch: { maxUses: 2, maxContentTokens: 20_000 } },
    });
    expect(req.body!.tools).toEqual([
      { name: 'web_search', type: 'web_search_20260318', max_uses: 5, allowed_domains: ['nature.com'] },
      { name: 'web_fetch', type: 'web_fetch_20260318', max_uses: 2, max_content_tokens: 20_000, citations: { enabled: true } },
    ]);
  });

  it('leaves prompt caching off for one-off requests', async () => {
    expect((await capture({ cache: false })).body).not.toHaveProperty('cache_control');
  });

  it('skips server-side fallbacks when the setting is off or the model has none', async () => {
    getSettings().set({ serverFallbacks: false });
    expect((await capture()).body).not.toHaveProperty('fallbacks');
    getSettings().set({ serverFallbacks: true });
    const haiku = await capture({ model: 'claude-haiku-5-5' });
    expect(haiku.body).not.toHaveProperty('fallbacks');
    expect(haiku.betas).toEqual([]);
  });

  it('replays assistant content blocks unchanged', async () => {
    const thinking = { type: 'thinking', thinking: 'earlier', signature: 'sig_1' };
    const req = await capture({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: [thinking, { type: 'text', text: 'Hello' }] },
        { role: 'user', content: 'More' },
      ],
    });
    expect(req.body!.messages).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [thinking, { type: 'text', text: 'Hello' }] },
      { role: 'user', content: 'More' },
    ]);
  });
});

describe('callClaude: web search, citations and pause_turn', () => {
  const src = sourcesFor('tidal power');

  it('reports searches, results, fetches and citations', async () => {
    useMock(
      scripts({
        blocks: [
          { search: { query: 'tidal power 2026', results: src.slice(0, 3) } },
          { search: { query: 'tidal power risks', results: [src[1], { ...src[2], url: `${src[2].url}/?utm_source=x` }, src[3]] } },
          { fetch: { url: src[0].url, title: src[0].title, text: 'Page text' } },
          { text: 'Output doubled.', citations: [{ url: src[1].url, title: src[1].title, citedText: 'output doubled' }] },
          { text: ' Costs fell.', citations: [{ url: src[0].url, citedText: 'costs fell' }, { url: `${src[1].url}/`, citedText: 'again' }] },
        ],
      }),
    );
    const queries: string[] = [];
    const results: { query?: string; urls: string[] }[] = [];
    const fetched: string[] = [];
    const text: string[] = [];
    const result = await callClaude(
      base({
        web: { search: { maxUses: 4 }, fetch: { maxUses: 1 } },
        onSearchQuery: (q) => queries.push(q),
        onSearchResults: (r, query) => results.push({ query, urls: r.map((s) => s.url) }),
        onFetch: (u) => fetched.push(u),
        onText: (d) => text.push(d),
      }),
    );
    expect(queries).toEqual(['tidal power 2026', 'tidal power risks']);
    expect(results).toEqual([
      { query: 'tidal power 2026', urls: src.slice(0, 3).map((s) => s.url) },
      { query: 'tidal power risks', urls: [src[1].url, `${src[2].url}/?utm_source=x`, src[3].url] },
    ]);
    expect(fetched).toEqual([src[0].url]);
    // Duplicate URLs (tracking params, trailing slash) are merged; title and page age kept.
    expect(result.searchResults.map((s) => s.url)).toEqual(src.map((s) => s.url));
    expect(result.searchResults[0]).toMatchObject({ title: src[0].title, pageAge: src[0].pageAge });
    expect(result.citations).toEqual([
      { url: src[1].url, title: src[1].title, snippet: 'output doubled' },
      { url: src[0].url, title: 'example-research.org', snippet: 'costs fell' },
    ]);
    // Text after tool results starts a new paragraph; citation-split blocks join directly.
    expect(result.text).toBe('Output doubled. Costs fell.');
    expect(text.join('')).toBe(result.text);
    expect(result.usage.webSearches).toBe(2);
    expect(result.usage.webFetches).toBe(1);
  });

  it('separates text written before and after a tool call', async () => {
    useMock(scripts({ blocks: [{ text: 'Let me check.' }, { search: { query: 'q', results: src.slice(0, 1) } }, { text: 'Found it.' }] }));
    const text: string[] = [];
    const result = await callClaude(base({ web: { search: { maxUses: 1 } }, onText: (d) => text.push(d) }));
    expect(result.text).toBe('Let me check.\n\nFound it.');
    expect(text.join('')).toBe(result.text);
  });

  it('ignores a search that failed (error object inside a 200 response)', async () => {
    useMock(scripts({ blocks: [{ search: { query: 'q', errorCode: 'max_uses_exceeded' } }, { text: 'No results.' }] }));
    const seen: unknown[] = [];
    const result = await callClaude(base({ web: { search: { maxUses: 1 } }, onSearchResults: (r) => seen.push(r) }));
    expect(seen).toEqual([]);
    expect(result.searchResults).toEqual([]);
    expect(result.text).toBe('No results.');
  });

  it('continues a paused turn with the content so far and the container id', async () => {
    const mock = useMock(
      scripts(
        {
          blocks: [{ search: { query: 'first', id: 'srvtoolu_1', results: src.slice(0, 1) } }, { toolUse: { name: 'web_search', id: 'srvtoolu_2', input: { query: 'second' } } }],
          stopReason: 'pause_turn',
          container: { id: 'cntr_1' },
          usage: { input_tokens: 100, output_tokens: 10 },
        },
        { blocks: [{ text: 'Both searches done.' }], usage: { input_tokens: 200, output_tokens: 20 } },
      ),
    );
    const result = await callClaude(base({ web: { search: { maxUses: 2 } } }));
    const [first, second] = mock.messageRequests();
    expect(first.body).not.toHaveProperty('container');
    expect(second.body!.container).toBe('cntr_1');
    const messages = second.body!.messages!;
    expect(messages).toHaveLength(2);
    expect(messages[1].role).toBe('assistant');
    expect((messages[1].content as { type: string }[]).map((b) => b.type)).toEqual(['server_tool_use', 'web_search_tool_result', 'server_tool_use']);
    expect(result.text).toBe('Both searches done.');
    expect(result.content.map((b) => b.type)).toEqual(['server_tool_use', 'web_search_tool_result', 'server_tool_use', 'text']);
    expect(result.usage.requests).toBe(2);
    expect(result.usage.inputTokens).toBe(300);
    expect(result.usage.outputTokens).toBe(30);
  });

  it('says so when Claude is still working after the last continuation', async () => {
    const paused = scripts({ blocks: [{ toolUse: { name: 'web_search', input: { query: 'x' } } }], stopReason: 'pause_turn' });
    const mock = useMock(paused);
    const err = await callClaude(base({ web: { search: { maxUses: 9 } } })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnfinishedTurnError);
    expect(describeError(err)).toMatchObject({ retryable: true });
    expect(mock.messageRequests()).toHaveLength(6);
    // What was used so far is still counted.
    expect(await db.usage.count()).toBeGreaterThan(0);

    const longer = useMock(paused);
    await callClaude(base({ web: { search: { maxUses: 9 } }, maxContinuations: 8 })).catch(() => {});
    expect(longer.messageRequests()).toHaveLength(9);
  });
});

describe('callClaude: refusals and fallbacks', () => {
  it('reports a refusal and discards partial output', async () => {
    useMock(
      scripts({
        blocks: [{ text: 'Here is how' }],
        stopReason: 'refusal',
        stopDetails: { type: 'refusal', category: 'cyber', explanation: 'Declined.' },
      }),
    );
    const result = await callClaude(base());
    expect(result.refused).toBe(true);
    expect(result.refusalCategory).toBe('cyber');
    expect(result.stopReason).toBe('refusal');
    expect(result.text).toBe('');
    expect(result.content).toEqual([]);
    expect(result.citations).toEqual([]);
  });

  it('does not bill a refusal before any output in an unbilled category', async () => {
    useMock(scripts({ blocks: [], stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'cyber' }, usage: { input_tokens: 400, output_tokens: 0 } }));
    const result = await callClaude(base());
    expect(result.usage.costUsd).toBe(0);
    expect(result.usage.requests).toBe(1);
  });

  it('bills a refusal before any output in a billed category', async () => {
    useMock(scripts({ blocks: [], stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'bio' }, usage: { input_tokens: 400, output_tokens: 0 } }));
    const result = await callClaude(base());
    expect(result.usage.inputTokens).toBe(400);
    expect(result.usage.costUsd).toBeGreaterThan(0);
  });

  it('follows a mid-answer fallback: model, text, replayable content and per-model usage', async () => {
    useMock(
      scripts({
        model: 'claude-fable-5-2',
        blocks: [
          { thinking: 'Considering.' },
          { text: 'Part one ' },
          { fallback: { from: 'claude-fable-5-2', to: 'claude-opus-4-8', category: 'cyber' } },
          { text: 'continues here.' },
        ],
        usage: {
          input_tokens: 300,
          output_tokens: 80,
          iterations: [
            { type: 'message', model: 'claude-fable-5-2', input_tokens: 300, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 300, output_tokens: 80, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ],
        },
      }),
    );
    const fallbacks: [string, string][] = [];
    const text: string[] = [];
    const result = await callClaude(base({ model: 'claude-fable-5-2', onFallback: (f, t) => fallbacks.push([f, t]), onText: (d) => text.push(d) }));
    expect(fallbacks).toEqual([['claude-fable-5-2', 'claude-opus-4-8']]);
    expect(result.model).toBe('claude-opus-4-8');
    expect(result.refused).toBe(false);
    expect(result.text).toBe('Part one continues here.');
    expect(text.join('')).toBe(result.text);
    // Thinking from before the handoff is dropped; the fallback block stays in place.
    expect(result.content.map((b) => b.type)).toEqual(['text', 'fallback', 'text']);
    const records = await db.usage.toArray();
    expect(records.map((r) => r.model).sort()).toEqual(['claude-fable-5-2', 'claude-opus-4-8']);
    expect(records.find((r) => r.model === 'claude-fable-5-2')!.outputTokens).toBe(40);
    expect(result.usage.outputTokens).toBe(120);
  });

  it('skips the cost of a declined attempt that produced no output (unbilled category)', async () => {
    useMock(
      scripts({
        model: 'claude-opus-4-8',
        blocks: [{ fallback: { from: 'claude-opus-5-5', to: 'claude-opus-4-8', category: 'cyber' } }, { text: 'Answer.' }],
        usage: {
          iterations: [
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 500, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 400, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ],
        },
      }),
    );
    const result = await callClaude(base());
    expect(result.model).toBe('claude-opus-4-8');
    expect(result.usage.inputTokens).toBe(400);
    expect((await db.usage.toArray()).map((r) => r.model)).toEqual(['claude-opus-4-8']);
  });

  it('reports sticky routing (served by the fallback model with no fallback block)', async () => {
    useMock(scripts({ model: 'claude-opus-4-8', blocks: [{ text: 'Hi again.' }] }));
    const fallbacks: [string, string][] = [];
    const result = await callClaude(base({ onFallback: (f, t) => fallbacks.push([f, t]) }));
    expect(fallbacks).toEqual([['claude-opus-5-5', 'claude-opus-4-8']]);
    expect(result.model).toBe('claude-opus-4-8');
  });

  it('does not mistake a dated model id for a fallback', async () => {
    useMock(scripts({ model: 'claude-opus-5-5-20261001', blocks: [{ text: 'Hi.' }] }));
    const fallbacks: unknown[] = [];
    await callClaude(base({ onFallback: (f, t) => fallbacks.push([f, t]) }));
    expect(fallbacks).toEqual([]);
  });
});

describe('callClaude: usage recording', () => {
  it('records one usage row per request with kind, job and doc', async () => {
    useMock(
      scripts({
        blocks: [{ search: { query: 'q', results: sourcesFor('x').slice(0, 1) } }, { text: 'Done.' }],
        usage: { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }),
    );
    const result = await callClaude(base({ kind: 'write', jobId: 'job_1', docId: 'doc_1', web: { search: { maxUses: 1 } } }));
    const rows = await db.usage.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: 'claude-opus-5-5', kind: 'write', jobId: 'job_1', docId: 'doc_1', inputTokens: 1_000_000, outputTokens: 100_000, webSearches: 1 });
    expect(rows[0]).not.toHaveProperty('requests');
    // Opus 5.5: $4 / MTok in, $20 / MTok out, plus $0.01 per search.
    expect(rows[0].costUsd).toBeCloseTo(4 + 2 + 0.01, 6);
    expect(result.usage).toMatchObject({ requests: 1, inputTokens: 1_000_000, webSearches: 1 });
    expect(result.usage.costUsd).toBeCloseTo(rows[0].costUsd, 9);
  });
});
