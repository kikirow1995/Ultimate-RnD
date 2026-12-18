import { Fragment } from 'react';
import { cn } from '@/lib/utils';
import type { TextRange } from './core/snippet';

/** Text with the matched parts marked. Ranges must be sorted and non-overlapping. */
export function Highlight({ text, ranges, className, markClassName }: { text: string; ranges?: TextRange[]; className?: string; markClassName?: string }) {
  if (!ranges?.length) return <span className={className}>{text}</span>;
  const parts: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at || end <= start) continue;
    if (start > at) parts.push({ text: text.slice(at, start), hit: false });
    parts.push({ text: text.slice(start, end), hit: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false });
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.hit ? (
          <mark
            key={i}
            className={cn(
              'rounded-[4px] bg-accent/22 px-[1px] text-fg [box-decoration-break:clone] light:bg-accent/25',
              markClassName,
            )}
          >
            {p.text}
          </mark>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </span>
  );
}
