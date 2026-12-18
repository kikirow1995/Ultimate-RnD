// STUB — to be replaced by the AI-engine agent (A1). Keep the export names and signatures.
import Anthropic from '@anthropic-ai/sdk';
import type { LiveModel } from '@/lib/models';

/** Thrown when an AI feature is used before an API key is saved. */
export class NoApiKeyError extends Error {
  constructor() {
    super('Connect your Claude API key in Settings to use AI features.');
    this.name = 'NoApiKeyError';
  }
}

export type ApiErrorKind =
  | 'no_key'
  | 'auth'
  | 'permission'
  | 'billing'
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
}

/** A browser client for the saved key (dangerouslyAllowBrowser: the key never leaves this device except to api.anthropic.com). */
export function getClient(): Anthropic {
  throw new NoApiKeyError();
}

export function createClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

export function describeError(err: unknown): FriendlyError {
  return { kind: 'unknown', title: 'Something went wrong', message: String((err as Error)?.message ?? err), retryable: true };
}

export function isAbortError(err: unknown): boolean {
  return (err as Error)?.name === 'AbortError';
}

/** Validate a key by listing models. Never throws. */
export async function testApiKey(key: string, signal?: AbortSignal): Promise<{ ok: true; models: LiveModel[] } | { ok: false; error: FriendlyError }> {
  void key;
  void signal;
  return { ok: false, error: describeError(new Error('not implemented')) };
}

/** Fetch GET /v1/models for the saved key and store it in settings (liveModels, liveModelsAt). */
export async function refreshLiveModels(): Promise<LiveModel[]> {
  return [];
}
