/** Turn errors from AI features into short, friendly messages (and spot a missing key). */

export interface AiProblem {
  title: string;
  message: string;
  /** The fix is in account settings (no key, or the key was rejected). */
  needsKey: boolean;
}

const nameOf = (err: unknown) => (typeof err === 'object' && err !== null ? String((err as { name?: unknown }).name ?? '') : '');

export function isAbortLike(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const name = nameOf(err);
  return name === 'AbortError' || name === 'APIUserAbortError';
}

export async function toProblem(err: unknown, feature = 'This AI feature'): Promise<AiProblem> {
  if (nameOf(err) === 'NoApiKeyError') {
    return { title: 'Connect your Claude account', message: 'Add your Claude API key in Settings to use AI features.', needsKey: true };
  }
  const raw = err instanceof Error ? err.message : '';
  if (/not implemented/i.test(raw)) {
    return { title: 'Not available yet', message: `${feature} isn’t ready in this version of the app.`, needsKey: false };
  }
  try {
    const { describeError } = await import('@/ai/client');
    const f = describeError(err);
    return { title: f.title, message: f.message, needsKey: f.kind === 'no_key' || f.kind === 'auth' };
  } catch {
    return { title: 'Something went wrong', message: 'Please try again in a moment.', needsKey: false };
  }
}
