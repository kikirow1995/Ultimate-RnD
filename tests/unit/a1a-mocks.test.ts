import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { callClaude, callStructured } from '@/ai/call';
import { createClient, setTestFetch, testApiKey } from '@/ai/client';
import { citedNumbers, scanFencedBlocks, validateBlocks } from '@/doc/spec';
import { setApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import {
  createMockFetch,
  DEFAULT_MODELS,
  detectRole,
  jsonResponse,
  messageResponse,
  parseRequest,
  researchScenario,
  routeAnthropic,
  scriptMessage,
  sseResponse,
  scriptEvents,
  topicOf,
  writerDocument,
  type MessageScript,
  type MockRequest,
  type PageLike,
  type RouteLike,
} from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';

function request(body: Record<string, unknown>): MockRequest {
  return parseRequest('POST', 'https://api.anthropic.com/v1/messages', { authorization: `Bearer ${KEY}` }, JSON.stringify(body));
}

beforeEach(() => {
  setApiKey(KEY);
  getSettings().set({ serverFallbacks: true, showThinking: true, maxParallel: 4, monthlyBudgetUsd: 0, liveModels: [] });
});

afterEach(() => {
  setTestFetch(null);
});

describe('mock wire format', () => {
  it('the JSON message equals what the SDK assembles from the stream', async () => {
    const script: MessageScript = {
      id: 'msg_fixed',
      model: 'claude-fable-5-2',
      blocks: [
        { thinking: 'Checking sources.' },
        { search: { id: 'srvtoolu_a', query: 'tidal power', results: [{ url: 'https://a.example/1', title: 'A', pageAge: 'May 1, 2026' }] } },
        { fetch: { id: 'srvtoolu_b', url: 'https://a.example/1', title: 'A', text: 'Page.' } },
        { text: 'Tides are predictable.', citations: [{ url: 'https://a.example/1', title: 'A', citedText: 'predictable' }] },
        { fallback: { from: 'claude-fable-5-2', to: 'claude-opus-4-8', category: 'cyber' } },
        { text: ' More text.' },
      ],
      container: { id: 'cntr_1' },
      usage: { input_tokens: 10, output_tokens: 20 },
    };
    const mock = createMockFetch((req) => messageResponse(req, script));
    const client = createClient(KEY, { fetch: mock.fetch });
    const params = { model: 'claude-fable-5-2', max_tokens: 100, messages: [{ role: 'user' as const, content: 'Hi' }] };
    const streamed = await client.beta.messages.stream(params).finalMessage();
    const json = await client.beta.messages.create(params);
    expect(mock.requests.map((r) => r.body?.stream ?? false)).toEqual([true, false]);
    // parsed_output is added by the SDK's stream helper, not sent by the API.
    expect(json).toEqual({ ...JSON.parse(JSON.stringify(streamed)), parsed_output: undefined });
    expect(streamed.model).toBe('claude-opus-4-8');
    expect(streamed.content.map((b) => b.type)).toEqual(['thinking', 'server_tool_use', 'web_search_tool_result', 'server_tool_use', 'web_fetch_tool_result', 'text', 'fallback', 'text']);
    expect(streamed.content[1]).toMatchObject({ input: { query: 'tidal power' } });
    expect(streamed.container?.id).toBe('cntr_1');
    expect(streamed.usage).toMatchObject({ input_tokens: 10, output_tokens: 20, server_tool_use: { web_search_requests: 1, web_fetch_requests: 1 } });
    expect(scriptMessage(script)).toMatchObject({ id: 'msg_fixed', model: 'claude-opus-4-8', stop_reason: 'end_turn' });
  });

  it('streams with delays and drops the connection on request', async () => {
    const events = scriptEvents({ blocks: [{ text: 'abcdefghij' }], chunkSize: 2 });
    const mock = createMockFetch(() => sseResponse(events, { delayMs: 5, failAfter: 5 }));
    const res = await mock.fetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: '{}' });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const err = await (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return undefined;
        text += decoder.decode(value);
      }
    })().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect(text.match(/^event: /gm)).toHaveLength(5);
  });

  it('JSON responses carry a request id', () => {
    const res = jsonResponse({ ok: true }, 201);
    expect(res.status).toBe(201);
    expect(res.headers['request-id']).toMatch(/^req_mock_/);
  });
});

describe('research scenario', () => {
  it('recognises each role from the request', () => {
    const tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }];
    expect(detectRole(request({ output_config: { format: { type: 'json_schema', schema: {} } } }))).toBe('structured');
    expect(detectRole(request({ system: 'You are a web researcher.', tools }))).toBe('researcher');
    expect(detectRole(request({ system: 'Answer questions about this document.', tools }))).toBe('chat');
    expect(detectRole(request({ system: 'You fact-check drafts.' }))).toBe('reviewer');
    expect(detectRole(request({ system: 'You write Research Markdown documents.' }))).toBe('writer');
    expect(detectRole(request({ system: 'Plan the research angles.' }))).toBe('planner');
    expect(detectRole(request({ system: 'Hello.' }))).toBe('other');
    expect(topicOf(request({ messages: [{ role: 'user', content: 'Context first\nTopic: Tidal power in the UK?' }] }))).toBe('Tidal power in the UK');
  });

  it('writes valid Research Markdown with rich blocks and citations', () => {
    const md = writerDocument('tidal power');
    expect(validateBlocks(md)).toEqual([]);
    expect(scanFencedBlocks(md).map((b) => b.lang)).toEqual(['stats', 'chart', 'timeline']);
    expect(md).not.toMatch(/^# /m);
    const prose = scanFencedBlocks(md).reduceRight((text, b) => text.slice(0, b.start) + text.slice(b.end), md);
    expect([...citedNumbers(prose)].sort()).toEqual([1, 2, 3, 4]);
  });

  it('checks keys and lists models', async () => {
    setTestFetch(createMockFetch(researchScenario()).fetch);
    expect(await testApiKey('sk-ant-invalid-000000000000')).toMatchObject({ ok: false, error: { kind: 'auth' } });
    const ok = await testApiKey(KEY);
    expect(ok.ok && ok.models.map((m) => m.id)).toEqual(DEFAULT_MODELS.map((m) => m.id));
  });

  it('answers a researcher with searches, results and cited text', async () => {
    const mock = createMockFetch(researchScenario());
    setTestFetch(mock.fetch);
    const queries: string[] = [];
    const result = await callClaude({
      kind: 'research',
      model: 'claude-sonnet-5-5',
      system: 'You are a web researcher.',
      messages: [{ role: 'user', content: 'Topic: tidal power' }],
      web: { search: { maxUses: 5 }, fetch: { maxUses: 2 } },
      onSearchQuery: (q) => queries.push(q),
    });
    expect(queries).toEqual(['tidal power latest data 2026', 'tidal power outlook risks']);
    expect(result.searchResults).toHaveLength(4);
    expect(result.citations).toHaveLength(3);
    expect(result.text).toContain('Adoption roughly doubled');
    expect(result.model).toBe('claude-sonnet-5-5');
    expect(result.usage).toMatchObject({ webSearches: 2, webFetches: 1 });
  });

  it('answers the writer with the document and structured calls with schema-valid JSON', async () => {
    setTestFetch(createMockFetch(researchScenario()).fetch);
    const doc = await callClaude({ kind: 'write', model: 'claude-opus-5-5', system: 'You write Research Markdown documents.', messages: [{ role: 'user', content: 'Topic: tidal power' }] });
    expect(doc.text).toBe(writerDocument('tidal power'));

    const Folders = z.object({
      folders: z.array(z.object({ name: z.string().max(40), emoji: z.string(), docIds: z.array(z.string()) })).min(2),
      summary: z.string(),
      confidence: z.enum(['low', 'medium', 'high']),
    });
    const { data } = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 'Organise the library.', messages: [{ role: 'user', content: 'Topic: my notes' }], schema: Folders });
    expect(data.folders.length).toBeGreaterThanOrEqual(2);
    expect(data.folders[0].name.length).toBeLessThanOrEqual(40);
  });

  it('lets a test replace one role or the JSON', async () => {
    setTestFetch(
      createMockFetch(
        researchScenario({
          respond: { writer: (req) => messageResponse(req, { blocks: [{ text: 'Custom draft.' }] }) },
          structured: () => ({ answer: 'forty-two' }),
        }),
      ).fetch,
    );
    const doc = await callClaude({ kind: 'write', model: 'claude-opus-5-5', system: 'You are the writer.', messages: [{ role: 'user', content: 'Go' }] });
    expect(doc.text).toBe('Custom draft.');
    const { data } = await callStructured({ kind: 'other', model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: 'Go' }], schema: z.object({ answer: z.string() }) });
    expect(data).toEqual({ answer: 'forty-two' });
  });
});

describe('routeAnthropic (Playwright adapter)', () => {
  function fakePage() {
    let pattern: RegExp | undefined;
    let handler: ((route: RouteLike) => Promise<void>) | undefined;
    const page: PageLike = {
      route: async (url, h) => {
        pattern = url;
        handler = h;
      },
    };
    async function send(method: string, url: string, headers: Record<string, string> = {}, body: string | null = null) {
      const outcome: { fulfilled?: { status?: number; headers?: Record<string, string>; body?: string }; aborted?: string } = {};
      const route: RouteLike = {
        request: () => ({ url: () => url, method: () => method, headers: () => headers, postData: () => body }),
        fulfill: async (r) => {
          outcome.fulfilled = r;
        },
        abort: async (code) => {
          outcome.aborted = code ?? 'failed';
        },
      };
      if (!pattern?.test(url) || !handler) throw new Error(`not routed: ${url}`);
      await handler(route);
      return outcome;
    }
    return { page, send, matches: (url: string) => pattern?.test(url) ?? false };
  }

  it('answers preflights, streams, errors and dropped connections', async () => {
    const { page, send, matches } = fakePage();
    let mode: 'ok' | 'throw' | 'drop' = 'ok';
    const api = await routeAnthropic(page, (req) => {
      if (mode === 'throw') throw new TypeError('Failed to fetch');
      const script: MessageScript = { blocks: [{ text: 'Hello from the mock.' }] };
      return mode === 'drop' ? sseResponse(scriptEvents(script), { failAfter: 3 }) : messageResponse(req, script);
    });
    expect(matches('https://api.anthropic.com/v1/messages')).toBe(true);
    expect(matches('https://example.com/v1/messages')).toBe(false);

    const preflight = await send('OPTIONS', 'https://api.anthropic.com/v1/messages', {
      'Access-Control-Request-Headers': 'anthropic-version,authorization,content-type,x-stainless-os',
    });
    expect(preflight.fulfilled).toMatchObject({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'anthropic-version,authorization,content-type,x-stainless-os' } });
    expect(api.requests).toHaveLength(0);

    const body = JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'Hi' }] });
    const ok = await send('POST', 'https://api.anthropic.com/v1/messages', { Authorization: `Bearer ${KEY}` }, body);
    expect(ok.fulfilled?.status).toBe(200);
    expect(ok.fulfilled?.headers).toMatchObject({ 'content-type': 'text/event-stream; charset=utf-8', 'access-control-allow-origin': '*' });
    expect(ok.fulfilled?.body).toContain('event: message_stop');
    expect(api.requests[0]).toMatchObject({ path: '/v1/messages', apiKey: KEY });

    mode = 'drop';
    const dropped = await send('POST', 'https://api.anthropic.com/v1/messages', {}, body);
    expect(dropped.fulfilled?.body?.match(/^event: /gm)).toHaveLength(3);

    mode = 'throw';
    expect(await send('POST', 'https://api.anthropic.com/v1/messages', {}, body)).toEqual({ aborted: 'failed' });
  });
});
