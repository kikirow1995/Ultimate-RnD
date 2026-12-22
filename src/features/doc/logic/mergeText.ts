/**
 * Bringing together an edit in progress and a change made to the same document elsewhere:
 * in another tab, by follow-up research, or by restoring a version.
 */
import type { DocText } from '@/db/repo';

export interface MergedText {
  text: DocText;
  /** Both changed the same text. `text` is then the person's own, unchanged. */
  conflict: boolean;
}

/** What follow-up research adds at the end leaves everything before it as it was. */
function addedAtEnd(base: string, theirs: string): string | null {
  const start = base.trimEnd();
  if (!start || !theirs.startsWith(start)) return null;
  const rest = theirs.slice(start.length);
  return /^\s*\n/.test(rest) ? rest : null;
}

/** `mine` and `theirs` both started from `base`. */
export function mergeText(base: DocText, mine: DocText, theirs: DocText): MergedText {
  // A title is a line: if both changed it, the one being typed wins.
  const title = mine.title === base.title ? theirs.title : mine.title;
  if (mine.content === base.content || mine.content === theirs.content) return { text: { title, content: theirs.content }, conflict: false };
  if (theirs.content === base.content) return { text: { title, content: mine.content }, conflict: false };
  const added = addedAtEnd(base.content, theirs.content);
  if (added !== null) return { text: { title, content: mine.content.trimEnd() + added }, conflict: false };
  return { text: { title, content: mine.content }, conflict: true };
}
