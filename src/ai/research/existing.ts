/**
 * Runs that work on an existing document. "Go deeper" adds sections to it: the planner and the
 * writer see its title, summary, outline and (when it is short enough) its text, without its
 * citation numbers, which belong to the document's own source list. "Bring up to date" rewrites
 * it, so there the writer gets the whole text, cited.
 */
import { hasSourcesSection } from '@/ai/features/shared/cleanup';
import { setTablesAside } from '@/ai/features/shared/tables';
import { db } from '@/db/db';
import { extractToc } from '@/doc/toc';
import { researchedAt } from '@/lib/updating';
import { countWords } from '@/lib/utils';
import type { Doc, ID } from '@/types';
import { removeCitations, removeCitationsFromText, rewriteCitations, scanCitations } from './citations';
import { PipelineError } from './errors';
import type { ExistingDoc } from './prompts/shared';
import type { SourceRegistry } from './sources';

/** For context, longer documents are described by their outline only. */
const BODY_LIMIT = 60_000;
/** The longest text an update can rewrite in one go. Long tables don't count: they are set aside. */
const REWRITE_LIMIT = 120_000;

function describe(doc: Doc): ExistingDoc {
  return {
    title: doc.title,
    subtitle: doc.subtitle,
    summary: doc.summary ? removeCitationsFromText(doc.summary) : undefined,
    takeaways: doc.takeaways?.map(removeCitationsFromText),
    outline: extractToc(doc.content).map((t) => `${t.level === 3 ? '  ' : ''}- ${t.text}`),
  };
}

export function describeExisting(doc: Doc): ExistingDoc {
  return { ...describe(doc), body: doc.content.length <= BODY_LIMIT ? removeCitations(doc.content).trim() : undefined };
}

/**
 * Why an update can't rewrite a document, if it can't: it is too long for one go, or it has
 * references of its own (an imported paper), whose numbers would clash with the app's. What has
 * changed is then added at the end, and the text stays as it is.
 */
export function rewriteBlocker(doc: Pick<Doc, 'content' | 'sources'>): 'long' | 'references' | undefined {
  const known = new Set(doc.sources.map((s) => s.n));
  if (hasSourcesSection(doc.content) || scanCitations(doc.content).some((n) => !known.has(n))) return 'references';
  if (doc.content.length > REWRITE_LIMIT && setTablesAside(doc.content).text.length > REWRITE_LIMIT) return 'long';
  return undefined;
}

const update = (doc: Doc) => ({
  since: researchedAt(doc),
  words: doc.wordCount || countWords(doc.content),
  request: [doc.meta?.topic, doc.meta?.instructions].map((t) => t?.trim()).filter(Boolean).join('\n') || undefined,
});

/** For the planner of an update: everything the document says, so it can have it checked. */
export function describeForCheck(doc: Doc): ExistingDoc {
  return { ...describe(doc), update: update(doc), body: removeCitations(setTablesAside(doc.content).text).trim() };
}

export interface Rewrite {
  existing: ExistingDoc;
  /** The numbers its own sources have in this run. */
  cites: number[];
  /** Put the long tables back that the text only has stand-ins for. */
  restoreTables: (draft: string) => string;
}

/**
 * For the writer of an update. The sources the document cites join the run's own list and its
 * text gets the numbers they have there, so whatever the writer keeps stays cited. Asking again
 * gives the same answer for as long as the document stays the same.
 */
export function describeForRewrite(doc: Doc, registry: SourceRegistry): Rewrite {
  const cited = new Set(scanCitations(doc.content));
  const numbers = new Map<number, number>();
  for (const s of doc.sources) {
    const own = cited.has(s.n) ? registry.cite(s) : undefined;
    if (own) numbers.set(s.n, own.n);
  }
  const aside = setTablesAside(rewriteCitations(doc.content, numbers));
  return {
    existing: { ...describe(doc), update: { ...update(doc), cited: true, tables: aside.count }, body: aside.text.trim() },
    cites: [...numbers.values()],
    restoreTables: aside.restore,
  };
}

/** The live (not binned) document a follow-up run extends, or null. */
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
    message: 'The document you wanted to extend is in the Bin or has been deleted. Restore it and try again.',
    retryable: false,
  });
}
