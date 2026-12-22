/**
 * HTML tags in Markdown text, as plain string work: what is a tag and what only looks like one
 * ("Dear <name>"), and text without them. Search and the contents list use this at start-up, so it
 * stays free of the Markdown parser (the plugin that needs it is in rawHtml.ts).
 */

/** Tags people write without attributes. A bare `<title>` or `<address>` is more likely a gap to fill in. */
const NAMES =
  'a|abbr|article|aside|b|bdi|bdo|big|blockquote|body|br|button|caption|center|cite|code|colgroup|dd|del|details|dfn|div|dl|dt|em|figcaption|figure|font|footer|form|h[1-6]|head|header|hr|html|i|iframe|ins|kbd|li|main|mark|nav|noscript|ol|p|picture|pre|q|rp|rt|ruby|s|samp|script|section|small|span|strike|strong|style|sub|summary|sup|svg|table|tbody|td|template|tfoot|th|thead|tr|tt|u|ul|video|wbr';
const BARE_TAG = new RegExp(`^</?(?:${NAMES})(?:\\s+(?:open|hidden|checked|disabled|controls|nowrap))*\\s*/?>$`, 'i');

/** Whether `<…>` is HTML: a common tag, any tag with an attribute that has a value, or a comment. */
export const isTag = (s: string) => BARE_TAG.test(s) || /^<[a-z][\w:-]*\s[^<>]*=/i.test(s) || /^<[!?]/.test(s);

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ';
const LOWERED = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎';
const PLAIN = '0123456789+-=()ni';

/** "6" as ⁶ or ₆, when every character has such a form. */
export function smallDigits(text: string, tag: 'sup' | 'sub'): string | undefined {
  const forms = tag === 'sup' ? RAISED : LOWERED;
  const out = [...text.replace(/[−–]/g, '-')].map((ch) => forms[PLAIN.indexOf(ch)]);
  return text && out.every(Boolean) ? out.join('') : undefined;
}

const ENDS_LINE = /^<(?:br|hr|\/(?:p|div|li|tr|h[1-6]|summary|dt|dd|blockquote|figcaption|caption|pre))\b/i;

/** Text without its tags; line breaks and the ends of blocks become new lines. */
export function withoutTags(text: string): string {
  if (!text.includes('<')) return text;
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(su[bp])>([^<>]{1,16})<\/\1>/gi, (_, tag: string, inner: string) => smallDigits(inner, tag.toLowerCase() as 'sup') ?? inner)
    .replace(/<[a-z/!?][^<>]*>/gi, (tag) => (!isTag(tag) ? tag : ENDS_LINE.test(tag) ? '\n' : ''));
}

/** Strip Markdown from text with `strip`, keeping characters written with a backslash (`5\*`, `\$20`) as they are. */
export function keepingEscapes(text: string, strip: (text: string) => string): string {
  if (!text.includes('\\')) return strip(text);
  const hidden = text.replace(/\\([!-/:-@[-`{-~])/g, (_, ch: string) => String.fromCharCode(0xe000 + ch.charCodeAt(0)));
  return strip(hidden).replace(/[\ue021-\ue07e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xe000));
}
