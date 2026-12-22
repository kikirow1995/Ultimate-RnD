/** A request on the viewer's plan that failed, and what to tell them about it. */
import type { FriendlyError } from '../client';

export class PlanError extends Error {
  /** The platform's code, or one of ours: usage_limit, unavailable, no_files. */
  readonly code: string;
  constructor(code: string) {
    super(`Claude could not answer (${code}).`);
    this.name = 'PlanError';
    this.code = code;
  }
}

const UNAVAILABLE: Omit<FriendlyError, 'retryable'> = {
  kind: 'permission',
  title: 'Claude isn’t available here',
  message: 'Open Ultimate R&D on claude.ai or in the Claude app, signed in to your own account.',
};

const COPY: Record<string, Omit<FriendlyError, 'retryable'>> = {
  usage_limit: {
    kind: 'plan_limit',
    title: 'You’ve reached your plan’s limit',
    message: 'Your Claude plan has no more room right now. Nothing is lost: carry on once your limit resets (Claude’s settings show when, under Usage).',
  },
  rate_limited: {
    kind: 'rate_limit',
    title: 'Too much at once',
    message: 'Claude is taking a short break from this app. Wait a minute or two, then carry on.',
  },
  not_granted: {
    kind: 'permission',
    title: 'Claude needs your permission',
    message: 'Ultimate R&D can only work once you allow it to use Claude. Reload the page, try again, and choose Allow when Claude asks.',
  },
  session_expired: { kind: 'auth', title: 'You’re signed out of Claude', message: 'Sign in to Claude again, then try again.' },
  unavailable: UNAVAILABLE,
  sampling_disabled: { ...UNAVAILABLE, message: 'Claude can’t be used from pages like this one on your account. If it belongs to an organisation, its owner may have switched this off.' },
  not_declared: UNAVAILABLE,
  capability_disabled: UNAVAILABLE,
  capability_removed: UNAVAILABLE,
  prompt_too_large: { kind: 'too_large', title: 'Too much to send', message: 'This is more text than Claude takes at once. Try a shorter document or fewer sources.' },
  no_files: { kind: 'invalid_request', title: 'Files can’t be sent from here', message: 'Inside Claude, this app can only send text.' },
  empty_completion: { kind: 'unknown', title: 'Claude gave no answer', message: 'It came back empty. Try again, or ask for a little less.' },
  invalid_request: { kind: 'invalid_request', title: 'Request not accepted', message: 'Claude couldn’t process this request.' },
  transform_error: { kind: 'invalid_request', title: 'Request not accepted', message: 'Claude couldn’t process this request.' },
};

/** Trying again by hand can help with these. */
const WORTH_RETRYING = new Set(['rate_limited', 'empty_completion']);

export function describePlanError(err: PlanError): FriendlyError {
  const known = COPY[err.code];
  if (known) return { ...known, retryable: WORTH_RETRYING.has(err.code) };
  return { kind: 'server', title: 'Claude had a problem', message: 'The answer didn’t come through. Try again in a moment.', retryable: true };
}
