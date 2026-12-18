/** Tag input on the document page. Same normalisation as the library: "#Machine  Learning" → "machine learning". */

const MAX_TAG_LENGTH = 40;

export function normalizeTag(input: string): string {
  return input.trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, MAX_TAG_LENGTH).trim();
}

/** Add every comma-separated tag in `input` that the document does not have yet. */
export function addTags(tags: readonly string[], input: string): string[] {
  const out = [...tags];
  for (const part of input.split(',')) {
    const tag = normalizeTag(part);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

export function removeTag(tags: readonly string[], tag: string): string[] {
  return tags.filter((t) => t !== tag);
}
