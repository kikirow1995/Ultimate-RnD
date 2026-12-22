/**
 * Job records keep the failure as a sentence. This turns it back into a friendly title,
 * a next step, and the first thing worth trying (settings, another model, other words).
 */
export type JobErrorKind =
  | 'no_key'
  | 'auth'
  | 'billing'
  | 'plan_limit'
  | 'plan_access'
  | 'permission'
  | 'reading_off'
  | 'rate_limit'
  | 'overloaded'
  | 'network'
  | 'refusal'
  | 'storage'
  | 'other';

export interface JobErrorInfo {
  kind: JobErrorKind;
  title: string;
  hint: string;
  /** The fix is in Settings → Account (connect, replace or check the key). */
  needsSettings: boolean;
  /**
   * What to offer first: Settings, carrying on with another model, changing the request,
   * or simply trying again.
   */
  fix: 'settings' | 'model' | 'edit' | 'retry';
}

// Matched against the sentences describeError() (src/ai/client.ts) and the pipeline write,
// so keep these in step with that copy (tests/unit/qa-r-job-errors.test.ts checks it).
const RULES: { kind: JobErrorKind; test: RegExp }[] = [
  // Browsers name a full device in several ways ("QuotaExceededError"), so this has to come before billing.
  { kind: 'storage', test: /QuotaExceeded|quota (has been |was )?exceeded|out of (storage )?space|storage (is )?full|no space left|nothing more can be saved|(isn[’']t|is not) saving anything|private window/i },
  { kind: 'no_key', test: /connect your claude (api key|account)|add your (claude )?api key|no api key|api key (is )?missing|add an api key/i },
  // On the viewer's own plan (src/ai/transport/planError.ts).
  { kind: 'plan_limit', test: /Claude plan has no more room/i },
  { kind: 'plan_access', test: /allow it to use Claude|on claude\.ai or in the Claude app|used from pages like this one|sign in to Claude again|Claude isn[’']t available here|says why, and what to do about it/i },
  { kind: 'billing', test: /credit (balance|limit)|add credit|billing|payment|(spend(ing)?|usage) limit/i },
  {
    kind: 'auth',
    test: /invalid (x-)?api[ -]key|authenticat|unauthori[sz]ed|\b401\b|key (was |has been )?(revoked|disabled|expired)|(didn[’']t|did not) accept (this|your) api key|key not accepted/i,
  },
  { kind: 'reading_off', test: /(web pages?|web page reading) is turned off|without web page reading/i },
  { kind: 'permission', test: /permission|access to (this|the|that) model|not allowed|isn[’']t allowed|forbidden|\b403\b|(can[’']t|cannot) use this model|model not available|data retention/i },
  { kind: 'rate_limit', test: /rate.?limit|\b429\b|too many requests|short break from this app/i },
  { kind: 'overloaded', test: /overload|\b529\b|capacity|busy/i },
  { kind: 'network', test: /network|offline|failed to fetch|connection|internet|timed? ?out/i },
  { kind: 'refusal', test: /declin|refus|safety checks|private reasoning/i },
];

const COPY: Record<JobErrorKind, { title: string; hint: string }> = {
  no_key: { title: 'Connect Claude to continue', hint: 'Add your API key in Settings, then retry.' },
  auth: { title: 'Claude didn’t accept your key', hint: 'Check or replace your API key in Settings, then retry.' },
  billing: { title: 'There is a billing problem with your Claude account', hint: 'Add credit in the Claude Console, then retry.' },
  plan_limit: { title: 'You’ve reached your Claude plan’s limit', hint: 'Resume once your limit resets. Finished work is kept.' },
  plan_access: { title: 'Claude couldn’t be used', hint: 'Reload the page, then resume and choose Allow when Claude asks.' },
  permission: { title: 'Your key can’t use this model', hint: 'Pick another model to carry on, or check your key in Settings.' },
  reading_off: { title: 'Reading web pages is turned off', hint: 'Turn off “Read full pages” and run it again.' },
  rate_limit: { title: 'Claude is getting too many requests', hint: 'Wait a minute and retry. Fewer agents also helps.' },
  overloaded: { title: 'Claude is busy right now', hint: 'Retry in a minute or two. Finished work is kept.' },
  network: { title: 'The connection dropped', hint: 'Check your internet connection, then retry.' },
  refusal: { title: 'Claude declined part of this research', hint: 'Try rephrasing the topic, or pick a different model.' },
  storage: { title: 'There is no room to save this research', hint: 'Free up space on this device, then retry. Work saved so far is kept.' },
  other: { title: 'This research run stopped', hint: 'Retry to continue from where it stopped.' },
};

const FIX: Partial<Record<JobErrorKind, JobErrorInfo['fix']>> = {
  no_key: 'settings',
  auth: 'settings',
  billing: 'settings',
  permission: 'model',
  // The same words are likely to be declined again.
  refusal: 'edit',
  reading_off: 'edit',
};

export function classifyJobError(message: string | undefined | null): JobErrorInfo {
  const text = message ?? '';
  const kind = RULES.find((r) => r.test.test(text))?.kind ?? 'other';
  const fix = FIX[kind] ?? 'retry';
  return { kind, ...COPY[kind], needsSettings: fix === 'settings' || kind === 'permission', fix };
}
