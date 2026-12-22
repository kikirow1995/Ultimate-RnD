import { memo, useContext, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { PluggableList } from 'unified';
import type { Source } from '@/types';
import { cn } from '@/lib/utils';
import { CitationContext, useSourceIndex, parseNumberKey, type CitationClick } from './markdown/context';
import { containsMath, escapeDollars } from './markdown/dollars';
import { useMarkdownExtras } from './markdown/extras';
import { INLINE_COMPONENTS } from './markdown/components';
import { remarkCitations, remarkImagesInLinks } from './markdown/plugins';
import { remarkRawHtml } from './markdown/rawHtml';
import './prose.css';

/** Characters that can start Markdown syntax; text without them renders as-is. */
const SYNTAX = /[*_`[\]$\\<>~|!&#]|^\s*(?:[-+*]|\d{1,9}[.)])\s|https?:\/\/|www\./m;

/** Block-level elements flattened in inline mode (their text stays). */
const BLOCK_TAGS = ['p', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'section'];
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/**
 * Renders a short Markdown string (no blocks, no headings) with citation chips.
 * Used inside rich blocks (notes, FAQ answers, timeline descriptions) and small UI.
 */
export function InlineMarkdown({
  text,
  sources,
  onCitationClick,
  inline,
  className,
}: {
  text: string;
  sources?: Source[];
  onCitationClick?: CitationClick;
  /** Render as inline <span> content instead of block paragraphs. */
  inline?: boolean;
  className?: string;
}) {
  const parent = useContext(CitationContext);
  const own = useSourceIndex(sources);
  // Without explicit sources, chips resolve against the surrounding document's sources.
  const byNumber = sources ? own.byNumber : parent.byNumber;
  const click = onCitationClick ?? parent.onCitationClick;
  const ctx = useMemo(() => ({ byNumber, onCitationClick: click }), [byNumber, click]);
  const validKey = useMemo(() => [...byNumber.keys()].sort((a, b) => a - b).join(','), [byNumber]);

  const source = text ?? '';
  if (!SYNTAX.test(source)) {
    const Tag = inline ? 'span' : 'div';
    return <Tag className={cn(inline ? 'urnd-imd-inline' : 'urnd-imd', className)}>{inline ? source.replace(/\s*\n\s*/g, ' ') : source}</Tag>;
  }
  return (
    <CitationContext.Provider value={ctx}>
      <InlineMarkdownBody text={source} inline={!!inline} validKey={validKey} className={className} />
    </CitationContext.Provider>
  );
}

const InlineMarkdownBody = memo(function InlineMarkdownBody({
  text,
  inline,
  validKey,
  className,
}: {
  text: string;
  inline: boolean;
  validKey: string;
  className?: string;
}) {
  const prepared = useMemo(() => {
    const flat = inline ? text.replace(/\n{2,}/g, ' ').trim() : text.trim();
    const escaped = escapeDollars(flat);
    return { escaped, math: containsMath(escaped) };
  }, [text, inline]);
  const { katex } = useMarkdownExtras(prepared.math, false);

  const remarkPlugins = useMemo<PluggableList>(
    () => [
      [remarkGfm, { singleTilde: false }],
      remarkRawHtml,
      ...(prepared.math ? [remarkMath] : []),
      [remarkCitations, { valid: parseNumberKey(validKey) }],
      remarkImagesInLinks,
    ],
    [prepared.math, validKey],
  );
  const rehypePlugins = useMemo<PluggableList>(() => (prepared.math && katex ? [katex] : []), [prepared.math, katex]);

  const Tag = inline ? 'span' : 'div';
  return (
    <Tag className={cn(inline ? 'urnd-imd-inline' : 'urnd-imd', className)}>
      <Markdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={INLINE_COMPONENTS}
        disallowedElements={inline ? BLOCK_TAGS : HEADINGS}
        unwrapDisallowed
        skipHtml
      >
        {prepared.escaped}
      </Markdown>
    </Tag>
  );
});
