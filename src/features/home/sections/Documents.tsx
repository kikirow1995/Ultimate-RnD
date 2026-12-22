import { useCallback, useState } from 'react';
import { BookOpenText, Clock3, Pin, Star } from 'lucide-react';
import { paths } from '@/app/paths';
import { DocCard } from '@/features/library/DocCard';
import { useMediaQuery } from '@/lib/hooks';
import type { DocSummary } from '@/types';
import { fullRows, readingLabel } from '../logic';
import { Count, ExpandToggle, Rail, Section, SeeAll } from '../ui';

type PathOf = (doc: DocSummary) => string;

export function ContinueReading({ docs, step }: { docs: DocSummary[]; step: number }) {
  const [expanded, setExpanded] = useState(false);
  if (!docs.length) return null;
  return (
    <Section
      title="Continue reading"
      icon={BookOpenText}
      step={step}
      action={<ExpandToggle count={docs.length} expanded={expanded} onToggle={() => setExpanded(!expanded)} />}
    >
      <Rail expanded={expanded}>
        {docs.map((doc, i) => (
          <DocCard key={doc.id} doc={doc} variant="compact" folderLabel={readingLabel(doc)} enterDelay={i * 40} className="h-full" />
        ))}
      </Rail>
    </Section>
  );
}

export function DocRail({ kind, docs, pathOf, step }: { kind: 'pinned' | 'favourites'; docs: DocSummary[]; pathOf: PathOf; step: number }) {
  const [expanded, setExpanded] = useState(false);
  if (!docs.length) return null;
  const pinned = kind === 'pinned';
  return (
    <Section
      title={
        <>
          {pinned ? 'Pinned' : 'Favourites'} <Count n={docs.length} />
        </>
      }
      icon={pinned ? Pin : Star}
      step={step}
      action={
        pinned ? <ExpandToggle count={docs.length} expanded={expanded} onToggle={() => setExpanded(!expanded)} /> : <SeeAll href={paths.favorites} label="See all favourites" />
      }
    >
      <Rail expanded={expanded}>
        {docs.map((doc, i) => (
          <DocCard key={doc.id} doc={doc} variant="compact" folderLabel={pathOf(doc)} enterDelay={i * 40} className="h-full" />
        ))}
      </Rail>
    </Section>
  );
}

/** Grid columns for a container this wide (cover cards want about 210px or more). */
const columnsFor = (width: number) => (width >= 660 ? 3 : 2);

/** Width of the element the returned ref is attached to, kept up to date. */
function useWidth() {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Newest documents: a list on phones, cover cards (whole rows only) on larger screens. */
export function RecentDocuments({ docs, pathOf, small, step }: { docs: DocSummary[]; pathOf: PathOf; small: boolean; step: number }) {
  const wide = useMediaQuery('(min-width: 640px)');
  const [ref, width] = useWidth();
  const columns = columnsFor(width);
  if (!docs.length) return null;
  return (
    <Section title={small ? 'Your documents' : 'Recent documents'} icon={Clock3} step={step} action={<SeeAll href={paths.library()} label="Open Library" />}>
      {wide ? (
        <div ref={ref} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {docs.slice(0, fullRows(docs.length, columns)).map((doc, i) => (
            <DocCard key={doc.id} doc={doc} variant="grid" folderLabel={pathOf(doc)} enterDelay={i * 40} />
          ))}
        </div>
      ) : (
        <div className="card p-1.5">
          {docs.slice(0, 6).map((doc) => (
            <DocCard key={doc.id} doc={doc} variant="list" folderLabel={pathOf(doc)} />
          ))}
        </div>
      )}
    </Section>
  );
}
