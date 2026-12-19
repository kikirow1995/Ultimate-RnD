import { useMemo, useState } from 'react';
import { ArrowUpRight, ListOrdered } from 'lucide-react';
import { Button, Sheet } from '@/components/ui';
import { citationLabel } from '@/doc/markdown/Citation';
import { safeHref } from '@/lib/utils';
import type { Source } from '@/types';
import { SourceAvatar } from '../body/SourcesSection';
import { useDocUI } from '../DocUIContext';
import { requestSource } from '../lib/sourceJump';
import { sourceDomain, sourceSite, sourceTitle } from '../logic/sources';

/** "Wikipedia · 2 Mar 2026" (the domain too when it says something the site name doesn't). */
function whereFrom(source: Source): { site: string; domain: string; age: string } {
  const site = sourceSite(source);
  const domain = sourceDomain(source);
  return { site, domain: domain && domain !== site.toLowerCase() ? domain : '', age: source.pageAge?.trim() ?? '' };
}

function OneSource({ source }: { source: Source }) {
  const { site, domain, age } = whereFrom(source);
  return (
    <>
      <div className="flex gap-3.5">
        <SourceAvatar source={source} size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-fg-subtle">
            {site}
            {age && <span className="text-fg-faint"> · {age}</span>}
          </p>
          <p className="mt-0.5 text-[17px] leading-snug font-semibold text-fg">{sourceTitle(source)}</p>
          {domain && <p className="mt-0.5 truncate text-[12.5px] text-fg-faint">{domain}</p>}
        </div>
      </div>
      {source.snippet?.trim() && (
        <blockquote className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14.5px] leading-[1.55] text-fg-muted">{source.snippet.trim()}</blockquote>
      )}
    </>
  );
}

/** Several sources (a citation such as [2, 3] or [4-6]): one row each, with its own link. */
function SourceList({ sources }: { sources: Source[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {sources.map((s) => {
        const href = safeHref(s.url);
        const { site, age } = whereFrom(s);
        return (
          <li key={s.n} className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-3">
            <SourceAvatar source={s} size={36} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-medium text-fg-subtle">
                <span className="text-fg-muted tabular">{s.n}</span>
                <span className="text-fg-faint"> · </span>
                {site}
                {age && <span className="text-fg-faint"> · {age}</span>}
              </p>
              <p className="mt-0.5 text-[15px] leading-snug font-semibold text-fg">{sourceTitle(s)}</p>
              {s.snippet?.trim() && <p className="mt-1 line-clamp-2 text-[13.5px] leading-[1.5] text-fg-muted">{s.snippet.trim()}</p>}
            </div>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open source ${s.n}: ${sourceTitle(s)} (opens in a new tab)`}
                className="-my-1 -mr-1 grid size-11 shrink-0 place-items-center rounded-full text-accent-ink transition-colors hover:bg-accent-soft"
              >
                <ArrowUpRight size={19} aria-hidden />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Phones: tapping a citation shows its sources here (every source of a citation such as
 * [2, 3] or [4-6]), with a way to open them or find them in the Sources list.
 */
export function CitationSheet({ sources }: { sources: Source[] }) {
  const ui = useDocUI();
  // Keep showing the last sources while the sheet animates away.
  const [numbers, setNumbers] = useState(ui.citation);
  if (ui.citation !== null && ui.citation !== numbers) setNumbers(ui.citation);
  const shown = useMemo(
    () => (numbers ?? []).map((n) => sources.find((s) => s.n === n)).filter((s): s is Source => !!s),
    [numbers, sources],
  );
  const first = shown[0];
  const href = shown.length === 1 && first ? safeHref(first.url) : null;
  const close = () => ui.showCitation(null);

  const showInList = () => {
    if (!first) return;
    close();
    ui.closePanel();
    // After the sheet hands focus back, so focus can move to the source row.
    window.setTimeout(() => requestSource(first.n, shown.map((s) => s.n)), 120);
  };

  const title = shown.length > 1 ? `Sources ${citationLabel(shown.map((s) => s.n))}` : `Source ${first?.n ?? numbers?.[0] ?? ''}`;

  return (
    <Sheet open={ui.citation !== null} onClose={close} title={title} size="sm">
      {first ? (
        <div className="flex flex-col gap-4 pb-1">
          {shown.length > 1 ? <SourceList sources={shown} /> : <OneSource source={first} />}
          <div className="flex gap-2">
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[13px] bg-accent-gradient px-4 text-sm font-semibold text-on-accent"
              >
                Open source
                <ArrowUpRight size={17} aria-hidden />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
            <Button variant="secondary" icon={ListOrdered} className={href ? 'flex-1' : 'w-full'} onClick={showInList}>
              Show in sources
            </Button>
          </div>
        </div>
      ) : (
        <p className="pb-4 text-[14.5px] text-fg-muted">This citation doesn't match a saved source.</p>
      )}
    </Sheet>
  );
}
