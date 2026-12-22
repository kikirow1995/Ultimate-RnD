import { Fragment } from 'react';
import { Link } from 'wouter';
import { ChevronRight, Library } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { useFolderPath } from '@/db/hooks';
import { paths } from '@/app/paths';
import { ROOT_ID, type ID } from '@/types';

const crumb = 'tap-y inline-flex min-w-0 items-center gap-1.5 rounded-md text-fg-subtle transition-colors hover:text-fg';

/** Where the document lives: "Work › Market research", each part a link. Phones show the last two. */
export function FolderCrumbs({ folderId }: { folderId: ID }) {
  const path = useFolderPath(folderId);
  if (path === undefined) return <div className="h-5" aria-hidden />;
  if (folderId === ROOT_ID || !path.length) {
    return (
      <nav aria-label="Folder" className="flex text-[13px] font-medium">
        <Link href={paths.library()} className={crumb}>
          <Library size={15} aria-hidden />
          Library
        </Link>
      </nav>
    );
  }
  const hidden = Math.max(0, path.length - 2);
  return (
    <nav aria-label="Folder" className="flex min-w-0 items-center text-[13px] font-medium">
      <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
        {path.map((f, i) => (
          <Fragment key={f.id}>
            {i > 0 && (
              <li aria-hidden className={i <= hidden ? 'hidden sm:flex' : 'flex'}>
                <ChevronRight size={13} className="text-fg-faint" />
              </li>
            )}
            {i === 0 && hidden > 0 && (
              <li aria-hidden className="flex text-fg-faint sm:hidden">
                …<ChevronRight size={13} className="ml-1" />
              </li>
            )}
            <li className={i < hidden ? 'hidden min-w-0 sm:flex' : 'flex min-w-0'}>
              <Link href={paths.library(f.id)} className={crumb}>
                {i === path.length - 1 && <FolderGlyph color={f.color} size={18} />}
                <span className="truncate">
                  {f.emoji && i < path.length - 1 ? `${f.emoji} ` : ''}
                  {f.name}
                </span>
              </Link>
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}
