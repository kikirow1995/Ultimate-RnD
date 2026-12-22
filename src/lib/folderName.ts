/** Tidying folder names, for the ones people type and the ones Claude proposes. */

/** Longest folder name the app lets a person type (composer, folder editor). */
const FOLDER_NAME_MAX = 80;
/** AI-created folders get names like a person's: "Energy", "Electric Vehicles". */
const AI_FOLDER_NAME_MAX = 32;

/** Cut `s` to at most `max` characters at a word boundary (mid-word only for one long word). No ellipsis. */
function clipWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space >= 3 ? cut.slice(0, space) : s.slice(0, max)).trim();
}

/** A folder name a person typed: one line, no slashes (they separate paths), at most 80 characters. */
export function cleanFolderName(s: string): string {
  return clipWords(s.replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim(), FOLDER_NAME_MAX);
}

/** Words a name must not end on once it has been shortened ("Policy and", "Costs of"). */
const DANGLING = /\s+(?:and|or|of|for|the|in|on|at|to|by|with|from|vs\.?|versus|a|an|&|\+|[-–—])$/i;

/**
 * A folder name Claude proposed, kept short and general like one a person would make: no
 * quotes, leading emoji (folders have their own) or trailing punctuation. A long name loses
 * its subtitle (after a colon, bracket or dash), then is cut at a word boundary without a
 * dangling "and" or "of", and never with an ellipsis.
 */
export function shortFolderName(s: string): string {
  let name = cleanFolderName(s)
    .replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '')
    .replace(/^["'“‘«]+|["'”’»]+$/g, '')
    .replace(/[\s.,;:!?…\-–—]+$/u, '')
    .trim();
  if (name.length <= AI_FOLDER_NAME_MAX) return name;
  const head = name.split(/\s*[:|(]\s*|\s+[-–—]\s+/)[0]?.trim() ?? '';
  if (head.length >= 3) name = head;
  name = clipWords(name, AI_FOLDER_NAME_MAX);
  for (let prev = ''; prev !== name; ) {
    prev = name;
    name = name.replace(DANGLING, '').replace(/[\s,;:]+$/, '');
  }
  return name;
}
