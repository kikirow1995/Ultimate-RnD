/**
 * REVIEW: make the draft safe to save.
 *  1. Optional fact-check: the writer model compares the draft with the findings and returns
 *     exact find/replace edits; an edit applies only when its text occurs exactly once and
 *     it leaves every block intact.
 *  2. Every rich block is validated (JSON schemas + Mermaid). Each invalid block gets one
 *     small repair call; if that fails the block is removed, never shipped broken.
 *  3. Citations to numbers the findings never cited are dropped.
 */
import { callStructured } from '@/ai/call';
import { validateMermaidBlocks } from '@/doc/blocks/mermaidValidate';
import {
  isBlockLang,
  checkBlock,
  removeBlock,
  replaceBlockBody,
  scanFencedBlocks,
  validateBlocks,
  type BlockIssue,
  type BlockLang,
} from '@/doc/spec';
import { capEffort } from '@/lib/models';
import { isUpdate } from '@/lib/updating';
import { truncate } from '@/lib/utils';
import { runtime } from '@/stores/runtime';
import { stripUnknownCitations } from '../citations';
import type { JobContext } from '../context';
import { ensureKnowledgeNote, stripWrappingFence } from '../document';
import { isStop, toFriendly } from '../errors';
import { FACT_CHECK_SYSTEM, factCheckUserContent, REPAIR_SYSTEM, repairUserContent } from '../prompts/review';
import { factCheckSchema, repairSchema, type FactCheckEdit } from '../schemas';
import { describeForRewrite, findAppendTarget } from '../existing';
import { citableNumbers } from '../sources';
import { evidenceSources } from './write';

const MAX_REPAIRS = 8;
const MAX_EDITS = 40;
const MAX_FIND_CHARS = 1500;

const BLOCK_NAMES: Record<BlockLang, string> = {
  chart: 'chart',
  stats: 'set of key figures',
  timeline: 'timeline',
  mermaid: 'diagram',
  scorecard: 'scorecard',
  proscons: 'pros and cons list',
  faq: 'FAQ',
  calculator: 'calculator',
  flashcards: 'set of flashcards',
  quiz: 'quiz',
  datatable: 'data table',
};

export async function reviewPhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  ctx.enter('reviewing', 'review');
  let draft = job.draft ?? '';
  if (request.factCheck) draft = await factCheck(ctx, draft);
  ctx.checkpoint();

  ctx.detail('Checking the charts and interactive blocks');
  draft = await repairBlocks(ctx, draft);
  draft = stripUnknownCitations(draft, citableNumbers(job));
  if (!request.webSearch) draft = ensureKnowledgeNote(draft, job.kind === 'deepen' ? 'after-first-heading' : 'start');

  job.draft = `${draft.trim()}\n`;
  runtime().setDraft(ctx.id, job.draft);
  ctx.enter('finalizing', 'finalize');
  await ctx.save();
}

/* ───────────────────────── Fact-check ───────────────────────── */

async function factCheck(ctx: JobContext, draft: string): Promise<string> {
  const { request } = ctx;
  ctx.detail('Fact-checking the draft against the findings');
  ctx.log('info', 'Fact-checking the draft against the findings');
  // What an update keeps isn't in the findings: the checker has to see where it comes from.
  const before = isUpdate(ctx.job) ? await findAppendTarget(request.append?.docId) : null;
  const earlier = before ? describeForRewrite(before, ctx.registry).existing.body : undefined;
  try {
    const { data, result } = await callStructured({
      kind: 'review',
      jobId: ctx.id,
      model: request.models.writer,
      // Comparing texts doesn't get better with the highest levels, only slower and dearer.
      effort: capEffort(request.effort, 'high'),
      maxTokens: 64_000,
      system: FACT_CHECK_SYSTEM,
      messages: [{ role: 'user', content: factCheckUserContent({ draft, sources: evidenceSources(ctx), findings: ctx.findings(), earlier }) }],
      schema: factCheckSchema,
      schemaName: 'fact_check',
      signal: ctx.signal,
      onThinking: (delta) => runtime().appendLeadThinking(ctx.id, delta),
      ...ctx.notices('The fact-checker'),
    });
    ctx.addUsage(result.usage);
    const { text, applied } = applyEdits(draft, data.edits);
    if (!applied.length) {
      ctx.log('success', 'Fact-check passed: no corrections needed');
      return text;
    }
    ctx.log('success', `Fact-check made ${applied.length} ${applied.length === 1 ? 'correction' : 'corrections'}`);
    for (const edit of applied.slice(0, 6)) if (edit.reason.trim()) ctx.log('info', `Corrected: ${truncate(edit.reason.trim(), 160)}`);
    return text;
  } catch (err) {
    if (isStop(err, ctx.signal)) throw err;
    const friendly = toFriendly(err);
    ctx.log(
      'warn',
      friendly.kind === 'refusal'
        ? 'The fact-checker declined to review this draft, so that step was skipped'
        : `Skipped the fact-check: ${friendly.message}`,
    );
    return draft;
  }
}

/**
 * Apply find/replace edits one by one. An edit is skipped when its text is missing or occurs
 * more than once, or when applying it would break a block or change the document's fences.
 */
export function applyEdits(draft: string, edits: FactCheckEdit[]): { text: string; applied: FactCheckEdit[] } {
  let text = draft;
  const applied: FactCheckEdit[] = [];
  for (const edit of edits.slice(0, MAX_EDITS)) {
    const { find, replace } = edit;
    if (!find.trim() || find.length > MAX_FIND_CHARS || find === replace) continue;
    const at = text.indexOf(find);
    if (at < 0 || text.indexOf(find, at + 1) >= 0) continue;
    const next = text.slice(0, at) + replace + text.slice(at + find.length);
    if (scanFencedBlocks(next).length !== scanFencedBlocks(text).length) continue;
    if (validateBlocks(next).length > validateBlocks(text).length) continue;
    text = next;
    applied.push(edit);
  }
  return { text, applied };
}

/* ───────────────────────── Blocks ───────────────────────── */

async function mermaidIssues(markdown: string): Promise<BlockIssue[]> {
  try {
    return await validateMermaidBlocks(markdown);
  } catch {
    return []; // the validator could not load: the renderer still shows a safe error card
  }
}

async function isValidBody(lang: BlockLang, body: string): Promise<boolean> {
  if (lang !== 'mermaid') return checkBlock(lang, body).ok;
  return (await mermaidIssues(`\`\`\`mermaid\n${body}\n\`\`\`\n`)).length === 0;
}

async function repairBlock(ctx: JobContext, issue: BlockIssue): Promise<string | null> {
  try {
    const { data, result } = await callStructured({
      kind: 'review',
      jobId: ctx.id,
      model: ctx.request.models.utility,
      effort: 'low',
      maxTokens: 16_000,
      system: REPAIR_SYSTEM,
      messages: [{ role: 'user', content: repairUserContent(issue) }],
      schema: repairSchema,
      schemaName: 'block_repair',
      signal: ctx.signal,
    });
    ctx.addUsage(result.usage);
    const body = stripWrappingFence(data.body);
    return body && (await isValidBody(issue.lang, body)) ? body : null;
  } catch (err) {
    if (isStop(err, ctx.signal)) throw err;
    return null;
  }
}

/** Remove a block and leave exactly one blank line where it was. */
function dropBlock(markdown: string, issue: BlockIssue): string {
  const out = removeBlock(markdown, issue);
  const head = out.slice(0, issue.start).replace(/\s+$/, '');
  const tail = out.slice(issue.start).replace(/^\s+/, '');
  return head && tail ? `${head}\n\n${tail}` : `${head}${tail}`;
}

/** Validate every rich block; repair the invalid ones in parallel, then splice from the end. */
export async function repairBlocks(ctx: JobContext, draft: string): Promise<string> {
  const looksLikeBlock = (i: BlockIssue) => /^ {0,3}(`{3,}|~{3,})/.test(draft.slice(i.start, i.end));
  const issues = [...validateBlocks(draft), ...(await mermaidIssues(draft))]
    .filter((i, k, all) => looksLikeBlock(i) && all.findIndex((j) => j.start === i.start) === k)
    .sort((a, b) => b.start - a.start);
  const total = scanFencedBlocks(draft).filter((b) => isBlockLang(b.lang)).length;
  if (!issues.length) {
    if (total) ctx.log('success', `All ${total} interactive ${total === 1 ? 'block is' : 'blocks are'} valid`);
    return draft;
  }

  ctx.detail(`Fixing ${issues.length} ${issues.length === 1 ? 'block' : 'blocks'}`);
  const fixes = await Promise.all(issues.map((issue, i) => (i < MAX_REPAIRS ? repairBlock(ctx, issue) : Promise.resolve(null))));
  let out = draft;
  issues.forEach((issue, i) => {
    const body = fixes[i];
    const name = BLOCK_NAMES[issue.lang];
    if (body) {
      out = replaceBlockBody(out, issue, body);
      ctx.log('info', `Fixed a ${name} that had a formatting problem`);
    } else {
      out = dropBlock(out, issue);
      ctx.log('warn', `Removed a ${name} that couldn’t be fixed (${truncate(issue.error, 100)})`);
    }
  });
  return out;
}
