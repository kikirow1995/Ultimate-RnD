/**
 * Plain text from Research Markdown, for the search index and result snippets: Markdown
 * syntax, citations, maths and rich-block JSON are removed; the titles of charts and other
 * blocks are kept because people remember them ("the heat pump cost chart").
 */
import { keepingEscapes, withoutTags } from '@/doc/markdown/tags';
import { CITATION_RE, scanFencedBlocks, isBlockLang } from '@/doc/spec';

/** Body text kept per document (≈2,000 words): bounds memory for large libraries. */
export const BODY_CAP = 12_000;

/** Joins blocks: nothing extra after a full stop, a soft "·" after headings and list items. */
const SOFT_BREAK = ' · ';

/** A citation and the space before it: "fast [1]." → "fast.". */
const CITATION = new RegExp(`\\s*${CITATION_RE.source}`, 'g');

const BLOCK_TITLE = /"(?:title|subtitle|question|q)"\s*:\s*"((?:[^"\\]|\\.){2,160})"/g;

/** Visible words from a rich block: chart/table titles and quiz/FAQ questions, never raw JSON. */
function blockWords(lang: string, body: string): string {
  if (!isBlockLang(lang) || lang === 'mermaid') return '';
  const titles: string[] = [];
  for (const m of body.matchAll(BLOCK_TITLE)) {
    if (titles.length >= 8) break;
    try {
      titles.push(JSON.parse(`"${m[1]}"`) as string);
    } catch {
      titles.push(m[1]);
    }
  }
  return titles.join('. ');
}

/** Remove inline Markdown from one line of text. */
const inline = (line: string) => keepingEscapes(line, stripInline).replace(/\s+/g, ' ').trim();

function stripInline(line: string): string {
  return (
    withoutTags(line)
      // Images and links keep their text; autolinks and bare URLs go.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
      .replace(/<https?:[^>]+>/g, '')
      .replace(/https?:\/\/\S+/g, '')
      // Footnote references and citations.
      .replace(/\[\^[^\]]+\]/g, '')
      .replace(CITATION, '')
      // Inline code keeps its content; emphasis markers go (but not snake_case).
      .replace(/`+([^`]*)`+/g, '$1')
      .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/(^|[\s(])[*_](?=\S)([^*_]*?\S)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
  );
}

const ENDS_SENTENCE = /[.!?:;…]["'’”)]?$/;

/**
 * Plain text of a Research Markdown document, capped at `cap` characters (cut at a word).
 * Blocks (paragraphs, headings, list items, table rows) are joined so snippets read well.
 */
export function markdownToPlainText(markdown: string, cap = BODY_CAP): string {
  if (!markdown) return '';
  // Replace fenced blocks first: their bodies are JSON, diagrams or code.
  let source = '';
  let last = 0;
  for (const block of scanFencedBlocks(markdown)) {
    source += markdown.slice(last, block.start);
    const words = blockWords(block.lang, block.body);
    source += words ? `\n\n${words}\n\n` : '\n\n';
    last = block.end;
  }
  source += markdown.slice(last);
  // Display maths and front matter-like rules.
  source = source.replace(/\$\$[\s\S]*?\$\$/g, '\n\n');

  const blocks: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push(paragraph.join(' '));
    paragraph = [];
  };

  for (const raw of source.split('\n')) {
    let line = raw.trim();
    if (!line || /^([-*_]\s*){3,}$/.test(line) || /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line)) {
      flush();
      continue;
    }
    // Block quotes and callout markers.
    line = line.replace(/^(>\s?)+/, '').replace(/^\[!(NOTE|TIP|INSIGHT|IMPORTANT|WARNING|CAUTION)\]\s*/i, '');
    if (!line) continue;
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const item = /^(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    const tableRow = line.startsWith('|') || (line.includes(' | ') && line.split('|').length > 2);
    const footnote = /^\[\^[^\]]+\]:\s*(.*)$/.exec(line);
    if (heading || item || tableRow || footnote) {
      flush();
      const text = heading?.[1] ?? item?.[1] ?? footnote?.[1] ?? line.split('|').map((c) => c.trim()).filter(Boolean).join(', ');
      const clean = inline(text);
      if (clean) blocks.push(clean);
      continue;
    }
    paragraph.push(inline(line));
  }
  flush();

  let text = '';
  for (const block of blocks) {
    if (!block) continue;
    if (!text) text = block;
    else text += (ENDS_SENTENCE.test(text) ? ' ' : SOFT_BREAK) + block;
    if (text.length > cap) break;
  }
  return capAtWord(text, cap);
}

/** Cut to at most `cap` characters, at a word boundary. */
export function capAtWord(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const cut = text.lastIndexOf(' ', cap);
  return text.slice(0, cut > cap * 0.8 ? cut : cap).replace(/[\s·]+$/, '');
}
