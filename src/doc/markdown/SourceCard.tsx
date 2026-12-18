import { ArrowUpRight } from 'lucide-react';
import type { Source } from '@/types';
import { cn, domainOf, hashHue, safeHref } from '@/lib/utils';

export const sourceDomain = (s: Source): string => (safeHref(s.url) ? domainOf(s.url) : '');
export const sourceSite = (s: Source): string => s.site?.trim() || sourceDomain(s) || 'Source';

/** Letter avatar tinted by the source's domain. */
export function SourceAvatar({ source, size = 22 }: { source: Source; size?: number }) {
  const site = sourceSite(source);
  const hue = hashHue(sourceDomain(source) || site);
  return (
    <span
      aria-hidden
      className="src-avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.48), ['--src-hue' as string]: String(hue) }}
    >
      {(site.replace(/^(https?:\/\/)?(www\.)?/i, '')[0] ?? '?').toUpperCase()}
    </span>
  );
}

function OpenLink({ source, className }: { source: Source; className?: string }) {
  const href = safeHref(source.url);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('src-open', className)}>
      Open source
      <ArrowUpRight size={14} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** One source in full: site, age, title, snippet and an "Open source" link. */
export function SourceDetail({
  source,
  showOpen = true,
  showNumber = true,
}: {
  source: Source;
  showOpen?: boolean;
  /** Hide the number badge where a heading already names the source. */
  showNumber?: boolean;
}) {
  const domain = sourceDomain(source);
  const site = sourceSite(source);
  return (
    <div className="src-detail">
      <div className="src-meta">
        <SourceAvatar source={source} />
        <span className="src-site" title={domain || undefined}>
          {site}
        </span>
        {source.pageAge && (
          <>
            <span aria-hidden className="src-dot">
              ·
            </span>
            <span className="src-age">{source.pageAge}</span>
          </>
        )}
        {showNumber && (
          <span className="src-num" aria-label={`Source ${source.n}`}>
            {source.n}
          </span>
        )}
      </div>
      <p className="src-title">{source.title || domain || 'Untitled source'}</p>
      {source.snippet && <p className="src-snippet">{source.snippet}</p>}
      {showOpen && (
        <div className="src-foot">
          {domain && site !== domain && <span className="src-domain">{domain}</span>}
          <OpenLink source={source} />
        </div>
      )}
    </div>
  );
}

/** Several sources as compact linked rows (citation groups such as [4–6]). */
export function SourceRows({ sources }: { sources: Source[] }) {
  return (
    <ul className="src-rows">
      {sources.map((s) => {
        const href = safeHref(s.url);
        const body = (
          <>
            <SourceAvatar source={s} size={20} />
            <span className="src-row-text">
              <span className="src-row-title">{s.title || sourceDomain(s) || 'Untitled source'}</span>
              <span className="src-row-meta">
                {sourceSite(s)}
                {s.pageAge ? ` · ${s.pageAge}` : ''}
              </span>
            </span>
            <span className="src-num">{s.n}</span>
          </>
        );
        return (
          <li key={s.n}>
            {href ? (
              <a className="src-row" href={href} target="_blank" rel="noopener noreferrer">
                {body}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <div className="src-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
