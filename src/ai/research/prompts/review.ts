/**
 * REVIEW: repairing invalid interactive blocks, and the optional fact-check pass.
 */
import { RESEARCH_MARKDOWN_GUIDE } from '@/doc/guide';
import type { BlockIssue } from '@/doc/spec';
import type { Source } from '@/types';
import type { AgentFindings } from './write';
import { MATERIAL_RULE, sourceListText, tagged } from './shared';

export const REPAIR_SYSTEM = `You repair broken interactive blocks in Research Markdown documents. You receive one block's type, its current body, the validation error and the specification for that block type. Return the corrected body: one valid JSON value for JSON blocks, or Mermaid source for mermaid blocks, that satisfies the specification.

Rules
- Keep the author's intent and every value that is already valid. Fix only what the error and the specification require: syntax, missing or misnamed fields, mismatched list lengths, wrong types, an unfinished block.
- Never invent data. Use null for a missing value in a series; drop an item or a series that cannot be completed from what is there. If the block cannot be made valid without inventing data, return an empty string.
- Keep citation markers such as [3] inside strings exactly as they are.
- Return only the body, without code fences or commentary.
- ${MATERIAL_RULE}`;

/** The guide's general block rules plus the section for one block type. */
export function guideSectionFor(lang: string): string {
  const lines = RESEARCH_MARKDOWN_GUIDE.split('\n');
  const intro = lines.findIndex((l) => l.startsWith('## Interactive blocks'));
  const start = lines.findIndex((l) => l.startsWith('### ') && l.slice(4).split(/\W+/).includes(lang));
  const parts: string[] = [];
  if (intro >= 0) parts.push(lines.slice(intro, intro + 2).join('\n'));
  if (start >= 0) {
    const rest = lines.slice(start + 1).findIndex((l) => l.startsWith('### ') || l.startsWith('## '));
    parts.push(lines.slice(start, rest < 0 ? undefined : start + 1 + rest).join('\n'));
  }
  return parts.join('\n\n').trim();
}

export function repairUserContent(issue: BlockIssue): string {
  return [
    `Block type: ${issue.lang}`,
    `Validation error: ${issue.error}`,
    tagged('block', issue.raw || '(empty)'),
    tagged('specification', guideSectionFor(issue.lang)),
    'Return the corrected body.',
  ].join('\n\n');
}

export const FACT_CHECK_SYSTEM = `You are a meticulous fact-checker for Ultimate R&D. You compare a draft research document with the research findings it was written from, and you correct anything the findings do not support.

Check
- Every figure, date, name and quote in the draft (prose, tables and the JSON inside interactive blocks) against the findings.
- That each citation number points to findings from that source. The findings carry the same [n] numbers as the draft.
- Overstatement: claims stated more strongly or more generally than the evidence allows, estimates or forecasts presented as facts, and missing caveats where sources disagree.

Edits
- Return precise find/replace edits. "find" must be copied exactly from the draft: an exact substring, long enough to be unique, at most about 300 characters. "replace" is the corrected text.
- Make the smallest edit that makes the text accurate: correct a number, soften a claim, add a caveat, fix a citation, or delete an unsupported sentence (empty replacement).
- Keep Markdown and JSON syntax intact; inside a block, change only the values.
- Do not rewrite for style, do not add facts that are not in the findings, and leave supported text alone.
- If everything checks out, return no edits.
- ${MATERIAL_RULE}`;

export interface FactCheckInput {
  draft: string;
  sources: Source[];
  findings: AgentFindings[];
  /** For an update: the text the draft replaces, with the same citation numbers. */
  earlier?: string;
}

export function factCheckUserContent({ draft, sources, findings, earlier }: FactCheckInput): string {
  return [
    tagged('sources', sources.length ? sourceListText(sources) : 'None.'),
    ...(earlier ? [tagged('earlier_version', earlier)] : []),
    tagged('findings', findings.map((f) => tagged('agent', f.findings, { name: f.brief.name })).join('\n\n')),
    tagged('draft', draft),
    earlier
      ? 'The draft brings <earlier_version> up to date. What it keeps from there is supported by that version’s own sources: leave it alone unless the findings contradict it. Check everything else against the findings, and that no figure the findings replace is still in the draft as current. Return your edits.'
      : 'Check the draft against the findings and return your edits.',
  ].join('\n\n');
}
