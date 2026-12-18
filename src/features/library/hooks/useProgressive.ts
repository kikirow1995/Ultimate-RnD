/**
 * Render long lists in pages: the first `step` items immediately, more as the end of the
 * list nears the viewport. Keeps folders with thousands of documents smooth.
 */
import { useEffect, useRef, useState } from 'react';

export function useProgressive<T>(items: readonly T[], step = 60, resetKey?: unknown) {
  const [limit, setLimit] = useState(step);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => setLimit(step), [resetKey, step]);

  const hasMore = items.length > limit;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((l) => l + step);
    }, { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, step, limit]);

  return { visible: hasMore ? items.slice(0, limit) : items, hasMore, sentinel, showAll: () => setLimit(items.length) };
}
