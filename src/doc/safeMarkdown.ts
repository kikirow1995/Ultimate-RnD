/**
 * Markdown on its way out of the app. In here raw HTML is never rendered and only web links open, but
 * the app that reads the file next may run both, so whatever could do harm leaves as plain text.
 */
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { Root } from 'mdast';
import { SKIP, visit } from 'unist-util-visit';

/** Nothing to look at in most documents: no tags, and links only to web pages, sections and mail. */
const SUSPECT = /<[a-z!/?]|\]\(\s*<?(?!https?:|#|mailto:)|^[ \t>]*\[[^\]\n]+\]:\s*<?(?!https?:|#|mailto:)/im;

const TAGS = 'br|hr|b|i|em|strong|u|s|del|ins|sub|sup|kbd|mark|small|abbr|p|div|span|details|summary|center|code|pre|ul|ol|li|dl|dt|dd|table|caption|thead|tbody|tfoot|tr|td|th|h[1-6]|blockquote|figure|figcaption';
const HARMLESS_TAG = new RegExp(`^</?(?:${TAGS})(?:\\s+(?:align|title|open|colspan|rowspan)(?:="[^"<>]*")?)*\\s*/?>$`, 'i');

/** Comments, and formatting tags with nothing but plain attributes. */
const harmless = (html: string) => (html.replace(/<!--[\s\S]*?-->/g, '').match(/<[^>]*>?/g) ?? []).every((tag) => HARMLESS_TAG.test(tag));

/** Has a scheme, and not one that only opens a page or a mail. (Browsers skip control characters and spaces.) */
const badLink = (url: string) => {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.replace(/[\u0000-\u0020]/g, ''))?.[1].toLowerCase();
  return !!scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme);
};

const parser = unified().use(remarkParse).use(remarkGfm);

export function safeMarkdown(markdown: string): string {
  let text = markdown;
  // What was inside a removed link is looked at in the next round.
  for (let round = 0; round < 4 && SUSPECT.test(text); round++) {
    const edits: { start: number; end: number; text: string }[] = [];
    visit(parser.parse(text) as Root, (node) => {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start === undefined || end === undefined) return;
      if (node.type === 'html') {
        if (!harmless(node.value)) edits.push({ start, end, text: text.slice(start, end).replace(/</g, '&lt;') });
      } else if (node.type === 'link' && badLink(node.url)) {
        const from = node.children[0]?.position?.start.offset;
        const to = node.children.at(-1)?.position?.end.offset;
        edits.push({ start, end, text: from === undefined || to === undefined ? '' : text.slice(from, to) });
        return SKIP;
      } else if (node.type === 'image' && badLink(node.url)) {
        edits.push({ start, end, text: (node.alt ?? '').replace(/[<[\]]/g, '\\$&') });
      } else if (node.type === 'definition' && badLink(node.url)) {
        edits.push({ start, end, text: '' });
      }
    });
    if (!edits.length) break;
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
  }
  return text;
}
