/**
 * Mock Claude API (api.anthropic.com) for unit and end-to-end tests. No network, no key.
 *
 * Everything speaks the real wire format (SSE `event:`/`data:` lines for streams, JSON
 * bodies, error envelopes, paginated models list), so the real @anthropic-ai/sdk parses it.
 *
 * ── Vitest (unit tests) ───────────────────────────────────────────────────────────────
 *   import { setTestFetch } from '@/ai/client';
 *   import { setApiKey } from '@/stores/apiKey';
 *   import { createMockFetch, messageResponse, apiErrors } from '../mocks/anthropic';
 *
 *   const mock = createMockFetch((req) =>
 *     req.path === '/v1/models' ? modelsResponse(req) : messageResponse(req, { blocks: [{ text: 'Hi' }] }));
 *   setApiKey('sk-ant-test-0000000000000000000000');
 *   setTestFetch(mock.fetch);            // every SDK client now uses the mock
 *   …callClaude(…)…
 *   expect(mock.requests[0].body?.thinking).toEqual({ type: 'adaptive', display: 'summarized' });
 *   setTestFetch(null);
 *
 *   Handlers get a parsed MockRequest (path, headers, body, apiKey, betas) and return a
 *   MockResponse: messageResponse(req, script) streams or returns JSON as the request asked;
 *   sseResponse(events, { delayMs, failAfter }) for hand-built event lists (scriptEvents,
 *   textEvents, thinkingEvents, serverToolUseEvents, webSearchResultEvents, fallbackEvents,
 *   messageDelta, errorEvent …); apiErrors.* for 401/403/404/400 credit/413/429/529/500.
 *   Throw networkError() from a handler to fail the connection.
 *
 * ── Playwright (end-to-end) ───────────────────────────────────────────────────────────
 *   import { routeAnthropic, researchScenario } from '../mocks/anthropic';
 *
 *   await page.addInitScript(() => localStorage.setItem('urnd-api-key', 'sk-ant-e2e-00000000000000000000'));
 *   const api = await routeAnthropic(page, researchScenario());
 *   …drive the app…
 *   expect(api.requests.filter((r) => r.path === '/v1/messages').length).toBeGreaterThan(0);
 *
 *   researchScenario() answers planner, researcher (web searches, results, citations),
 *   writer (valid Research Markdown with stats, chart, timeline and [n] citations), reviewer,
 *   finaliser/organiser (JSON generated from the request's schema), chat and the models list.
 *   Pass { respond: { writer: (req) => … } } to change one role, { structured } for JSON.
 */
import { headerRecord, parseRequest, type MockHandler, type MockRequest } from './request.ts';
import type { MockResponse } from './wire.ts';

export * from './request.ts';
export * from './wire.ts';
export * from './scenario.ts';

/** Throw this from a handler to make the request fail like a dropped connection. */
export function networkError(): TypeError {
  return new TypeError('Failed to fetch');
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** A fetch Response that streams `chunks` (with optional delays, a mid-stream drop, abort). */
function toResponse(res: MockResponse, signal?: AbortSignal | null): Response {
  const headers = new Headers(res.headers);
  if (!res.chunks && res.failAfter === undefined) return new Response(res.body, { status: res.status, headers });
  const chunks = res.chunks ?? [res.body];
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (i > 0 && res.delayMs) await wait(res.delayMs, signal);
        if (signal?.aborted) throw abortError();
        if (res.failAfter !== undefined && i >= res.failAfter) throw new TypeError('network error');
        if (i >= chunks.length) controller.close();
        else controller.enqueue(encoder.encode(chunks[i++]));
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(body, { status: res.status, headers });
}

export interface MockFetch {
  /** Pass to setTestFetch() or createClient(key, { fetch }). */
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Every request received, in order. */
  requests: MockRequest[];
  /** Just the POST /v1/messages requests. */
  messageRequests: () => MockRequest[];
}

/** A fetch that answers with `handler` (vitest). */
export function createMockFetch(handler: MockHandler): MockFetch {
  const requests: MockRequest[] = [];
  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const signal = init.signal;
    if (signal?.aborted) throw abortError();
    const bodyText = typeof init.body === 'string' ? init.body : undefined;
    const request = parseRequest(init.method ?? 'GET', url, headerRecord(init.headers), bodyText);
    requests.push(request);
    let res: MockResponse;
    try {
      res = await handler(request);
    } catch (err) {
      if (!(err instanceof TypeError)) console.error('[mock anthropic] handler threw', err);
      throw err;
    }
    return toResponse(res, signal);
  };
  return { fetch, requests, messageRequests: () => requests.filter((r) => r.path === '/v1/messages' && r.method === 'POST') };
}

/* ───────────────────────────── Playwright ───────────────────────────── */

/** The parts of Playwright's Page and Route used here (so Playwright needn't be a dependency). */
export interface RouteLike {
  request(): { url(): string; method(): string; headers(): Record<string, string>; postData(): string | null };
  fulfill(response: { status?: number; headers?: Record<string, string>; body?: string }): Promise<void>;
  abort(errorCode?: string): Promise<void>;
}
export interface PageLike {
  route(url: RegExp, handler: (route: RouteLike) => Promise<void>): Promise<void>;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-expose-headers': 'request-id, retry-after, retry-after-ms',
  'access-control-max-age': '600',
};

/**
 * Answer every https://api.anthropic.com request from the page with `handler`
 * (CORS preflights included). Streams are delivered in one piece.
 */
export async function routeAnthropic(page: PageLike, handler: MockHandler): Promise<{ requests: MockRequest[] }> {
  const requests: MockRequest[] = [];
  await page.route(/^https:\/\/api\.anthropic\.com\//, async (route) => {
    const r = route.request();
    const headers = headerRecord(r.headers());
    if (r.method() === 'OPTIONS') {
      const allow = headers['access-control-request-headers'] ?? 'authorization, content-type, anthropic-version, anthropic-beta';
      await route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': allow } });
      return;
    }
    const request = parseRequest(r.method(), r.url(), headers, r.postData());
    requests.push(request);
    let res: MockResponse;
    try {
      res = await handler(request);
    } catch {
      await route.abort('failed');
      return;
    }
    const body = res.failAfter !== undefined ? (res.chunks ?? [res.body]).slice(0, res.failAfter).join('') : res.body;
    await route.fulfill({ status: res.status, headers: { ...res.headers, ...CORS }, body });
  });
  return { requests };
}
