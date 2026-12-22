/**
 * FINALIZE for "Go deeper" runs: the new sections are appended to the existing document.
 * A version snapshot is taken first, the new sources are merged into the document's list
 * (the new sections' citation numbers are rewritten to match), the summary and takeaways
 * are refreshed and the job id is recorded in meta.followUpJobIds, all in one transaction.
 */
import type { z } from 'zod';
import { callStructured } from '@/ai/call';
import { db } from '@/db/db';
import { mergeSources, snapshotVersion, updateDoc } from '@/db/repo';
import { addUsage, capEffort, emptyUsage } from '@/lib/models';
import { countWords, truncate } from '@/lib/utils';
import type { Doc, Job } from '@/types';
import { highestCitation, removeCitations, rewriteCitations, stripUnknownCitations } from '../citations';
import { attemptTwice, type JobContext } from '../context';
import { isStop, toFriendly } from '../errors';
import { findAppendTarget } from '../existing';
import { FINALIZE_SYSTEM, summaryUpdateUserContent } from '../prompts/finalize';
import { normalizeList, normalizeTags, oneLine, summaryUpdateSchema } from '../schemas';
import { renumberForDocument } from '../sources';
import { finalizePhase, markDone } from './finalize';

const MAX_NEW_TAGS = 2;

/** Up to two suggested tags the document doesn't have yet (its own tags are left as they are). */
export function newTags(current: string[], suggested: string[]): string[] {
  const have = new Set(current.map((t) => t.toLowerCase()));
  return normalizeTags(suggested, 6)
    .filter((t) => !have.has(t))
    .slice(0, MAX_NEW_TAGS);
}

/**
 * Ask the utility model to bring the summary and takeaways of a changed document up to date.
 * Never fails the run: without an answer the document keeps the ones it has.
 */
export async function refreshSummary<T>(ctx: JobContext, doc: Doc, ask: { content: string; schema: z.ZodType<T>; schemaName: string }): Promise<T | null> {
  const { request } = ctx;
  ctx.detail('Updating the summary');
  try {
    const { data, result } = await attemptTwice(ctx, 'Updating the summary', () =>
      callStructured({
        kind: 'finalize',
        jobId: ctx.id,
        docId: doc.id,
        model: request.models.utility,
        effort: capEffort(request.effort, 'medium'),
        maxTokens: 16_000,
        system: FINALIZE_SYSTEM,
        messages: [{ role: 'user', content: ask.content }],
        schema: ask.schema,
        schemaName: ask.schemaName,
        signal: ctx.signal,
        ...ctx.notices('The librarian'),
      }),
    );
    ctx.addUsage(result.usage);
    return data;
  } catch (err) {
    if (isStop(err, ctx.signal)) throw err;
    ctx.log('warn', `Kept the existing summary (${toFriendly(err).message}).`);
    return null;
  }
}

/** The document can't be changed any more: what was written becomes a document of its own, next to it. */
export async function saveSeparately(ctx: JobContext, why: string): Promise<void> {
  ctx.log('warn', why);
  await finalizePhase(ctx);
}

const DELETED = 'The document this research was extending has been deleted, so the new sections were saved as a separate document.';

const countSections = (markdown: string) => markdown.match(/^##[ \t]/gm)?.length ?? 0;

export async function deepenFinalizePhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  ctx.enter('finalizing', 'finalize');
  const target = await findAppendTarget(request.append?.docId);
  if (!target) return saveSeparately(ctx, DELETED);
  if (target.meta?.followUpJobIds?.includes(job.id)) {
    await ctx.commit(async () => target, (doc) => markDone(ctx, doc, `Added the new sections to “${doc.title}”`));
    return;
  }
  await ctx.save();

  // The new sections numbered on their own, with only the sources they cite.
  const local = renumberForDocument(job.draft ?? '', job.sources, { evidence: new Set(), maxUncited: 0 });
  const update = await refreshSummary(ctx, target, {
    content: summaryUpdateUserContent({
      title: target.title,
      summary: target.summary,
      takeaways: target.takeaways,
      tags: target.tags,
      followUp: [request.topic, request.instructions?.trim()].filter(Boolean).join('\n\n'),
      newContent: removeCitations(local.content),
    }),
    schema: summaryUpdateSchema,
    schemaName: 'summary_update',
  });
  ctx.checkpoint();
  ctx.detail('Adding the new sections');

  const append = async (): Promise<{ doc: Doc; added?: Job['added'] } | null> => {
    const doc = await db.docs.get(target.id);
    if (!doc || doc.deletedAt) return null;
    if (doc.meta?.followUpJobIds?.includes(job.id)) return { doc };
    await snapshotVersion(doc.id, `Before follow-up research: ${truncate(request.topic, 100)}`);
    const { merged, renumber } = mergeSources(doc.sources, local.sources, highestCitation(doc.content));
    const nowCited = new Set(renumber.values());
    const sources = merged.map((s) => (nowCited.has(s.n) && !s.cited ? { ...s, cited: true } : s));
    const appended = rewriteCitations(local.content, renumber).trim();
    const cited = new Set(sources.filter((s) => s.cited).map((s) => s.n));
    const takeaways = normalizeList(update?.takeaways ?? [], 6)
      .map((t) => stripUnknownCitations(t, cited).trim())
      .filter(Boolean);
    const patch: Partial<Doc> = {
      content: `${doc.content.trimEnd()}\n\n${appended}\n`,
      sources,
      summary: oneLine(update?.summary, 600) || doc.summary,
      takeaways: takeaways.length ? takeaways : doc.takeaways,
      tags: [...doc.tags, ...newTags(doc.tags, update?.newTags ?? [])],
      meta: {
        ...doc.meta,
        usage: addUsage(doc.meta?.usage ?? emptyUsage(), job.usage),
        followUpJobIds: [...(doc.meta?.followUpJobIds ?? []), job.id],
      },
    };
    await updateDoc(doc.id, patch);
    const added = { sections: countSections(appended), words: countWords(appended), sources: sources.length - doc.sources.length };
    return { doc: { ...doc, ...patch }, added };
  };
  const outcome = await ctx.commit(append, ({ doc, added }) => {
    const what = [
      added?.sections ? `${added.sections} new ${added.sections === 1 ? 'section' : 'sections'}` : 'the new sections',
      added?.sources ? `${added.sources} new ${added.sources === 1 ? 'source' : 'sources'}` : '',
    ]
      .filter(Boolean)
      .join(' and ');
    job.added = added;
    markDone(ctx, doc, `Added ${what} to “${doc.title}”`);
  });

  if (!outcome) await saveSeparately(ctx, DELETED);
}
