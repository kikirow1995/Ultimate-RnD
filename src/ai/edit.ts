/** AI edits: rewrite a document, or one section of it, following an instruction. */
import { callClaude } from '@/ai/call';
import { RefusalError } from '@/ai/client';
import { stripUnknownCitations } from '@/ai/research/citations';
import { isCutOff } from '@/ai/transport/blocks';
import { citedNumbers } from '@/doc/spec';
import { truncate } from '@/lib/utils';
import type { Doc } from '@/types';
import { bodyStream, EDITOR_SYSTEM, sectionContent, splitReply, wholeDocContent } from './features/edit/prompt';
import { findSection, keepSectionHeading, sectionText, spliceSection } from './features/edit/sections';
import { repairInvalidBlocks } from './features/shared/blocks';
import { hasSourcesSection, stripSourcesSection, takeTitleHeading, tidyMarkdown, unwrapMarkdownFence } from './features/shared/cleanup';
import { cappedEffort, writerModel } from './features/shared/config';
import { setTablesAside } from './features/shared/tables';

/** Quick edit presets shown as chips. */
export const EDIT_PRESETS: { id: string; label: string; instruction: string }[] = [
  {
    id: 'shorter',
    label: 'Make it shorter',
    instruction:
      'Make it about a third shorter. Cut repetition, filler and minor detail, but keep every key fact, figure and conclusion, with the citations that support them.',
  },
  {
    id: 'detail',
    label: 'Add more detail',
    instruction:
      'Expand it: explain the reasoning behind each key point and add context, examples and implications. Use only facts already in the document or well-established general knowledge, and invent no figures or sources.',
  },
  {
    id: 'simpler',
    label: 'Simpler language',
    instruction:
      'Rewrite it in plain, simple language for a general reader: short sentences, everyday words, and a brief explanation the first time a technical term appears. Keep the facts, figures and citations.',
  },
  {
    id: 'visual',
    label: 'Add charts and tables',
    instruction:
      'Make it more visual. Where the text has figures, comparisons, steps or dates, add a fitting chart, table, stats, timeline or diagram block built only from data already in the document, each with a one-line caption. Keep the text that explains them.',
  },
  {
    id: 'summary',
    label: 'Executive summary',
    instruction:
      'Add a short executive summary at the very start: three to five bullet points with the most important findings and what they mean, with their citations. Leave the rest as it is.',
  },
  {
    id: 'actions',
    label: 'Practical next steps',
    instruction:
      'Add a "Next steps" section at the end with concrete, practical recommendations that follow from the findings, as a checklist. Tie each one to the evidence in the document, with citations.',
  },
  {
    id: 'faq',
    label: 'Add an FAQ',
    instruction:
      'Add a short FAQ block at the end with five to seven questions a reader is likely to ask, each answered from the document, with citations where the document has them.',
  },
  {
    id: 'study',
    label: 'Quiz and flashcards',
    instruction:
      'Add a "Test yourself" section at the end with a quiz block of five multiple-choice questions and a flashcards block of eight cards, covering the key points. Base every question and answer on the document.',
  },
  {
    id: 'formal',
    label: 'More formal tone',
    instruction:
      'Rewrite it in a clear, formal, professional tone suitable for a report to decision-makers. Keep the structure, facts, figures and citations.',
  },
  {
    id: 'proofread',
    label: 'Fix typos and grammar',
    instruction:
      "Fix spelling, grammar and punctuation, and smooth out awkward sentences. Don't change the meaning, structure, facts, blocks or citations.",
  },
];

/** Generous room for a long document plus reasoning (clamped to the model's limit). */
const MAX_TOKENS = 64000;

/**
 * Rewrite a document (or one section of it) following an instruction, keeping Research
 * Markdown valid and citations intact. Streams the new body through onText. Does not save:
 * the caller previews, then saves with a version snapshot.
 *
 * Resolves with the whole document's new content (a section edit is spliced back in place),
 * a one-sentence summary of the change and, for a section edit, the new section on its own
 * (to preview: its heading may have changed). Rich blocks that are still invalid after one
 * repair attempt are removed. Rejects with a plain-English error when nothing usable came back.
 */
export async function editDocument(opts: {
  doc: Doc;
  instruction: string;
  /** Heading id of the section to edit; whole document when absent. */
  sectionId?: string;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  /** Summarised reasoning, streamed. */
  onThinking?: (delta: string) => void;
  /** Everything streamed so far is void (the request is being sent again): clear it. */
  onRestart?: () => void;
}): Promise<{ content: string; summary: string; section?: string }> {
  const { doc, signal } = opts;
  const instruction = opts.instruction.trim();
  if (!instruction) throw new Error('Describe the change you want first.');
  const section = opts.sectionId ? findSection(doc.content, opts.sectionId) : undefined;
  if (opts.sectionId && !section) throw new Error("That section isn’t in the document any more. Pick another section, or edit the whole document.");
  const original = section ? sectionText(doc.content, section) : doc.content;
  const aside = setTablesAside(original);

  const stream = bodyStream((delta) => opts.onText?.(delta));
  const result = await callClaude({
    kind: 'edit',
    docId: doc.id,
    model: writerModel(),
    system: EDITOR_SYSTEM,
    messages: [
      { role: 'user', content: section ? sectionContent(doc, { title: section.title, text: aside.text }, instruction) : wholeDocContent(doc, aside.text, instruction) },
    ],
    maxTokens: MAX_TOKENS,
    effort: cappedEffort('high'),
    cache: false,
    signal,
    onText: stream.push,
    onThinking: opts.onThinking,
    onRestart: () => {
      stream.reset();
      opts.onRestart?.();
    },
  });
  if (result.refused) throw new RefusalError(result.refusalCategory, result.model);
  if (isCutOff(result.stopReason))
    throw new Error('The edit was too long to finish in one go, so nothing was changed. Try editing one section at a time, or ask for a smaller change.');

  const reply = splitReply(result.text);
  let body = aside.restore(tidyMarkdown(unwrapMarkdownFence(reply.body)));
  if (section) body = keepSectionHeading(body, section);
  else if (!/^#[ \t]/.test(doc.content.trimStart())) body = takeTitleHeading(body).body;
  if (!hasSourcesSection(original)) body = stripSourcesSection(body);
  body = stripUnknownCitations(body, new Set([...doc.sources.map((s) => s.n), ...citedNumbers(original)]));
  body = (await repairInvalidBlocks(body, { kind: 'edit', docId: doc.id, signal })).markdown;
  if (!body.trim() || (section && body.trim() === section.headingLine))
    throw new Error('Claude didn’t send back any text, so nothing was changed. Try again, or rephrase the request.');

  return {
    content: section ? spliceSection(doc.content, section, body) : tidyMarkdown(body),
    summary: reply.summary ? truncate(reply.summary, 200) : fallbackSummary(instruction, section?.title),
    ...(section ? { section: body.trim() } : {}),
  };
}

function fallbackSummary(instruction: string, sectionTitle: string | undefined): string {
  const plain = instruction.replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  // Lower-case the first letter so it reads as part of the sentence (not for acronyms like "FAQ").
  const what = truncate(/^\p{Lu}\p{Ll}/u.test(plain) ? plain[0].toLowerCase() + plain.slice(1) : plain, 90);
  const end = what.endsWith('…') ? '' : '.';
  return sectionTitle ? `Edited “${sectionTitle}”: ${what}${end}` : `Edited the document: ${what}${end}`;
}
