/**
 * The browser Claude client, the app's error vocabulary, and key checks.
 *
 * The API key lives only in local/session storage (src/stores/apiKey.ts). It is sent to
 * api.anthropic.com and nowhere else, and is never put into an error message.
 */
import Anthropic, {
  AnthropicError,
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  type ClientOptions,
} from '@anthropic-ai/sdk';
import type { ModelInfo as ApiModel } from '@anthropic-ai/sdk/resources/models';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import { HOSTED } from '@/lib/hosted';
import type { LiveModel } from '@/lib/models';
import { getApiKey } from '@/stores/apiKey';
import { CONNECT_COPY } from '@/stores/connection';
import { getSettings } from '@/stores/settings';
import { describePlanError, PlanError } from './transport/planError';
import { retryAfterMs } from './transport/retry';

const API_BASE_URL = 'https://api.anthropic.com';

/** Thrown when an AI feature is used before an API key is saved. */
export class NoApiKeyError extends Error {
  constructor() {
    super(HOSTED ? 'Claude isn’t available here.' : 'Connect your Claude API key in Settings to use AI features.');
    this.name = 'NoApiKeyError';
  }
}

/** Plain-English names for refusal categories (stop_details.category). */
const REFUSAL_LABELS: Record<string, string> = {
  cyber: 'cybersecurity',
  cryptanalysis: 'cryptography',
  bio: 'biology',
  frontier_llm: 'AI model development',
  general_harms: 'safety',
};

/** Claude declined the request (stop_reason "refusal") and no fallback model answered. */
export class RefusalError extends Error {
  readonly category?: string;
  readonly model?: string;
  constructor(category?: string | null, model?: string) {
    super('Claude declined this request.');
    this.name = 'RefusalError';
    this.category = category ?? undefined;
    this.model = model;
  }
}

/** Structured output that still did not parse or validate after one repair turn. */
export class OutputFormatError extends Error {
  readonly issues: string[];
  /** The reply hit max_tokens. */
  readonly truncated: boolean;
  constructor(issues: string[], truncated: boolean) {
    super(`Claude’s reply did not match the expected format: ${issues.slice(0, 3).join('; ')}`);
    this.name = 'OutputFormatError';
    this.issues = issues;
    this.truncated = truncated;
  }
}

/**
 * The web tools were still working when the call ran out of continuations (stop_reason
 * "pause_turn"): there is no answer yet, only the work so far.
 */
export class UnfinishedTurnError extends Error {
  constructor() {
    super('Claude was still working when it ran out of turns.');
    this.name = 'UnfinishedTurnError';
  }
}

export type ApiErrorKind =
  | 'no_key'
  | 'auth'
  | 'permission'
  | 'billing'
  /** The viewer's own Claude plan has no room left for now. */
  | 'plan_limit'
  | 'rate_limit'
  | 'overloaded'
  | 'network'
  | 'timeout'
  | 'invalid_request'
  | 'not_found'
  | 'too_large'
  | 'refusal'
  | 'aborted'
  | 'server'
  /** This device couldn't save (out of space, or storage turned off). */
  | 'storage'
  | 'unknown';

/** An error turned into words a non-developer understands. */
export interface FriendlyError {
  kind: ApiErrorKind;
  title: string;
  message: string;
  /** Worth retrying automatically / offering a Retry button. */
  retryable: boolean;
  status?: number;
  requestId?: string;
  /** How long the server asked us to wait before retrying (ms), when it said. */
  retryAfterMs?: number;
}

/* ───────────────────────────── Client ───────────────────────────── */

type Fetch = NonNullable<ClientOptions['fetch']>;

let testFetch: Fetch | null = null;
let cached: { key: string; client: Anthropic } | null = null;

/**
 * Test hook: route every client created from now on through `fn` (vitest mocks).
 * Pass null to go back to the real network.
 */
export function setTestFetch(fn: Fetch | null): void {
  testFetch = fn;
  cached = null;
}

/** A browser client for the saved key (dangerouslyAllowBrowser: the key never leaves this device except to api.anthropic.com). */
export function getClient(): Anthropic {
  const key = getApiKey();
  if (!key) throw new NoApiKeyError();
  if (!cached || cached.key !== key) cached = { key, client: createClient(key) };
  return cached.client;
}

export function createClient(apiKey: string, opts: { fetch?: Fetch } = {}): Anthropic {
  return new Anthropic({
    apiKey,
    // Fixed so an ANTHROPIC_BASE_URL in a dev environment can't redirect the key.
    baseURL: API_BASE_URL,
    dangerouslyAllowBrowser: true,
    // callClaude retries itself (with progress callbacks and the concurrency limit).
    maxRetries: 0,
    openTelemetry: false,
    fetch: opts.fetch ?? testFetch ?? undefined,
  });
}

/* ───────────────────────────── Errors ───────────────────────────── */

export function isAbortError(err: unknown): boolean {
  if (err instanceof APIUserAbortError) return true;
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: unknown }).name;
  // The database also calls a write that failed for lack of space an AbortError.
  return (name === 'AbortError' && !storageProblem(err)) || name === 'APIUserAbortError';
}

/** Remove anything that looks like an API key, collapse whitespace and cap the length. */
function clean(text: string, max = 220): string {
  const key = getApiKey();
  let out = text.replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-…');
  if (key) out = out.split(key).join('…');
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

function formatWait(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.ceil(s / 60);
  return `${m} minute${m === 1 ? '' : 's'}`;
}

const SPEND_LIMIT_CODES = new Set([
  'enforced_spend_limit_reached',
  'contract_spend_limit_reached',
  'linked_organization_spend_limit_reached',
]);

function refusalMessage(err: RefusalError): string {
  if (err.category === 'reasoning_extraction')
    return 'It asked Claude to write out its private reasoning. Ask for a short explanation instead.';
  const area = err.category ? REFUSAL_LABELS[err.category] : undefined;
  return area
    ? `Claude’s ${area} safety checks stopped it. Try rewording the request, or pick another model in Settings.`
    : 'Claude’s safety checks stopped it. Try rewording the request, or pick another model in Settings.';
}

function fromApiError(e: APIError): FriendlyError {
  const status = typeof e.status === 'number' ? e.status : undefined;
  // Widened: the API also sends types the SDK's union doesn't list (e.g. request_too_large).
  const type: string | undefined = e.type ?? undefined;
  const code = e.errorCode ?? undefined;
  const apiMessage = typeof e.apiMessage === 'string' ? e.apiMessage : '';
  const requestId = e.requestID ?? undefined;
  const wait = retryAfterMs(e.headers);
  const base = { status, requestId };
  const make = (kind: ApiErrorKind, title: string, message: string, retryable: boolean): FriendlyError => ({
    ...base,
    kind,
    title,
    message,
    retryable,
    ...(retryable && wait !== undefined ? { retryAfterMs: wait } : {}),
  });

  if (code && SPEND_LIMIT_CODES.has(code))
    return make(
      'billing',
      'Spending limit reached',
      'Your Claude organisation hit its monthly spend limit. Raise it in the Claude Console (platform.claude.com, under Limits) or wait until next month.',
      false,
    );
  if (type === 'billing_error' || status === 402 || /credit balance/i.test(apiMessage))
    return make(
      'billing',
      'Out of API credit',
      'Your Claude API credit balance is too low. Add credit in the Claude Console (platform.claude.com, under Billing), then try again.',
      false,
    );
  if (code === 'organization_url_fetch_disabled')
    return make(
      'permission',
      'Web page reading is off',
      'Reading web pages is turned off for your Claude organisation. Run the research without web page reading.',
      false,
    );
  if (code === 'organization_on_hold')
    return make('permission', 'Account on hold', 'Your Claude organisation is on hold. Check the Claude Console for details.', false);
  if (status === 401 || type === 'authentication_error')
    return make(
      'auth',
      'API key not accepted',
      'Claude didn’t accept this API key. Check the key and try again, or create a new one at platform.claude.com.',
      false,
    );
  if (status === 403 || type === 'permission_error')
    return make(
      'permission',
      'Not allowed',
      'This API key isn’t allowed to do that. It may not have access to this model: pick another one in Settings.',
      false,
    );
  if (status === 404 || type === 'not_found_error')
    return make('not_found', 'Model not available', 'Your API key can’t use this model. Pick another model in Settings.', false);
  if (status === 413 || type === 'request_too_large')
    return make('too_large', 'Too much to send', 'This request is bigger than Claude accepts. Try a shorter document or fewer sources.', false);
  if (status === 429 || type === 'rate_limit_error')
    return make(
      'rate_limit',
      'Rate limit reached',
      wait !== undefined
        ? `Claude’s rate limit was reached. It can take more in about ${formatWait(wait)}.`
        : 'Too many requests at once. Wait a moment, or lower parallel requests in Settings.',
      true,
    );
  if (status === 529 || type === 'overloaded_error')
    return make('overloaded', 'Claude is busy', 'Anthropic’s servers are overloaded right now. Try again in a minute.', true);
  if (status === 408 || status === 504 || type === 'timeout_error')
    return make('timeout', 'Claude took too long', 'The request timed out. Try again.', true);
  if ((status !== undefined && status >= 500) || type === 'api_error' || status === 409)
    return make('server', 'Claude had a problem', 'Anthropic’s servers returned an error. Try again in a moment.', true);
  if (/data retention|\bretention\b/i.test(apiMessage))
    return make(
      'not_found',
      'Model not available',
      'This model only works for Claude accounts with the standard 30-day data retention. Pick Claude Opus 5.5 or a Sonnet or Haiku model in Settings instead.',
      false,
    );
  if (/prompt is too long|context window|too many tokens/i.test(apiMessage))
    return make(
      'too_large',
      'Too much text for this model',
      'This is more text than the model can read at once. Try a shorter document or fewer sources.',
      false,
    );
  if (status === 400 || status === 422 || status === 431 || type === 'invalid_request_error')
    return make(
      'invalid_request',
      'Request not accepted',
      apiMessage ? `Claude couldn’t process this request: ${clean(apiMessage)}` : 'Claude couldn’t process this request.',
      false,
    );
  if (status === undefined)
    // An `error` event inside an otherwise healthy stream.
    return make('server', 'Claude had a problem', 'The answer stopped part-way. Try again.', true);
  return make('unknown', 'Something went wrong', apiMessage ? clean(apiMessage) : `Claude returned an error (${status}).`, false);
}

/** Turn any error from the AI layer into plain words, with whether retrying can help. */
export function describeError(err: unknown): FriendlyError {
  if (err instanceof NoApiKeyError)
    return { kind: 'no_key', title: CONNECT_COPY.title, message: CONNECT_COPY.message, retryable: false };
  if (isAbortError(err)) return { kind: 'aborted', title: 'Stopped', message: 'The request was cancelled.', retryable: false };
  if (err instanceof PlanError) return describePlanError(err);
  if (err instanceof RefusalError)
    return { kind: 'refusal', title: 'Claude declined this request', message: refusalMessage(err), retryable: false };
  if (err instanceof OutputFormatError)
    return err.truncated
      ? {
          kind: 'unknown',
          title: 'Claude’s answer was cut off',
          message: 'It hit the length limit before finishing. Try again, or pick a model that can write longer answers.',
          retryable: true,
        }
      : { kind: 'unknown', title: 'Claude’s answer wasn’t usable', message: 'It didn’t come back in the expected format. Try again.', retryable: true };
  if (err instanceof UnfinishedTurnError)
    return {
      kind: 'unknown',
      title: 'Claude ran out of turns',
      message: 'It was still looking things up when it had to stop. Try again, or allow fewer searches.',
      retryable: true,
    };
  if (err instanceof APIConnectionTimeoutError)
    return { kind: 'timeout', title: 'Claude took too long', message: 'The connection timed out. Try again.', retryable: true };
  // The response closed before the message was complete (a proxy or mobile network dropped it).
  if (err instanceof AnthropicError && !(err instanceof APIError) && /ended without|without sending any chunks/i.test(err.message))
    return { kind: 'network', title: 'Connection interrupted', message: 'The connection dropped before Claude finished. Try again.', retryable: true };
  if (err instanceof APIConnectionError || (err instanceof TypeError && /fetch|network|load failed/i.test(err.message))) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return offline
      ? { kind: 'network', title: 'You’re offline', message: 'Reconnect to the internet and try again.', retryable: true }
      : { kind: 'network', title: 'Couldn’t reach Claude', message: 'Check your internet connection and try again.', retryable: true };
  }
  if (err instanceof APIError) return fromApiError(err);
  const storage = storageProblem(err);
  if (storage) return { kind: 'storage', ...STORAGE_COPY[storage], retryable: false };
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return { kind: 'unknown', title: 'Something went wrong', message: raw ? clean(raw) : 'An unexpected error happened.', retryable: false };
}

/* ───────────────────────────── Models API ───────────────────────────── */

function toLiveModel(m: ApiModel): LiveModel {
  return {
    id: m.id,
    ...(m.display_name ? { display_name: m.display_name } : {}),
    ...(m.max_input_tokens != null ? { max_input_tokens: m.max_input_tokens } : {}),
    ...(m.max_tokens != null ? { max_tokens: m.max_tokens } : {}),
    ...(m.capabilities ? { capabilities: { ...m.capabilities } } : {}),
    ...(m.lifecycle && m.lifecycle !== 'active' ? { lifecycle: m.lifecycle } : {}),
    ...(m.retires_at ? { retires_at: m.retires_at } : {}),
  };
}

/** Every model the key can use (GET /v1/models, all pages). */
async function listModels(client: Anthropic, signal?: AbortSignal): Promise<LiveModel[]> {
  const out: LiveModel[] = [];
  // Retired models stay in the list as a record, but requests to them fail.
  for await (const model of client.models.list({ limit: 100 }, { signal })) if (model.lifecycle !== 'retired') out.push(toLiveModel(model));
  return out;
}

/** Validate a key by listing models. Never throws. */
export async function testApiKey(
  key: string,
  signal?: AbortSignal,
): Promise<{ ok: true; models: LiveModel[] } | { ok: false; error: FriendlyError }> {
  const trimmed = key.trim();
  if (!trimmed) return { ok: false, error: describeError(new NoApiKeyError()) };
  try {
    return { ok: true, models: await listModels(createClient(trimmed), signal) };
  } catch (err) {
    return { ok: false, error: describeError(err) };
  }
}

/** Fetch GET /v1/models for the saved key and store it in settings (liveModels, liveModelsAt). */
export async function refreshLiveModels(): Promise<LiveModel[]> {
  const models = await listModels(getClient());
  // An empty answer says nothing about the models: keep the list there was.
  if (models.length) getSettings().set({ liveModels: models, liveModelsAt: Date.now() });
  return models;
}
