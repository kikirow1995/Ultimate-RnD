/**
 * Sections of a document, found by the heading ids the reader and its table of contents use
 * (same regex, fence handling and numbering as extractToc), and spliced back in after an edit.
 */
import { scanFencedBlocks } from '@/doc/spec';
import { headingIdFactory, plainHeading } from '@/doc/toc';

const HEADING_RE = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;

export interface Section {
  /** The heading line as written, e.g. "## Findings". */
  headingLine: string;
  /** The heading as plain text. */
  title: string;
  level: number;
  /** From the start of the heading line to the next heading at the same or a higher level. */
  start: number;
  end: number;
}

interface Heading {
  id: string;
  line: string;
  raw: string;
  level: number;
  start: number;
}

function headings(markdown: string, prefix: string): Heading[] {
  const fences = scanFencedBlocks(markdown);
  const nextId = headingIdFactory(prefix);
  const out: Heading[] = [];
  for (const m of markdown.matchAll(HEADING_RE)) {
    const start = m.index ?? 0;
    if (fences.some((f) => start >= f.start && start < f.end)) continue;
    out.push({ id: nextId(m[2]), line: m[0], raw: m[2], level: m[1].length, start });
  }
  return out;
}

/** The section with this heading id ("h-…" as extractToc makes it, or the bare slug). */
export function findSection(markdown: string, id: string): Section | undefined {
  for (const prefix of ['h-', '']) {
    const all = headings(markdown, prefix);
    const at = all.findIndex((h) => h.id === id);
    if (at < 0) continue;
    const h = all[at];
    const next = all.slice(at + 1).find((n) => n.level <= h.level);
    return { headingLine: h.line.trim(), title: plainHeading(h.raw), level: h.level, start: h.start, end: next ? next.start : markdown.length };
  }
  return undefined;
}

export const sectionText = (markdown: string, section: Section): string => markdown.slice(section.start, section.end).trim();

/**
 * Make a rewritten section start with a heading at the section's level: a heading Claude
 * wrote at the same or a higher level is kept (re-levelled), otherwise the original heading
 * line goes back on top.
 */
export function keepSectionHeading(body: string, section: Section): string {
  const first = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
  if (first && first.index === 0 && first[1].length <= section.level)
    return `${'#'.repeat(section.level)} ${first[2]}${body.slice(first[0].length)}`;
  return `${section.headingLine}\n\n${body}`;
}

/** Put `replacement` where the section was, with one blank line on either side. */
export function spliceSection(markdown: string, section: Section, replacement: string): string {
  const head = markdown.slice(0, section.start).trimEnd();
  const tail = markdown.slice(section.end).trim();
  return `${[head, replacement.trim(), tail].filter(Boolean).join('\n\n')}\n`;
}
