import { memo, useCallback, useContext, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { Pluggable, PluggableList } from 'unified';
import type { Source } from '@/types';
import { cn } from '@/lib/utils';
import { expandCitationGroup, type BlockLang } from './spec';
import { analyzeDocument, type DocChunk } from './markdown/analyze';
import { CitationContext, ChunkContext, DocContext, parseNumberKey, useSourceIndex, type CitationClick, type DocCtx } from './markdown/context';
import { DOC_COMPONENTS } from './markdown/components';
import { prefersReducedMotion } from './markdown/dom';
import { useMarkdownExtras } from './markdown/extras';
import { Footnotes } from './markdown/Footnotes';
import {
  parseHeadingKey,
  rehypeProse,
  remarkCallouts,
  remarkCitations,
  remarkDisplayMath,
  remarkHeadingIds,
  remarkImagesInLinks,
  TEXT_CITATION_RE,
} from './markdown/plugins';
import { remarkRawHtml } from './markdown/rawHtml';
import { RichBlock } from './markdown/RichBlock';
import './prose.css';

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
  /**
   * Called when a citation chip is activated, with the chip's first number and every number
   * of its citation group. Default: show a source popover.
   */
  onCitationClick?: CitationClick;
  /** Prefix for heading ids (default "h-"); must match extractToc(content, prefix). */
  idPrefix?: string;
  /** Smaller type and tighter spacing (chat bubbles, previews). */
  compact?: boolean;
  className?: string;
  /**
   * The link a heading's "copy link" button copies (default: the current page URL).
   * Pass a deep link to the section if the page supports one.
   */
  headingLink?: (id: string) => string;
}

const MAX_ANIMATED_CHUNKS = 12;
const STAGGER_MS = 45;

/** Renders a Research Markdown document with interactive blocks. */
export function DocRenderer({
  content,
  sources,
  streaming = false,
  onCitationClick,
  idPrefix = 'h-',
  compact = false,
  className,
  headingLink,
}: DocRendererProps) {
  const deferred = useDeferredValue(content ?? '');
  const model = useMemo(() => analyzeDocument(deferred, { idPrefix, streaming }), [deferred, idPrefix, streaming]);
  const index = useSourceIndex(sources);
  const extras = useMarkdownExtras(model.needsMath, model.needsHighlight);

  // Callbacks are read through refs so a new function each render never re-renders the document.
  const clickRef = useRef(onCitationClick);
  const linkRef = useRef(headingLink);
  useLayoutEffect(() => {
    clickRef.current = onCitationClick;
    linkRef.current = headingLink;
  });
  const hasClick = !!onCitationClick;
  const click = useCallback<CitationClick>((n, group) => clickRef.current?.(n, group), []);
  const link = useCallback((id: string) => linkRef.current?.(id) ?? location.href, []);

  // Keyed on a string so the map keeps its identity while the footnotes are unchanged.
  const footnoteKey = model.footnotes.map((f) => `${f.id}\u0001${f.n}`).join('\u0002');
  const footnotes = useMemo(() => parseFootnoteKey(footnoteKey), [footnoteKey]);

  const citationCtx = useMemo(() => ({ byNumber: index.byNumber, onCitationClick: hasClick ? click : undefined }), [index.byNumber, hasClick, click]);
  const docCtx = useMemo<DocCtx>(
    () => ({
      compact,
      streaming,
      sources: index.list,
      onCitationClick: hasClick ? click : undefined,
      headingLink: link,
      footnotes,
      idPrefix,
    }),
    [compact, streaming, index.list, hasClick, click, link, footnotes, idPrefix],
  );

  // Fade the first screenful in once, when an existing document opens (not while it streams).
  const [delays] = useState(() =>
    streaming || compact || prefersReducedMotion()
      ? new Map<number, number>()
      : new Map(model.chunks.slice(0, MAX_ANIMATED_CHUNKS).map((c, i) => [c.start, i * STAGGER_MS])),
  );

  const citeKeys = useMemo(() => chunkCitationKeys(model.chunks, index.key), [model.chunks, index.key]);
  const last = model.chunks.length - 1;

  return (
    <CitationContext.Provider value={citationCtx}>
      <DocContext.Provider value={docCtx}>
        <div className={cn('urnd-prose', compact && 'is-compact', streaming && 'is-streaming', className)}>
          {model.chunks.map((chunk, i) =>
            chunk.block ? (
              <BlockChunk
                key={chunk.start}
                lang={chunk.block.lang}
                body={chunk.block.body}
                terminated={chunk.block.terminated || !(streaming && i === last)}
                enter={delays.get(chunk.start)}
              />
            ) : chunk.opening ? null : (
              <MarkdownChunk
                key={chunk.start}
                source={chunk.source}
                headings={chunk.headings}
                line={chunk.line}
                idPrefix={idPrefix}
                citeKey={citeKeys[i]}
                math={chunk.needsMath}
                katex={chunk.needsMath ? extras.katex : null}
                highlight={chunk.needsHighlight ? extras.highlight : null}
                live={streaming && i === last}
                enter={delays.get(chunk.start)}
              />
            ),
          )}
          <Footnotes items={model.footnotes} />
        </div>
      </DocContext.Provider>
    </CitationContext.Provider>
  );
}

function parseFootnoteKey(key: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of key ? key.split('\u0002') : []) {
    const [id, n] = row.split('\u0001');
    map.set(id, Number(n));
  }
  return map;
}

/** Per chunk: the cited numbers that exist in the sources (so new sources re-parse only chunks citing them). */
function chunkCitationKeys(chunks: DocChunk[], validKey: string): string[] {
  const valid = parseNumberKey(validKey);
  return chunks.map((c) => {
    if (!valid.size || !c.source.includes('[')) return '';
    const found = new Set<number>();
    for (const m of c.source.matchAll(TEXT_CITATION_RE)) for (const n of expandCitationGroup(m[1])) if (valid.has(n)) found.add(n);
    return [...found].sort((a, b) => a - b).join(',');
  });
}

const enterStyle = (delay: number | undefined): CSSProperties | undefined =>
  delay === undefined ? undefined : ({ '--enter-delay': `${delay}ms` } as CSSProperties);

const MarkdownChunk = memo(function MarkdownChunk({
  source,
  headings,
  line,
  idPrefix,
  citeKey,
  math,
  katex,
  highlight,
  live,
  enter,
}: {
  source: string;
  headings: string;
  line: number;
  idPrefix: string;
  citeKey: string;
  math: boolean;
  katex: Pluggable | null;
  highlight: Pluggable | null;
  live: boolean;
  enter?: number;
}) {
  const remarkPlugins = useMemo<PluggableList>(
    () => [
      [remarkGfm, { singleTilde: false }],
      remarkRawHtml,
      ...(math ? [remarkMath, remarkDisplayMath] : []),
      remarkCallouts,
      [remarkCitations, { valid: parseNumberKey(citeKey) }],
      [remarkHeadingIds, { ids: parseHeadingKey(headings), prefix: idPrefix, firstLine: line }],
      remarkImagesInLinks,
    ],
    [math, citeKey, headings, idPrefix, line],
  );
  const rehypePlugins = useMemo<PluggableList>(
    () => [rehypeProse, ...(katex ? [katex] : []), ...(highlight ? [highlight] : [])],
    [katex, highlight],
  );
  const chunkCtx = useMemo(() => ({ source, live }), [source, live]);
  return (
    <ChunkContext.Provider value={chunkCtx}>
      <div className="urnd-chunk" data-enter={enter === undefined ? undefined : ''} style={enterStyle(enter)}>
        <Markdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={DOC_COMPONENTS} skipHtml>
          {source}
        </Markdown>
      </div>
    </ChunkContext.Provider>
  );
});

const BlockChunk = memo(function BlockChunk({ lang, body, terminated, enter }: { lang: BlockLang; body: string; terminated: boolean; enter?: number }) {
  const doc = useContext(DocContext);
  return (
    <div className="urnd-chunk" data-enter={enter === undefined ? undefined : ''} style={enterStyle(enter)}>
      <RichBlock
        lang={lang}
        body={body}
        terminated={terminated}
        sources={doc.sources}
        onCitationClick={doc.onCitationClick}
        streaming={doc.streaming}
        compact={doc.compact}
      />
    </div>
  );
});
