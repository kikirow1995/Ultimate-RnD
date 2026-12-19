import { memo, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ClipboardCopy } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn, hashHue, safeHref } from '@/lib/utils';
import type { Source } from '@/types';
import { copyWithToast, flashElement, scrollToElement } from '../lib/dom';
import { onSourceRequest } from '../lib/sourceJump';
import { citedInDoc, formatReferenceList, groupSources, sourceDomain, sourceInitial, sourceRowId, sourceSite, sourceTitle } from '../logic/sources';
import { sourcesKey } from './DocBody';

/** Rows shown before "Show all". */
const FIRST = 8;

export function SourceAvatar({ source, size = 36 }: { source: Source; size?: number }) {
  const hue = hashHue(sourceDomain(source) || sourceSite(source));
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-[11px] font-semibold text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        background: `linear-gradient(140deg, oklch(0.66 0.13 ${hue}), oklch(0.5 0.14 ${(hue + 30) % 360}))`,
      }}
    >
      {sourceInitial(source)}
    </span>
  );
}

export function SourceRow({ source, extra }: { source: Source; extra?: boolean }) {
  const href = safeHref(source.url);
  const title = sourceTitle(source);
  const site = sourceSite(source);
  const domain = sourceDomain(source);
  const where = [site, domain && domain !== site.toLowerCase() ? domain : '', source.pageAge?.trim()].filter(Boolean).join(' · ');

  return (
    <li
      id={sourceRowId(source.n)}
      className={cn('doc-source-row -mx-2.5 flex gap-3.5 rounded-2xl px-2.5 py-3 outline-none', extra && 'doc-source-extra hidden')}
    >
      <span className="w-5 shrink-0 pt-2 text-right text-[12.5px] font-semibold text-fg-faint tabular">{source.n}</span>
      <SourceAvatar source={source} />
      <div className="min-w-0 flex-1">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="group/link text-[15px] leading-snug font-semibold text-fg decoration-line-strong underline-offset-[3px] hover:underline"
          >
            {title}
            <ArrowUpRight size={14} className="ml-0.5 inline align-[-2px] text-fg-faint transition-colors group-hover/link:text-accent-ink" aria-hidden />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span className="text-[15px] leading-snug font-semibold text-fg">{title}</span>
        )}
        {where && <p className="mt-0.5 truncate text-[12.5px] text-fg-subtle">{where}</p>}
        {source.snippet?.trim() && <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-[1.5] text-fg-muted">{source.snippet.trim()}</p>}
        {href && <p className="doc-source-url hidden text-[11px] break-all text-fg-subtle">{href}</p>}
      </div>
    </li>
  );
}

/** Rows past `shown` stay in the page (so they print) but are hidden on screen until "Show all". */
function Group({ title, note, items, shown }: { title: string; note: string; items: Source[]; shown: number }) {
  if (!items.length) return null;
  return (
    <div className={cn('mt-6', shown === 0 && 'doc-source-extra-group hidden')}>
      <h3 className="flex items-baseline gap-2 text-[12.5px] font-semibold tracking-[0.09em] text-fg-subtle uppercase">
        {title}
        <span className="font-medium tracking-normal normal-case text-fg-faint">{note}</span>
      </h3>
      <ol className="mt-1.5 flex flex-col">
        {items.map((s, i) => (
          <SourceRow key={s.n} source={s} extra={i >= shown} />
        ))}
      </ol>
    </div>
  );
}

interface Props {
  content: string;
  summary: string;
  takeaways: string[];
  sources: Source[];
}

function SourcesList({ content, summary, takeaways, sources }: Props) {
  const groups = useMemo(() => groupSources(sources, citedInDoc({ content, summary, takeaways })), [content, summary, takeaways, sources]);
  const total = groups.cited.length + groups.further.length;
  const [all, setAll] = useState(total <= FIRST + 2);

  // A citation asked for its source: make sure the row is shown, then bring it into view
  // (and highlight the other sources of the same citation, e.g. all of [4-6]).
  useEffect(
    () =>
      onSourceRequest(({ n, also }) => {
        setAll(true);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            scrollToElement(sourceRowId(n), { flash: true, block: 'center' });
            for (const other of also ?? []) flashElement(sourceRowId(other));
          }),
        );
      }),
    [],
  );

  if (!total) return null;
  const citedShown = all ? groups.cited.length : Math.min(FIRST, groups.cited.length);
  const furtherShown = all ? groups.further.length : Math.max(0, FIRST - citedShown);
  const hidden = total - citedShown - Math.min(furtherShown, groups.further.length);

  return (
    <section id="doc-sources" aria-labelledby="doc-sources-title" className="urnd-measure mt-16 outline-none">
      <div className="flex items-end justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <h2 id="doc-sources-title" className="font-display text-[27px] leading-tight font-medium tracking-[-0.015em] text-fg">
            Sources
          </h2>
          <p className="mt-0.5 text-[13.5px] text-fg-subtle">
            {total} source{total === 1 ? '' : 's'}
            {groups.cited.length > 0 && groups.further.length > 0 && ` · ${groups.cited.length} cited in the text`}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={ClipboardCopy}
          className="doc-print-hide -mr-2"
          onClick={() => void copyWithToast(formatReferenceList([...groups.cited, ...groups.further]), 'Reference list copied')}
        >
          Copy list
        </Button>
      </div>
      <Group title="Cited" note="in the text" items={groups.cited} shown={citedShown} />
      <Group title="Further reading" note="found while researching" items={groups.further} shown={furtherShown} />
      {hidden > 0 && (
        <Button variant="secondary" size="sm" className="doc-print-hide mt-3" onClick={() => setAll(true)}>
          Show all {total} sources
        </Button>
      )}
    </section>
  );
}

export const SourcesSection = memo(
  SourcesList,
  (a, b) =>
    a.content === b.content &&
    a.summary === b.summary &&
    a.takeaways.join('\u0001') === b.takeaways.join('\u0001') &&
    sourcesKey(a.sources) === sourcesKey(b.sources),
);
