// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
import type { Doc } from '@/types';

/** Quick edit presets shown as chips. */
export const EDIT_PRESETS: { id: string; label: string; instruction: string }[] = [];

/**
 * Rewrite a document (or one section of it) following an instruction, keeping Research
 * Markdown valid and citations intact. Streams the new body through onText. Does not save:
 * the caller previews, then saves with a version snapshot.
 */
export async function editDocument(opts: {
  doc: Doc;
  instruction: string;
  /** Heading id of the section to edit; whole document when absent. */
  sectionId?: string;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
}): Promise<{ content: string; summary: string }> {
  void opts;
  throw new Error('not implemented');
}
