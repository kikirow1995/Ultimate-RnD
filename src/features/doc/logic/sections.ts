/** Locate a document section by the heading id the renderer and the table of contents use. */
import { scanFencedBlocks } from '@/doc/spec';
import { headingIdFactory } from '@/doc/toc';

interface HeadingAt {
  id: string;
  level: number;
  start: number;
}

/** Every Markdown heading outside code fences, with its id and offset. */
export function headingsWithOffsets(markdown: string, prefix = 'h-'): HeadingAt[] {
  const fences = scanFencedBlocks(markdown);
  const inFence = (offset: number) => fences.some((f) => offset >= f.start && offset < f.end);
  const nextId = headingIdFactory(prefix);
  const out: HeadingAt[] = [];
  for (const m of markdown.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    const at = m.index ?? 0;
    if (inFence(at)) continue;
    out.push({ id: nextId(m[2]), level: m[1].length, start: at });
  }
  return out;
}

/**
 * The Markdown of one section: its heading and everything up to the next heading of the
 * same or a higher level. Null when the id is not in the document.
 */
export function extractSection(markdown: string, sectionId: string, prefix = 'h-'): string | null {
  const heads = headingsWithOffsets(markdown, prefix);
  const i = heads.findIndex((h) => h.id === sectionId);
  if (i === -1) return null;
  const end = heads.slice(i + 1).find((h) => h.level <= heads[i].level)?.start ?? markdown.length;
  return markdown.slice(heads[i].start, end).trim();
}
