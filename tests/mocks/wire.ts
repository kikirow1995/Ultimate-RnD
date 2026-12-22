/**
 * Claude Messages API wire format for mocks: streaming (SSE) events, full JSON messages,
 * error bodies and the models list, shaped exactly like api.anthropic.com responses so
 * the real @anthropic-ai/sdk parses them. Self-contained (no app imports) so Playwright
 * tests can load it too. See tests/mocks/anthropic.ts for how to use it.
 */

/** One server-sent event payload (its `type` is also the SSE event name). */
export interface WireEvent {
  type: string;
  [key: string]: unknown;
}

export interface WireUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  server_tool_use: { web_search_requests: number; web_fetch_requests: number } | null;
  iterations?: Record<string, unknown>[];
  [key: string]: unknown;
}

/** What a mock handler returns. Build it with the helpers below. */
export interface MockResponse {
  status: number;
  headers: Record<string, string>;
  /** The whole body (what Playwright sends; also used when there are no chunks). */
  body: string;
  /** SSE only: the body split per event, so vitest mocks can stream it with delays. */
  chunks?: string[];
  /** Wait this long before each chunk after the first (vitest mock fetch only). */
  delayMs?: number;
  /** Drop the connection after this many chunks (a network failure mid-stream). */
  failAfter?: number;
}

let seq = 0;
/** A fresh mock id such as "msg_mock_00001a". */
export function mockId(prefix: string): string {
  seq += 1;
  return `${prefix}_mock_${seq.toString(36).padStart(6, '0')}`;
}

/* ───────────────────────────── SSE events ───────────────────────────── */

export function usage(partial: Partial<WireUsage> = {}): WireUsage {
  return {
    input_tokens: 1_200,
    output_tokens: 1,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    server_tool_use: null,
    ...partial,
  };
}

export function messageStart(opts: { id?: string; model?: string; usage?: Partial<WireUsage> } = {}): WireEvent {
  return {
    type: 'message_start',
    message: {
      id: opts.id ?? mockId('msg'),
      type: 'message',
      role: 'assistant',
      model: opts.model ?? 'claude-opus-5-5',
      content: [],
      container: null,
      stop_reason: null,
      stop_sequence: null,
      stop_details: null,
      usage: usage({ output_tokens: 1, ...opts.usage }),
    },
  };
}

export const ping = (): WireEvent => ({ type: 'ping' });

const blockStart = (index: number, content_block: Record<string, unknown>): WireEvent => ({ type: 'content_block_start', index, content_block });
const blockDelta = (index: number, delta: Record<string, unknown>): WireEvent => ({ type: 'content_block_delta', index, delta });
const blockStop = (index: number): WireEvent => ({ type: 'content_block_stop', index });

function chunk(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

export interface MockCitation {
  url: string;
  title?: string;
  citedText?: string;
}

export function citation(c: MockCitation): Record<string, unknown> {
  return {
    type: 'web_search_result_location',
    url: c.url,
    title: c.title ?? null,
    cited_text: c.citedText ?? 'Quoted passage from the page.',
    encrypted_index: `enc_${c.url.length}`,
  };
}

/** A text block: citations first (citations_delta), then the text in chunks. */
export function textEvents(index: number, text: string, opts: { citations?: MockCitation[]; chunkSize?: number } = {}): WireEvent[] {
  return [
    blockStart(index, { type: 'text', text: '' }),
    ...(opts.citations ?? []).map((c) => blockDelta(index, { type: 'citations_delta', citation: citation(c) })),
    ...chunk(text, opts.chunkSize ?? 24).map((t) => blockDelta(index, { type: 'text_delta', text: t })),
    blockStop(index),
  ];
}

/** A thinking block (summarised reasoning) with its signature. */
export function thinkingEvents(index: number, thinking: string, signature = 'sig_mock_thinking', chunkSize = 32): WireEvent[] {
  return [
    blockStart(index, { type: 'thinking', thinking: '', signature: '' }),
    ...chunk(thinking, chunkSize).map((t) => blockDelta(index, { type: 'thinking_delta', thinking: t })),
    blockDelta(index, { type: 'signature_delta', signature }),
    blockStop(index),
  ];
}

/** A server tool call (web_search / web_fetch), its input streamed as partial JSON. */
export function serverToolUseEvents(index: number, call: { id: string; name: string; input: Record<string, unknown> }): WireEvent[] {
  return [
    blockStart(index, { type: 'server_tool_use', id: call.id, name: call.name, input: {} }),
    ...chunk(JSON.stringify(call.input), 12).map((j) => blockDelta(index, { type: 'input_json_delta', partial_json: j })),
    blockStop(index),
  ];
}

export interface MockSearchResult {
  url: string;
  title: string;
  pageAge?: string;
}

/** Results of a web search, or the error object the API sends inside a 200 response. */
export function webSearchResultEvents(index: number, toolUseId: string, results: MockSearchResult[] | { errorCode: string }): WireEvent[] {
  const content = Array.isArray(results)
    ? results.map((r) => ({
        type: 'web_search_result',
        url: r.url,
        title: r.title,
        page_age: r.pageAge ?? null,
        encrypted_content: `enc_${r.url.length}`,
      }))
    : { type: 'web_search_tool_result_error', error_code: results.errorCode };
  return [blockStart(index, { type: 'web_search_tool_result', tool_use_id: toolUseId, content }), blockStop(index)];
}

/** A fetched page (as a text document), or a fetch error. */
export function webFetchResultEvents(
  index: number,
  toolUseId: string,
  page: { url: string; title?: string; text?: string } | { errorCode: string },
): WireEvent[] {
  const content =
    'errorCode' in page
      ? { type: 'web_fetch_tool_result_error', error_code: page.errorCode }
      : {
          type: 'web_fetch_result',
          url: page.url,
          retrieved_at: '2026-12-01T09:00:00Z',
          content: {
            type: 'document',
            source: { type: 'text', media_type: 'text/plain', data: page.text ?? 'Page text.' },
            title: page.title ?? null,
            citations: null,
          },
        };
  return [blockStart(index, { type: 'web_fetch_tool_result', tool_use_id: toolUseId, content }), blockStop(index)];
}

/** The handoff marker of a server-side refusal fallback (no deltas). */
export function fallbackEvents(index: number, from: string, to: string, category: string | null = 'cyber'): WireEvent[] {
  return [blockStart(index, { type: 'fallback', from: { model: from }, to: { model: to }, trigger: { type: 'refusal', category } }), blockStop(index)];
}

export function messageDelta(opts: {
  stopReason?: string;
  stopDetails?: Record<string, unknown> | null;
  usage?: Partial<WireUsage>;
  container?: { id: string; expires_at?: string } | null;
}): WireEvent {
  return {
    type: 'message_delta',
    delta: {
      stop_reason: opts.stopReason ?? 'end_turn',
      stop_sequence: null,
      stop_details: opts.stopDetails ?? null,
      container: opts.container ? { expires_at: '2026-12-31T00:00:00Z', skills: null, ...opts.container } : null,
    },
    usage: { output_tokens: 100, ...opts.usage },
  };
}

export const messageStop = (): WireEvent => ({ type: 'message_stop' });

/** An `event: error` in the middle of a stream (e.g. overloaded). */
export function errorEvent(type = 'overloaded_error', message = 'Overloaded'): WireEvent {
  return { type: 'error', error: { type, message } };
}

/* ───────────────────────────── Scripted messages ───────────────────────────── */

export type ScriptBlock =
  | { thinking: string; signature?: string }
  | { text: string; citations?: MockCitation[] }
  /** server_tool_use(web_search) followed by its web_search_tool_result. */
  | { search: { query: string; id?: string; results?: MockSearchResult[]; errorCode?: string } }
  /** server_tool_use(web_fetch) followed by its web_fetch_tool_result. */
  | { fetch: { url: string; id?: string; title?: string; text?: string; errorCode?: string } }
  /** A lone server tool call (e.g. the trailing one of a pause_turn response). */
  | { toolUse: { name: string; input: Record<string, unknown>; id?: string } }
  | { fallback: { from: string; to: string; category?: string | null } };

export interface MessageScript {
  /** Model named in message_start (for a decline before any output, the fallback model). */
  model?: string;
  blocks: ScriptBlock[];
  stopReason?: string;
  /** For refusals: `{ type: 'refusal', category, explanation }`. */
  stopDetails?: Record<string, unknown> | null;
  /** Overrides the computed usage (input/output tokens, iterations, ...). */
  usage?: Partial<WireUsage>;
  container?: { id: string; expires_at?: string } | null;
  id?: string;
  /** Characters per text_delta (default 24). */
  chunkSize?: number;
}

function blockEvents(script: MessageScript): { events: WireEvent[]; searches: number; fetches: number; chars: number } {
  const events: WireEvent[] = [];
  let index = 0;
  let searches = 0;
  let fetches = 0;
  let chars = 0;
  for (const b of script.blocks) {
    if ('thinking' in b) {
      events.push(...thinkingEvents(index++, b.thinking, b.signature));
      chars += b.thinking.length;
    } else if ('text' in b) {
      events.push(...textEvents(index++, b.text, { citations: b.citations, chunkSize: script.chunkSize }));
      chars += b.text.length;
    } else if ('search' in b) {
      const id = b.search.id ?? mockId('srvtoolu');
      events.push(...serverToolUseEvents(index++, { id, name: 'web_search', input: { query: b.search.query } }));
      events.push(...webSearchResultEvents(index++, id, b.search.errorCode ? { errorCode: b.search.errorCode } : (b.search.results ?? [])));
      searches += 1;
    } else if ('fetch' in b) {
      const id = b.fetch.id ?? mockId('srvtoolu');
      events.push(...serverToolUseEvents(index++, { id, name: 'web_fetch', input: { url: b.fetch.url } }));
      events.push(...webFetchResultEvents(index++, id, b.fetch.errorCode ? { errorCode: b.fetch.errorCode } : b.fetch));
      fetches += 1;
    } else if ('toolUse' in b) {
      events.push(...serverToolUseEvents(index++, { id: b.toolUse.id ?? mockId('srvtoolu'), name: b.toolUse.name, input: b.toolUse.input }));
    } else {
      events.push(...fallbackEvents(index++, b.fallback.from, b.fallback.to, b.fallback.category ?? null));
    }
  }
  return { events, searches, fetches, chars };
}

function finalUsage(script: MessageScript, searches: number, fetches: number, chars: number): Partial<WireUsage> {
  return {
    input_tokens: 1_200,
    output_tokens: Math.max(1, Math.ceil(chars / 4)),
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    server_tool_use: searches || fetches ? { web_search_requests: searches, web_fetch_requests: fetches } : null,
    ...script.usage,
  };
}

/** The full event sequence the API would stream for this script. */
export function scriptEvents(script: MessageScript): WireEvent[] {
  const { events, searches, fetches, chars } = blockEvents(script);
  const u = finalUsage(script, searches, fetches, chars);
  return [
    messageStart({ id: script.id, model: script.model, usage: { input_tokens: u.input_tokens, cache_read_input_tokens: u.cache_read_input_tokens, cache_creation_input_tokens: u.cache_creation_input_tokens } }),
    ping(),
    ...events,
    messageDelta({ stopReason: script.stopReason, stopDetails: script.stopDetails, usage: u, container: script.container }),
    messageStop(),
  ];
}

/** The same message as one JSON body (non-streaming requests), assembled from the events. */
export function scriptMessage(script: MessageScript): Record<string, unknown> {
  const events = scriptEvents(script);
  const start = events[0].message as Record<string, unknown>;
  const content: Record<string, unknown>[] = [];
  let model = start.model as string;
  for (const e of events) {
    if (e.type === 'content_block_start') {
      const block = { ...(e.content_block as Record<string, unknown>) };
      if (block.type === 'fallback') model = (block.to as { model: string }).model;
      content.push(block);
    } else if (e.type === 'content_block_delta') {
      const block = content[e.index as number];
      const d = e.delta as Record<string, unknown>;
      if (d.type === 'text_delta') block.text = `${block.text as string}${d.text as string}`;
      if (d.type === 'thinking_delta') block.thinking = `${block.thinking as string}${d.thinking as string}`;
      if (d.type === 'signature_delta') block.signature = d.signature;
      if (d.type === 'citations_delta') block.citations = [...((block.citations as unknown[] | null) ?? []), d.citation];
      if (d.type === 'input_json_delta') block.__json = `${(block.__json as string | undefined) ?? ''}${d.partial_json as string}`;
    } else if (e.type === 'content_block_stop') {
      const block = content[e.index as number];
      if (typeof block.__json === 'string') {
        block.input = JSON.parse(block.__json);
        delete block.__json;
      }
    }
  }
  const delta = events.find((e) => e.type === 'message_delta')!;
  const d = delta.delta as Record<string, unknown>;
  return {
    ...start,
    model,
    content,
    stop_reason: d.stop_reason,
    stop_details: d.stop_details,
    container: d.container,
    usage: { ...(start.usage as Record<string, unknown>), ...(delta.usage as Record<string, unknown>) },
  };
}

/* ───────────────────────────── Responses ───────────────────────────── */

const encodeEvent = (e: WireEvent) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;

export function sseResponse(events: WireEvent[], opts: { delayMs?: number; failAfter?: number; headers?: Record<string, string> } = {}): MockResponse {
  const chunks = events.map(encodeEvent);
  return {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'request-id': mockId('req'), ...opts.headers },
    body: chunks.join(''),
    chunks,
    ...(opts.delayMs ? { delayMs: opts.delayMs } : {}),
    ...(opts.failAfter !== undefined ? { failAfter: opts.failAfter } : {}),
  };
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): MockResponse {
  return {
    status,
    headers: { 'content-type': 'application/json', 'request-id': mockId('req'), ...headers },
    body: JSON.stringify(body),
  };
}

/** A scripted message, streamed when the request asked for a stream, else as JSON. */
export function messageResponse(request: { body?: { stream?: unknown } | null }, script: MessageScript, opts: { delayMs?: number } = {}): MockResponse {
  return request.body?.stream ? sseResponse(scriptEvents(script), opts) : jsonResponse(scriptMessage(script));
}

/** Structured output: the JSON text of `data` as the answer (output_config.format). */
export function structuredScript(data: unknown, opts: Omit<MessageScript, 'blocks'> & { thinking?: string } = {}): MessageScript {
  const { thinking, ...rest } = opts;
  return { ...rest, blocks: [...(thinking ? [{ thinking }] : []), { text: JSON.stringify(data) }] };
}

/** An API error body exactly as the API sends it. */
export function errorResponse(
  status: number,
  type: string,
  message: string,
  opts: { headers?: Record<string, string>; errorCode?: string } = {},
): MockResponse {
  const requestId = mockId('req');
  return {
    status,
    headers: { 'content-type': 'application/json', 'request-id': requestId, ...opts.headers },
    body: JSON.stringify({
      type: 'error',
      error: { type, message, ...(opts.errorCode ? { details: { error_code: opts.errorCode } } : {}) },
      request_id: requestId,
    }),
  };
}

/** Ready-made API errors. */
export const apiErrors = {
  auth: () => errorResponse(401, 'authentication_error', 'invalid x-api-key'),
  permission: () => errorResponse(403, 'permission_error', 'Your API key does not have permission to use the specified resource.'),
  notFound: (model = 'claude-unknown') => errorResponse(404, 'not_found_error', `model: ${model}`),
  creditBalance: () =>
    errorResponse(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'),
  badRequest: (message = 'messages: field required') => errorResponse(400, 'invalid_request_error', message),
  tooLarge: () => errorResponse(413, 'request_too_large', 'Request exceeds the maximum allowed number of bytes.'),
  rateLimit: (retryAfterSeconds = 1) =>
    errorResponse(429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit.', { headers: { 'retry-after': String(retryAfterSeconds) } }),
  spendLimit: () =>
    errorResponse(429, 'rate_limit_error', 'You have reached your monthly usage limit.', { errorCode: 'enforced_spend_limit_reached' }),
  /** 529 Overloaded. `retryAfterMs` adds a retry-after-ms header (handy for fast tests). */
  overloaded: (retryAfterMs?: number) =>
    errorResponse(529, 'overloaded_error', 'Overloaded', retryAfterMs !== undefined ? { headers: { 'retry-after-ms': String(retryAfterMs) } } : {}),
  server: () => errorResponse(500, 'api_error', 'Internal server error'),
};

/* ───────────────────────────── Models API ───────────────────────────── */

const supported = (on = true) => ({ supported: on });

function capabilities(opts: { efforts: string[]; adaptive: boolean; unlisted?: string[] }): Record<string, unknown> {
  const all = ['low', 'medium', 'high', 'xhigh', 'max'];
  return {
    batch: supported(),
    citations: supported(),
    code_execution: supported(),
    context_management: { supported: true },
    effort: { supported: opts.efforts.length > 0, ...Object.fromEntries(all.map((e) => [e, opts.unlisted?.includes(e) ? null : supported(opts.efforts.includes(e))])) },
    image_input: supported(),
    pdf_input: supported(),
    structured_outputs: supported(),
    thinking: { supported: true, types: { adaptive: supported(opts.adaptive), enabled: supported(!opts.adaptive) } },
  };
}

export interface MockModel {
  id: string;
  display_name: string;
  max_input_tokens: number;
  max_tokens: number;
  efforts?: string[];
  /** Effort levels the API reports as null instead of yes or no. */
  unlistedEfforts?: string[];
  adaptive?: boolean;
  lifecycle?: string;
  retires_at?: string | null;
}

export const DEFAULT_MODELS: MockModel[] = [
  { id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2', max_input_tokens: 1_000_000, max_tokens: 128_000 },
  { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', max_input_tokens: 1_000_000, max_tokens: 128_000 },
  { id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', max_input_tokens: 1_000_000, max_tokens: 128_000 },
  { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', max_input_tokens: 1_000_000, max_tokens: 128_000 },
  { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5', max_input_tokens: 1_000_000, max_tokens: 128_000 },
  { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', max_input_tokens: 1_000_000, max_tokens: 64_000 },
  { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5', max_input_tokens: 200_000, max_tokens: 64_000, efforts: [], adaptive: false },
];

/** GET /v1/models, paginated like the API (`limit`, `after_id`; `has_more`, `last_id`). */
export function modelsResponse(request: { url: string }, models: MockModel[] = DEFAULT_MODELS): MockResponse {
  const query = new URL(request.url).searchParams;
  const limit = Math.max(1, Number(query.get('limit') ?? 20));
  const after = query.get('after_id');
  const start = after ? models.findIndex((m) => m.id === after) + 1 : 0;
  const page = models.slice(start, start + limit);
  const data = page.map((m) => ({
    type: 'model',
    id: m.id,
    display_name: m.display_name,
    created_at: '2026-10-01T00:00:00Z',
    lifecycle: m.lifecycle ?? 'active',
    deprecated_at: null,
    retires_at: m.retires_at ?? null,
    line: null,
    max_input_tokens: m.max_input_tokens,
    max_tokens: m.max_tokens,
    capabilities: capabilities({ efforts: m.efforts ?? ['low', 'medium', 'high', 'xhigh', 'max'], adaptive: m.adaptive ?? true, unlisted: m.unlistedEfforts }),
  }));
  return jsonResponse({
    data,
    has_more: start + limit < models.length,
    first_id: data[0]?.id ?? null,
    last_id: data[data.length - 1]?.id ?? null,
  });
}
