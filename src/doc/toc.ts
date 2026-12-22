/**
 * Heading ids and the table of contents. The renderer gives every heading the id that
 * `headingIds` computes, so the TOC, deep links and scroll-spy always agree.
 */
import { keepingEscapes, withoutTags } from './markdown/tags';
import { scanFencedBlocks } from './spec';

export interface TocItem {
  id: string;
  text: string;
  level: 1 | 2 | 3;
}

/** Strip Markdown syntax and citations from heading text. */
export function plainHeading(text: string): string {
  return keepingEscapes(text, (t) =>
    withoutTags(t)
      .replace(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\](?![([:])/g, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifyHeading(text: string): string {
  const slug = plainHeading(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
  return slug || 'section';
}

/**
 * Stateful id generator: call once per heading, in document order. Duplicate headings get
 * "-2", "-3"... suffixes. `prefix` namespaces ids when several documents share a page.
 */
export function headingIdFactory(prefix = 'h-') {
  const used = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text);
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    return prefix + (count ? `${base}-${count + 1}` : base);
  };
}

/** Headings (levels 1-3) outside code fences, with the ids the renderer assigns. */
export function extractToc(markdown: string, prefix = 'h-'): TocItem[] {
  const fences = scanFencedBlocks(markdown);
  const inFence = (offset: number) => fences.some((f) => offset >= f.start && offset < f.end);
  const nextId = headingIdFactory(prefix);
  const items: TocItem[] = [];
  const re = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;
  for (const m of markdown.matchAll(re)) {
    if (inFence(m.index ?? 0)) continue;
    const level = m[1].length;
    const text = plainHeading(m[2]);
    // Ids are assigned to every heading level so numbering matches the renderer.
    const id = nextId(m[2]);
    if (level <= 3 && text) items.push({ id, text, level: level as 1 | 2 | 3 });
  }
  return items;
}
