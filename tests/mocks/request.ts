/**
 * Requests as a mock handler sees them: parsed body, lower-case headers, the API key and
 * beta flags, plus small helpers to read the prompt. Self-contained (no app imports).
 */
import type { MockResponse } from './wire.ts';

/** The Messages API request fields mocks look at (everything else is kept as unknown). */
export interface MockRequestBody {
  model?: string;
  max_tokens?: number;
  stream?: boolean;
  system?: string | { type: string; text: string }[];
  messages?: { role: string; content: string | Record<string, unknown>[] }[];
  tools?: { type: string; name: string; max_uses?: number; [key: string]: unknown }[];
  thinking?: { type: string; display?: string };
  output_config?: { effort?: string; format?: { type: string; schema: Record<string, unknown> } };
  cache_control?: { type: string };
  fallbacks?: unknown;
  container?: unknown;
  [key: string]: unknown;
}

export interface MockRequest {
  method: string;
  url: string;
  /** URL path, e.g. "/v1/messages" or "/v1/models". */
  path: string;
  /** Header names in lower case. */
  headers: Record<string, string>;
  /** Parsed JSON body (null for GET). */
  body: MockRequestBody | null;
  /** The key the client sent (Authorization: Bearer … or x-api-key). */
  apiKey?: string;
  /** Flags from the anthropic-beta header. */
  betas: string[];
}

export type MockHandler = (request: MockRequest) => MockResponse | Promise<MockResponse>;

export function headerRecord(headers: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === 'function' && !Array.isArray(headers)) {
    (headers as Headers).forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  const entries = Array.isArray(headers) ? (headers as [string, string][]) : Object.entries(headers as Record<string, unknown>);
  for (const [key, value] of entries) if (value != null) out[key.toLowerCase()] = String(value);
  return out;
}

export function parseRequest(method: string, url: string, headers: Record<string, string>, bodyText?: string | null): MockRequest {
  const auth = headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  let body: MockRequestBody | null = null;
  if (bodyText) {
    try {
      body = JSON.parse(bodyText) as MockRequestBody;
    } catch {
      body = null;
    }
  }
  return {
    method: method.toUpperCase(),
    url,
    path: new URL(url).pathname,
    headers,
    body,
    apiKey: auth ?? headers['x-api-key'],
    betas: (headers['anthropic-beta'] ?? '')
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean),
  };
}

/* ───────────────────────────── Reading the prompt ───────────────────────────── */

export function systemText(req: MockRequest): string {
  const system = req.body?.system;
  if (!system) return '';
  return typeof system === 'string' ? system : system.map((b) => b.text ?? '').join('\n');
}

function textOf(content: string | Record<string, unknown>[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n');
}

/** Text of the last user message. */
export function lastUserText(req: MockRequest): string {
  const messages = req.body?.messages ?? [];
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') return textOf(messages[i].content);
  return '';
}

export function hasTool(req: MockRequest, name: string): boolean {
  return (req.body?.tools ?? []).some((t) => t.name === name);
}

/** The JSON schema of a structured-output request, if any. */
export function outputSchema(req: MockRequest): Record<string, unknown> | undefined {
  return req.body?.output_config?.format?.schema;
}
