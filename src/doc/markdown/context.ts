import { createContext, useMemo } from 'react';
import type { Source } from '@/types';

/**
 * A citation pill was activated. `n` is the first number on the pill; `group` is every
 * number in the citation it belongs to (all of [2, 3] or [4-6]), so a sheet can list them all.
 */
export type CitationClick = (n: number, group?: readonly number[]) => void;

/** What citation chips need: the document's sources by number, and an optional click override. */
export interface CitationCtx {
  byNumber: ReadonlyMap<number, Source>;
  onCitationClick?: CitationClick;
}

export const CitationContext = createContext<CitationCtx>({ byNumber: new Map() });

/** Document-wide rendering options, read by the Markdown element components. */
export interface DocCtx {
  compact: boolean;
  streaming: boolean;
  /** Stable (memoised by content) so finished blocks do not re-render while streaming. */
  sources?: Source[];
  onCitationClick?: CitationClick;
  /** URL copied by heading anchor buttons. */
  headingLink: (id: string) => string;
  /** remark-gfm footnote id → document-wide footnote number. */
  footnotes: ReadonlyMap<string, number>;
  /** Prefix for generated ids (footnotes), derived from the heading id prefix. */
  idPrefix: string;
}

export const DocContext = createContext<DocCtx>({
  compact: false,
  streaming: false,
  headingLink: () => location.href,
  footnotes: new Map(),
  idPrefix: 'h-',
});

/** Per-chunk: the exact Markdown being parsed (for offsets) and whether it is still streaming. */
export const ChunkContext = createContext<{ source: string; live: boolean }>({ source: '', live: false });

export interface SourceIndex {
  list?: Source[];
  byNumber: ReadonlyMap<number, Source>;
  /** Comma-separated known numbers (cheap memo key for the citation plugin). */
  key: string;
}

const sourceSignature = (sources: Source[] | undefined) =>
  sources?.map((s) => `${s.n}\u0001${s.url}\u0001${s.title}\u0001${s.site ?? ''}\u0001${s.snippet ?? ''}\u0001${s.pageAge ?? ''}`).join('\u0002') ?? '';

/**
 * Index sources by number. The result keeps its identity while the sources' content is
 * unchanged, even if the caller passes a fresh array on every render (live streaming).
 */
export function useSourceIndex(sources: Source[] | undefined): SourceIndex {
  const signature = sourceSignature(sources);
  // Keyed on the signature (which captures everything the index reads), not on identity.
  return useMemo(() => buildSourceIndex(sources), [signature]);
}

export function buildSourceIndex(sources: Source[] | undefined): SourceIndex {
  const byNumber = new Map<number, Source>();
  for (const s of sources ?? []) if (!byNumber.has(s.n)) byNumber.set(s.n, s);
  return { list: sources, byNumber, key: [...byNumber.keys()].sort((a, b) => a - b).join(',') };
}

export const parseNumberKey = (key: string): Set<number> => new Set(key ? key.split(',').map(Number) : []);
