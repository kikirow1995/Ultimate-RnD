/**
 * "Go deeper" runs extend an existing document: the planner and the writer see its title,
 * summary, outline and (when it is short enough) its text, without its citation numbers,
 * which belong to the document's own source list.
 */
import { db } from '@/db/db';
import { extractToc } from '@/doc/toc';
import type { Doc, ID } from '@/types';
import { removeCitations, removeCitationsFromText } from './citations';
import { PipelineError } from './errors';
import type { ExistingDoc } from './prompts/shared';

/** Longer documents are described by their outline only. */
const BODY_LIMIT = 60_000;

export function describeExisting(doc: Doc): ExistingDoc {
  return {
    title: doc.title,
    subtitle: doc.subtitle,
    summary: doc.summary ? removeCitationsFromText(doc.summary) : undefined,
    takeaways: doc.takeaways?.map(removeCitationsFromText),
    outline: extractToc(doc.content).map((t) => `${t.level === 3 ? '  ' : ''}- ${t.text}`),
    body: doc.content.length <= BODY_LIMIT ? removeCitations(doc.content).trim() : undefined,
  };
}

/** The live (not trashed) document a follow-up run extends, or null. */
export async function findAppendTarget(docId: ID | undefined): Promise<Doc | null> {
  if (!docId) return null;
  const doc = await db.docs.get(docId);
  return doc && !doc.deletedAt ? doc : null;
}

/** Like findAppendTarget, but a missing document stops the run with a clear message. */
export async function requireAppendTarget(docId: ID | undefined): Promise<Doc> {
  const doc = await findAppendTarget(docId);
  if (doc) return doc;
  throw new PipelineError({
    kind: 'not_found',
    title: 'Document not found',
    message: 'The document you wanted to extend has been deleted or moved to the trash. Restore it and try again.',
    retryable: false,
  });
}
