import { timeAgo } from '@/lib/utils';

/**
 * timeAgo for the middle of a sentence. timeAgo is written to stand alone ("Yesterday", "Mon",
 * "12 Dec"), which reads wrongly after a verb: "edited Yesterday", "moved to the Trash Mon".
 * After a verb (the default): "3h ago", "yesterday", "on Mon", "on 12 Dec".
 * After "from" ({ on: false }): "3h ago", "yesterday", "Mon", "12 Dec".
 */
export function timeAgoInline(ts: number, { on = true, now = Date.now() }: { on?: boolean; now?: number } = {}): string {
  const t = timeAgo(ts, now);
  if (t === 'Yesterday') return 'yesterday';
  if (!on || t === 'just now' || t.endsWith(' ago')) return t;
  return `on ${t}`;
}
