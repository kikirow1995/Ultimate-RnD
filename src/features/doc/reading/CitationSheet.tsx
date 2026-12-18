import { useMemo, useState } from 'react';
import { ArrowUpRight, ListOrdered } from 'lucide-react';
import { Button, Sheet } from '@/components/ui';
import { safeHref } from '@/lib/utils';
import type { Source } from '@/types';
import { SourceAvatar } from '../body/SourcesSection';
import { useDocUI } from '../DocUIContext';
import { requestSource } from '../lib/sourceJump';
import { sourceDomain, sourceSite, sourceTitle } from '../logic/sources';

/** Phones: tapping a citation shows its source here, with a way to open it or find it in the list. */
export function CitationSheet({ sources }: { sources: Source[] }) {
  const ui = useDocUI();
  // Keep showing the last source while the sheet animates away.
  const [n, setN] = useState(ui.citation);
  if (ui.citation !== null && ui.citation !== n) setN(ui.citation);
  const source = useMemo(() => (n === null ? undefined : sources.find((s) => s.n === n)), [n, sources]);
  const href = source ? safeHref(source.url) : null;
  const close = () => ui.showCitation(null);

  const showInList = () => {
    if (n === null) return;
    close();
    ui.closePanel();
    // After the sheet hands focus back, so focus can move to the source row.
    window.setTimeout(() => requestSource(n), 120);
  };

  return (
    <Sheet open={ui.citation !== null} onClose={close} title={`Source ${n ?? ''}`} size="sm">
      {source ? (
        <div className="flex flex-col gap-4 pb-1">
          <div className="flex gap-3.5">
            <SourceAvatar source={source} size={44} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-fg-subtle">
                {sourceSite(source)}
                {source.pageAge?.trim() && <span className="text-fg-faint"> · {source.pageAge.trim()}</span>}
              </p>
              <p className="mt-0.5 text-[17px] leading-snug font-semibold text-fg">{sourceTitle(source)}</p>
              {sourceDomain(source) && <p className="mt-0.5 truncate text-[12.5px] text-fg-faint">{sourceDomain(source)}</p>}
            </div>
          </div>
          {source.snippet?.trim() && (
            <blockquote className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14.5px] leading-[1.55] text-fg-muted">
              {source.snippet.trim()}
            </blockquote>
          )}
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
