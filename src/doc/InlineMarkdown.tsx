// STUB — to be replaced by the document-renderer agent (B1). Keep the export name and props.
import type { Source } from '@/types';

/**
 * Renders a short Markdown string (no blocks, no headings) with citation chips.
 * Used inside rich blocks (notes, FAQ answers, timeline descriptions) and small UI.
 */
export function InlineMarkdown({
  text,
  className,
}: {
  text: string;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
  /** Render as inline <span> content instead of block paragraphs. */
  inline?: boolean;
  className?: string;
}) {
  return <span className={className}>{text}</span>;
}
