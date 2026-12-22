/** Tag editing helpers (rename/remove across documents). */
import type { Doc } from '@/types';

/** "#Machine   Learning " -> "machine learning". Returns '' when nothing usable is left. */
export function normalizeTag(input: string): string {
  return input.trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Replace `from` with `to`, keeping the original order and removing duplicates. */
export function renameTagIn(tags: readonly string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const next = t === from ? to : t;
    if (!out.includes(next)) out.push(next);
  }
  return out;
}

export function removeTagFrom(tags: readonly string[], tag: string): string[] {
  return tags.filter((t) => t !== tag);
}

/**
 * Tags with one earlier change taken back. If nothing else changed since, that is simply how
 * they were; otherwise what the change added goes, what it removed returns, and the rest stays.
 */
export function revertTags(tags: readonly string[], change: { before: readonly string[]; after: readonly string[] }): string[] {
  if (tags.join('\n') === change.after.join('\n')) return [...change.before];
  const added = change.after.filter((t) => !change.before.includes(t));
  const removed = change.before.filter((t) => !change.after.includes(t) && !tags.includes(t));
  return [...tags.filter((t) => !added.includes(t)), ...removed];
}

/** Other tags used on the same documents, most frequent first. */
export function relatedTags(docs: readonly Pick<Doc, 'tags'>[], tag: string, limit = 8): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of docs) for (const t of d.tags ?? []) if (t !== tag) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([t, count]) => ({ tag: t, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}
