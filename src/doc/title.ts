/**
 * Many documents open with a "# Title" line that repeats their title. The page, exports and
 * the contents list show the title themselves, so that line is left out of the body.
 */
const FIRST_HEADING = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/;

const plain = (s: string) => s.replace(/[*_`~\\]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function withoutTitleHeading(content: string, title: string): string {
  const m = FIRST_HEADING.exec(content);
  return m && plain(m[1]) === plain(title) ? content.slice(m[0].length).replace(/^\s*\n/, '') : content;
}
