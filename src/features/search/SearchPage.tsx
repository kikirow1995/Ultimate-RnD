import { useMemo } from 'react';
import { useDebounced } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { addRecentSearch } from './recent';
import { openComposerWith } from './research';
import { useSearch } from './searchIndex';
import { COLUMN, SearchBar } from './page/SearchBar';
import { SearchIdle } from './page/SearchIdle';
import { SearchResults } from './page/SearchResults';
import { countByKind, useLiveDocCount, useSearchPage } from './page/state';

/** Enough for every filter to list all it has without paging. */
const RESULT_LIMIT = 150;

/**
 * Full-page search, mostly for phones (desktop has ⌘K too): a sticky field, filter chips,
 * highlighted results, recent searches and the tag cloud.
 */
export function SearchPage() {
  const query = useSearchPage((s) => s.query);
  const filter = useSearchPage((s) => s.filter);
  const setQuery = useSearchPage((s) => s.setQuery);
  const setFilter = useSearchPage((s) => s.setFilter);
  const docCount = useLiveDocCount();
  const search = useSearch(query, { limit: RESULT_LIMIT });
  const q = search.query.trim();
  const counts = useMemo(() => countByKind(search.hits), [search.hits]);
  const typed = query.trim().length > 0;
  const ready = typed && search.status === 'ready';
  const live = useDebounced(ready ? liveSummary(counts.doc + counts.folder + counts.tag) : '', 600);

  const remember = () => addRecentSearch(query);

  return (
    <div>
      <header className={cn(COLUMN, 'pt-safe')}>
        <div className="pt-6 lg:pt-12">
          <h1 className="font-display text-[34px] leading-[1.05] font-medium tracking-[-0.02em] text-fg sm:text-[42px]">Search</h1>
          <p className="mt-1.5 text-[15px] text-fg-muted">Titles, full text, tags and folders. Typos are fine.</p>
        </div>
      </header>

      <SearchBar query={query} onQuery={setQuery} onSubmit={remember} filter={filter} onFilter={setFilter} counts={ready ? counts : null} />

      <div className={cn(COLUMN, 'mt-3 pb-tabbar')}>
        {typed && q ? (
          <SearchResults
            query={q}
            outcome={search}
            counts={counts}
            filter={filter}
            onFilter={setFilter}
            onOpen={remember}
            onResearch={() => openComposerWith(q)}
          />
        ) : (
          !typed && <SearchIdle docCount={docCount} onPick={setQuery} />
        )}
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {live}
      </div>
    </div>
  );
}

const liveSummary = (n: number) => (n ? `${n} ${n === 1 ? 'result' : 'results'}` : 'No results');
