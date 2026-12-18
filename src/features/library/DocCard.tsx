// STUB — to be replaced by the library agent (C). Keep the export name and props.
import { Link } from 'wouter';
import { paths } from '@/app/paths';
import type { Doc } from '@/types';

export interface DocCardProps {
  doc: Doc;
  /** grid: cover card; list: dense row; compact: small horizontal card (home rails, search). */
  variant?: 'grid' | 'list' | 'compact';
  /** Show the folder path (e.g. in search results and favourites). */
  folderLabel?: string;
  /** Multi-select mode. */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
  className?: string;
}

/** A document tile with cover art, title, summary snippet, tags and a context menu. */
export function DocCard({ doc, className }: DocCardProps) {
  return (
    <Link href={paths.doc(doc.id)} className={className}>
      {doc.emoji} {doc.title}
    </Link>
  );
}
