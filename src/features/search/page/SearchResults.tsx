import type { ReactNode } from 'react';
import { SearchX, Sparkles } from 'lucide-react';
import { Button, EmptyState, SectionTitle, Skeleton } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { SearchHit, SearchKind } from '../core/engine';
import { kindOrder } from '../order';
import type { SearchOutcome } from '../searchIndex';
import { DocResult, FolderResult, ResearchCta, TagResult } from './ResultRows';
import type { KindCounts, SearchFilter } from './state';

/** How many of each kind the "All" view shows before "Show all". */
const PREVIEW: Record<SearchKind, number> = { doc: 6, folder: 4, tag: 12 };

const KIND_LABEL: Record<SearchKind, string> = { doc: 'Documents', folder: 'Folders', tag: 'Tags' };

interface SearchResultsProps {
  query: string;
  outcome: SearchOutcome;
  counts: KindCounts;
  filter: SearchFilter;
  onFilter: (filter: SearchFilter) => void;
  /** A result was opened (remembers the search). */
  onOpen: () => void;
  onResearch: () => void;
}

export function SearchResults({ query, outcome, counts, filter, onFilter, onOpen, onResearch }: SearchResultsProps) {
  if (outcome.status === 'error') {
    return (
      <EmptyState
        icon={SearchX}
        title="Search hit a snag"
        description="Reload the app to try again. Your documents are safe."
        action={<Button onClick={() => window.location.reload()}>Reload</Button>}
      />
    );
  }
  if (outcome.status !== 'ready') return <ResultsSkeleton />;

  const total = counts.doc + counts.folder + counts.tag;
  if (!total) {
    return (
      <EmptyState
        icon={SearchX}
        title={`Nothing matches “${query}”`}
        description="Check the spelling or try fewer words. Claude can also research it from scratch."
        action={
          <Button variant="primary" icon={Sparkles} onClick={onResearch}>
            Research it with Claude
          </Button>
        }
      />
    );
  }

  const kinds: SearchKind[] = filter === 'all' ? kindOrder(outcome.hits, query) : [filter];
  const byKind = (kind: SearchKind) => outcome.hits.filter((h) => h.kind === kind);

  return (
    <div className="space-y-7">
      {filter === 'all' && <ResearchCta query={query} onResearch={onResearch} className="animate-fade-up" />}
      {outcome.mode === 'or' && (
        <p className="animate-fade-in text-[13px] text-fg-subtle">Nothing matches every word, so these match some of them.</p>
      )}
      {kinds.map((kind, i) => {
        const hits = byKind(kind);
        if (!hits.length) {
          return filter === kind ? (
            <EmptyState key={kind} icon={SearchX} title={`No ${KIND_LABEL[kind].toLowerCase()} match “${query}”`} description="Try “All” to see everything that matches." />
          ) : null;
        }
        const shown = filter === 'all' ? hits.slice(0, PREVIEW[kind]) : hits;
        const more = hits.length - shown.length;
        return (
          <Group
            key={kind}
            title={KIND_LABEL[kind]}
            count={hits.length}
            delay={i * 50}
            action={
              more > 0 ? (
                <button type="button" onClick={() => onFilter(kind)} className="rounded-full px-2 py-1 text-[13px] font-medium text-accent-ink hover:bg-accent-soft">
                  Show all {hits.length}
                </button>
              ) : null
            }
          >
            {kind === 'tag' ? (
              <div className="flex flex-wrap gap-2">
                {shown.map((hit) => (
                  <TagResult key={hit.id} hit={hit} onOpen={onOpen} />
                ))}
              </div>
            ) : (
              <List hits={shown} onOpen={onOpen} />
            )}
          </Group>
        );
      })}
      {filter !== 'all' && <ResearchCta query={query} onResearch={onResearch} />}
    </div>
  );
}

function Group({ title, count, action, delay, children }: { title: string; count: number; action: ReactNode; delay: number; children: ReactNode }) {
  return (
    <section className="animate-fade-up" style={{ animationDelay: `${delay}ms` }} aria-label={title}>
      <SectionTitle action={action}>
        {title}
        <span className="tabular text-[13px] font-medium text-fg-subtle">{count}</span>
      </SectionTitle>
      {children}
    </section>
  );
}

function List({ hits, onOpen }: { hits: SearchHit[]; onOpen: () => void }) {
  return (
    <div className="card divide-y divide-line overflow-hidden">
      {hits.map((hit) =>
        hit.kind === 'doc' ? <DocResult key={hit.id} hit={hit} onOpen={onOpen} /> : <FolderResult key={hit.id} hit={hit} onOpen={onOpen} />,
      )}
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Searching your library">
      <Skeleton className="h-[74px] rounded-[20px]" />
      <div className="card divide-y divide-line overflow-hidden">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-3.5 px-4 py-3.5">
            <Skeleton className="size-11 shrink-0 rounded-[13px]" />
            <div className="flex-1 space-y-2 pt-0.5">
              <Skeleton className={cn('h-4 rounded-md', i % 2 ? 'w-2/3' : 'w-1/2')} />
              <Skeleton className="h-3 w-full rounded-md" />
              <Skeleton className="h-3 w-1/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
