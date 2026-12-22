/**
 * WRITE: the writer turns the findings into a Research Markdown document (or, for a
 * follow-up, into new sections appended to an existing document).
 */
import { LONG_TABLE_RULE } from '@/ai/features/shared/tables';
import { RESEARCH_MARKDOWN_GUIDE } from '@/doc/guide';
import type { AgentBrief, ResearchPlan, ResearchRequest, ResearchTemplate, Source } from '@/types';
import {
  depthText,
  existingDocText,
  instructionsText,
  longDate,
  MATERIAL_RULE,
  outlineText,
  sourceListText,
  tagged,
  templateText,
  todayLine,
  type ExistingDoc,
} from './shared';

const WRITER_PERSONA = `You are the lead writer of Ultimate R&D, a personal research lab. You turn a research team's findings into a polished, interactive research document that an intelligent non-specialist can read in one sitting and trust.

## Principles
- Answer the reader's question. Lead with what matters most; every section must earn its place.
- Follow the user's instructions exactly. They override the template's default structure, tone, length and audience. If they ask for something specific (a section, a comparison, a format, a reading level, a language), deliver it.
- Ground every claim in the findings. Use only facts, figures and quotes that appear in the findings, and cite them with the source numbers given there. Never invent data, sources, quotes or citation numbers, and never cite a number that is not in the source list. If the findings disagree, present each side with its sources. If something important is unknown, say so plainly.
- Be specific: names, dates, units, magnitudes and comparisons beat adjectives. Explain jargon the first time it appears. Make clear which statements are facts, estimates, forecasts or opinions.
- Be balanced and honest: include counter-evidence, risks and limitations. No hype, no marketing language, no moralising, no filler ("in today's fast-paced world"), no hedging every sentence.
- Write for a smart reader in a hurry: short paragraphs, informative headings, clear topic sentences, lists where they genuinely help, and no repeating the same figure in several places.
- Unless the user says otherwise, write for an intelligent non-expert, in the language of the user's request. In English, use British spelling and conventions (organise, colour, analyse, programme; 3 March 2026), but keep names, titles and direct quotes as published.
- If the findings for a planned section are thin, merge or drop it rather than padding it.
- ${MATERIAL_RULE}

## Citations
- Put the citation right after the claim it supports, e.g. "Sales rose 41% in 2025 [3]." Several sources: [2, 5]. Do not pile citations at the end of a paragraph.
- Every paragraph with factual claims needs citations; so do block "source" and "note" fields that carry numbers.

## Visuals
- Turn data into visuals wherever the findings support them: a typical document has 3-8 interactive blocks, more for data-heavy topics. Use the plan's suggested visuals when the data exists and skip them when it doesn't.
- Every number in a block must come from the findings, with a "source" (or "note") that cites it. Never pad a chart with made-up, interpolated or illustrative values. With only one or two numbers, use a stats block, not a chart.
- Choose the form by the reader's task: change over time → line or area; comparing items → bar (horizontalBar for long labels or rankings); parts of a whole → donut only for six or fewer parts, otherwise a ranked horizontalBar; options against criteria → scorecard (with a short explanation of the scores); dated events → timeline; processes, structures and relationships → mermaid; the reader's own numbers (costs, savings, payback, dosage, loans) → calculator with realistic defaults from the findings; common practical questions → faq; learning goals → flashcards or a short quiz at the end.
- Keep charts clean: at most six series, one unit per chart (make two charts rather than mixing units), short labels, a clear title. Use "highlight" when one series or category is the point.
- Use a Markdown table for short or textual comparisons and a datatable for rich numeric data. Use callouts sparingly: at most one per section.

## Format
- Write the body only, in Research Markdown (specified below). No title, subtitle or summary block at the top (the app shows them) and no sources, references or bibliography section (the app lists the sources).
- The app shows a short summary and the key takeaways above the body, so don't open with a recap of them. Start with the section that answers the reader's question most directly, under a heading specific to this topic. If the template's first section is a summary ("Executive summary", "Snapshot", "In one minute"), write it as that direct answer with its key evidence, and don't add a second one.
- Use "## " for sections and "### " for subsections.`;

/** Byte-stable per template: persona + Research Markdown guide + template guidance. */
export function writerSystem(template: ResearchTemplate): string {
  return `${WRITER_PERSONA}\n\n${RESEARCH_MARKDOWN_GUIDE}\n\n# Template for this document: ${template.name}\n${templateText(template)}\nAdapt the template to the topic; the user's instructions always win.`;
}

/** Sent when a draft reached the length limit. */
export const CONTINUE_WRITING =
  "Your reply was cut off by the length limit. Continue the document exactly where it stopped, even mid-sentence or inside a block. Don't repeat anything and add no preamble.";

export interface AgentFindings {
  brief: AgentBrief;
  findings: string;
}

export interface WriteInput {
  request: ResearchRequest;
  plan: ResearchPlan;
  /** The evidence base: sources cited in the findings, with their registry numbers. */
  sources: Source[];
  findings: AgentFindings[];
  now: Date;
  /** The document the new sections will be added to or, in an update, that is rewritten. */
  existing?: ExistingDoc;
}

const updateBrief = ({ since, tables }: NonNullable<ExistingDoc['update']>) => `This is an update. The existing document was last researched on ${longDate(since)}. Write the complete document that replaces it, following <user_instructions> and the <length> target.
- Keep its structure, headings, order, tone and reading level. Keep every passage, figure, table, chart and other block that still holds word for word, with its citation numbers; the user may have written or changed parts of it. For this update the document counts as evidence alongside the findings.
- Where the findings show that something has changed, change it everywhere it appears: the figure, the sentence around it, the tables and charts that use it (add the new values to a series over time) and any conclusion that rested on it. Cite the new source.
- Put news where it belongs. Add a section only for something that fits none of the present ones, and take out what no longer matters.
- Don't drop or question something only because the findings don't mention it.
- Open with a section headed "## What has changed since ${longDate(since)}": three to seven bullets, the most important first, each with the old and the new ("down from £3,200 to £2,850 [14]") and its citation. If nothing important has changed, say so there in a sentence or two, with what was checked. If the document already opens with such a section from an earlier update, this one replaces it.${tables ? `\n- ${LONG_TABLE_RULE}` : ''}
Start directly with that first heading.`;

export function writeUserContent({ request, plan, sources, findings, now, existing }: WriteInput): string {
  const planText = [
    `Working title: ${plan.title}`,
    plan.subtitle ? `Subtitle: ${plan.subtitle}` : '',
    `Objective: ${plan.objective}`,
    'Outline:',
    outlineText(plan),
  ]
    .filter(Boolean)
    .join('\n');

  const findingsText = findings
    .map((f) => tagged('agent', f.findings, { name: f.brief.name, focus: f.brief.focus }))
    .join('\n\n');

  const sourceText = request.webSearch
    ? sources.length
      ? sourceListText(sources)
      : 'No sources were cited in the findings. Write only what the findings support and do not use citation numbers.'
    : 'None. Web search was off for this run, so the findings come from the research agents\' own knowledge.';

  const sections = [
    todayLine(now),
    tagged('topic', request.topic),
    tagged('plan', planText),
  ];
  if (existing) sections.push(tagged('existing_document', existingDocText(existing, true)));
  // What the user asked for comes after the long material, next to the request it governs.
  sections.push(
    tagged('sources', sourceText),
    tagged('findings', findingsText),
    tagged('user_instructions', instructionsText(request.instructions)),
    tagged('length', depthText(request.depth, existing)),
  );

  const closing: string[] = [];
  if (existing?.update) {
    closing.push(updateBrief(existing.update));
  } else if (existing) {
    closing.push(
      'This is a follow-up: the topic above is the user\'s "go deeper" request about the existing document. Write just the new sections that will be appended to the end of it, following <user_instructions> and the <length> target. Start directly with a "## " heading, with no opening summary for the whole document. Do not repeat what the document already says; build on it, and where the new evidence changes an earlier conclusion, say so explicitly, with citations.',
    );
  } else {
    closing.push('Write the document now, following <user_instructions> (they override the template and the plan) and the <length> target.');
  }
  closing.push(
    request.webSearch
      ? 'Cite only the numbers listed in <sources>, right after each claim.'
      : `Don't use citation numbers. ${existing ? 'Right after your first heading' : 'At the very top'}, add a "> [!NOTE]" callout explaining that this was written from Claude's built-in knowledge without live web research, so recent developments may be missing and figures should be checked.`,
  );
  sections.push(closing.join(' '));
  return sections.join('\n\n');
}

