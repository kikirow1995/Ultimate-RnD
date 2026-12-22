/** All documents with one tag, plus renaming or removing the tag everywhere. */
import { useCallback, useMemo } from 'react';
import { Link } from 'wouter';
import { Hash, Pencil, TagIcon, TagX } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, IconButton, Page, PageHeader, Skeleton } from '@/components/ui';
import { useDocsByTag } from '@/db/hooks';
import { useMediaQuery } from '@/lib/hooks';
import { confirmDialog, promptDialog } from '@/stores/ui';
import { useSettings } from '@/stores/settings';
import { cn, timeAgo } from '@/lib/utils';
import type { DocSummary } from '@/types';
import { DOC_GRID, DocCollection, Section } from './components/Collections';
import { ViewToggle } from './components/ViewToggle';
import { useGridKeyboard } from './hooks/useGridKeyboard';
import { useFolderIndex } from './hooks/useLibraryData';
import { sortDocs } from './logic/sort';
import { normalizeTag, relatedTags } from './logic/tags';
import { pathLabel } from './logic/tree';
import { removeTag, renameTag } from './ops';

export function TagPage({ tag }: { tag: string }) {
  const docs = useDocsByTag(tag);
  const index = useFolderIndex();
  const sort = useSettings((s) => s.librarySort);
  const view = useSettings((s) => s.libraryView);
  const wide = useMediaQuery('(min-width: 640px)');
  const onGridKey = useGridKeyboard();
  const sorted = useMemo(() => (docs ? sortDocs(docs, sort, { pinnedFirst: false }) : []), [docs, sort]);
  const related = useMemo(() => (docs ? relatedTags(docs, tag, 10) : []), [docs, tag]);
  const folderLabel = useCallback((d: DocSummary) => (index ? pathLabel(d.folderId, index.byId) : undefined), [index]);
  const count = docs?.length ?? 0;
  const latest = docs?.reduce((m, d) => Math.max(m, d.updatedAt), 0) ?? 0;

  const rename = async () => {
    const value = await promptDialog({
      title: `Rename #${tag}`,
      message: count ? `Changes the tag on ${count === 1 ? '1 document' : `all ${count} documents`}. If the new tag exists, they merge.` : undefined,
      label: 'New name',
      initialValue: tag,
      confirmLabel: 'Rename',
    });
    if (value == null || !docs) return;
    const next = normalizeTag(value);
    if (next && next !== tag) await renameTag(tag, next, docs);
  };

  const remove = async () => {
    if (!docs?.length) return;
    const ok = await confirmDialog({
      title: `Remove #${tag}?`,
      message: `The tag comes off ${count === 1 ? '1 document' : `${count} documents`}. The documents themselves stay.`,
      confirmLabel: 'Remove tag',
      danger: true,
    });
    if (ok) await removeTag(tag, docs);
  };

  const actions = count > 0 && (
    <>
      {wide ? (
        <>
          <Button size="sm" variant="ghost" icon={Pencil} onClick={() => void rename()}>
            Rename
          </Button>
          <Button size="sm" variant="ghost" icon={TagX} onClick={() => void remove()}>
            Remove
          </Button>
          <ViewToggle className="ml-1" />
        </>
      ) : (
        <>
          <IconButton icon={Pencil} label="Rename tag" size="sm" onClick={() => void rename()} />
          <IconButton icon={TagX} label="Remove tag" size="sm" onClick={() => void remove()} />
        </>
      )}
    </>
  );

  return (
    <Page>
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <TagIcon size={13} aria-hidden /> Tag
          </span>
        }
        title={
          <>
            <span className="text-accent-ink">#</span>
            {tag}
          </>
        }
        back
        subtitle={docs === undefined ? undefined : count ? `${count} ${count === 1 ? 'document' : 'documents'} · last updated ${timeAgo(latest)}` : undefined}
        actions={actions}
      >
        {related.length > 0 && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0" aria-label="Related tags">
            {related.map((r) => (
              <Link
                key={r.tag}
                href={paths.tag(r.tag)}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
              >
                <span className="text-fg-faint">#</span>
                {r.tag}
                <span className="ml-0.5 text-[12px] text-fg-faint tabular">{r.count}</span>
              </Link>
            ))}
          </div>
        )}
      </PageHeader>

      <div className="mt-6 sm:mt-8" onKeyDown={onGridKey}>
        {docs === undefined ? (
          <div className={DOC_GRID} aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[260px] rounded-[20px]" />
            ))}
          </div>
        ) : count === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center animate-fade-up">
            <div className="mb-5 grid size-16 place-items-center rounded-[22px] border border-line bg-surface text-fg-subtle shadow-card">
              <Hash size={28} strokeWidth={1.8} aria-hidden />
            </div>
            <h2 className="text-[17px] font-semibold text-fg">No documents tagged #{tag}</h2>
            <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-fg-muted">Tags come from Claude’s summaries, or you can add them on any document.</p>
            <Button variant="secondary" className="mt-6" onClick={() => go(paths.library())}>
              Go to Library
            </Button>
          </div>
        ) : (
          <Section title="Documents" count={count} action={!wide ? <ViewToggle /> : undefined} className={cn(!wide && 'mt-0')}>
            <DocCollection docs={sorted} view={view} folderLabel={folderLabel} resetKey={`${tag}:${sort}`} />
          </Section>
        )}
      </div>
    </Page>
  );
}
