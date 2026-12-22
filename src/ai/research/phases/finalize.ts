/**
 * FINALIZE: number the sources in reading order, write the title, summary, takeaways and
 * tags, choose the folder and save the finished document. The document id is derived from
 * the job id, so a run resumed after the save can never create a second copy.
 */
import { callStructured } from '@/ai/call';
import { db } from '@/db/db';
import { createDoc } from '@/db/repo';
import { capEffort } from '@/lib/models';
import { hashHue } from '@/lib/utils';
import type { Doc, ID, Job } from '@/types';
import { removeCitationsFromText, stripUnknownCitations } from '../citations';
import { appendLog, attemptTwice, type JobContext } from '../context';
import { isStop, toFriendly } from '../errors';
import { placementLabel, readLibrary, resolveFolderRef, resolvePlacement } from '../placement';
import { FINALIZE_SYSTEM, finalizeUserContent } from '../prompts/finalize';
import {
  cleanTitle,
  metadataSchema,
  metadataWithPlacementSchema,
  normalizeEmoji,
  normalizeList,
  normalizeTags,
  oneLine,
  type DocMetadata,
  type PlacementChoice,
} from '../schemas';
import { evidenceNumbers, renumberForDocument } from '../sources';

const MAX_UNCITED_SOURCES = 40;

/** The document a research job creates always has this id. */
export const docIdForJob = (jobId: ID): ID => `d_${jobId.replace(/^j_/, '')}`;

/** The first plain paragraph of a document, for when no summary could be written. */
export function firstParagraph(markdown: string, max = 320): string {
  const prose = markdown.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[^\S\n]*$/gm, '');
  const paragraph = prose
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(?:#|>|\||[-*+] |\d+[.)] |<|\$\$)/.test(p));
  return paragraph ? oneLine(removeCitationsFromText(paragraph.replace(/[*_`]/g, '')), max) : '';
}

interface Metadata {
  meta?: DocMetadata;
  placement?: PlacementChoice;
}

/** Ask the utility model for metadata (and a folder, for auto-filing). Never fails the run. */
async function writeMetadata(ctx: JobContext, content: string): Promise<Metadata> {
  const { request, job } = ctx;
  const auto = request.destination.mode === 'auto';
  ctx.detail(auto ? 'Writing the summary and choosing a folder' : 'Writing the summary');
  try {
    const library = await readLibrary(auto);
    const base = {
      kind: 'finalize' as const,
      jobId: ctx.id,
      model: request.models.utility,
      effort: capEffort(request.effort, 'medium'),
      maxTokens: 16_000,
      system: FINALIZE_SYSTEM,
      messages: [
        {
          role: 'user' as const,
          content: finalizeUserContent({ request, plan: job.plan, content, existingTags: library.tags, library: library.outline }),
        },
      ],
      signal: ctx.signal,
      ...ctx.notices('The librarian'),
    };
    if (auto) {
      const { data, result } = await attemptTwice(ctx, 'Filing the document', () =>
        callStructured({ ...base, schema: metadataWithPlacementSchema, schemaName: 'document_metadata' }),
      );
      ctx.addUsage(result.usage);
      const { placement, ...meta } = data;
      return { meta, placement: resolveFolderRef(placement, library.refs) };
    }
    const { data, result } = await attemptTwice(ctx, 'Writing the summary', () =>
      callStructured({ ...base, schema: metadataSchema, schemaName: 'document_metadata' }),
    );
    ctx.addUsage(result.usage);
    return { meta: data };
  } catch (err) {
    if (isStop(err, ctx.signal)) throw err;
    ctx.log('warn', `Couldn’t write the summary and tags (${toFriendly(err).message}), so simpler ones were used.`);
    return {};
  }
}

/** Cleaned-up metadata, falling back to the plan and the document itself where needed. */
export function tidyMetadata(job: Job, meta: DocMetadata | undefined, content: string, cited: ReadonlySet<number>) {
  const plan = job.plan;
  const title = cleanTitle(meta?.title) || cleanTitle(plan?.title) || cleanTitle(job.request.topic) || 'Research';
  return {
    title,
    subtitle: oneLine(meta?.subtitle, 160) || oneLine(plan?.subtitle, 160) || undefined,
    emoji: normalizeEmoji(meta?.emoji, normalizeEmoji(plan?.emoji, '📄')),
    summary: oneLine(removeCitationsFromText(meta?.summary ?? ''), 600) || firstParagraph(content) || undefined,
    takeaways: normalizeList(meta?.takeaways ?? [], 6).map((t) => stripUnknownCitations(t, cited).trim()).filter(Boolean),
    tags: normalizeTags(meta?.tags ?? [], 6),
  };
}

/** Mark the job finished with its document (a follow-up run keeps its own title). */
export function markDone(ctx: JobContext, doc: Pick<Doc, 'id' | 'title' | 'emoji'>, message: string): void {
  const { job } = ctx;
  job.docId = doc.id;
  if (doc.id !== job.request.append?.docId) {
    job.title = doc.title;
    if (doc.emoji) job.emoji = doc.emoji;
  }
  job.status = 'done';
  job.seen = false;
  job.finishedAt = Date.now();
  job.draft = undefined;
  appendLog(job, 'success', message);
}

export async function finalizePhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  ctx.enter('finalizing', 'finalize');
  const docId = docIdForJob(job.id);
  const saved = await db.docs.get(docId);
  if (saved) {
    const where = await placementLabel(saved.folderId);
    await ctx.commit(async () => saved, (doc) => markDone(ctx, doc, `Saved “${doc.title}” to ${where}`));
    return;
  }
  await ctx.save();

  const { content, sources } = renumberForDocument(job.draft ?? '', job.sources, {
    evidence: evidenceNumbers(job.agents, job.sources),
    maxUncited: MAX_UNCITED_SOURCES,
  });
  const cited = new Set(sources.filter((s) => s.cited).map((s) => s.n));
  const { meta, placement: choice } = await writeMetadata(ctx, content);
  const tidy = tidyMetadata(job, meta, content, cited);
  ctx.checkpoint();

  const placement = await resolvePlacement(request, choice);
  if (placement.warning) ctx.log('warn', placement.warning);
  ctx.checkpoint();
  const now = Date.now();
  const where = await placementLabel(placement.folderId);
  const write = () => createDoc({
    id: docId,
    folderId: placement.folderId,
    ...tidy,
    takeaways: tidy.takeaways.length ? tidy.takeaways : undefined,
    hue: hashHue(tidy.title),
    content,
    sources,
    status: 'ready',
    kind: 'research',
    meta: {
      topic: request.topic,
      instructions: request.instructions,
      templateId: request.templateId,
      depth: request.depth,
      models: request.models,
      effort: request.effort,
      agents: request.agents,
      webSearch: request.webSearch,
      usage: job.usage,
      durationMs: now - (job.startedAt ?? job.createdAt),
      jobId: job.id,
      generatedAt: now,
    },
  });
  await ctx.commit(write, (doc) => {
    const words = doc.wordCount ? ` (${doc.wordCount.toLocaleString('en-GB')} words, ${sources.length.toLocaleString('en-GB')} ${sources.length === 1 ? 'source' : 'sources'})` : '';
    markDone(ctx, doc, `Saved “${doc.title}” to ${where}${words}`);
  });
}
