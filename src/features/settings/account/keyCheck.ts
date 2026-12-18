/**
 * Friendly checks for a pasted API key, run before it is sent to Anthropic. They only
 * warn: the real test is the API call, so a key in an unexpected format can still be tried.
 */
import { looksLikeApiKey } from '@/stores/apiKey';

/** Strip wrappers people often copy along with a key: quotes, "Bearer ", ANTHROPIC_API_KEY=… */
export function cleanApiKey(raw: string): string {
  return raw
    .trim()
    .replace(/^export\s+/i, '')
    .replace(/^(?:ANTHROPIC_API_KEY|x-api-key)\s*[:=]\s*/i, '')
    .replace(/^Bearer\s+/i, '')
    .replace(/^["'`]+|["'`;]+$/g, '')
    .trim();
}

export interface KeyIssue {
  tone: 'warning' | 'danger';
  message: string;
}

/** What looks wrong with a pasted key, or null when it looks like a Claude API key. */
export function keyIssue(raw: string): KeyIssue | null {
  const key = cleanApiKey(raw);
  if (!key) return null;
  if (/\s/.test(key)) {
    return { tone: 'warning', message: 'The key has spaces or line breaks in it. Copy it again in one piece.' };
  }
  if (/^sk-ant-admin/i.test(key)) {
    return {
      tone: 'danger',
      message: 'This is an Admin key. It manages a Console organisation but can’t run research. Create a regular API key instead.',
    };
  }
  if (/^sk-ant-oat/i.test(key)) {
    return { tone: 'danger', message: 'This looks like a sign-in token, not an API key. Create an API key in the Claude Console.' };
  }
  if (!key.startsWith('sk-ant-')) {
    return { tone: 'warning', message: 'Claude API keys start with “sk-ant-”. Check that you copied the whole key.' };
  }
  if (!looksLikeApiKey(key)) {
    return { tone: 'warning', message: 'This key looks incomplete. Copy the whole key from the Claude Console.' };
  }
  return null;
}
