/**
 * FINALIZE for "Bring up to date" runs: the rewritten text takes the place of the document's,
 * in one transaction with a version of what was there. The document's sources keep their
 * numbers (its chat and notes may mention them) and new ones come after them. If the document
 * was edited or deleted while the run was working, it is left alone and the new text becomes a
 * document of its own next to it.
 */
import { db } from '@/db/db';
import { mergeSources, snapshotVersion, updateDoc } from '@/db/repo';
import { addUsage, emptyUsage } from '@/lib/models';
import { researchedAt } from '@/lib/updating';
import { countWords, fingerprint, formatDate } from '@/lib/utils';
import type { Doc } from '@/types';
import { setTablesAside } from '@/ai/features/shared/tables';
import { rewriteCitations, scanCitations, stripUnknownCitations } from '../citations';
import type { JobContext } from '../context';
import { describeForRewrite, findAppendTarget } from '../existing';
import { documentUpdateUserContent } from '../prompts/finalize';
import { cleanTitle, documentUpdateSchema, normalizeList, oneLine } from '../schemas';
import { renumberForDocument } from '../sources';
import { newTags, refreshSummary, saveSeparately } from './deepen';
import { markDone } from './finalize';

const DELETED = 'The document was deleted while it was being brought up to date, so the new version was saved as a separate document.';
const CHANGED = 'The document was edited while it was being brought up to date. Your edits were left alone, and the new version was saved as a separate document next to it.';

/** A title is only replaced when it carries a number, such as a year, that can go out of date. */
const canGoStale = (title: string | undefined) => !!title && /\d/.test(title);

export async function updateFinalizePhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  ctx.enter('finalizing', 'finalize');
  const target = await findAppendTarget(request.append?.docId);
  if (target?.meta?.followUpJobIds?.includes(job.id)) {
    await ctx.commit(async () => target, (doc) => markDone(ctx, doc, `Brought “${doc.title}” up to date`));
    return;
  }

  // Long tables were set aside while the text around them was rewritten.
  const stored = target ?? (await db.docs.get(request.append?.docId ?? ''));
  const tables = stored ? describeForRewrite(stored, ctx.registry) : { restoreTables: setTablesAside('').restore };
  job.draft = tables.restoreTables(job.draft ?? '');
  if (!target) return saveSeparately(ctx, DELETED);
  if (job.base && fingerprint(target.content) !== job.base.text) return saveSeparately(ctx, CHANGED);
  await ctx.save();

  const local = renumberForDocument(job.draft, job.sources, { evidence: new Set(), maxUncited: 0 });
  const { merged, renumber } = mergeSources(target.sources, local.sources);
  const content = `${rewriteCitations(local.content, renumber).trim()}\n`;
  const cited = new Set(scanCitations(content));
  const sources = merged.map((s) => ({ ...s, cited: cited.has(s.n) }));
  const update = await refreshSummary(ctx, target, {
    content: documentUpdateUserContent({
      title: target.title,
      subtitle: target.subtitle,
      summary: target.summary,
      takeaways: target.takeaways,
      tags: target.tags,
      followUp: request.instructions?.trim() ?? '',
      newContent: setTablesAside(content).text,
    }),
    schema: documentUpdateSchema,
    schemaName: 'document_update',
  });
  ctx.checkpoint();
  ctx.detail('Saving the new version');

  const replace = async (): Promise<Doc | null> => {
    const doc = await findAppendTarget(target.id);
    if (!doc || doc.content !== target.content) return null;
    await snapshotVersion(doc.id, `Before bringing it up to date (last researched ${formatDate(researchedAt(doc))})`);
    const takeaways = normalizeList(update?.takeaways ?? [], 6)
      .map((t) => stripUnknownCitations(t, cited).trim())
      .filter(Boolean);
    const patch: Partial<Doc> = {
      title: (canGoStale(doc.title) && cleanTitle(update?.title)) || doc.title,
      subtitle: (canGoStale(doc.subtitle) && oneLine(update?.subtitle, 160)) || doc.subtitle,
      content,
      sources,
      summary: oneLine(update?.summary, 600) || doc.summary,
      takeaways: takeaways.length ? takeaways : doc.takeaways,
      tags: [...doc.tags, ...newTags(doc.tags, update?.newTags ?? [])],
      meta: {
        ...doc.meta,
        models: request.models,
        effort: request.effort,
        refreshedAt: Date.now(),
        usage: addUsage(doc.meta?.usage ?? emptyUsage(), job.usage),
        followUpJobIds: [...(doc.meta?.followUpJobIds ?? []), job.id],
      },
    };
    await updateDoc(doc.id, patch);
    return { ...doc, ...patch };
  };
  const saved = await ctx.commit(replace, (doc) => {
    const added = sources.length - target.sources.length;
    job.added = { sections: 0, words: countWords(content), sources: added };
    job.title = doc.title;
    markDone(ctx, doc, `Brought “${doc.title}” up to date${added ? ` with ${added} new ${added === 1 ? 'source' : 'sources'}` : ''}`);
  });
  if (!saved) await saveSeparately(ctx, (await findAppendTarget(target.id)) ? CHANGED : DELETED);
}
