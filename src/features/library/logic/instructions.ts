/** Quick instruction presets for the AI organiser, toggled in and out of free text. */

export interface OrganisePreset {
  id: string;
  label: string;
  text: string;
}

export const ORGANISE_PRESETS: OrganisePreset[] = [
  { id: 'topic', label: 'By topic', text: 'Group documents by topic.' },
  { id: 'client', label: 'By project or client', text: 'Group documents by project or client.' },
  { id: 'year', label: 'By year', text: 'Group documents by year.' },
  { id: 'flat', label: 'Keep it flat', text: 'Keep the structure flat, with as few nested folders as possible.' },
  { id: 'shallow', label: 'Two levels at most', text: 'Use at most two levels of folders.' },
  { id: 'archive', label: 'Archive old work', text: 'Put documents nobody has touched in over a year into an Archive folder.' },
];

export function hasSentence(text: string, sentence: string): boolean {
  return text.toLowerCase().includes(sentence.toLowerCase());
}

/** Add the sentence (with tidy punctuation) or take it out again. */
export function toggleSentence(text: string, sentence: string): string {
  const i = text.toLowerCase().indexOf(sentence.toLowerCase());
  if (i >= 0) {
    return (text.slice(0, i) + text.slice(i + sentence.length))
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ +\n/g, '\n')
      .trim();
  }
  const t = text.trimEnd();
  if (!t) return sentence;
  return `${t}${/[.!?]$/.test(t) ? '' : '.'} ${sentence}`;
}

/** Extra guidance when only some items should get a new home ("Organise these"). */
export function selectionInstruction(titles: string[], max = 25): string {
  if (!titles.length) return '';
  const shown = titles
    .slice(0, max)
    .map((t) => `“${t.replace(/[“”]/g, '"')}”`)
    .join(', ');
  const more = titles.length > max ? ` and ${titles.length - max} more` : '';
  return `Only find new homes for these items: ${shown}${more}. Leave everything else where it is.`;
}
