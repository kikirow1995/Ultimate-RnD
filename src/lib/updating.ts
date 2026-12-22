/** "Bring up to date": which runs do it, and how old a document's research is. */
import type { Doc, Job } from '@/types';

/** A run that rewrites its document with what has changed, rather than adding sections to it. */
export const isUpdate = (job: Pick<Job, 'kind'> & { request: Pick<Job['request'], 'append'> }): boolean => job.kind === 'deepen' && job.request.append?.mode === 'update';

/** When research last checked what a document says (for one that never was, when it was made). */
export const researchedAt = (doc: Pick<Doc, 'createdAt' | 'meta'>): number => doc.meta?.refreshedAt ?? doc.meta?.generatedAt ?? doc.createdAt;

const DAY = 86_400_000;
/** Before this, saying how old it is would only nag. */
const WORTH_SAYING = 120;

/** "5 months", "over a year", "3 years": the age of a research document that may have gone out of date. */
export function ageWorthSaying(doc: Pick<Doc, 'createdAt' | 'kind' | 'meta'>, now = Date.now()): string | null {
  const days = (now - researchedAt(doc)) / DAY;
  if (doc.kind !== 'research' || days < WORTH_SAYING) return null;
  if (days < 365) return `${Math.min(11, Math.round(days / 30.4))} months`;
  return days < 640 ? 'over a year' : `${Math.round(days / 365.25)} years`;
}
