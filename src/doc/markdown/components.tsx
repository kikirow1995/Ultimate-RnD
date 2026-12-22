/**
 * Element components for react-markdown. They are module constants (stable identity) and
 * read per-document options from context, so a context change re-renders only them,
 * never the Markdown parse.
 */
import { Children, cloneElement, isValidElement, useContext, useMemo, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import type { Components, ExtraProps } from 'react-markdown';
import type { Element } from 'hast';
import { ArrowUpRight, Image as ImageIcon, Link2 } from 'lucide-react';
import { cn, domainOf, LOCALE, safeHref } from '@/lib/utils';
import { isBlockLang } from '../spec';
import { usePaper } from '../blocks/parts/paper';
import { ChunkContext, DocContext } from './context';
import { CitationGroup } from './Citation';
import { Callout } from './Callout';
import { CodeBlock } from './CodeBlock';
import { RichBlock } from './RichBlock';
import { ScrollArea } from './ScrollArea';
import { copyWithToast, scrollToId } from './dom';
import { hastText } from './plugins';

type Props<T extends 'a' | 'img' | 'pre' | 'code' | 'h1' | 'table' | 'div' | 'sup' | 'input'> = ComponentProps<T> & ExtraProps;
type DataProps = Record<string, unknown>;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/* ───────────────────────── Links ───────────────────────── */

const FN_HREF = '#user-content-fn-';
const FN_REF_ID = 'user-content-fnref-';

function MdLink({ node: _node, href, children, className, id, ...rest }: Props<'a'>) {
  const doc = useContext(DocContext);
  if ((rest as DataProps)['data-footnote-ref'] !== undefined && href?.startsWith(FN_HREF)) {
    const safeId = href.slice(FN_HREF.length);
    const n = doc.footnotes.get(decode(safeId)) ?? hastText(_node ?? { type: 'root', children: [] });
    const target = `${doc.idPrefix}-fn-${n}`;
    return (
      <a
        href={`#${target}`}
        id={id === FN_REF_ID + safeId ? `${doc.idPrefix}-fnref-${n}` : undefined}
        className="md-fnref"
        aria-label={`Footnote ${n}`}
        onClick={(e) => {
          e.preventDefault();
          scrollToId(target);
        }}
      >
        {n}
      </a>
    );
  }
  if (href?.startsWith('#')) {
    const target = decode(href.slice(1));
    return (
      <a
        href={href}
        className={className}
        onClick={(e) => {
          // Hash routing owns location.hash: scroll instead of navigating.
          e.preventDefault();
          if (!scrollToId(target)) scrollToId(doc.idPrefix + target);
        }}
      >
        {children}
      </a>
    );
  }
  const safe = safeHref(href);
  if (!safe) return <span className={cn(className, 'md-link-dead')}>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="md-ext" aria-hidden>
        {'\u2060'}
        <ArrowUpRight />
      </span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Remote images are never loaded (privacy, offline): show a chip that links to the image. */
function MdImage({ node: _node, src, alt, ...rest }: Props<'img'>) {
  const href = typeof src === 'string' ? safeHref(src) : undefined;
  const label = alt?.trim() || (href ? domainOf(href) : 'Image');
  const inLink = (rest as DataProps)['data-in-link'] !== undefined;
  const body = (
    <>
      <ImageIcon aria-hidden />
      <span className="md-img-alt">{label}</span>
    </>
  );
  if (!href || inLink) return <span className="md-img-chip">{body}</span>;
  return (
    <a className="md-img-chip" href={href} target="_blank" rel="noopener noreferrer" title="Images are not loaded automatically. Open it in a new tab.">
      {body}
      <ArrowUpRight aria-hidden />
      <span className="sr-only"> (image, opens in a new tab)</span>
    </a>
  );
}

/* ───────────────────────── Code, maths and nested blocks ───────────────────────── */

const CLOSING_FENCE = /\n[ \t>]*(?:`{3,}|~{3,})[ \t]*\n?$/;

function MathFallback({ tex, display }: { tex: string; display?: boolean }) {
  // Shown for a moment while the maths renderer loads (or if it fails to).
  return display ? <div className="md-math-raw">{tex.trim()}</div> : <code className="md-math-raw-inline">{tex}</code>;
}

function MdPre({ node, children }: Props<'pre'>) {
  const doc = useContext(DocContext);
  const chunk = useContext(ChunkContext);
  const code = node?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
  if (!code) return <pre className="md">{children}</pre>;
  const classes = (code.properties.className as string[] | undefined) ?? [];
  const lang = classes.find((c) => c.startsWith('language-'))?.slice(9) ?? '';
  const text = hastText(code).replace(/\n$/, '');
  if (classes.includes('math-display') || lang === 'math') return <MathFallback tex={text} display />;
  if (isBlockLang(lang)) {
    // A rich block nested in a list or quote. While streaming, wait for its closing fence.
    const start = node?.position?.start.offset;
    const end = node?.position?.end.offset;
    const closed = !chunk.live || start === undefined || end === undefined || CLOSING_FENCE.test(chunk.source.slice(start, end));
    return (
      <RichBlock
        lang={lang}
        body={text}
        terminated={closed}
        sources={doc.sources}
        onCitationClick={doc.onCitationClick}
        streaming={doc.streaming}
        compact={doc.compact}
      />
    );
  }
  const inner = isValidElement(children) ? (children.props as { children?: ReactNode }).children : children;
  return (
    <CodeBlock lang={lang || undefined} code={text} compact={doc.compact}>
      {inner}
    </CodeBlock>
  );
}

function MdCode({ node: _node, className, children }: Props<'code'>) {
  if (className?.includes('math-inline')) return <MathFallback tex={String(children ?? '')} />;
  return <code className={cn(className, 'md-icode')}>{children}</code>;
}

/* ───────────────────────── Headings ───────────────────────── */

function AnchorButton({ id }: { id: string }) {
  const doc = useContext(DocContext);
  return (
    <button type="button" className="md-anchor" aria-label="Copy link to this section" onClick={() => void copyWithToast(doc.headingLink(id), 'Link copied')}>
      <Link2 aria-hidden />
    </button>
  );
}

const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6') =>
  function MdHeading({ node: _node, id, className, children }: Props<'h1'>) {
    const { compact } = useContext(DocContext);
    return (
      <Tag id={id} className={className}>
        {children}
        {id && !compact && <AnchorButton id={id} />}
      </Tag>
    );
  };

/* ───────────────────────── Tables, callouts, citations, tasks ───────────────────────── */

function countRows(table: Element | undefined): number {
  let rows = 0;
  for (const part of table?.children ?? []) {
    if (part.type === 'element' && part.tagName === 'tbody') rows += part.children.filter((c) => c.type === 'element').length;
  }
  return rows;
}

/** Longer tables start with this many rows, so one pasted from a spreadsheet can't stall the page. */
const FIRST_ROWS = 200;

/** The table's children with only the first `n` rows of its body. */
const firstRows = (children: ReactNode, n: number) =>
  Children.map(children, (c) => {
    if (!isValidElement(c) || c.type !== 'tbody') return c;
    const body = c as ReactElement<{ children?: ReactNode }>;
    return cloneElement(body, undefined, Children.toArray(body.props.children).slice(0, n));
  });

function MdTable({ node, className, children }: Props<'table'>) {
  const rows = countRows(node);
  const paper = usePaper();
  const [all, setAll] = useState(false);
  const cut = rows > FIRST_ROWS && !all && !paper;
  return (
    <ScrollArea className={cn('md-table-wrap', rows > 14 && 'is-tall')} label="Table">
      <table className={className}>{cut ? firstRows(children, FIRST_ROWS) : children}</table>
      {cut && (
        <button type="button" className="md-table-more" onClick={() => setAll(true)}>
          Show all {rows.toLocaleString(LOCALE)} rows
        </button>
      )}
    </ScrollArea>
  );
}

function MdDiv({ node: _node, className, children, ...rest }: Props<'div'>) {
  const type = (rest as DataProps)['data-callout'];
  if (typeof type === 'string') {
    const title = (rest as DataProps)['data-title'];
    return (
      <Callout type={type} title={typeof title === 'string' ? title : undefined}>
        {children}
      </Callout>
    );
  }
  return <div className={className}>{children}</div>;
}

function Cite({ list }: { list: string }) {
  const numbers = useMemo(() => list.split(',').map(Number), [list]);
  return <CitationGroup numbers={numbers} />;
}

function MdSup({ node: _node, className, children, ...rest }: Props<'sup'>) {
  const cite = (rest as DataProps)['data-cite'];
  if (typeof cite === 'string') return <Cite list={cite} />;
  return <sup className={className}>{children}</sup>;
}

function MdInput({ node: _node, type, checked }: Props<'input'>) {
  if (type !== 'checkbox') return null;
  return <input type="checkbox" className="md-task" checked={!!checked} readOnly disabled />;
}

/** Components for full documents. */
export const DOC_COMPONENTS: Components = {
  a: MdLink,
  img: MdImage,
  pre: MdPre,
  code: MdCode,
  h1: heading('h1'),
  h2: heading('h2'),
  h3: heading('h3'),
  h4: heading('h4'),
  h5: heading('h5'),
  h6: heading('h6'),
  table: MdTable,
  div: MdDiv,
  sup: MdSup,
  input: MdInput,
};

/** Components for short inline Markdown (block notes, FAQ answers, footnotes). */
export const INLINE_COMPONENTS: Components = {
  a: MdLink,
  img: MdImage,
  code: MdCode,
  sup: MdSup,
  input: MdInput,
};
