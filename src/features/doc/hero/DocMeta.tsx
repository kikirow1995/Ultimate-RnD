import type { ReactNode } from 'react';
import { BookOpenText, Clock, FileInput, Link2, NotebookPen, RefreshCw, Sparkles } from 'lucide-react';
import { getModelInfo } from '@/lib/models';
import { ageWorthSaying } from '@/lib/updating';
import { cn, formatDate, formatUsd } from '@/lib/utils';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useUpdating } from '../hooks/useUpdating';
import { timeAgoInline } from '../lib/when';

function Item({ icon: Icon, children, title, className }: { icon?: typeof Clock; children: ReactNode; title?: string; className?: string }) {
  return (
    <li className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)} title={title}>
      {Icon && <Icon size={14} strokeWidth={2} className="shrink-0 text-fg-faint" aria-hidden />}
      {children}
    </li>
  );
}

const KIND: Record<Exclude<Doc['kind'], 'research'>, { label: string; icon: typeof Clock }> = {
  note: { label: 'Note', icon: NotebookPen },
  imported: { label: 'Imported', icon: FileInput },
};

/** Date (and an offer to update research that is getting old), reading time, sources, the writing model and what it cost. */
export function DocMeta({ doc, onSources }: { doc: Doc; onSources: () => void }) {
  const ui = useDocUI();
  const made = doc.meta?.generatedAt ?? doc.createdAt;
  const refreshed = doc.meta?.refreshedAt;
  const edited = doc.updatedAt - (refreshed ?? made) > 60_000;
  const history = [`Created ${formatDate(made, true)}`, refreshed && `brought up to date ${formatDate(refreshed, true)}`, edited && `edited ${formatDate(doc.updatedAt, true)}`].filter(Boolean);
  const updating = useUpdating(doc.id);
  const age = !updating && doc.status === 'ready' && doc.content.trim() ? ageWorthSaying(doc) : null;
  const sources = doc.sources?.length ?? 0;
  const writer = doc.meta?.models?.writer;
  const cost = doc.meta?.usage?.costUsd;
  const kind = doc.kind !== 'research' ? KIND[doc.kind] : null;
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-fg-subtle" aria-label="About this document">
      {kind && (
        <Item icon={kind.icon} className="font-medium text-fg-muted">
          {kind.label}
        </Item>
      )}
      <Item title={history.length > 1 ? history.join(' · ') : formatDate(made, true)}>
        <time dateTime={new Date(made).toISOString()}>{formatDate(made)}</time>
        {refreshed && <span className="text-fg-faint">· updated {timeAgoInline(refreshed)}</span>}
        {edited && <span className="text-fg-faint">· edited {timeAgoInline(doc.updatedAt)}</span>}
      </Item>
      {age && (
        <li className="doc-print-hide flex">
          <button type="button" onClick={() => ui.openSheet('update')} className="tap-y inline-flex items-center gap-1.5 rounded-md font-medium text-warning hover:underline">
            <RefreshCw size={14} strokeWidth={2} aria-hidden />
            {age} old: bring up to date
          </button>
        </li>
      )}
      <Item icon={Clock}>{doc.readingMinutes ?? 1} min read</Item>
      {sources > 0 && (
        <li className="flex">
          <button type="button" onClick={onSources} className="tap-y inline-flex items-center gap-1.5 rounded-md hover:text-fg">
            <Link2 size={14} strokeWidth={2} className="text-fg-faint" aria-hidden />
            {sources} {sources === 1 ? 'source' : 'sources'}
          </button>
        </li>
      )}
      {writer && (
        <Item icon={Sparkles} title={`Written by ${getModelInfo(writer).name}`}>
          {getModelInfo(writer).name.replace(/^Claude\s+/i, '')}
          {typeof cost === 'number' && cost > 0 && <span className="text-fg-faint">· {formatUsd(cost)}</span>}
        </Item>
      )}
      {/* Not for a handful of words: a spreadsheet has little else than its tables, which aren't counted. */}
      {!writer && (doc.wordCount ?? 0) >= 50 && <Item icon={BookOpenText}>{doc.wordCount!.toLocaleString('en-GB')} words</Item>}
    </ul>
  );
}
