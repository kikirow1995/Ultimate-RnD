/**
 * Web Share Target: when someone shares a page or text to the installed app (Android, desktop
 * Chrome/Edge), the browser opens the start URL with ?title=&text=&url=. That becomes the topic
 * of a new research run.
 */

const SHARE_PARAMS = ['title', 'text', 'url'] as const;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/i;
export const MAX_SHARED_TOPIC = 1000;

function httpUrl(raw: string | null | undefined): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function cap(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The research topic for shared title/text/url, or null when the URL carries no share. */
export function parseShareTarget(search: string): { topic: string } | null {
  const params = new URLSearchParams(search);
  if (!SHARE_PARAMS.some((k) => params.get(k)?.trim())) return null;
  let title = clean(params.get('title') ?? '');
  let text = (params.get('text') ?? '').trim();

  // Many apps put the link in `text` instead of `url`.
  let url = httpUrl(params.get('url'));
  if (!url) {
    const found = URL_IN_TEXT.exec(text)?.[0];
    url = httpUrl(found);
  }
  if (url) {
    text = text.split(url).join(' ');
    const bare = url.replace(/\/$/, '');
    if (bare !== url) text = text.split(bare).join(' ');
  }
  text = clean(text);
  if (title && text && (text.toLowerCase().includes(title.toLowerCase()) || title.toLowerCase().includes(text.toLowerCase()))) {
    if (text.length >= title.length) title = '';
    else text = '';
  }
  // A URL is already the whole story when the title is only the site name: keep both anyway.
  const words = [title, text].filter(Boolean).join(' — ');
  const topic = url ? (words ? `${cap(words, MAX_SHARED_TOPIC - url.length - 1)} ${url}` : url) : cap(words, MAX_SHARED_TOPIC);
  return topic ? { topic } : null;
}

/** Remove the share parameters from the address bar (keeps everything else, hash included). */
export function stripShareParams(loc: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  const params = new URLSearchParams(loc.search);
  for (const k of SHARE_PARAMS) params.delete(k);
  const qs = params.toString();
  return `${loc.pathname}${qs ? `?${qs}` : ''}${loc.hash}`;
}
