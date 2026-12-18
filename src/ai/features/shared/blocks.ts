/**
 * Make every interactive block in a Claude-written body valid: each invalid block gets one
 * small repair call (utility model); if that fails it is removed, never saved broken.
 */
import { callStructured } from '@/ai/call';
import { isAbortError, NoApiKeyError } from '@/ai/client';
import { stripWrappingFence } from '@/ai/research/document';
import { REPAIR_SYSTEM, repairUserContent } from '@/ai/research/prompts/review';
import { repairSchema } from '@/ai/research/schemas';
import { validateMermaidBlocks } from '@/doc/blocks/mermaidValidate';
import { parseBlock, removeBlock, replaceBlockBody, validateBlocks, type BlockIssue, type BlockLang } from '@/doc/spec';
import type { ID, UsageKind } from '@/types';
import { utilityModel } from './config';

/** At most this many repair calls per body; further invalid blocks are removed. */
const MAX_REPAIRS = 6;

export interface RepairOptions {
  kind: UsageKind;
  docId?: ID;
  signal?: AbortSignal;
}

async function mermaidIssues(markdown: string): Promise<BlockIssue[]> {
  try {
    return await validateMermaidBlocks(markdown);
  } catch {
    return []; // the validator could not load: the renderer still shows a safe error card
  }
}

async function isValidBody(lang: BlockLang, body: string): Promise<boolean> {
  if (lang !== 'mermaid') return parseBlock(lang, body).ok;
  return (await mermaidIssues(`\`\`\`mermaid\n${body}\n\`\`\`\n`)).length === 0;
}

async function repairOne(issue: BlockIssue, opts: RepairOptions): Promise<string | null> {
  try {
    const { data } = await callStructured({
      kind: opts.kind,
      ...(opts.docId ? { docId: opts.docId } : {}),
      model: utilityModel(),
      effort: 'low',
      maxTokens: 8000,
      system: REPAIR_SYSTEM,
      messages: [{ role: 'user', content: repairUserContent(issue) }],
      schema: repairSchema,
      schemaName: 'block_repair',
      signal: opts.signal,
    });
    const body = stripWrappingFence(data.body);
    return body && (await isValidBody(issue.lang, body)) ? body : null;
  } catch (err) {
    if (isAbortError(err) || opts.signal?.aborted || err instanceof NoApiKeyError) throw err;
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

/** Validate every rich block; repair invalid ones in parallel, then splice from the end. */
export async function repairInvalidBlocks(markdown: string, opts: RepairOptions): Promise<{ markdown: string; fixed: number; removed: number }> {
  const looksLikeBlock = (i: BlockIssue) => /^ {0,3}(`{3,}|~{3,})/.test(markdown.slice(i.start, i.end));
  const issues = [...validateBlocks(markdown), ...(await mermaidIssues(markdown))]
    .filter((issue, k, all) => looksLikeBlock(issue) && all.findIndex((j) => j.start === issue.start) === k)
    .sort((a, b) => b.start - a.start);
  if (!issues.length) return { markdown, fixed: 0, removed: 0 };

  const fixes = await Promise.all(issues.map((issue, i) => (i < MAX_REPAIRS ? repairOne(issue, opts) : Promise.resolve(null))));
  let out = markdown;
  let fixed = 0;
  issues.forEach((issue, i) => {
    const body = fixes[i];
    if (body) {
      out = replaceBlockBody(out, issue, body);
      fixed++;
    } else out = dropBlock(out, issue);
  });
  return { markdown: out, fixed, removed: issues.length - fixed };
}
