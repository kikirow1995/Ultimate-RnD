/**
 * Tidy-ups applied to the writer's Markdown: the app shows the title and the source list
 * itself, so a stray "# Title" or a trailing "## Sources" section is removed; runs without
 * web search get a NOTE callout that says so.
 */
import { isBlockLang, parseJsonLoose, scanFencedBlocks } from '@/doc/spec';

const SOURCES_HEADING_RE = /^#{2,3}[ \t]+(?:sources|references|bibliography|works cited|citations|source list)[ \t]*:?[ \t]*$/gim;

/** The NOTE shown on documents written without live web research. */
export const KNOWLEDGE_NOTE =
  "> [!NOTE]\n> This document was written from Claude's built-in knowledge, without live web research. Recent developments may be missing, so check important figures before relying on them.";

const inFence = (markdown: string, offset: number) =>
  scanFencedBlocks(markdown).some((b) => offset >= b.start && offset < b.end);

/** A heading or a block opener: neither can appear inside a rich block's body. */
const RUNAWAY_LINE_RE = /^ {0,3}(?:#{1,6}[ \t]|(?:`{3,}|~{3,})[^\s`~])/;

function parsesAsJson(text: string): boolean {
  try {
    parseJsonLoose(text);
    return true;
  } catch {
    return false;
  }
}

/** Close the first rich block that runs past its content; null when there is none. */
function closeFirstRunaway(text: string): string | null {
  for (const block of scanFencedBlocks(text)) {
    if (!isBlockLang(block.lang)) continue;
    const lines = block.body.split('\n');
    const runaway = lines.findIndex((line) => RUNAWAY_LINE_RE.test(line));
    if (runaway < 0 && !block.unterminated) continue;
    const stop = Math.min(runaway < 0 ? lines.length : runaway, 400);
    const json =
      block.lang === 'mermaid' ? -1 : lines.findIndex((_, k) => k < stop && parsesAsJson(lines.slice(0, k + 1).join('\n')));
    const cut = json >= 0 ? json + 1 : runaway;
    if (cut < 0) continue; // unfinished block at the very end: validation reports it for repair
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(text.slice(block.start))?.[1] ?? '```';
    const at = text.indexOf('\n', block.start) + 1 + lines.slice(0, cut).reduce((sum, line) => sum + line.length + 1, 0);
    return `${text.slice(0, at).trimEnd()}\n${fence}\n\n${text.slice(at).replace(/^\n+/, '')}`;
  }
  return null;
}

/**
 * A rich block whose closing fence is missing swallows the text after it. Close such a block
 * where its content really ends: after its JSON value, otherwise just before the first
 * heading or block opener inside it.
 */
export function closeRunawayBlocks(markdown: string): string {
  let text = markdown;
  for (let pass = 0; pass < 12; pass++) {
    const next = closeFirstRunaway(text);
    if (next === null) break;
    text = next;
  }
  return text;
}

/** Remove a leading H1, a trailing sources section and stray whitespace; close runaway blocks. */
export function normalizeDraft(markdown: string): string {
  let text = closeRunawayBlocks(markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).trim();
  text = text.replace(/^#[ \t]+[^\n]*\n*/, '');
  const headings = [...text.matchAll(SOURCES_HEADING_RE)].filter((m) => !inFence(text, m.index ?? 0));
  const last = headings[headings.length - 1];
  if (last) {
    const after = text.slice((last.index ?? 0) + last[0].length);
    // Only cut it when it is the final section (no further section headings after it).
    if (!/^#{1,2}[ \t]/m.test(after)) text = text.slice(0, last.index).trimEnd();
  }
  return `${text.trim()}\n`;
}

/**
 * Make sure a document written without web search says so. `placement` 'start' puts the
 * note at the top; 'after-first-heading' puts it under the first heading (appended sections).
 */
export function ensureKnowledgeNote(markdown: string, placement: 'start' | 'after-first-heading'): string {
  if (markdown.slice(0, 800).includes('[!NOTE]')) return markdown;
  if (placement === 'after-first-heading') {
    const m = /^#{1,6}[ \t].*$/m.exec(markdown);
    if (m) {
      const at = (m.index ?? 0) + m[0].length;
      return `${markdown.slice(0, at)}\n\n${KNOWLEDGE_NOTE}\n${markdown.slice(at)}`;
    }
  }
  return `${KNOWLEDGE_NOTE}\n\n${markdown}`;
}

/** Strip a wrapping ``` fence the model sometimes adds around a block body. */
export function stripWrappingFence(body: string): string {
  const trimmed = body.trim();
  const m = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\1\s*$/.exec(trimmed);
  return (m ? m[2] : trimmed).trim();
}
