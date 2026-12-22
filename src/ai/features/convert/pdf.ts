/**
 * Checks on a PDF before it is sent to Claude, so a file the API would refuse fails fast
 * with a clear reason instead of after a long upload.
 */

/** The API accepts requests up to 32 MB; leave room for the prompt around the file. */
export const MAX_BASE64_CHARS = 32_000_000 - 500_000;
/** Pages per request: 600, or 100 for models with a context window under 1M tokens. */
export const pageLimit = (contextWindow: number): number => (contextWindow >= 1_000_000 ? 600 : 100);

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** The bare base64 text: no data-URL prefix, no whitespace. */
export function cleanBase64(input: string): string {
  return input.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
}

/**
 * The number of pages, best effort: the page tree's /Count, else the page objects that can
 * be seen. Undefined when the PDF hides them in compressed object streams.
 */
export function countPdfPages(binary: string): number | undefined {
  let treeCount = 0;
  // Dictionaries without nested dictionaries that declare "/Type /Pages" (the page tree).
  for (const m of binary.matchAll(/<<((?:(?!<<|>>)[\s\S])*?\/Type\s*\/Pages(?![A-Za-z])(?:(?!<<|>>)[\s\S])*?)>>/g)) {
    const count = /\/Count\s+(\d+)/.exec(m[1]);
    if (count) treeCount = Math.max(treeCount, Number(count[1]));
  }
  if (treeCount) return treeCount;
  const objects = binary.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  return objects || undefined;
}

const mb = (chars: number) => Math.floor((chars * 3) / 4 / 1_000_000);

/**
 * Throws a plain-English error when the file is not a PDF Claude can take. Returns the
 * page count when it could be read.
 */
export function checkPdf(base64: string, contextWindow: number): number | undefined {
  if (!base64) throw new Error('This file is empty.');
  if (base64.length > MAX_BASE64_CHARS)
    throw new Error(`This PDF is too big to send to Claude: about ${mb(MAX_BASE64_CHARS)} MB is the most it can take. Try a smaller file, or split it into parts.`);
  let binary: string;
  try {
    if (!BASE64_RE.test(base64)) throw new Error('not base64');
    binary = atob(base64);
  } catch {
    throw new Error('This file couldn’t be read. Try saving or exporting the PDF again.');
  }
  if (!binary.slice(0, 1024).includes('%PDF-')) throw new Error('This file isn’t a PDF that can be read. Try saving or exporting it as a PDF again.');
  const pages = countPdfPages(binary);
  const limit = pageLimit(contextWindow);
  if (pages && pages > limit)
    throw new Error(
      limit < 600
        ? `This PDF has ${pages} pages, and the model picked for small jobs can read up to ${limit} at a time. Split it into smaller files, or pick a model with a larger context window in Settings.`
        : `This PDF has ${pages} pages, and Claude can read up to ${limit} at a time. Split it into smaller files and import those.`,
    );
  return pages;
}
