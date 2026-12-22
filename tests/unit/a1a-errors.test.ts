import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APIConnectionError, APIConnectionTimeoutError, APIUserAbortError } from '@anthropic-ai/sdk';
import {
  createClient,
  describeError,
  getClient,
  isAbortError,
  NoApiKeyError,
  OutputFormatError,
  RefusalError,
  refreshLiveModels,
  setTestFetch,
  testApiKey,
  type ApiErrorKind,
} from '@/ai/client';
import { clearApiKey, setApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import {
  apiErrors,
  createMockFetch,
  DEFAULT_MODELS,
  errorResponse,
  modelsResponse,
  networkError,
  scriptEvents,
  sseResponse,
  type MockModel,
  type MockResponse,
} from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';

/** The error the real SDK throws for this response (a non-streaming messages request). */
async function sdkError(res: MockResponse | (() => never)): Promise<unknown> {
  const mock = createMockFetch(() => (typeof res === 'function' ? res() : res));
  const client = createClient(KEY, { fetch: mock.fetch });
  try {
    await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] });
  } catch (err) {
    return err;
  }
  throw new Error('expected the request to fail');
}

let online = true;

beforeEach(() => {
  setApiKey(KEY);
  getSettings().set({ liveModels: [], liveModelsAt: 0 });
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
});

afterEach(() => {
  setTestFetch(null);
  Reflect.deleteProperty(navigator, 'onLine');
});

describe('describeError: API errors', () => {
  const table: [string, () => MockResponse, ApiErrorKind, string, boolean][] = [
    ['401', apiErrors.auth, 'auth', 'API key not accepted', false],
    ['403', apiErrors.permission, 'permission', 'Not allowed', false],
    ['404', () => apiErrors.notFound(), 'not_found', 'Model not available', false],
    [
      '400 data retention',
      () => apiErrors.badRequest('claude-opus-5-6 is not available for organizations with zero data retention. Update your data retention settings to use this model.'),
      'not_found',
      'Model not available',
      false,
    ],
    ['400 credit balance', apiErrors.creditBalance, 'billing', 'Out of API credit', false],
    ['402 billing', () => errorResponse(402, 'billing_error', 'Payment required'), 'billing', 'Out of API credit', false],
    ['429 spend limit', apiErrors.spendLimit, 'billing', 'Spending limit reached', false],
    ['429', () => apiErrors.rateLimit(30), 'rate_limit', 'Rate limit reached', true],
    ['529', () => apiErrors.overloaded(), 'overloaded', 'Claude is busy', true],
    ['500', apiErrors.server, 'server', 'Claude had a problem', true],
    ['504', () => errorResponse(504, 'timeout_error', 'Request timed out'), 'timeout', 'Claude took too long', true],
    ['413', apiErrors.tooLarge, 'too_large', 'Too much to send', false],
    [
      '400 prompt too long',
      () => apiErrors.badRequest('prompt is too long: 1200000 tokens > 1000000 maximum'),
      'too_large',
      'Too much text for this model',
      false,
    ],
    ['400', () => apiErrors.badRequest('max_tokens: must be at least 1'), 'invalid_request', 'Request not accepted', false],
    [
      '400 on hold',
      () => errorResponse(400, 'invalid_request_error', 'Organization on hold', { errorCode: 'organization_on_hold' }),
      'permission',
      'Account on hold',
      false,
    ],
    [
      '400 web fetch off',
      () => errorResponse(400, 'invalid_request_error', 'URL fetching is disabled', { errorCode: 'organization_url_fetch_disabled' }),
      'permission',
      'Web page reading is off',
      false,
    ],
    ['418', () => errorResponse(418, 'teapot_error', 'I am a teapot'), 'unknown', 'Something went wrong', false],
  ];

  it.each(table)('%s → %s', async (_name, respond, kind, title, retryable) => {
    const res = respond();
    const info = describeError(await sdkError(res));
    expect(info).toMatchObject({ kind, title, retryable, status: res.status, requestId: res.headers['request-id'] });
    expect(info.message.length).toBeGreaterThan(10);
  });

  it('explains a full device and a browser that blocks storage', () => {
    const wrapped = Object.assign(new Error('AbortError'), { name: 'AbortError', inner: new DOMException('The quota has been exceeded.', 'QuotaExceededError') });
    expect(describeError(wrapped)).toMatchObject({ kind: 'storage', title: 'This device is out of storage space', retryable: false });
    const blocked = Object.assign(new Error('IndexedDB API missing.'), { name: 'MissingAPIError' });
    expect(describeError(blocked)).toMatchObject({ kind: 'storage', title: 'This browser isn’t saving anything' });
  });

  it('says how long to wait when the server gave retry-after', async () => {
    const info = describeError(await sdkError(apiErrors.rateLimit(30)));
    expect(info.retryAfterMs).toBe(30_000);
    expect(info.message).toContain('about 30 seconds');
    const noHint = describeError(await sdkError(errorResponse(429, 'rate_limit_error', 'Too many')));
    expect(noHint.retryAfterMs).toBeUndefined();
    expect(noHint.message).toContain('lower parallel requests');
  });

  it('shows the API message for a bad request, without any key in it', async () => {
    const info = describeError(await sdkError(apiErrors.badRequest(`invalid key ${KEY} and sk-ant-other-key_123 used`)));
    expect(info.message).toContain('invalid key');
    expect(info.message).not.toContain(KEY);
    expect(info.message).not.toContain('sk-ant-other');
    expect(info.message).toContain('sk-ant-…');
  });

  it('keeps messages short', async () => {
    const info = describeError(await sdkError(apiErrors.badRequest(`messages.0: ${'x '.repeat(400)}`)));
    expect(info.message.length).toBeLessThanOrEqual(260);
    expect(info.message.endsWith('…')).toBe(true);
  });

  it('never includes the key, whatever the error', async () => {
    const errors = [
      await sdkError(apiErrors.auth()),
      await sdkError(apiErrors.badRequest(KEY)),
      new Error(`boom ${KEY}`),
      `failed with ${KEY}`,
    ];
    for (const err of errors) {
      const info = describeError(err);
      expect(JSON.stringify(info)).not.toContain(KEY);
    }
  });
});

describe('describeError: other errors', () => {
  it('maps app and connection errors', async () => {
    const cases: [unknown, ApiErrorKind, boolean][] = [
      [new NoApiKeyError(), 'no_key', false],
      [new APIUserAbortError(), 'aborted', false],
      [new DOMException('stop', 'AbortError'), 'aborted', false],
      [new RefusalError('bio', 'claude-opus-5-5'), 'refusal', false],
      [new OutputFormatError(['title: required'], false), 'unknown', true],
      [new APIConnectionTimeoutError(), 'timeout', true],
      [new APIConnectionError({ message: 'Connection error.' }), 'network', true],
      [new TypeError('Failed to fetch'), 'network', true],
      [new TypeError('Load failed'), 'network', true],
      [await sdkError(() => { throw networkError(); }), 'network', true],
      [new TypeError('x is not a function'), 'unknown', false],
      [new Error('boom'), 'unknown', false],
      ['plain string', 'unknown', false],
      [undefined, 'unknown', false],
    ];
    for (const [err, kind, retryable] of cases) expect(describeError(err), String(err)).toMatchObject({ kind, retryable });
  });

  it('treats a stream that ended early as a dropped connection', async () => {
    const events = scriptEvents({ blocks: [{ text: 'Cut short.' }] });
    for (const cut of [0, 3, events.length - 1]) {
      const mock = createMockFetch(() => sseResponse(events.slice(0, cut)));
      const err = await createClient(KEY, { fetch: mock.fetch })
        .beta.messages.stream({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] })
        .finalMessage()
        .catch((e: unknown) => e);
      expect(describeError(err)).toMatchObject({ kind: 'network', title: 'Connection interrupted', retryable: true });
    }
  });

  it('says when the device is offline', () => {
    online = false;
    expect(describeError(new APIConnectionError({ message: 'Connection error.' })).title).toBe("You’re offline");
  });

  it('explains refusals by category', () => {
    expect(describeError(new RefusalError('bio')).message).toContain('biology');
    expect(describeError(new RefusalError('cyber')).message).toContain('cybersecurity');
    expect(describeError(new RefusalError('reasoning_extraction')).message).toContain('short explanation');
    expect(describeError(new RefusalError(null)).message).toContain("Claude’s safety checks");
    expect(describeError(new RefusalError('something_new')).message).toContain("Claude’s safety checks");
  });

  it('recognises abort errors', () => {
    expect(isAbortError(new APIUserAbortError())).toBe(true);
    expect(isAbortError(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});

describe('client', () => {
  it('needs a saved key and caches one client per key', () => {
    clearApiKey();
    expect(() => getClient()).toThrow(NoApiKeyError);
    setApiKey(KEY);
    const a = getClient();
    expect(getClient()).toBe(a);
    setApiKey(`${KEY}x`);
    expect(getClient()).not.toBe(a);
  });

  it('talks to api.anthropic.com from the browser with the key and no SDK retries', async () => {
    const mock = createMockFetch(() => apiErrors.overloaded());
    setTestFetch(mock.fetch);
    await getClient()
      .messages.create({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] })
      .catch(() => undefined);
    expect(mock.requests).toHaveLength(1);
    const req = mock.requests[0];
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.apiKey).toBe(KEY);
    expect(req.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(req.headers['anthropic-version']).toBeTruthy();
  });
});

describe('models API', () => {
  const many: MockModel[] = Array.from({ length: 130 }, (_, i) => ({
    id: `claude-test-${i}`,
    display_name: `Claude Test ${i}`,
    max_input_tokens: 200_000,
    max_tokens: 64_000,
  }));

  it('testApiKey lists every page of models', async () => {
    const mock = createMockFetch((req) => modelsResponse(req, many));
    setTestFetch(mock.fetch);
    const result = await testApiKey(`  ${KEY}  `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.models).toHaveLength(130);
    expect(result.models[129]).toMatchObject({ id: 'claude-test-129', display_name: 'Claude Test 129', max_input_tokens: 200_000, max_tokens: 64_000 });
    expect(mock.requests).toHaveLength(2);
    expect(mock.requests.every((r) => r.apiKey === KEY && r.path === '/v1/models')).toBe(true);
    expect(new URL(mock.requests[1].url).searchParams.get('after_id')).toBe('claude-test-99');
  });

  it('testApiKey reports a rejected or missing key without throwing', async () => {
    setTestFetch(createMockFetch(() => apiErrors.auth()).fetch);
    expect(await testApiKey('sk-ant-wrong-000000000000000000')).toMatchObject({ ok: false, error: { kind: 'auth' } });
    expect(await testApiKey('   ')).toMatchObject({ ok: false, error: { kind: 'no_key' } });
    setTestFetch(
      createMockFetch(() => {
        throw networkError();
      }).fetch,
    );
    expect(await testApiKey(KEY)).toMatchObject({ ok: false, error: { kind: 'network' } });
  });

  it('testApiKey can be cancelled', async () => {
    setTestFetch(createMockFetch((req) => modelsResponse(req)).fetch);
    expect(await testApiKey(KEY, AbortSignal.abort())).toMatchObject({ ok: false, error: { kind: 'aborted' } });
  });

  it('refreshLiveModels stores the models and the time in settings', async () => {
    setTestFetch(createMockFetch((req) => modelsResponse(req)).fetch);
    const before = Date.now();
    const models = await refreshLiveModels();
    expect(models.map((m) => m.id)).toEqual(DEFAULT_MODELS.map((m) => m.id));
    const settings = getSettings();
    expect(settings.liveModels.map((m) => m.id)).toEqual(DEFAULT_MODELS.map((m) => m.id));
    expect(settings.liveModelsAt).toBeGreaterThanOrEqual(before);
    const haiku = settings.liveModels.find((m) => m.id === 'claude-haiku-4-5');
    expect(haiku?.capabilities).toMatchObject({ effort: { supported: false }, thinking: { types: { adaptive: { supported: false } } } });
  });
});
