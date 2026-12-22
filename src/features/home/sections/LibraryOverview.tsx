import { Link } from 'wouter';
import { FolderPlus, Inbox, Library } from 'lucide-react';
import { paths } from '@/app/paths';
import { FolderGlyph } from '@/components/Brand';
import { openFolderEditor } from '@/features/library/sheets';
import { cn } from '@/lib/utils';
import { ROOT_ID } from '@/types';
import type { FolderSummary } from '../logic';
import { Section, SeeAll } from '../ui';

const MAX_TILES = 8;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "3 docs · 4 folders"; the folder count only where the tile has room for it. */
function CountsLabel({ totalDocs, subfolders }: FolderSummary) {
  return (
    <>
      {totalDocs ? plural(totalDocs, 'doc', 'docs') : 'No docs yet'}
      {subfolders > 0 && <span className="hidden @md:inline"> · {plural(subfolders, 'folder', 'folders')}</span>}
    </>
  );
}

const tile =
  'group flex min-w-0 items-center gap-3 rounded-[18px] border border-line bg-surface p-3 shadow-card transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-line-strong active:scale-[0.99]';

/** Top-level folders at a glance, most active first, plus anything left unfiled. */
export function LibraryOverview({ folders, unfiled, step }: { folders: FolderSummary[]; unfiled: number; step: number }) {
  const shown = folders.slice(0, MAX_TILES);
  const hidden = folders.length - shown.length;
  return (
    <Section
      title="Your library"
      icon={Library}
      step={step}
      action={
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void openFolderEditor({ parentId: ROOT_ID })}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <FolderPlus size={15} aria-hidden />
            New folder
          </button>
          <SeeAll href={paths.library()} label="Open Library" />
        </span>
      }
    >
      <div className="grid grid-cols-2 gap-2.5 @xl:grid-cols-3">
        {shown.map((s) => (
          <Link key={s.folder.id} href={paths.library(s.folder.id)} className={tile}>
            <FolderGlyph color={s.folder.color} emoji={s.folder.emoji} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-semibold text-fg">{s.folder.name}</span>
              <span className="block truncate text-[12px] text-fg-subtle tabular">
                <CountsLabel {...s} />
              </span>
            </span>
          </Link>
        ))}
        {unfiled > 0 && (
          <Link href={paths.library()} className={tile}>
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-surface-2 text-fg-muted">
              <Inbox size={19} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-semibold text-fg">Not in a folder</span>
              <span className="block truncate text-[12px] text-fg-subtle tabular">{plural(unfiled, 'document', 'documents')}</span>
            </span>
          </Link>
        )}
        {hidden > 0 && (
          <Link href={paths.library()} className={cn(tile, 'justify-center text-[13.5px] font-medium text-fg-muted')}>
            {plural(hidden, 'more folder', 'more folders')}
          </Link>
        )}
      </div>
    </Section>
  );
}
