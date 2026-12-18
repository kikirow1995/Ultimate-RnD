// STUB — to be replaced by the document-renderer agent (B1). Keep the export name and props.
import type { ReactNode } from 'react';
import type { BlockLang } from '../spec';
import type { Source } from '@/types';

export interface BlockFrameProps {
  lang: BlockLang;
  title?: string;
  subtitle?: string;
  /** "Source: …" footer line; may contain [n] citations. */
  source?: string;
  /** Caveat footer line; may contain [n] citations. */
  note?: string;
  /** Extra toolbar controls (e.g. a chart/table toggle), shown top-right. */
  toolbar?: ReactNode;
  children: ReactNode;
  /** Block body as written: powers "Copy data" and "View source" in the frame menu. */
  raw: string;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
  /** No inner padding (content manages its own). */
  bleed?: boolean;
  className?: string;
}

/**
 * The shared card around rich blocks: title, subtitle, toolbar, content, source/note footer
 * and an overflow menu (copy data, view source). Blocks with a title or source use it.
 */
export function BlockFrame({ title, children, className }: BlockFrameProps) {
  return (
    <figure className={className}>
      {title && <figcaption>{title}</figcaption>}
      {children}
    </figure>
  );
}
