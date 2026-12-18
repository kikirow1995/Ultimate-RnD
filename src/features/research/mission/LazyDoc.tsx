import { lazy, Suspense } from 'react';
import type { DocRendererProps } from '@/doc/DocRenderer';
import { Skeleton } from '@/components/ui';

const DocRenderer = lazy(() => import('@/doc/DocRenderer').then((m) => ({ default: m.DocRenderer })));

function Lines() {
  return (
    <div className="flex flex-col gap-2.5 py-1" aria-hidden>
      <Skeleton className="h-3.5 w-11/12" />
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-4/5" />
    </div>
  );
}

/** The document renderer, loaded on first use so this screen opens fast. */
export function LazyDoc(props: DocRendererProps) {
  return (
    <Suspense fallback={<Lines />}>
      <DocRenderer {...props} />
    </Suspense>
  );
}
