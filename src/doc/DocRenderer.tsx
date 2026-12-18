// STUB — to be replaced by the document-renderer agent (B1). Keep the export names and props.
import type { Source } from '@/types';

export interface DocRendererProps {
  /** Research Markdown (see src/doc/spec.ts and docs/RESEARCH_MARKDOWN.md). */
  content: string;
  /** Sources the [n] citations point at. */
  sources?: Source[];
  /**
   * The content is still streaming in: tolerate an unterminated last block (show a
   * placeholder for it), avoid re-mounting finished blocks, skip entrance animations.
   */
  streaming?: boolean;
  /** Called when a citation chip is activated. Default: show a source popover. */
  onCitationClick?: (n: number) => void;
  /** Prefix for heading ids (default "h-"); must match extractToc(content, prefix). */
  idPrefix?: string;
  /** Smaller type and tighter spacing (chat bubbles, previews). */
  compact?: boolean;
  className?: string;
}

/** Renders a Research Markdown document with interactive blocks. */
export function DocRenderer({ content, className }: DocRendererProps) {
  return <div className={className} style={{ whiteSpace: 'pre-wrap' }}>{content}</div>;
}
