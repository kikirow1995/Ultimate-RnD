/** Tidy-ups for Markdown bodies Claude writes (AI edits, converted files). */
import { closeRunawayBlocks } from '@/ai/research/document';
import { scanFencedBlocks } from '@/doc/spec';

const SOURCES_HEADING_RE = /^#{2,3}[ \t]+(?:sources|references|bibliography|works cited|citations|source list)[ \t]*:?[ \t]*$/gim;
const H1_RE = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;

function outsideFences(markdown: string, re: RegExp): RegExpMatchArray[] {
  const fences = scanFencedBlocks(markdown);
  return [...markdown.matchAll(re)].filter((m) => !fences.some((f) => (m.index ?? 0) >= f.start && (m.index ?? 0) < f.end));
}

/** Remove a ```markdown fence Claude sometimes wraps a whole answer in. */
export function unwrapMarkdownFence(text: string): string {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return text;
  const open = /^(`{3,}|~{3,})[ \t]*(markdown|md)?[ \t]*$/i.exec(lines[0]);
  const close = lines[lines.length - 1].trim();
  if (!open || close[0] !== open[1][0] || close.length < open[1].length || !/^(`+|~+)$/.test(close)) return text;
  const inner = lines.slice(1, -1).join('\n');
  // A bare fence could be a genuine code block: only unwrap it when the inside reads like a document.
  return open[2] || /^#{1,6}[ \t]/m.test(inner) ? inner : text;
}

/** Normalise line endings and whitespace, close rich blocks that run away. */
export function tidyMarkdown(markdown: string): string {
  const text = closeRunawayBlocks(markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).trim();
  return text ? `${text}\n` : '';
}

/**
 * Take off a leading "# Title" line when it is the only top-level heading (the app shows the
 * title itself). Returns the heading text so it can serve as a title.
 */
export function takeTitleHeading(markdown: string): { body: string; heading?: string } {
  const h1s = outsideFences(markdown, H1_RE);
  const first = h1s[0];
  if (h1s.length !== 1 || !first || markdown.slice(0, first.index).trim()) return { body: markdown };
  return { body: markdown.slice((first.index ?? 0) + first[0].length).replace(/^\s+/, ''), heading: first[1].trim() };
}

/** Does the body end with a "Sources" / "References" section? */
export function hasSourcesSection(markdown: string): boolean {
  return outsideFences(markdown, SOURCES_HEADING_RE).length > 0;
}

/** Remove a trailing "Sources" / "References" section (the app lists sources itself). */
export function stripSourcesSection(markdown: string): string {
  const headings = outsideFences(markdown, SOURCES_HEADING_RE);
  const last = headings[headings.length - 1];
  if (!last) return markdown;
  const after = markdown.slice((last.index ?? 0) + last[0].length);
  // Only when it is the final section.
  return /^#{1,3}[ \t]/m.test(after) ? markdown : `${markdown.slice(0, last.index).trimEnd()}\n`;
}
