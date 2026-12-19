import { findSection, spliceSection } from '@/ai/features/edit/sections';

/** An AI edit's result, with the text it was made from. */
export interface EditResult {
  /** The whole document's new text. */
  content: string;
  /** The document's text when the edit started. */
  base: string;
  /** Heading id of the section edited (absent for the whole document). */
  sectionId?: string;
  /** The section's new text, heading included. */
  section?: string;
}

/**
 * The text to save for an AI edit, given the document as it is now. The document can change
 * while Claude works (a follow-up adds its section, another tab saves an edit): an edited
 * section then goes back in place of that section in the current text, so nothing newer is
 * lost. `stale` is true when applying would still replace newer text: a whole-document edit,
 * or a section that has since gone.
 */
export function contentToApply(result: EditResult, current: string): { content: string; stale: boolean } {
  if (current === result.base) return { content: result.content, stale: false };
  if (result.sectionId && result.section) {
    const section = findSection(current, result.sectionId);
    if (section) return { content: spliceSection(current, section, result.section), stale: false };
  }
  return { content: result.content, stale: true };
}
