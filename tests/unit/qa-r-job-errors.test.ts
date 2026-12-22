import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, describeError, NoApiKeyError, RefusalError } from '@/ai/client';
import { PipelineError } from '@/ai/research/errors';
import { classifyJobError, type JobErrorKind } from '@/features/research/lib/errors';
import { apiErrors, createMockFetch, errorResponse, networkError, type MockResponse } from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';

/** The error the real SDK throws for this response. */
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
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'onLine');
});

/**
 * A failed run stores describeError(err).message on the job; mission control turns that
 * sentence back into a title, a hint and whether to offer "Open settings". These cases use
 * the app's real error copy, so a change to either side that breaks the link fails here.
 */
describe('classifyJobError on the messages the app really stores', () => {
  const table: [string, () => MockResponse, JobErrorKind, boolean][] = [
    ['401 invalid key', () => apiErrors.auth(), 'auth', true],
    ['403 permission', () => apiErrors.permission(), 'permission', true],
    ['404 model not available', () => apiErrors.notFound('claude-opus-5-5'), 'permission', true],
    ['400 credit balance', () => apiErrors.creditBalance(), 'billing', true],
    ['429 spend limit', () => apiErrors.spendLimit(), 'billing', true],
    ['429 rate limit', () => apiErrors.rateLimit(30), 'rate_limit', false],
    ['529 overloaded', () => apiErrors.overloaded(), 'overloaded', false],
  ];
  it.each(table)('%s', async (_label, res, kind, needsSettings) => {
    const friendly = describeError(await sdkError(res()));
    expect(classifyJobError(friendly.message)).toMatchObject({ kind, needsSettings });
  });

  it('a dropped or missing connection', async () => {
    const dropped = describeError(await sdkError(() => { throw networkError(); }));
    expect(classifyJobError(dropped.message).kind).toBe('network');
    online = false;
    const offline = describeError(await sdkError(() => { throw networkError(); }));
    expect(classifyJobError(offline.message).kind).toBe('network');
  });

  it('no key saved', () => {
    const info = classifyJobError(describeError(new NoApiKeyError()).message);
    expect(info).toMatchObject({ kind: 'no_key', needsSettings: true });
  });

  it('a refusal, with or without a category', () => {
    for (const err of [new RefusalError('cyber', 'claude-opus-5-5'), new RefusalError(undefined, 'claude-opus-5-5'), new RefusalError('reasoning_extraction', 'claude-opus-5-5')]) {
      expect(classifyJobError(describeError(err).message)).toMatchObject({ kind: 'refusal', needsSettings: false });
    }
  });

  it('pipeline summaries keep the cause', () => {
    const allDeclined = new PipelineError({ kind: 'refusal', title: 'Claude declined this research', message: 'Claude declined to research this topic. Try rephrasing the request, or choose a different research model.', retryable: false });
    expect(classifyJobError(allDeclined.message).kind).toBe('refusal');
    const empty = 'None of the research agents could finish. Your Claude API credit balance is too low. Add credit in the Claude Console (platform.claude.com, under Billing), then try again.';
    expect(classifyJobError(empty).kind).toBe('billing');
  });

  it('a full or blocked device is a storage problem, not a billing one', () => {
    for (const name of ['QuotaExceededError', 'MissingAPIError']) {
      const { message } = describeError(Object.assign(new Error('x'), { name }));
      expect(classifyJobError(message), message).toMatchObject({ kind: 'storage', needsSettings: false });
    }
    for (const raw of ['QuotaExceededError', 'The quota has been exceeded.', 'Encountered full disk: out of storage space']) {
      expect(classifyJobError(raw).kind, raw).toBe('storage');
    }
  });

  it('offers first what is most likely to help', async () => {
    const fixFor = async (res: MockResponse) => classifyJobError(describeError(await sdkError(res)).message).fix;
    expect(await fixFor(apiErrors.auth())).toBe('settings');
    expect(await fixFor(apiErrors.creditBalance())).toBe('settings');
    expect(await fixFor(apiErrors.permission())).toBe('model');
    expect(await fixFor(apiErrors.notFound('claude-opus-5-5'))).toBe('model');
    expect(await fixFor(errorResponse(400, 'invalid_request_error', 'This model requires 30-day data retention.'))).toBe('model');
    expect(await fixFor(apiErrors.overloaded())).toBe('retry');
    // The same words would most likely be declined again.
    expect(classifyJobError(describeError(new RefusalError('cyber', 'claude-opus-5-5')).message).fix).toBe('edit');
  });

  it('names the setting when reading web pages is turned off for the organisation', async () => {
    const res = errorResponse(400, 'invalid_request_error', 'URL fetching is disabled', { errorCode: 'organization_url_fetch_disabled' });
    const { message } = describeError(await sdkError(res));
    expect(classifyJobError(message), message).toMatchObject({ kind: 'reading_off', needsSettings: false, fix: 'edit' });
  });

  it('server errors stay generic and never ask for Settings', async () => {
    const friendly = describeError(await sdkError(apiErrors.server()));
    expect(classifyJobError(friendly.message)).toMatchObject({ kind: 'other', needsSettings: false });
  });
});
