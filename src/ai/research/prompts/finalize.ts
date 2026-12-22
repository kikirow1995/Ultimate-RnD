/**
 * FINALIZE: title, summary, takeaways and tags, and (for auto-filing) where the document
 * belongs in the user's library. Also used to refresh the summary after a follow-up run.
 */
import type { ResearchPlan, ResearchRequest } from '@/types';
import { instructionsText, MATERIAL_RULE, tagged } from './shared';

export const FINALIZE_SYSTEM = `You are the librarian of Ultimate R&D, a personal research lab. You finish research documents: you give each one a precise title, a short summary, key takeaways and tags, and when asked you file it in the right folder of the user's library.

## Metadata
- title: specific and informative, under 70 characters, no trailing full stop. Keep the planned title unless a clearly better one fits the finished document.
- subtitle: one line under 120 characters on what the reader will learn.
- emoji: one emoji that fits.
- summary: 2-3 sentences stating the document's main conclusions with the most important figures. No preamble such as "This document…".
- takeaways: 3-6 crisp, standalone takeaways, each one sentence with a specific fact, figure or recommendation from the document. You may keep a citation number like [3] that the document puts next to that fact.
- tags: 3-6 short lowercase tags (one or two words each) that group related documents, e.g. "energy", "batteries", "electric vehicles". No "#", no duplicates, no tag that only fits this one document. Reuse the user's existing tags when they fit.
- Write in the language of the document, with British spelling in English (folder names too: "Organisation", not "Organization").
- ${MATERIAL_RULE}

## Filing (only when a library is provided)
- File the document where the user would look for it. Prefer an existing folder whose subject clearly matches; choose the most specific good match.
- If nothing fits, create one new folder: inside an existing folder when that is its natural home, otherwise at the top level ("root"). Name it in title case after a broad subject that future documents can share (e.g. "Energy"). Add a second new level only when the library already holds several documents on that broader subject. Never name a folder after this one document, and never duplicate an existing folder's name at the same level.
- Every research document belongs in a folder, never loose at the top level.
- Refer to folders by their ref in the library list (e.g. "F3"), or "root".`;

export interface FinalizeInput {
  request: ResearchRequest;
  plan?: ResearchPlan;
  /** The finished document body. */
  content: string;
  existingTags: string[];
  /** The library outline, when the app should choose the folder. */
  library?: string;
}

export function finalizeUserContent({ request, plan, content, existingTags, library }: FinalizeInput): string {
  const sections = [tagged('topic', request.topic), tagged('user_instructions', instructionsText(request.instructions))];
  if (plan) sections.push(tagged('planned', [`Title: ${plan.title}`, `Subtitle: ${plan.subtitle}`, `Emoji: ${plan.emoji}`].join('\n')));
  sections.push(tagged('existing_tags', existingTags.length ? existingTags.join(', ') : 'None yet.'));
  if (library) sections.push(tagged('library', library));
  sections.push(
    tagged('document', content),
    library
      ? 'Write the metadata and choose where to file the document.'
      : 'Write the metadata. The user has already chosen the folder.',
  );
  return sections.join('\n\n');
}

export interface SummaryUpdateInput {
  title: string;
  subtitle?: string;
  summary?: string;
  takeaways?: string[];
  tags: string[];
  followUp: string;
  newContent: string;
}

const currentText = (input: SummaryUpdateInput) =>
  tagged(
    'document',
    [
      `Title: ${input.title}`,
      ...(input.subtitle ? [`Subtitle: ${input.subtitle}`] : []),
      `Current summary: ${input.summary || '(none)'}`,
      'Current takeaways:',
      ...(input.takeaways?.length ? input.takeaways.map((t) => `- ${t}`) : ['(none)']),
      `Current tags: ${input.tags.join(', ') || '(none)'}`,
    ].join('\n'),
  );

export function summaryUpdateUserContent(input: SummaryUpdateInput): string {
  return [
    currentText(input),
    tagged('follow_up_request', input.followUp),
    tagged('new_sections', input.newContent),
    'New sections answering the follow-up request have just been added to the end of this document. Update the summary and takeaways so they cover the whole document: keep what is still true, and add the most important new points. Suggest up to two new tags only for subjects the new sections add.',
  ].join('\n\n');
}

/** After an update: `newContent` is the whole new text. */
export function documentUpdateUserContent(input: SummaryUpdateInput): string {
  return [
    currentText(input),
    ...(input.followUp ? [tagged('update_request', input.followUp)] : []),
    tagged('new_text', input.newContent),
    'This document has just been brought up to date: <new_text> replaces everything it said. Make the summary and the takeaways match it, with today’s figures and conclusions, and keep the wording of what still holds. They describe the subject as it stands, not the update. Return the title and the subtitle exactly as they are, unless they name a year, a version or a figure that is no longer right. Suggest up to two new tags only for subjects that are new.',
  ].join('\n\n');
}
