/**
 * WRITE: the writer turns the plan and every agent's findings into Research Markdown,
 * streaming into the runtime store (the live draft) and into job.draft at most every ~2 s.
 * The findings go in as plain text with [n] markers (never as cited text blocks), next to a
 * numbered list of exactly the sources they cite.
 */
import { callClaude, type CallOptions, type CallResult, type Turn } from '@/ai/call';
import { RefusalError } from '@/ai/client';
import { isCutOff, resumable } from '@/ai/transport/blocks';
import { getTemplate } from '@/lib/templates';
import { isUpdate } from '@/lib/updating';
import { countWords, fingerprint } from '@/lib/utils';
import { runtime } from '@/stores/runtime';
import type { Source } from '@/types';
import { attemptTwice, modelName, type JobContext } from '../context';
import { normalizeDraft } from '../document';
import { PipelineError } from '../errors';
import { describeExisting, describeForRewrite, requireAppendTarget } from '../existing';
import { CONTINUE_WRITING, writerSystem, writeUserContent } from '../prompts/write';
import type { ExistingDoc } from '../prompts/shared';
import { citableNumbers } from '../sources';

const DRAFT_SAVE_MS = 2000;
/** Room for the writer's reasoning and the whole document (clamped to the model's own limit). */
const WRITER_MAX_TOKENS = 128_000;
/** Extra requests when a draft reaches the length limit. */
const MAX_CONTINUATIONS = 2;

/** Added to a document that still didn't fit. */
export const LENGTH_NOTE = '> [!WARNING]\n> This document reached the length limit, so its last section may be incomplete.';

/** The sources the findings cite (and, in an update, the document's own), in registry order: the only numbers the writer may use. */
export function evidenceSources(ctx: JobContext): Source[] {
  const ns = citableNumbers(ctx.job);
  return ctx.job.sources.filter((s) => ns.has(s.n)).sort((a, b) => a.n - b.n);
}

export async function writePhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  const plan = job.plan;
  if (!plan) throw new Error('Writing needs a plan');
  const rt = runtime();
  ctx.enter('writing', 'write');
  job.draft = '';
  rt.setDraft(ctx.id, '');
  rt.resetLeadThinking(ctx.id);
  const update = isUpdate(job);
  const label = update ? 'Updating the document' : job.kind === 'deepen' ? 'Writing the new sections' : 'Writing the document';
  ctx.detail(label);
  ctx.log('info', `${label} with ${modelName(request.models.writer)}`);

  let existing: ExistingDoc | undefined;
  if (job.kind === 'deepen') {
    const target = await requireAppendTarget(request.append?.docId);
    if (update) {
      const rewrite = describeForRewrite(target, ctx.registry);
      existing = rewrite.existing;
      job.base = { text: fingerprint(target.content), cites: rewrite.cites };
    } else existing = describeExisting(target);
  }
  await ctx.save();
  const content = writeUserContent({
    request,
    plan,
    sources: evidenceSources(ctx),
    findings: ctx.findings(),
    now: new Date(),
    existing,
  });

  let draft = '';
  let shownAt = 0;
  const restart = () => {
    draft = '';
    job.draft = '';
    rt.setDraft(ctx.id, '');
    rt.resetLeadThinking(ctx.id);
  };
  const options: CallOptions = {
    kind: 'write',
    jobId: ctx.id,
    model: request.models.writer,
    effort: request.effort,
    maxTokens: WRITER_MAX_TOKENS,
    cache: false,
    system: writerSystem(getTemplate(request.templateId)),
    messages: [{ role: 'user', content }],
    signal: ctx.signal,
    onThinking: (delta) => rt.appendLeadThinking(ctx.id, delta),
    onText: (delta) => {
      draft += delta;
      job.draft = draft;
      rt.appendDraft(ctx.id, delta);
      if (Date.now() - shownAt > 1000) {
        shownAt = Date.now();
        // Counted on the whole draft: words split across deltas were missed when counting deltas.
        ctx.detail(`${label}: about ${countWords(draft).toLocaleString('en-GB')} words so far`);
      }
      ctx.saveSoon(DRAFT_SAVE_MS);
    },
    ...ctx.notices('The writer'),
  };

  /** One draft: when a reply is cut off, Claude carries on from where it stopped. */
  const writeDraft = async (): Promise<{ text: string; complete: boolean }> => {
    restart();
    const parts: string[] = [];
    const turns: Turn[] = [...options.messages];
    for (let pass = 0; ; pass++) {
      const result: CallResult = await callClaude({
        ...options,
        messages: turns,
        onRestart: () => {
          restart();
          for (const part of parts) options.onText?.(part);
        },
      });
      ctx.addUsage(result.usage);
      if (result.refused) throw new RefusalError(result.refusalCategory, result.model);
      parts.push(result.text);
      const turn = result.stopReason === 'max_tokens' ? resumable(result.content) : [];
      if (!turn.length || pass >= MAX_CONTINUATIONS) return { text: parts.join(''), complete: !isCutOff(result.stopReason) };
      ctx.log('info', 'The draft reached the length limit, so the writer is carrying on from there');
      turns.push({ role: 'assistant', content: turn }, { role: 'user', content: CONTINUE_WRITING });
    }
  };
  const written = await attemptTwice(ctx, 'The writer', writeDraft);

  const text = (written.text || draft).trim();
  if (!text) {
    throw new PipelineError({
      kind: 'unknown',
      title: 'The writer returned nothing',
      message: 'The writer finished without producing a document. Resume the research to try writing it again.',
      retryable: true,
    });
  }
  job.draft = normalizeDraft(text);
  if (!written.complete && update) {
    // Half a document must not replace a whole one.
    throw new PipelineError({
      kind: 'unknown',
      title: 'The update was cut short',
      message: 'The updated document was too long to finish, so yours was left as it was. “Go deeper” can add what is new as extra sections instead.',
      retryable: true,
    });
  }
  if (!written.complete) {
    ctx.log('warn', 'The draft reached the length limit, so its ending may be cut short.');
    job.draft = `${job.draft.trimEnd()}\n\n${LENGTH_NOTE}\n`;
  }
  rt.setDraft(ctx.id, job.draft);
  ctx.enter('reviewing', 'review');
  ctx.log('success', `Draft ready: ${countWords(job.draft).toLocaleString('en-GB')} words`);
  await ctx.save();
}
