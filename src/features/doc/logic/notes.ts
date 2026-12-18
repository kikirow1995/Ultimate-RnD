/** Private notes helpers. */

/** Append a chat answer (and the question it answers) to the notes, separated by a rule. */
export function appendToNotes(notes: string | undefined, answer: string, question?: string): string {
  const entry = [question?.trim() ? `**Q: ${question.trim().replace(/\s+/g, ' ')}**` : '', answer.trim()].filter(Boolean).join('\n\n');
  const current = (notes ?? '').trimEnd();
  return current ? `${current}\n\n---\n\n${entry}\n` : `${entry}\n`;
}
