/** Pure helpers for the Sources section: grouping, labels and a copyable reference list. */
import type { Doc, Source } from '@/types';
import { citedNumbers } from '@/doc/spec';
import { domainOf, safeHref } from '@/lib/utils';

export interface SourceGroups {
  /** Sources the text cites, by number. */
  cited: Source[];
  /** Everything else the research found. */
  further: Source[];
}

/** Citation numbers a reader can see: the body (including rich blocks), the summary and the takeaways. */
export function citedInDoc(doc: Pick<Doc, 'content' | 'summary' | 'takeaways'>): Set<number> {
  return citedNumbers([doc.content, doc.summary ?? '', ...(doc.takeaways ?? [])].join('\n'));
}

/** Unique sources sorted by number (the first entry wins when two share a number). */
export function uniqueSources(sources: readonly Source[]): Source[] {
  const seen = new Set<number>();
  const out: Source[] = [];
  for (const s of [...sources].sort((a, b) => a.n - b.n)) {
    if (seen.has(s.n)) continue;
    seen.add(s.n);
    out.push(s);
  }
  return out;
}

/** Split sources into "Cited" and "Further reading". The text decides, not the stored flag. */
export function groupSources(sources: readonly Source[], cited: ReadonlySet<number>): SourceGroups {
  const groups: SourceGroups = { cited: [], further: [] };
  for (const s of uniqueSources(sources)) (cited.has(s.n) ? groups.cited : groups.further).push(s);
  return groups;
}

/** The domain of a safe http(s) URL, or ''. */
export const sourceDomain = (s: Pick<Source, 'url'>): string => (safeHref(s.url) ? domainOf(s.url) : '');

/** "Wikipedia", or the domain when the site name is missing. */
export const sourceSite = (s: Pick<Source, 'url' | 'site'>): string => s.site?.trim() || sourceDomain(s) || 'Source';

export const sourceTitle = (s: Pick<Source, 'url' | 'title'>): string => s.title?.trim() || sourceDomain(s) || 'Untitled source';

/** The letter shown in a source's avatar. */
export function sourceInitial(s: Pick<Source, 'url' | 'site'>): string {
  const label = sourceSite(s).replace(/^(https?:\/\/)?(www\.)?/i, '');
  const ch = label.match(/[\p{L}\p{N}]/u)?.[0];
  return (ch ?? '•').toUpperCase();
}

/** One reference per line: "[3] Rule of 72. Wikipedia, 2 years ago. https://…" */
export function formatReferenceList(sources: readonly Source[]): string {
  return uniqueSources(sources)
    .map((s) => {
      // The real site name or domain only; the generic "Source" label adds nothing here.
      const site = s.site?.trim() || sourceDomain(s);
      const title = sourceTitle(s);
      const where = [site !== title ? site : '', s.pageAge?.trim() ?? ''].filter(Boolean).join(', ');
      const href = safeHref(s.url);
      return [`[${s.n}] ${title}.`, where ? `${where}.` : '', href ?? ''].filter(Boolean).join(' ');
    })
    .join('\n');
}

/** DOM id of a source row in the Sources section. */
export const sourceRowId = (n: number): string => `doc-source-${n}`;
