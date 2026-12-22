/** Small text helpers shared by the AI features. */
import { removeCitationsFromText } from '@/ai/research/citations';
import { keepingEscapes, withoutTags } from '@/doc/markdown/tags';
import { scanFencedBlocks } from '@/doc/spec';
import { truncate } from '@/lib/utils';
import { tableGist } from './tables';

/** Research Markdown as plain prose: no rich blocks (data tables in a line), code, markup or citation markers. */
export function plainText(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, '\n');
  for (const block of [...scanFencedBlocks(text)].reverse()) {
    text = `${text.slice(0, block.start)}\n${block.lang === 'datatable' ? tableGist(block.body) : ''}\n${text.slice(block.end)}`;
  }
  return keepingEscapes(text, stripMarkdown).replace(/\s+/g, ' ').trim();
}

function stripMarkdown(text: string): string {
  return removeCitationsFromText(
    withoutTags(text.replace(/\$\$[\s\S]*?\$\$/g, ' '))
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^[ \t]*>?[ \t]*\[![A-Za-z]+\][+-]?/gm, '')
      .replace(/^[ \t]{0,3}(?:#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, '')
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, '')
      .replace(/[*_~`|#]+/g, ' '),
  );
}

/** The first `max` characters of a document's plain text. */
export function excerpt(markdown: string, max: number): string {
  return truncate(plainText(markdown), max);
}

/** A short, stable fingerprint of a string (cyrb53), for cache keys. */
export function hashString(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
