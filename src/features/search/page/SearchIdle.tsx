import { Link } from 'wouter';
import { CornerUpLeft, Hash, History, Search, Sparkles, X } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, EmptyState, Kbd, SectionTitle } from '@/components/ui';
import { useTags } from '@/db/hooks';
import { cn } from '@/lib/utils';
import { openOrAddSample } from '@/features/settings/sample';
import { toast, useUI } from '@/stores/ui';
import { MOD_KEY } from '../palette/rows';
import { clearRecentSearches, removeRecentSearch, useRecentSearches } from '../recent';

const TAG_LIMIT = 40;

/** What the search page shows before anything is typed. */
export function SearchIdle({ docCount, onPick }: { docCount: number | undefined; onPick: (query: string) => void }) {
  const recent = useRecentSearches();
  const tags = useTags();

  if (docCount === 0) return <EmptyLibrary />;
  if (docCount === undefined || tags === undefined) return null;

  return (
    <div className="space-y-8">
      <ShortcutTip />
      {recent.length > 0 && <RecentSearches recent={recent} onPick={onPick} />}
      {tags.length > 0 && <TagCloud tags={tags} />}
    </div>
  );
}

/** Desktop only: the faster way in next time. */
function ShortcutTip() {
  return (
    <p className="hidden items-center gap-1.5 text-[13px] text-fg-subtle lg:flex">
      Tip: press
      <span className="inline-flex gap-1">
        <Kbd>{MOD_KEY}</Kbd>
        <Kbd>K</Kbd>
      </span>
      anywhere to search without leaving the page.
    </p>
  );
}

function RecentSearches({ recent, onPick }: { recent: string[]; onPick: (query: string) => void }) {
  return (
    <section className="animate-fade-up" aria-label="Recent searches">
      <SectionTitle
        icon={History}
        action={
          <button type="button" onClick={clearRecentSearches} className="rounded-full px-2 py-1 text-[13px] font-medium text-accent-ink hover:bg-accent-soft">
            Clear
          </button>
        }
      >
        Recent searches
      </SectionTitle>
      <ul className="card divide-y divide-line overflow-hidden">
        {recent.map((q) => (
          <li key={q} className="group flex items-center">
            <button
              type="button"
              onClick={() => onPick(q)}
              className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-2 pl-4 text-left outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:shadow-[inset_0_0_0_2px_var(--focus-ring)]"
            >
              <Search size={16} className="shrink-0 text-fg-faint" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[15px] text-fg">{q}</span>
              <CornerUpLeft size={15} className="hidden shrink-0 text-fg-faint group-hover:block" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => removeRecentSearch(q)}
              aria-label={`Remove “${q}” from recent searches`}
              className="mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X size={15} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TagCloud({ tags }: { tags: { tag: string; count: number }[] }) {
  const shown = tags.slice(0, TAG_LIMIT);
  const max = shown[0]?.count ?? 1;
  return (
    <section className="animate-fade-up [animation-delay:60ms]" aria-label="Tags">
      <SectionTitle icon={Hash}>Tags</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {shown.map(({ tag, count }) => {
          // Three sizes by use, so the most-used tags stand out without shouting.
          const weight = max > 1 ? count / max : 0;
          const big = weight > 0.66;
          const mid = !big && weight > 0.33;
          return (
            <Link
              key={tag}
              href={paths.tag(tag)}
              className={cn(
                'inline-flex items-center rounded-full border font-medium transition-colors outline-none focus-visible:shadow-[0_0_0_2px_var(--focus-ring)] active:scale-[0.98]',
                big
                  ? 'h-10 border-transparent bg-accent-soft px-4 text-[15px] text-accent-ink hover:bg-accent/20'
                  : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
                mid && 'h-9 px-3.5 text-[14px]',
                !big && !mid && 'h-8 px-3 text-[13px]',
              )}
            >
              <span className={cn(big ? 'font-normal' : 'text-fg-subtle')}>#</span>
              {tag}
              <span className={cn('ml-1.5 tabular text-[12px]', big ? 'font-normal' : 'text-fg-subtle')}>{count}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function EmptyLibrary() {
  const setPrefill = useUI((s) => s.setComposerPrefill);
  const openSample = async () => {
    try {
      const { doc } = await openOrAddSample();
      go(paths.doc(doc.id));
    } catch {
      toast({ title: 'Couldn’t open the sample document', description: 'Please try again.', tone: 'danger' });
    }
  };
  return (
    <EmptyState
      icon={Search}
      title="Nothing to search yet"
      description="Your documents, folders and tags will show up here. Start a research run, or open the sample document to look around."
      action={
        <>
          <Button
            variant="primary"
            icon={Sparkles}
            onClick={() => {
              setPrefill(null);
              go(paths.newResearch);
            }}
          >
            New research
          </Button>
          <Button onClick={openSample}>See a sample document</Button>
        </>
      }
    />
  );
}
